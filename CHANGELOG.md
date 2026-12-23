## v2.12.0

- Replace the in-development public landing page with a minimal personal developer page, GitHub link and short automation note.
- Retain the existing private access form and access code reveal, with a clear error message and no automatic password-field focus on a normal signed-out visit.
- Keep the authenticated workspace, sessions, preloading and storage unchanged. Add public-page and sign-in regression checks.

## v2.11.0

- Preload authenticated Code Vault and Screenshot Vault pages and File Vault list after login. Existing and preloaded slots display from memory immediately, then check the cloud without disabling controls. Uncached slots still require a network read.
- Code snapshots include their revisions; background responses cannot replace unsaved drafts, stale writes, or data after lock. Save and delete update the cache immediately.
- Preload all screenshot galleries and thumbnails. Best-effort original-image prefetch is limited to 8 MB per session and reuses the existing 32 MiB LRU. File Vault preloads metadata and may prepare up to 6 MB of file blobs; original file and screenshot bytes remain unchanged.
- On-demand and event-driven refresh only, no recurring network polling; private content stays in memory, is discarded on lock, and expires according to the existing session and item rules.
- Pin CI to Ubuntu 24.04 to address the previous Playwright installation failure. Added regression tests for cached navigation during a delayed server response and stale-read protection.

## v2.10.0

- Compact desktop Code Vault: slots on the left, editor and visible actions on the right; stacks on phones. Saved titles, last modified dates, occupied/empty slots and unsaved status. Remembers last code slot per workspace and browser.
- Code metadata endpoint returns titles, state and timestamps, not source bodies; no background polling. Explicit navigation and Load latest refresh data.
- Screenshot compact gallery, next/previous image viewer and sequential Copy next action. Existing original downloads, uploads and selection remain.
- File Vault retries reconcile unique upload IDs across slots. Original file bytes, slot limits, and expiry are unchanged. Mobile multi-file downloads prepare individual save links.
- Dedicated Health & Usage view: file, screenshot and code counts/sizes, local session countdown and connection information. No recurring network requests.
- Keyboard shortcuts: G then 1–7 for navigation; G then S/C/R/D for code actions outside text fields. Ctrl+S saves in the editor.
- GitHub Actions for syntax/unit tests and mock-API desktop/mobile Chromium browser tests. No secrets or production data required.

## v2.9.0

- Redesigned File Vault with a split upload queue and saved file list on desktop, stacking at phone widths.
- Select or drop multiple files; review or remove pending files and start uploading explicitly. Free slots are filled sequentially, and unconfirmed files stay queued on failure.
- Select saved files and request individual downloads or confirmed deletion. Existing Get file / Save / Share remains available.
- Select saved screenshots, select all, download selected originals individually or confirm deletion of only selected screenshots. Existing Download all, Delete all and unrelated sections remain intact.
- No authentication, session lifetime, file expiry, API, Redis schema or dependency changes.

## v2.8.1

- Download all saved screenshots from the selected slot as individual image files, not an archive. Original image bytes and formats are preserved; pending uploads and other slots are excluded.
- Count-aware button, preparation progress and download-request feedback. No downloads are started if a screenshot fails to load or expires during preparation. Browser multiple-download permission may be required.
- Original image downloads use existing authenticated screenshot requests and local browser file URLs. No new dependencies, environment variables, or server API changes. The existing network-only service worker is unchanged; the Screenshot Vault script URL is versioned.

## v2.8.0

- Code Vault is the default landing view after authentication; choose an alternative opening page or remember the last section on the current device in Workspace settings.
- Rename each of the five Code Vault slots and five Screenshot Vault slots independently. Names and opening-page preferences sync per workspace in a separate Redis hash. Blank names restore numbered labels. Existing vault records are untouched.
- Four-item phone navigation (Code, Screenshots, Files, More) with an accessible More menu for Compare, Health & usage, Copilot, Settings and Lock. Embedded vault pages use responsive slot grids and retain the v2.7 action feedback.
- No Quick Transfer, code version history, additional packages, environment variables or paid services. Preference reads/writes use the existing Redis service and are on demand.
- 89 automated tests pass. See UPDATE_V2.8.0.md for browser validation and rollout steps.

## v2.7.0

- Simplified private-preview landing card with explicitly labeled access code and Show/Hide control. No contact collection or notification promise.
- The browser tab is consistently titled Orbit across all pages and views; internal navigation remains descriptive.
- Redesigned responsive File Vault with drag/drop, capacity meter, selection and cancel controls, file type/size/expiry, and inline prepared Save/Share actions.
- Verified upload/delete responses update the file list without an extra automatic round trip.
- Immediate pending, success and error labels on Code/Screenshot Vault action buttons, plus lightweight viewport feedback and mobile-friendly upload placement. Code Compare copy feedback included.
- Authentication, server APIs, existing data and per-user namespaces unchanged; no new environment variables or dependencies.
- 77 automated tests pass.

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
