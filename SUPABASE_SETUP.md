# LoveLink v2 — cloud beta
The existing local editor, demo and HTML export work independently of Supabase. Cloud publishing is disabled until configured.

## Set up a dedicated Supabase project
1. Create a dedicated project for LoveLink. Keep the database password private.
2. In SQL Editor, run the complete `supabase/schema.sql` migration. It creates a private table and four restricted RPCs.
3. In Authentication, enable email/password sign-in, disable public sign-ups for this invite-only beta, keep email confirmation enabled, and create/invite one approved test creator. Ensure the creator can sign in with a password. Set the Site URL to https://vishwadhanasekar.github.io/lovelink/ and allow the same redirect URL.
4. Edit `cloud-config.js` with the project URL and **publishable** key (or legacy anon key). Never use a secret key, service_role key, database password or management token in GitHub.
5. Commit to main. After Pages deploys, open the editor, sign in with the approved account, and publish a synthetic test page. Do not test with private photos first.

## Acceptance tests (not yet run against a real project)
- Unconfigured editor still exports HTML; demo PIN 1234 still works.
- Approved account signs in; unsigned publisher is denied; sign-out clears session in browser memory.
- Publish no-PIN and PIN-protected examples; copy full fragment link into a fresh private browser. Correct PIN opens; wrong PIN or edited fragment fails.
- Link metadata contains random ID, owner, expiry, optional hint and encrypted ciphertext; no raw names, letters, PINs, photos or encryption keys.
- Anonymous direct table reads and writes are denied; no public list of links; another creator cannot list or revoke your links.
- Publish five links; sixth is rejected. Revoke one; it becomes unavailable and another can be published.
- Expired links are inaccessible; schedule periodic deletion of expired rows before expanding the beta.
- Oversize cloud payload is rejected. HTML export remains available for larger files.

## Privacy and limits
AES-GCM-256 encryption with a random 256-bit link secret and optional PIN, derived using PBKDF2-SHA256 (300,000 iterations). The secret is in the URL fragment and is not sent to the Supabase RPC. Anyone who gets the full link can try offline PIN guesses; browser UI throttling does not prevent this. Use a long random PIN and a non-sensitive hint. The hint, random ID, owner and timestamps are not encrypted. Anyone with the full link and PIN can save or forward content. Revocation cannot erase copies already saved. There is no third-party JavaScript; nevertheless the hosted client must be trusted. No formal security audit has been performed.

Beta limits: five active links per creator; seven-day logical expiration; 4 MiB encoded payload (roughly 3 MiB JSON before encryption). Expired rows are removed when that creator next publishes, or by an administrator cleanup job. The encryption key is not recoverable after closing the result, so save the full link. The account can revoke links later but cannot recover their URLs. Browser auth access tokens are memory-only; sign in again after reload or expiry.

Before opening signups or charging: configure abuse protection, rate limits, email delivery, scheduled cleanup, account recovery, security and privacy review, and move to hosting suitable for a commercial SaaS. GitHub Pages is for the non-commercial prototype.
