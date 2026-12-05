# Orbit v2.2.0: Screenshot storage and cache

This additive update targets the v2.1.0 repository. It does not alter Gemini, the Code Vault data format, navigation, or sign-in workflow.

## Installation

Replace `api/vault.js`, `screenshot-vault.js`, `screenshots.html` and `tests/vault.test.js`. Keep all other existing files. Run `npm run check`. Expected on the reconstructed v2.1.0 baseline: 33 tests passing. No new dependencies or environment variables. Optional release version bump: `npm version 2.2.0 --no-git-tag-version`.

## Browser cache

The Screenshot Vault keeps an in-memory LRU cache across all five slots, with a conservative 32 MiB budget (two bytes per data-URL character plus 1 KiB metadata per record). The active gallery, pending uploads and browser-decoded image surfaces are outside this cache budget. Each slot switch still checks authenticated summary metadata; cached images are reused only when the token and expiry match. Changed/deleted/expired entries are discarded. Cache is cleared on manual lock, observed session expiration, unauthorized response and page navigation. One local timeout handles the nearest expiry; no polling or persistent image caching is introduced. Browsers may delay timers while suspended, so expiry is checked on return as well.

## Storage

New screenshots use a binary Redis value: `ORBIT2:` + a short JSON header + newline + the original PNG/JPEG/WebP bytes. The current Upstash REST credentials and Redis keys are unchanged. A temporary staging key (120-second TTL) receives the raw bytes using the documented REST URL command form. A Lua script verifies the staged digest and atomically promotes the staged key to the existing image key, updates the original metadata hash, and sets the 24-hour expiration. A failed staging write or conflict cannot replace the current screenshot. No additional storage provider is required. One additional REST request is used per upload; image payload storage is approximately 25% smaller than Base64 for large images, excluding Redis key/metadata overhead.

Existing JSON/Base64 records remain readable and are not rewritten or given a new lifetime. They expire naturally. The browser-facing API still sends/receives Base64 JSON for compatibility; the storage optimization is at rest and on the binary staging write, not a removal of Base64 from the browser API. Legacy reads have temporary additional encoding overhead between Redis and the API because binary-safe response encoding is used. Summary reports actual stored record byte counts. Existing code/text slots are unaffected.

## Verification before production use

- Use authorized, non-sensitive test images. Deploy to a preview backed by a test database if possible. Confirm upload, open, copy, share, download and expiry; check the saved byte count in Health & Usage. Download and compare original bytes.
- On laptop and iPhone, upload into Slot 1, visit Slot 2, then return to Slot 1. In network inspection, an unchanged cached image should not require an individual image GET (summary still runs).
- Replace or delete an image from another device; refresh and verify the gallery reflects the new revision. Lock and unlock, and verify images are fetched again.
- Verify a 2.5 MB image and a full slot. The cache budget is not a total browser memory guarantee.
- All automated tests use a simulated Upstash REST interface and mocked browser context, not a live database or actual Safari. Provider-specific binary staging and Lua promotion require a live smoke test.

## Rollback

Older backend versions cannot read newly written binary records. Before rolling back `api/vault.js`, download any new screenshots you want to keep and delete them using this version, or wait until all new records have expired (24 hours after the last binary upload). Do not clear Redis or remove code/text keys. Keep the current backend when reverting only the frontend. No production writes were made during development.

Provider reference: https://upstash.com/docs/redis/features/restapi (JSON or Binary Value; Base64 Encoded Responses).
