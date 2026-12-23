# Orbit v2.11.0: Instant Vault Navigation

Changed-files-only update against verified GitHub commit f31de7f57e97796f86d6e9897a1f35d98b90158e (v2.10).

## Apply

1. Back up or branch your local repo.
2. Extract this ZIP into the root of the existing Orbit project. Replace matching files, including the hidden .github/workflows/orbit-ci.yml path. Do not delete other files.
3. Use Node 22 or newer: npm ci, then npm run check.
4. Push a branch to GitHub, wait for both CI jobs, and inspect the Vercel preview using permitted synthetic data before merging.
5. Close/reopen or hard-refresh Orbit on your devices once the update is deployed.

## Behaviour

- The selected opening page loads first; the other vaults begin loading immediately after login. Code and gallery preloading run two slot reads at a time. Already loaded slots display without waiting for network responses. A first click before preloading finishes can still wait.
- Code refresh uses the saved revision, and never replaces unsaved text. Writes maintain existing conflict checks. A cached view may briefly show the last cloud copy; Load latest requests the current server version immediately.
- Screenshot galleries preload thumbnails and metadata, not all 125 MB of originals. Best-effort original warming is limited to 8 MB of downloads per session, with the existing 32 MiB LRU; originals not warmed are fetched when requested. No quality changes.
- File Vault lists files independently of opening the tab. When available, prefetch file blobs up to 6 MB; downloaded blobs may be reused in memory. File downloads not cached still require network access. Files and screenshots continue to expire after 24 hours.
- Navigation and returning from another app can refresh data in the background. No recurring network polling. No private payloads are persisted in localStorage, IndexedDB or service worker caches. No backend schema, limit, credentials or environment changes.

## Verification

117 automated tests passed locally, including delayed-response slot switching, preserving edits, save/lock invalidation and file-list refresh. All script syntax checks passed. The Playwright suite was updated, but could not run locally because the Chromium launcher points to a missing binary. CI now uses Ubuntu 24.04 rather than ubuntu-latest to address the previous Ubuntu 26.04/Playwright failure; verify both CI jobs after pushing. Test on actual iPhone Safari as well.

Manual: after login, wait briefly for preloading, then switch 1→2→3→1 in each slot vault and between the three tabs. Cached controls should remain enabled. Verify a save from another device appears after background refresh or Load latest; edit a draft during refresh and verify the edit remains. Confirm lock and expiry remove access.
