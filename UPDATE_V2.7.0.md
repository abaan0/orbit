# Orbit v2.7.0 — Workspace experience update

Baseline: deployed GitHub main tree 19e75da533a8a4a333ffb3e5800c3dd4527a3584
(v2.6.0). This is a full source update ZIP. It contains no real credentials.

## Changes

- A compact public private-preview landing page. The access-code field is truthful
  and explicitly labeled; use Show to view the exact text, then Hide to mask it.
  Incorrect codes do not sign in and display an honest private-preview message.
  The page does not collect contact information or promise notifications.
- Every browser tab title is Orbit. Descriptive labels still identify workspace
  views inside the application, including for keyboard and assistive technology users.
- File Vault: larger responsive upload area, drag-and-drop and picker, file selection
  with Cancel, storage capacity, file type/name/size/expiry, easy-to-tap Get file,
  and inline Save file/Share actions. Share is present only when supported.
  A separate fresh click on Save/Share after retrieving a file preserves support
  for browsers (particularly mobile) with user-gesture restrictions.
- Code Vault: Copying → Copied, Saving → Saved and visible feedback for refresh,
  delete and download requests. Clipboard denial is clearly reported and selects
  text for manual copy where possible.
- Screenshot Vault: Copying → Copied for gallery and viewer, Uploading → Uploaded,
  manual refresh feedback, and on-screen success/error notices. Upload controls
  precede the gallery to reduce scrolling. The existing prefetch and bounded
  image cache are retained.
- Download requested means the download was initiated, not that the OS has
  necessarily written the file. Success messages reflect confirmed server writes
  or resolved clipboard operations.
- Small CSS color transitions respect reduced-motion preferences. There are no
  additional packages, persistent storage or periodic requests for feedback.

## Install

1. Back up your existing local Orbit project folder.
2. Extract the ZIP directly into the existing project folder containing .git
   and index.html; replace the tracked files. Do not delete .git or local .env.
3. Run npm run check. Then inspect git status, commit and push as usual.
4. Wait for the Vercel deployment of the updated main branch. No changes to
   Vercel environment variables, Redis credentials, user passwords or data
   are needed when upgrading from v2.6. Refresh each browser or installed PWA.
5. Test with non-sensitive synthetic data on a desktop and a phone:
   - sign in to each existing account, check separate slots;
   - verify tab titles in all views;
   - copy synthetic text and an image, including in the viewer;
   - select, cancel, upload, retrieve, save/share and delete a small test file.
   - check that unsuccessful copy/upload attempts show errors rather than success.

## Testing and limitations

77/77 automated tests passed (including the retained 68 v2.6 tests and 9 new UI
regressions). Mocked API and browser-script tests cover verified clipboard
feedback, feedback timing/restoration, navigation, file UI upload/retrieval/
deletion and existing access-control regressions. A Chromium browser binary
was unavailable in the local test environment, so desktop and iPhone visual/
end-to-end browser validation should be done on the deployed application.
No production access, account data, or live deployments were changed.

The original per-user storage separation, signed sessions, 3 MB file limit,
2.5 MB screenshot limit, code capacity, and 24-hour screenshot/file expiry
are unchanged. Use only data you are authorized to transfer.
