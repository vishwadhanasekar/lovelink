/* LoveLink cloud beta. No third-party scripts or persistent auth tokens. */
(() => {
'use strict';
const $ = id => document.getElementById(id);
const cfg = window.LOVELINK_CONFIG || {};
const configured = /^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/.test(cfg.url || '') &&
  (/^sb_publishable_[A-Za-z0-9_-]+$/.test(cfg.key || '') ||
   (() => {try {return JSON.parse(atob(cfg.key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/'))).role === 'anon'}catch{return false}})());
const base = configured ? cfg.url.replace(/\/$/,'') : '';
const enc = new TextEncoder();
const dec = new TextDecoder('utf-8',{fatal:true});
const uuidRE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
let token = '';
const status = t => { $('cloud-status').textContent=t; };
function b64(bytes) {
  let s=''; for(let i=0;i<bytes.length;i+=8192) s+=String.fromCharCode(...bytes.subarray(i,i+8192));
  return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
}
function unb64(s) {
  if(typeof s!=='string'||!/^[A-Za-z0-9_-]+$/.test(s)||s.length%4===1) throw Error('Invalid encrypted data');
  const raw=atob(s.replace(/-/g,'+').replace(/_/g,'/'));
  return Uint8Array.from(raw,x=>x.charCodeAt(0));
}
async function keyFor(secret,pin,id) {
  const material=await crypto.subtle.importKey('raw',enc.encode(secret+'|'+pin),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',iterations:300000,salt:enc.encode('LoveLink-v2:'+id)},material,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
async function seal(data,secret,pin,id) {
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const encrypted=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(id)},await keyFor(secret,pin,id),enc.encode(JSON.stringify(data))));
  const all=new Uint8Array(iv.length+encrypted.length);all.set(iv);all.set(encrypted,iv.length);return b64(all);
}
async function unseal(payload,secret,pin,id) {
  if(payload.length>4194304)throw Error('Surprise is too large');
  const all=unb64(payload);
  return JSON.parse(dec.decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:all.subarray(0,12),additionalData:enc.encode(id)},await keyFor(secret,pin,id),all.subarray(12))));
}
async function request(path,body,auth=false) {
  if(!configured)throw Error('Cloud publishing is not connected yet.');
  if(auth&&!token)throw Error('Sign in first.');
  const headers={'apikey':cfg.key,'Content-Type':'application/json'};
  if(auth)headers.Authorization='Bearer '+token;
  const response=await fetch(base+path,{method:'POST',headers,body:JSON.stringify(body),cache:'no-store',credentials:'omit',referrerPolicy:'no-referrer'});
  let result;try{result=await response.json()}catch{result=null}
  if(!response.ok){if(auth&&response.status===401){token='';if($('cloud-session'))setSession(false)}
    throw Error(response.status===429?'Too many requests. Please try again later.':(result?.msg||result?.message||result?.error_description||'Cloud request failed ('+response.status+')'));}
  return result;
}
const rpc=(name,args={},auth=false)=>request('/rest/v1/rpc/lovelink_'+name,args,auth);
function sanitize(raw) {
  const x={};
  for(const [k,n] of Object.entries({from:80,to:80,subtitle:180,letter:8000,date:10,hint:150}))x[k]=typeof raw[k]==='string'?raw[k].slice(0,n):'';
  x.pin='';x.theme=['rose','midnight','golden','lavender'].includes(raw.theme)?raw.theme:'rose';
  x.photos=Array.isArray(raw.photos)?raw.photos.filter(s=>typeof s==='string'&&/^data:image\/(?:jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(s)).slice(0,8):[];
  x.audio=typeof raw.audio==='string'&&/^data:audio\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+$/i.test(raw.audio)?raw.audio:'';
  x.autoplay=!!raw.autoplay;
  return x;
}
function setSession(active) {
  $('cloud-login').hidden=active;$('cloud-session').hidden=!active;
  if(!active){$('cloud-links').replaceChildren();$('cloud-result').hidden=true;$('cloud-url').value='';}
}
async function list() {
  const rows=await rpc('mine',{},true);const root=$('cloud-links');root.replaceChildren();
  for(const row of (Array.isArray(rows)?rows:[])) {
    const line=document.createElement('div');line.className='cloud-linkrow';
    const info=document.createElement('span');info.textContent='Link '+row.id.slice(0,8)+' · expires '+new Date(row.expires_at).toLocaleDateString();
    const b=document.createElement('button');b.className='btn secondary';b.textContent='Revoke';b.type='button';
    b.onclick=async()=>{if(!confirm('Revoke this link? Recipients will no longer be able to fetch it.'))return;b.disabled=true;try{await rpc('revoke',{p_id:row.id},true);if($('cloud-url').dataset.id===row.id){$('cloud-result').hidden=true;$('cloud-url').value='';}status('Link revoked. Previously saved copies cannot be recalled.');await list()}catch(e){status(e.message);b.disabled=false}};
    line.append(info,b);root.append(line);
  }
  if(!root.children.length)root.textContent='No active links.';
}
function initStudio(){
  if(!configured){status('Cloud publishing is not connected yet. HTML export still works.');$('cloud-login').hidden=true;return;}
  if(!window.crypto?.subtle||!crypto.randomUUID){status('Use an updated browser over HTTPS for encrypted publishing.');$('cloud-login').hidden=true;return;}
  setSession(false);status('Private beta: sign in with an approved creator account.');
  $('cloud-signin').addEventListener('submit',async e=>{
    e.preventDefault();const button=$('cloud-login-btn');button.disabled=true;
    try {
      const result=await request('/auth/v1/token?grant_type=password',{email:$('cloud-email').value.trim(),password:$('cloud-password').value});
      if(!result?.access_token)throw Error('Sign-in failed.');
      token=result.access_token;setSession(true);status('Signed in. Your next published link expires after 7 days.');await list();
    }catch(e){status(e.message)}finally{$('cloud-password').value='';button.disabled=false}
  });
  $('cloud-signout').onclick=async()=>{try{await request('/auth/v1/logout',{},true)}catch{}finally{token='';setSession(false);status('Signed out.')}};
  $('cloud-refresh').onclick=()=>list().catch(e=>status(e.message));
  $('cloud-publish').onclick=async()=>{
    if(!validate())return;
    if(!$('cloud-consent').checked){status('Confirm that you have permission to share this content.');return;}
    const b=$('cloud-publish');b.disabled=true;status('Encrypting your surprise…');
    try{
      const snapshot=sanitize(d); const pin=d.pin||'';const hint=pin?snapshot.hint:'';
      delete snapshot.hint;
      const id=crypto.randomUUID();const secret=b64(crypto.getRandomValues(new Uint8Array(32)));
      // The 256-bit link secret is never sent to Supabase.
      const payload=await seal(snapshot,secret,pin,id);
      if(payload.length>4194304)throw Error('Cloud beta supports about 3 MB of source data. Remove some photos/audio or use HTML export.');
      const result=await rpc('publish',{p_id:id,p_payload:payload,p_has_pin:!!pin,p_hint:hint},true);
      if(result!==id)throw Error('Unexpected publish response. Check your active links.');
      const url=new URL('view.html',location.href);url.search='';url.hash=id+'.'+secret;
      $('cloud-url').value=url.href;$('cloud-url').dataset.id=id;$('cloud-result').hidden=false;
      status('Published! Save the full link now. LoveLink does not retain its encryption key.');await list();
    }catch(e){status(e.message)}finally{b.disabled=false}
  };
  $('cloud-copy').onclick=async()=>{try{await navigator.clipboard.writeText($('cloud-url').value);status('Link copied. Share it only with the intended person.')}catch{$('cloud-url').select();status('Copy the selected link manually.')}};
  $('cloud-share').onclick=async()=>{const url=$('cloud-url').value;if(!url)return;if(navigator.share){try{await navigator.share({title:'A little surprise for you',url})}catch(e){if(e.name!=='AbortError')status('Share failed. Use Copy link.')}}else{$('cloud-url').select();status('Use Copy link to share through WhatsApp.')}};
}
async function initViewer(){
  const panel=$('cloud-gate'),root=$('root');const parts=location.hash.slice(1).split('.');
  if(!configured){status('This LoveLink beta is not connected yet.');return;}
  if(!window.crypto?.subtle){status('Use an updated browser over HTTPS.');return;}
  if(parts.length!==2||!uuidRE.test(parts[0])||! /^[A-Za-z0-9_-]{43}$/.test(parts[1])){status('This link is incomplete. Ask the sender for the full link.');return;}
  const [id,secret]=parts;
  try{
    status('Opening your little surprise…');const record=await rpc('open',{p_id:id});
    if(!record?.payload){status('This surprise has expired, been revoked, or does not exist.');return;}
    let failures=0;
    const unlock=async(pin)=>{
      const btn=$('view-unlock');btn.disabled=true;status('Unlocking…');
      try{const data=sanitize(await unseal(record.payload,secret,pin,id));renderLove(root,data);panel.hidden=true;root.hidden=false}
      catch{failures++;status(record.has_pin?'Could not unlock. Check your PIN and full link.':'This link could not be decrypted. Ask the sender for a new one.');}
      finally{if(failures&&record.has_pin)setTimeout(()=>{btn.disabled=false},Math.min(failures*750,5000));else btn.disabled=false}
    };
    if(record.has_pin){$('view-pin-form').hidden=false;status('Enter the PIN from the person who sent you this.');$('view-hint').textContent=record.hint?'Hint: '+record.hint:'Ask the sender for a hint.';$('view-pin-form').onsubmit=e=>{e.preventDefault();if(!$('view-unlock').disabled)unlock($('view-pin').value)};}
    else await unlock('');
  }catch(e){status('Could not load your surprise. Try again, or contact the sender.');}
}
if($('cloud-studio'))initStudio();
if($('cloud-gate'))initViewer();
})();