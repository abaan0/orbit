## v2.6.0

- Password-only login maps to an owner or colleague workspace.
- Owner keeps all original Redis keys; colleague receives separate Code, Screenshot and File Vault slots with isolated data, previews, metadata and usage.
- Signed account-bound cookie, stale-account request checks, cross-tab locking and separate local chat storage. Previous sessions are invalidated.
- Owner retains optional Copilot; colleague cannot reuse the owner's Gemini context. No new dependencies or paid services.
- Explicit server environment settings required; see UPDATE_V2.6.0.md before deployment and retire older shared-password deployments.
- 68 automated tests passing (including the preceding 60 baseline tests, adapted to the new authentication contract).

## v2.5.0

- Keep the screenshot gallery and copy actions available across app switching; no automatic server refresh on foregrounding.
- Preload only the next original after a successful copy, sharing in-flight downloads and retaining the bounded session-only cache.
- Consistent full-width workspace navigation, plus a local Code Compare view with line numbers, ABAP highlighting and whitespace options.
- File Vault no longer reloads merely because the app returns to the foreground; explicit reload still works.
- No new backend configuration, storage keys, or paid services. Session expiry, per-image expiry, global lock and explicit reload are retained.
- Remote changes are reconciled on manual reload or explicit workspace navigation; app switching alone does not fetch them.

## v2.4.0

- Optional Gemini, one shared signed session and global browser lock.
- Lightweight screenshot previews with on-demand originals and unchanged image quality.
- Atomic Code Vault revision comparisons without transferring the old record.
- Existing records retained; no new required configuration.
- 48 automated tests passing. See `UPDATE_V2.4.0.md`.

# Changelog

## [2.0.0] - 2026-12-01

### Added
- Screenshot counts for all five slots.
- On-demand health and usage dashboard: saved image and text record counts and sizes, request latency, Redis connectivity, Gemini configuration.
- Installable Orbit PWA with icons and Vault shortcuts.
- ABAP code highlighting, line numbers, source download and collapsible long code blocks.
- IndexedDB local conversation storage and transactional migration from existing localStorage.

### Improved
- No periodic polling: refresh when opening, returning to, switching slots in, or manually reloading the Vault. Protect pending images and unsaved text.
- Retrieve slot metadata together; download only new or changed images in the selected slot.
- Persist only changed chat threads; append new messages to the current chat rather than rebuilding it.
- Stop sending full unused chat history. Retain interaction IDs for multi-turn chats.
- Match the chat model selector to the two models accepted by the existing backend.
- Remove obsolete Firebase modules and configuration (see upgrade instructions).
- Preserve existing Redis keys, 24-hour image expiry, bulk delete, authentication and text storage.

### Testing
- 17 automated tests pass, including mock Redis regression tests, metadata summaries, migration parsing, code highlighting and absence of periodic polling.
- JavaScript syntax checks pass for all changed scripts.
- Browser and live service checks remain required; local browser navigation was blocked by administrator policy.

## [1.6.0] - 2026-12-01
- Bulk screenshot deletion with confirmation and cross-device conflict protection.
- Colour-coded screenshot controls.

## [1.5.0] - 2026-12-01
- 24-hour screenshot expiration and live synchronization.
- Metadata-only periodic checks, with downloads for changed images only.

## [1.4.0] - 2026-11-30

### Added
- Multi-screenshot gallery.
- Support for 10 screenshots per slot.
- Multiple image uploads and continuous clipboard pasting.
- Individual screenshot controls.

### Improved
- Independent screenshot storage.
- Cross-device conflict protection.

### Compatibility
- Backward compatible with existing saved screenshots.
- Existing Code Vault functionality retained.

## [1.3.0] - 2026-11-30
### Added
- Full-size screenshot viewer
- Native image sharing
- Copy image to clipboard

## [1.2.0] - 2026-11-30
### Added
- Screenshot Vault
- Five dedicated image slots
- Cross-device screenshot transfers
- Clipboard and drag-and-drop uploads

## [1.1.0]
### Improved
- Vault authentication
- Storage reliability
- Concurrent editing protection
