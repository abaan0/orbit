# Orbit v2.6.0 — Multi-user workspaces

## Quick explanation

Orbit's original password-only landing page is unchanged. Your new owner
password opens the original five Code slots, five Screenshot slots (up to ten
images each) and five File slots. A colleague's different password opens a
separate, initially empty collection of the same size. Your own devices share
your own account; the colleague's devices share theirs.

No copy or migration of Redis records is performed. The owner keeps the precise
existing keys for code, screenshot data, metadata, thumbnails and file data.
The colleague's keys have a separate fixed server-side namespace.
There is no separate login username or registration, no new dependency and
no additional database. This release provisions one owner and one colleague.

Code is retained until deletion; screenshots and files keep their existing
24-hour expiry and size limits. Existing records retain remaining expiry.
The original UI, Code Compare, PWA, manual reload, screenshot and file workflows
and revision conflict protection are retained. The existing sidebar identity
label identifies the signed-in workspace. Copilot remains available to the
owner if Gemini was configured; to avoid sharing the owner's upstream Gemini
conversation context, Copilot API access is disabled for the colleague.
Browser-local chat storage is separated by workspace.

## Installation (Windows/GitHub/Vercel)

1. Save any unsaved drafts before deployment. Make a backup of your current
   project folder or commit your current working tree. If possible, export or
   back up existing authorized Redis data before any credential changes.
2. Extract the update ZIP **directly into your existing Orbit project folder**
   (the directory containing index.html, package.json and .git). Select
   Replace when prompted. Do not delete .git or your local .env. The ZIP
   contains complete tracked source files and no production credentials.
3. In Vercel: Orbit project → Settings → Environment Variables. Add these to
   the Production environment. Use unique values privately; do not post them
   in Git, Teams, or chat.

   | Variable | Value |
   | --- | --- |
   | ORBIT_OWNER_PASSWORD | Your NEW unique password, at least 16 characters. |
   | ORBIT_SESSION_SECRET | Independent random secret, at least 32 characters. Generate it using the command below. |
   | ORBIT_COLLEAGUE_PASSWORD | Optional, colleague's different password, at least 8 characters. Leave the entire variable unset until isolation is verified. Prefer a new long random password. |

   Generate ORBIT_SESSION_SECRET locally in PowerShell or Command Prompt using
   Node.js (the command prints a random value to paste into Vercel):

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

   The new code never reads APP_PASSWORD or VAULT_PASSWORD, and deliberately
   rejects every v2.5 session cookie. Those old password settings can be
   removed from the new deployment. Do not configure duplicate passwords or
   a blank colleague password. If configuration is missing or invalid, Orbit
   returns a configuration error instead of falling back to the old password.
   Keep all existing Redis URL/token settings pointing at the same database.
   GEMINI_API_KEY is optional and may be left alone or omitted.
4. In the project folder, run:

   ```sh
   npm run check
   git status
   git add -A
   git commit -m "Orbit v2.6.0 multi-user workspaces"
   git push
   ```

   Review git status before staging to ensure no real secrets are included.
   Vercel should build from your updated repository. Verify it is the
   current Production deployment, not an old preview.
5. **Important: protect or retire old deployments before sharing any password.**
   Vercel environment changes apply only to new deployments, not previous
   deployment URLs. The old v2.5 code and cookies may still unlock your
   original vault at an older deployment URL. Check Vercel Deployments,
   including Preview deployments, and delete or strictly restrict every
   old/shared-password deployment that points to your Redis database.
   If you cannot verify that they are inaccessible, rotate/revoke the old
   Redis credentials in Upstash, update the new Vercel deployment's active
   Redis token, redeploy, and verify the old credential no longer works.
   This can briefly interrupt service and other apps using that same
   database credential. **Do not delete or recreate the database.**
   You can keep using the same database; the data is not tied to the token.
   Avoid rolling back to v2.5 once the colleague is allowed to sign in.
6. Test the owner account with the new password. The original data should
   appear under the same slot numbers. Refresh the PWA/browser after deploy
   and log in again. Test using only synthetic or specifically authorized data.
7. Now set ORBIT_COLLEAGUE_PASSWORD in Vercel and redeploy the latest v2.6
   code. Never set it equal to the owner password. In a separate browser
   profile or private window, sign in with the colleague's password and
   confirm that all three vaults start empty, save a synthetic item to Slot 1,
   and confirm the owner cannot see it (and vice versa).
8. Share only the colleague's password after successful checks. The old
   shared password is weak and was previously shared; a fresh, long, unique
   colleague password is strongly recommended. Keep the new owner password
   and session secret private.

References:
- https://vercel.com/docs/environment-variables
- https://vercel.com/docs/deployments/managing-deployments
- https://upstash.com/docs/redis/features/credential-protection

## Passwords and sessions

Password-to-user mapping and all vault access decisions are made on the server.
The signed Secure HttpOnly cookie includes workspace identity and an 8-hour
expiry. Password changes invalidate that account's existing tokens; session
secret changes invalidate both. The request's workspace marker is compared
with the signed cookie and rejects stale tabs that would otherwise operate
under a switched account. Workspace IDs in query strings or JSON do not
select storage. Global lock still affects the current browser, not all devices.
A login on the same browser to a different account locks stale tabs. Use
separate browser/OS profiles for different people, especially on shared
computers: browser-local history, downloads, copies and the OS clipboard are
not encrypted or secure against someone who controls that browser/device.
The existing global login throttle (15 attempts per five minutes) is shared
between both accounts; service quotas and Redis billing are also shared.
This is a small invite-only personal application, not an enterprise identity
or data loss prevention system; use only data approved for these services.

## Verification

Baseline: GitHub main tree 03057693d97a52f8b5aa0f4e28f64c6156703f4f.
Original automated suite: 60/60 passing. Updated `npm run check`:
68/68 passing, with mocked Redis and Gemini services and local browser-script
tests. Added regressions cover identical slot concurrent saves, original
record ownership and expiry, all three vaults' read/write/delete isolation,
thumbnail/list/summary isolation, forged/stale account requests, cookie
tampering, account changes and local chat storage. No real secrets or real
work data were used. Production Vercel, Upstash and real iPhone/browser
validation are still required; the local Chromium executable was unavailable
for the attempted full-browser end-to-end smoke test.
