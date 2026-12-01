# Upgrade to Orbit 2.0.0

Based on `abaan0/orbit` commit `bfc452c097825dea4896b816f525ab6e4b485aaa`.

1. In the existing repository, confirm `git status` is clean and `git pull --ff-only origin main` succeeds.
2. Extract this update and copy its **contents** into the repository root, merging `api/`, `tests/` and `icons/` folders and replacing matching files. Keep other existing files, `.git/`, `api/chat.js`, `api/auth.js`, `api/health.js`, `styles.css`, `copilot.css`, and `vercel.json`.
3. Run the following in the repository's PowerShell terminal to remove obsolete Firebase files:

```powershell
git rm firebase-sync.js firebase-sync.css firebase-config.js firestore.rules vault.js
```

`vault.js` here means the obsolete root-level file. Do NOT remove `api/vault.js`, `vault.html` or `screenshot-vault.js`.

4. Run `npm run check`. No new npm dependencies, database or environment variables are required. Review `git status` and the diff. Commit and push only after the checks pass:

```powershell
git add .
git commit -m "Release Orbit v2.0.0: workspace and performance update"
git push origin main
```

5. Verify the Vercel deployment. With non-sensitive test data, check:
   - Open the original browser profile and verify existing chats appear and the sidebar says IndexedDB. Send a short message, reload and confirm it remains.
   - Verify long ABAP code preview, expansion, copy and download.
   - Open Screenshot Vault and check counts, real dashboard values, manual refresh, uploads and bulk delete. Verify on a second authorized device. Pending drafts should remain intact.
   - Keep the page open for a minute in browser Network tools. No periodic `/api/vault` calls should appear. Returning to the app once or selecting a slot should fetch data once as appropriate.
   - Confirm old unexpired images still load, 24-hour expiry remains active, and text remains permanent.
   - Install from Safari/Edge/Chrome and verify launch, authentication and shortcuts. Only install on devices where authorized.
6. Publish a GitHub release tagged `2.0.0`, title `Orbit v2.0.0 - Workspace & Performance Update`. Use the new changelog entry for notes.

## Verification status

17 automated tests and syntax checks for all changed JS files passed in the local environment. Mock Redis tests do not contact live Upstash or Gemini. Browser navigation in the test environment was blocked by administrator policy. The production deployment, actual IndexedDB transaction migration, browser installation and live service connectivity require verification after upload. The previous `tests/fallback.test.mjs` suite is not included in `npm run check`; current backend does not implement its expected automatic model fallback.

## Important

There are no periodic Redis requests, but normal data operations still consume requests; the provider may count underlying Redis commands. This update uses one summary HTTP request per refresh plus selected-slot image reads. The dashboard reports record sizes, not account-wide billing totals. No Firebase project is deleted by removing the files. Do not delete your existing Redis database or clear browser storage. A rollback to V1.x will not read migrated IndexedDB history, so verify history after updating and retain an independent copy of important chats where appropriate.
