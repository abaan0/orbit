# Orbit v2.3.0: File Vault

## Installation

This is a cumulative update based on the previously reviewed Orbit v2.1.0 snapshot and the v2.2.0 screenshot optimization. Extract into the repository root, retaining directory structure and replacing matching files. Back up any newer local edits to index.html or the package scripts first. No files need to be deleted, no new packages need to be installed and no new environment variables are required. The existing package version and lock file are updated to 2.3.0.

Run `npm run check`. Expected: 42 passing tests. Commit and push normally. No live deployment was performed during preparation.

## Usage

Open the usual Orbit root URL and sign in. Choose File Vault in the workspace navigation (or the Copilot sidebar). Choose a file, then Upload. On another device, open the same root URL, select File Vault, and choose Download / Share. When retrieval finishes, select Save file or, where the browser supports file sharing, Share. You may then attach the downloaded file to another application using its normal file picker, subject to your organization's data-handling permissions.

- Five files at a time, one upload per operation; up to 3,000,000 bytes per file.
- Original bytes preserved; names are sanitized for safety (and limited to 120 Unicode characters).
- Automatic 24-hour expiration for file bytes and metadata; explicit delete available.
- No public file links, inline file execution, previews, automatic AI analysis, or multi-user functionality.
- File Vault is a native section of index.html, not a new HTML route or iframe. Existing Code Vault and Screenshot Vault embedding is unchanged.
- File Vault refreshes on opening, explicit Load latest, and appropriate visibility events, not continuous polling. Local timers expire file metadata and session data without network activity.
- Existing Vault cookie and credentials are used; no separate file password. A manually locked Vault requires unlocking again. This update does not redesign global Copilot authentication or the existing Code Vault session behavior.
- Only transfer data you are authorized to store on this service. Files are not scanned for malware or end-to-end encrypted; use approved destinations and keep originals separately. Do not upload credentials or restricted client data.

## Storage design

Uses a separate `orbit:shared-file-vault:v1:` Redis namespace. Each of the five positions has an expiring metadata record and binary data record. Listing uses MGET of the metadata only. Uploads stage bytes with a two-minute TTL; Lua verifies a SHA-1 digest of the staged bytes, refuses occupied positions, and atomically promotes the data and writes metadata. Downloads check the revision and SHA-256 integrity, then return the original bytes as an authenticated `application/octet-stream` attachment. The browser retains at most one prepared download in memory; switching views, deleting the file, locking or expiry revokes the download URL. Browser-to-server upload and Redis-to-server reads still use Base64 in transit; Redis stores the original binary bytes. Maximum committed file payload is 15 MB plus metadata; temporary staging adds overhead. The existing Health & Usage page still reports text/screenshots; File Vault displays its own file count and total bytes.

## Live acceptance checklist

1. Open the root URL on laptop and sign in. Confirm File Vault does not change the address bar or create an iframe.
2. Upload a small non-sensitive PDF or spreadsheet. Verify the name, size and expiry.
3. Open the root URL on iPhone. Use File Vault and Load latest. Download to Files; compare the document to the original. Test Share if the device supports it.
4. Upload a second file, switch sections, return and verify both entries remain.
5. Delete one file and refresh from the second device. Confirm it is gone. Check Code Vault, screenshots and the screenshot cache are unaffected.
6. Verify a >3 MB file is refused. Test with an expired session and confirm file data is unavailable until login.

Local tests use mocked Redis REST and mock DOM navigation, not a real deployed provider or iPhone. Confirm the binary storage and browser share workflow on an approved test deployment with non-sensitive samples before relying on it for real work. On ambiguous upload failure, Load latest before retrying to avoid saving a duplicate. Existing files have no migration requirement. Larger files would require chunked upload/download or another authorized storage architecture.
