# Orbit 2.10.0 update

## Install

This is a changed-files-only update for the GitHub v2.9.0 commit 10fec40c612ebca304deb32dd00f657eca540d38.
1. Back up your current project or create a Git branch, for example `orbit-v2.10`.
2. Extract the update archive into the repository root and replace matching paths. Include the hidden `.github/workflows/orbit-ci.yml` path.
3. Run `npm ci` and `npm run check` with Node 22 or newer.
4. Push the branch and check both GitHub Actions jobs. Review the Vercel preview with synthetic, authorized test data. Only merge to main after tests and review.

No new runtime dependencies, Vercel environment variables, Redis migration, session duration change, or changes to the owner/colleague separation. Existing records remain accessible. Do not delete existing files.

## Shortcuts

Press G followed by one of these keys within 1.6 seconds, outside input fields. Click a blank part of the page if you are typing in the editor.

- 1 Code Vault, 2 Screenshot Vault, 3 File Vault, 4 Code Compare, 5 Health & Usage, 6 Copilot, 7 Settings.
- In Code Vault: G then S saves, C copies, R loads latest, D downloads.
- Ctrl+S / Cmd+S still saves while editing. Standard Ctrl+C and Ctrl+V still work normally.
- No shortcut overrides browser developer tools.

## Validation

- Code Vault: check desktop action visibility, slot title/occupancy/dates, switching, unsaved state, last selected slot after reload, save/delete and clipboard. On mobile, slot panel stacks above editor.
- Screenshot Vault: compact mode, previous/next viewer, Copy next sequence (advances only after clipboard success), existing selections/downloads.
- File Vault: upload multiple files, interrupt/retry, confirm no duplicate after lost response. On mobile, downloading multiple files prepares individually tappable Save links. Existing single-file Get/Save/Share is unchanged.
- Health & Usage: refresh all vault counts, byte figures and timestamps; countdown and browser online/offline indicator. Data is last checked, not billing or live monitoring.
- Browser tests use synthetic mock API responses, not real secrets. CI installs Playwright separately; real iPhone Safari and managed Edge require manual validation. A green Vercel build is not itself proof that tests passed.
- GitHub Actions runs on push and PR. To make tests required before merging, configure branch protection or a ruleset requiring both jobs in GitHub (if available for your repo/plan); workflow alone does not prevent Vercel deployment.

## Local test result

All 112 automated Node tests and script syntax checks passed. Local Chromium was unavailable (the browser executable was missing), so the desktop/mobile Playwright suite is included but must be run in GitHub Actions before merging.

## Compatibility

File upload retry IDs are stored as the existing file ID. Old clients without an upload ID remain supported. The retry identity lasts while that file is saved and the same file is retained in the queue; after manual deletion/expiry or clearing/re-adding a file, a new upload is expected. Code slot metadata is read on demand from existing records. Device-local storage contains only the last slot number and compact-gallery preference; no extra private code or file data is stored there.
