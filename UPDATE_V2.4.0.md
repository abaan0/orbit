# Orbit v2.4.0 — Vault performance and unified session

## Install

1. Back up your current repository (especially any local customizations). This patch is based on the v2.3.0 source archive supplied in the conversation, not a fresh private GitHub clone.
2. Extract this ZIP into the repository root and replace matching files. Keep the remaining files. No files need to be deleted.
3. Run `npm run check` with Node 20 or newer, then commit and push the changes together. Do not deploy only the backend or only the frontend: Code Vault revision tokens have changed.
4. After deployment, reload Orbit on every device and sign in again. If you have a draft open in the old version, save a separate copy before reloading.
5. Test with synthetic, non-confidential data. Verify login, Code Vault save and stale-draft protection, Screenshot Vault upload/preview/original copy and download, File Vault upload/download, and global lock. Repeat on iPhone Safari/PWA.

## Configuration

- Existing `VAULT_PASSWORD` takes priority over `APP_PASSWORD` for the unified workspace password. If both differ, use the Vault password. If `VAULT_PASSWORD` is absent, use `APP_PASSWORD`.
- Gemini is optional. Without `GEMINI_API_KEY`, Orbit and all vaults still work; Copilot generation reports that Gemini is not configured. No AI models or chat features have been upgraded.
- Keep existing Redis credentials and any `VAULT_SESSION_SECRET`. Login uses Redis for rate limiting, so Redis must be connected. No new required environment variables, database or paid service.

## What changed

- One signed, Secure, HttpOnly, SameSite=Strict session cookie scoped to `/api`; session lifetime eight hours. The plaintext password is no longer kept in sessionStorage. Old stored password keys are removed on startup. Old session cookies are not accepted.
- Global Lock applies across workspace views and open Orbit tabs in the same browser profile. Confirmation precedes manual locking; local working copies, pending uploads and in-memory previews are cleared and the cookie is cleared on a successful logout. Saved cloud vault records and saved local chat history are not deleted. Automatic session expiry also locks the workspace; unsaved changes may be lost. Other devices have their own sessions. This is not server-side revocation of all independently issued or previously copied cookies.
- Screenshot gallery uses small JPEG previews (longest side at most 320 pixels, encoded data URL capped at 48,000 characters) and metadata. The original binary record remains unchanged. Original loads only when needed, with the existing bounded 32 MiB in-memory cache. Older screenshots without previews show an Open original screenshot button, and expire normally. Previews and file details expire with their original and are deleted with it. Uncached downloads/shares may require a second tap inside the original viewer, which preserves the browser's gesture requirement. Usage summary counts original screenshot records, not added preview storage overhead.
- Code Vault saves and deletes compare a compact 40-character revision digest atomically inside Redis. The server no longer fetches and resends the full old record. The digest is a concurrency token, not a security credential. Old stored drafts remain readable without migration; refresh old clients before saving. A stale save is rejected instead of overwriting newer content.
- Existing same-root workspace navigation, file storage, screenshot binary storage, limits and 24-hour screenshot/file expiry remain. Code comparison is deferred.

## Verification

`npm run check`: all syntax checks and 48 automated tests passed locally on Node 22. The tests use mocked Redis/provider responses and simulated browser state; production Upstash/Vercel and actual iPhone clipboard, share and download behavior are not verified. This patch has not been deployed or pushed to GitHub. Report any unexpected behavior using non-sensitive test data.
