# Orbit Workspace v2.12.0

An invite-only multi-user coding workspace with Code, Screenshot and File Vaults and optional Gemini Copilot. Use only personal data or data expressly authorized for transfer to these external services.

## Features

- A minimal public personal developer page with a GitHub link and a clearly labeled private workspace sign-in. The public page does not collect newsletter subscriptions or contact information.

- Optional Gemini chat for ABAP learning; server-side API key and shared workspace session.
- Local IndexedDB chat storage, incremental rendering, ABAP highlighting, line numbers, code downloads and collapsible blocks.
- Five independent permanent Code Vault slots per workspace and five Screenshot Vault slots per workspace (10 screenshots each, maximum 2.5 MB per image, 24-hour expiry).
- Session-memory preload of all Code Vault slots and screenshot gallery previews; instant cached navigation with event-driven cloud refresh. Original screenshot prefetch is bounded.
- On-demand refresh, lightweight screenshot previews, original image copy/share/download, saved-image multi-select and bulk deletion with conflict protection.
- File Vault: responsive split workspace with drag-and-drop multi-file queues, manual upload, selection and individual downloads; five binary file slots per workspace, maximum 3 MB each, 24-hour expiry.
- Authenticated health and usage dashboard. Record sizes are serialized payload bytes, not entire account billing. Gemini configuration is not a live Gemini test.
- Root workspace navigation: Copilot, Code Vault, Screenshots, File Vault and Health & usage switch within the main page. Existing direct Vault routes remain available and use the shared workspace session.
- Workspace settings: independent names for all five code and five screenshot slots, configurable opening page (Code Vault by default), and an optional device-local last-view preference. Settings sync through the existing Redis service.
- Mobile workspace navigation: Code, Screenshots, Files, and More (Compare, health, Copilot, Settings and Lock).
- Installable PWA on supported browsers. Network required; no background sync or private-content service worker cache.

## Upgrade to 2.12.0

See [UPDATE_V2.12.0.md](UPDATE_V2.12.0.md). This update changes the public page and sign-in presentation only; existing authentication, Vault data and workspace features remain unchanged.

## Upgrade to 2.11.0

See [UPDATE_V2.11.0.md](UPDATE_V2.11.0.md). No new runtime dependencies, credentials or storage migrations. Cached content is never written to browser storage. The optional CI browser tests install Playwright in CI only.

## Upgrade to 2.9.0

Replace the changed files from the v2.9 update while preserving their paths. No new dependencies, environment variables, storage migration or server API changes. Run `npm run check` before deploying.

## Upgrade to 2.8.0

See [UPDATE_V2.8.0.md](UPDATE_V2.8.0.md). Includes all v2.7 updates and needs no new environment variables or database migration.

## Historical upgrade to 2.7.0

See [UPDATE_V2.7.0.md](UPDATE_V2.7.0.md). Refresh after the deployment. No new configuration or Redis data changes are required.

## Historical upgrade to 2.6.0

Read [UPDATE_V2.6.0.md](UPDATE_V2.6.0.md) before deployment. The owner retains the original data keys, the colleague starts with separate empty vaults, and existing sessions are invalidated. Old deployments must be retired or protected before sharing the colleague password.

## Historical upgrade to 2.4.0

See `UPDATE_V2.4.0.md` for installation, configuration, behavior changes and testing limitations.

## Upgrade from 1.6.0

See `UPGRADE_V2.0.0.md`. Copy the update into the existing repository; do not replace the entire repository. Redis keys and existing Vercel environment variables are unchanged. Remove only the five obsolete Firebase files specified in the upgrade instructions. Keep `api/vault.js`.

## Deploy

1. On a personal device, create a new key at https://aistudio.google.com/api-keys if needed. Never commit real credentials or `.env` files.
2. Import the repository into Vercel with the `Other` framework preset. Keep `api/` at the repository root.
3. Set `ORBIT_OWNER_PASSWORD` and `ORBIT_SESSION_SECRET` in Vercel. Optionally set a distinct `ORBIT_COLLEAGUE_PASSWORD`. The old shared password variables are ignored. `GEMINI_API_KEY` is optional and owner-only. Keep the existing Redis database via `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` / `KV_REST_API_TOKEN`). See the v2.6 guide for safe rollout.
4. Deploy. Open the site and authenticate. Use test data to validate the app.
5. Check Vercel logs for errors. Check provider dashboards for actual billing and quota.

## Data and requests

Chat uses the existing Gemini Interactions API and sends a prompt, selected model and previous interaction ID. The full local history is not repeatedly uploaded. The model selector matches the current backend allowlist; provider availability and free quotas may change.

Vault uses Redis through Vercel functions. Workspace preferences are small, separate Redis hash fields, read at sign-in and on demand, and updated only when saving changed settings. An opening-page preference of Remember last section stores only a page identifier in browser-local storage per workspace. There is no recurring network timer. Opening or returning to the Vault, changing slots or clicking Load latest triggers requests as needed. Pending edits and open screenshot viewers are protected against automatic replacement. The dashboard obtains a metadata summary for five screenshot slots and text record sizes in one HTTP request; Redis commands within that request may have separate billing implications. Gallery previews load for the selected slot; original image bytes load on demand. Data may become stale until the next refresh.

The first chat load migrates valid existing localStorage history transactionally; old data is removed only after success. Chat storage remains browser-local, is partitioned by workspace, and is not backed up to Redis. Clearing website storage removes local chats; installing the PWA may use a separate browser storage context, depending on the platform. If IndexedDB fails, the original legacy data is kept and new chat changes are session-only.

## Install

- iPhone: open the site in Safari, tap Share, Add to Home Screen, then Open as Web App if offered.
- Windows: use the install option in a supported Edge or Chrome browser. Managed-device policies may disallow installation.

## Checks

Run `npm run check` from the repository root (Node 20+). It runs syntax checks and the current Vault, local feature, navigation and chat API tests. The obsolete fallback suite has been replaced with tests for the actual explicit-model API, including no automatic retries on quota or authentication failures. See `WORKSPACE_NAVIGATION.md`.

## Security notes

- This personal demo is not an enterprise-ready confidential-code tool. Use only approved providers and deployments for authorized data.
- One signed account-bound Secure HttpOnly session cookie authenticates all sections; the plaintext password is not stored in sessionStorage. Global Lock clears the local session and working copies across tabs in the current browser. Other devices have independent sessions. API keys remain server-side.
- Gemini free-tier prompt handling may differ from paid/enterprise terms. Verify the provider's terms and organizational approvals before sharing data.
- Do not expose workplace source code, credentials or client information in a public repository or personal service.
- The service worker does not store API responses or private Vault content in Cache Storage.
- For wider deployment, implement approved enterprise identity, audit and quota controls. The two manually provisioned accounts share service quotas but not vault data.

## Troubleshooting

- `401`: check website or Vault password; if the API rejected the Gemini key, inspect the server error and provider project.
- `429`: inspect Gemini or Redis quotas as appropriate.
- `503`: check deployment environment variables.
- Vault summary errors: check Vercel and Upstash logs; use Load latest after reconnecting.
- Missing old chat history: do not clear site storage. Check the original browser/profile and the IndexedDB migration status.
- Managed device blocks access: use the approved access process; do not bypass organizational policy.

References: https://aistudio.google.com/docs/interactions-overview , https://aistudio.google.com/docs/pricing , https://vercel.com/docs/functions , https://vercel.com/docs/git
