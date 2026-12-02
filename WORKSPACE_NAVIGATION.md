# Orbit single-page workspace navigation (revised against the uploaded checkout)

## Install

1. Extract the update ZIP into your existing Orbit repository root, replacing matching files. Keep your existing `.git`, `.env`, `.env.local` and Vercel configuration locally; none of them are included in the update.
2. Delete the obsolete `install-workspace-navigation.mjs` and `tests/fallback.test.mjs`. The installer is unnecessary because index.html now loads navigation directly. The old test suite assumed an automatic model/key fallback that is no longer present; `tests/chat.test.mjs` tests the current API instead.
3. Remove `temp` after checking whether you need any non-secret notes in it. Never commit credentials. Rotate the credentials included in the original uploaded ZIP, including Gemini API key and Orbit password; revoke the Vercel token/session if still valid. Keep environment files private and update Vercel's settings accordingly.
4. Run `npm run check` (Node 20+). All 30 current tests passed against the uploaded checkout with this update applied. Review `git status --short` and `git diff` before staging or pushing.
5. Stage the reviewed files and deletions, commit and push. No separate installer step is required.

## Behavior

Normal clicks between Copilot, Code Vault, Screenshots and Health & usage switch views within the root workspace. The implementation uses lazy-loaded same-origin embedded documents, retains the existing storage logic and preserves inactive view state while switching. Existing direct HTML routes remain available and require their existing Vault authentication; this is a navigation improvement, not server-side route access protection. Modified clicks and standalone direct links retain ordinary browser behavior. The public project-information layout remains, with a truthfully labeled member password form. The PWA starts at the root instead of offering shortcuts directly to standalone views.

The current APIs, Redis keys, 24-hour screenshot expiration, chat store, password mechanism, and model selection are not changed. The unused backup key example has been removed because the current backend does not consume it. Saved data on each origin remains separate where stored locally.

## Manual checks after deployment

- Open the root URL in a private window, enter a wrong password, then the correct password. Confirm only verified login shows Copilot.
- Open Code Vault, type a dummy draft, switch to Screenshots and back. Confirm the address bar stays at `/` and the draft remains.
- Switch to Health & usage and return to chat. Check the URL and view titles.
- Test dummy text save/copy, non-sensitive image upload/share, Vault lock and reload on desktop and iPhone. Save drafts and finish uploads before locking or refreshing; locking can discard inactive views.
- Do not delete `vault.html`, `screenshots.html`, `api/vault.js`, or the navigation script/style. The two HTML documents are still used internally.

## Verification

The uploaded checkout contained the five navigation update files, but index.html did not reference the navigation script or stylesheet. The revised update fixes the missing references and includes the existing navigation module and stylesheet. The original main test command had 18 passes and one failure because the login form was relabeled as a contact/email form. The old, excluded fallback suite had seven failures against the current API. The revised suite checks verified login, actual entry-point wiring, navigation state, Vault behavior and the current chat API: 30 passed, zero failed. Browser automation was attempted, but navigation was blocked by administrator policy (ERR_BLOCKED_BY_ADMINISTRATOR). Live deployment, iPhone behavior and clipboard/share behavior have not been verified. No external services or credentials were used during tests.
