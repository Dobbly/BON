# BON + Netlify + Supabase

This package connects the existing BON page to Supabase without changing the visual interface.
The browser has no sign-in screen. Each browser receives a random anonymous ID in an HttpOnly cookie.
Admin uses Supabase Dashboard directly; no Admin page is included in BON.

## Included files

- `BON.html` — original BON interface with the old local-only database adapter replaced by a Netlify API adapter.
- `supabase-schema.sql` — database table, RLS lock-down, and reporting views.
- `netlify/functions/bon-session.mjs` — creates/returns the anonymous browser session cookie.
- `netlify/functions/bon-api.mjs` — validates ownership and reads/writes Supabase documents server-side.
- `netlify.toml` — routes `/api/session` and `/api/bon` to Netlify Functions.
- `package.json` — server dependency.

## Setup

1. Create a Supabase project.
2. Open Supabase **SQL Editor** and run all of `supabase-schema.sql`.
3. In Netlify, create a new site from this folder/repository. The published site root must contain `BON.html` and `netlify.toml`.
4. Set these Netlify environment variables:
   - `SUPABASE_URL` — Project URL from Supabase Project Settings → API.
   - `SUPABASE_SERVICE_ROLE_KEY` — server-side service-role key from Supabase Project Settings → API.
5. Trigger a new Netlify deploy.
6. Open the deployed BON site and test creating a public post, a private journal entry, a daily answer, a hug, an order, and a pledge.
7. In Supabase **Table Editor**, open `bon_documents`. Admin can also query the reporting views such as `bon_posts`, `bon_orders`, `bon_pledges`, `bon_surveys`, `bon_journal_entries`, and `bon_user_states`.

**Never put `SUPABASE_SERVICE_ROLE_KEY` in `BON.html`, Git, or any browser-visible environment variable.** It belongs only in Netlify Function environment variables.

## Data mapping from BON.html

| BON feature | Supabase path | Visibility / access |
|---|---|---|
| Community Feed | `posts` | Shared, public anonymous posts |
| Replies | `posts/{postId}/replies` | Shared |
| Hugs | `hugs` | Shared counts; each browser can toggle only its own hug |
| Daily Questions / Answers | `answers` | Shared answers |
| Kindness / Deeds | `deeds` | Shared |
| Private Journal and photos | `data/users/{anonymousId}` | Private to the browser's anonymous cookie |
| Planner / Habit Tracker | `data/users/{anonymousId}/planner` | Private to that browser session |
| Garden | `data/users/{anonymousId}/garden` | Private to that browser session |
| User's post/answer references | `data/users/{anonymousId}/mine` | Private |
| My Deeds references | `data/users/{anonymousId}/mydeeds` | Private |
| Pre-orders | `orders/{anonymousId}` | Private to submitter; Admin can inspect in Supabase |
| Pre-order public totals | `pocount/{anonymousId}` | Quantity/event vote aggregate is public |
| Pledges | `pledges/{anonymousId}` | Private to submitter; Admin can inspect in Supabase |
| Surveys | `survey/{anonymousId}` | Private to submitter; Admin can inspect in Supabase |
| Event comments | `evcomments` | Shared anonymous comments |
| Event fund totals | `funds` (`lost`, `far`, `deep`, `talk`, `speak`) | Public read; Admin edits directly in Supabase |

The original host-only order/pledge/survey panels are not started in the website. Admin checks and edits those records in Supabase Dashboard as requested. The SQL creates initial zero-value fund records for the five event keys already defined in BON.

## Anonymous identity and privacy limitations

- There is no account or password. The anonymous ID is tied to one browser's HttpOnly cookie.
- Clearing site cookies, changing browser/profile, or changing device creates a different anonymous identity. There is no account recovery.
- Private records are protected by the Netlify Function, which checks that the requested user path matches the HttpOnly cookie. The Supabase table has no direct `anon` or `authenticated` access policy.
- This is browser-level privacy, not verified real-world identity. Anyone with access to the same browser profile can access its private BON data.
- Public posting endpoints can still receive spam. Before a public launch, add rate limiting and preferably Cloudflare Turnstile (without changing BON's visual design).

## Existing local data

On first launch, the page attempts to migrate records from the old `bon-local-db` Local Storage key in that browser to the new anonymous session. It remaps old `me` records to the new anonymous ID. The original local key is left untouched as a backup. Fund totals are intentionally excluded from automatic migration because they are administrative values; enter/verify them in Supabase Dashboard.

This migration only sees data in the browser where BON is opened. If old data exists in multiple browsers/devices, open the new deployed BON from each one before clearing browser data. Keep a backup until the Admin verifies the migrated records.

## Notes

- The database adapter keeps BON's existing Firestore-like paths and document shapes to minimize changes to the original UI and business logic. The reporting views flatten the most-used datasets for CSV export.
- Live updates are refreshed by polling every 15 seconds rather than Supabase Realtime, so the page does not need a public database subscription.
- Review Netlify Function logs and Supabase usage after deployment. Configure backups before relying on the data operationally.

## Homepage

`index.html` is a copy of `BON.html` so Netlify serves BON at the site root (`/`). Keep both files in the project root. If you edit BON later, copy the updated `BON.html` over `index.html` before deploying.

## Important deployment and migration notes

- The package includes `index.html` (a copy of `BON.html`) so the Netlify homepage works at `/`. If `BON.html` is changed later, update `index.html` too.
- Automatic migration reads only the `bon-local-db` Local Storage key visible to the same browser origin. Browser storage is origin-scoped: if the old BON was opened from `file://`, another domain, or a different preview URL, the new Netlify domain cannot read that old storage. Keep the old copy and its browser data until migration is verified; a separate export/import step will be needed for a different origin.
- Journal image data is currently stored inside the JSON document in `bon_documents`; this package does not create or use a Supabase Storage bucket.
- No rate limit or CAPTCHA is included. Treat the first deployment as a private test until abuse protection is added.
- The anonymous cookie is a browser-scoped pseudonymous identifier, not account authentication. Clearing cookies or switching browser/device creates a new identity; there is no recovery flow.
