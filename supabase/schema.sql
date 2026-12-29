-- LoveLink v2 beta: run once in Supabase SQL Editor (as postgres).
begin;
create schema if not exists lovelink_private;
revoke all on schema lovelink_private from public, anon, authenticated;
create table if not exists lovelink_private.links (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  payload text not null check (octet_length(payload) between 40 and 4194304),
  has_pin boolean not null default false,
  hint text not null default '' check (char_length(hint) <= 150),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days')
);
alter table lovelink_private.links enable row level security;
revoke all on lovelink_private.links from public, anon, authenticated;
create index if not exists lovelink_links_owner_idx on lovelink_private.links(owner_id, expires_at);

create or replace function public.lovelink_publish(p_id uuid, p_payload text, p_has_pin boolean, p_hint text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'Sign in to publish'; end if;
  if not exists (select 1 from auth.users where id = u and raw_app_meta_data ->> 'lovelink_creator' = 'true') then
    raise exception 'This account is not approved for the private beta';
  end if;
  if p_id is null or p_payload is null or p_has_pin is null or p_hint is null
    or octet_length(p_payload) not between 40 and 4194304 or char_length(p_hint) > 150
    or p_payload !~ '^[A-Za-z0-9_-]+$' then
    raise exception 'Invalid or oversized surprise';
  end if;
  -- Serialize concurrent requests per creator before counting active links.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(u::text, 0));
  delete from lovelink_private.links where owner_id = u and expires_at <= now();
  if (select count(*) from lovelink_private.links where owner_id = u) >= 5 then
    raise exception 'Five active links maximum. Revoke one first.';
  end if;
  insert into lovelink_private.links(id, owner_id, payload, has_pin, hint)
    values(p_id, u, p_payload, p_has_pin, case when p_has_pin then p_hint else '' end);
  return p_id;
end; $$;

create or replace function public.lovelink_open(p_id uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('payload', payload, 'has_pin', has_pin, 'hint', hint)
  from lovelink_private.links where id = p_id and expires_at > now();
$$;

create or replace function public.lovelink_mine()
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'created_at', created_at, 'expires_at', expires_at)
    order by created_at desc), '[]'::jsonb)
  from lovelink_private.links where owner_id = auth.uid() and expires_at > now();
$$;

create or replace function public.lovelink_revoke(p_id uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from lovelink_private.links where id = p_id and owner_id = auth.uid();
  return found;
end; $$;

revoke all on function public.lovelink_publish(uuid,text,boolean,text) from public, anon, authenticated;
revoke all on function public.lovelink_open(uuid) from public, anon, authenticated;
revoke all on function public.lovelink_mine() from public, anon, authenticated;
revoke all on function public.lovelink_revoke(uuid) from public, anon, authenticated;
grant execute on function public.lovelink_publish(uuid,text,boolean,text) to authenticated;
grant execute on function public.lovelink_open(uuid) to anon, authenticated;
grant execute on function public.lovelink_mine() to authenticated;
grant execute on function public.lovelink_revoke(uuid) to authenticated;
commit;
-- Expired rows are inaccessible immediately; schedule physical cleanup for production:
-- delete from lovelink_private.links where expires_at <= now();
