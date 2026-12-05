# Orbit Workspace v2.4.0

A personal coding workspace with Code, Screenshot and File Vaults and optional Gemini Copilot. Use only personal data or data expressly authorized for transfer to these external services.

## Features

- Optional Gemini chat for ABAP learning; server-side API key and shared workspace session.
- Local IndexedDB chat storage, incremental rendering, ABAP highlighting, line numbers, code downloads and collapsible blocks.
- Five independent permanent Code Vault slots and five Screenshot Vault slots (10 screenshots each, maximum 2.5 MB per image, 24-hour expiry).
- On-demand refresh, lightweight screenshot previews, original image copy/share/download and bulk deletion with conflict protection.
- File Vault: five binary file slots, maximum 3 MB each, 24-hour expiry.
- Authenticated health and usage dashboard. Record sizes are serialized payload bytes, not entire account billing. Gemini configuration is not a live Gemini test.
- Root workspace navigation: Copilot, Code Vault, Screenshots, File Vault and Health & usage switch within the main page. Existing direct Vault routes remain available and use the shared workspace session.
- Installable PWA on supported browsers. Network required; no background sync or private-content service worker cache.

## Upgrade to 2.4.0

See `UPDATE_V2.4.0.md` for installation, configuration, behavior changes and testing limitations.

## Upgrade from 1.6.0

See `UPGRADE_V2.0.0.md`. Copy the update into the existing repository; do not replace the entire repository. Redis keys and existing Vercel environment variables are unchanged. Remove only the five obsolete Firebase files specified in the upgrade instructions. Keep `api/vault.js`.

## Deploy

1. On a personal device, create a new key at https://aistudio.google.com/api-keys if needed. Never commit real credentials or `.env` files.
2. Import the repository into Vercel with the `Other` framework preset. Keep `api/` at the repository root.
3. Set `APP_PASSWORD` (or existing `VAULT_PASSWORD`) in Vercel. `GEMINI_API_KEY` is optional. The Vault uses existing `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` / `KV_REST_API_TOKEN`). Optional existing `VAULT_PASSWORD` and `VAULT_SESSION_SECRET` settings are supported.
4. Deploy. Open the site and authenticate. Use test data to validate the app.
5. Check Vercel logs for errors. Check provider dashboards for actual billing and quota.

## Data and requests

Chat uses the existing Gemini Interactions API and sends a prompt, selected model and previous interaction ID. The full local history is not repeatedly uploaded. The model selector matches the current backend allowlist; provider availability and free quotas may change.

Vault uses Redis through Vercel functions. There is no recurring timer. Opening or returning to the Vault, changing slots or clicking Load latest triggers requests as needed. Pending edits and open screenshot viewers are protected against automatic replacement. The dashboard obtains a metadata summary for five screenshot slots and text record sizes in one HTTP request; Redis commands within that request may have separate billing implications. Gallery previews load for the selected slot; original image bytes load on demand. Data may become stale until the next refresh.

The first chat load migrates valid existing localStorage history transactionally; old data is removed only after success. Chat storage remains browser-local and is not backed up to Redis. Clearing website storage removes local chats; installing the PWA may use a separate browser storage context, depending on the platform. If IndexedDB fails, the original legacy data is kept and new chat changes are session-only.

## Install

- iPhone: open the site in Safari, tap Share, Add to Home Screen, then Open as Web App if offered.
- Windows: use the install option in a supported Edge or Chrome browser. Managed-device policies may disallow installation.

## Checks

Run `npm run check` from the repository root (Node 20+). It runs syntax checks and the current Vault, local feature, navigation and chat API tests. The obsolete fallback suite has been replaced with tests for the actual explicit-model API, including no automatic retries on quota or authentication failures. See `WORKSPACE_NAVIGATION.md`.

## Security notes

- This personal demo is not an enterprise-ready confidential-code tool. Use only approved providers and deployments for authorized data.
- One signed Secure HttpOnly session cookie authenticates all sections; the plaintext password is not stored in sessionStorage. Global Lock clears the local session and working copies across tabs in the current browser. Other devices have independent sessions. API keys remain server-side.
- Gemini free-tier prompt handling may differ from paid/enterprise terms. Verify the provider's terms and organizational approvals before sharing data.
- Do not expose workplace source code, credentials or client information in a public repository or personal service.
- The service worker does not store API responses or private Vault content in Cache Storage.
- For wider deployment, implement approved identity, audit and quota controls.

## Troubleshooting

- `401`: check website or Vault password; if the API rejected the Gemini key, inspect the server error and provider project.
- `429`: inspect Gemini or Redis quotas as appropriate.
- `503`: check deployment environment variables.
- Vault summary errors: check Vercel and Upstash logs; use Load latest after reconnecting.
- Missing old chat history: do not clear site storage. Check the original browser/profile and the IndexedDB migration status.
- Managed device blocks access: use the approved access process; do not bypass organizational policy.

References: https://aistudio.google.com/docs/interactions-overview , https://aistudio.google.com/docs/pricing , https://vercel.com/docs/functions , https://vercel.com/docs/git
