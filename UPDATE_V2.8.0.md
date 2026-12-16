# Orbit v2.8.0 — Workspace usability update

This is a full-source update built from the prior v2.7.0 ZIP. GitHub main
was still at the v2.6.0 tree (19e75da533a8a4a333ffb3e5800c3dd4527a3584)
when this package was prepared. All v2.7 UI changes are included.

## What's new

- **Opening page:** Orbit now opens Code Vault by default after sign-in and
  on a normal visit with a valid session. In Workspace settings, choose
  Code Vault, Screenshot Vault, File Vault, Code Compare, Health & usage,
  Copilot or Remember last section on this device. The preference syncs
  across devices; the actual remembered section is specific to the
  current browser and workspace. Settings itself is not remembered.
  Direct vault links continue to open their intended sections.
- **Mobile navigation:** The workspace at the root URL has a fixed,
  safe-area-aware bottom bar on phone/tablet-width screens: Code,
  Screenshots, Files and More. More contains Code Compare, Health & usage,
  Copilot, Settings and Lock. The active section is highlighted. The
  desktop navigation remains available, with a Settings option.
  Code and screenshot slot buttons wrap into a readable grid on mobile.
- **Custom slot names:** In Settings, edit the five Code Vault names and
  five Screenshot Vault names independently, then Save settings.
  Alternatively, select Rename slots in settings inside either vault.
  Blank names restore the default labels. Each name is limited to 32
  characters. Names remain attached to the existing numbered slots.
  Renaming doesn't modify saved content, timestamps, limits, or expiry.
  Both workspaces have separate settings; file names remain the actual
  uploaded filenames.
- All v2.7 features, including the File Vault redesign and action feedback,
  remain included. Quick Transfer and code history were deliberately omitted.

## Storage and settings behavior

The existing authenticated /api/vault endpoint now supports
`kind=preferences` (GET and PUT). A small Redis hash stores the opening
page and up to ten custom names. The owner key is
`orbit:workspace-preferences:v1`; the colleague key uses the existing
workspace prefix. No vault content is migrated. No passwords or code
are written to browser storage by this feature; only the last section
identifier is stored locally, keyed by workspace.

Only changed fields are saved, so edits to different fields on different
devices merge. If both devices save different values to the same field,
the last successful write wins. Settings sync on sign-in, settings
reload, and relevant view use; there is no background polling. If
preferences cannot load at sign-in, Code Vault is used as a fallback.
If a write cannot be confirmed, the UI retains local edits and reports
the problem. Use Reload settings to verify the current saved values.
Use Restore defaults then Save settings to reset the opening page and names.

No new environment variables, packages, external services or changes to
password configuration are needed for an existing v2.6/v2.7 deployment.
The added settings operations consume small amounts of the existing Redis
request quota. Actual provider quotas and billing depend on your plan.

## Upgrade

1. Back up the existing local project and make sure uncommitted changes
   are saved separately.
2. Extract the ZIP directly into the folder containing index.html and .git.
   Replace matching source files. Do not delete .git or local .env files.
3. Run `npm run check` (Node 20+).
4. Inspect `git status`, commit and push through your normal GitHub workflow.
5. Wait for the Vercel deployment; refresh the website or installed PWA.
   No changes to the existing v2.6/v2.7 environment variables are necessary.
   If upgrading from older than v2.6, follow UPDATE_V2.6.0.md first, including
   the old-deployment and workspace credential steps.

## Validation checklist

Use only synthetic or expressly authorized test data:

- New session opens Code Vault instead of Copilot.
- Desktop Settings: set File Vault as opening page, rename Code Slot 1
  and Screenshot Slot 1, save and reopen/reload. Verify names appear
  independently and existing data is unchanged.
- Sign in as the same account on another browser/device; confirm its
  names and opening page. Sign in as the colleague and confirm they have
  independent preferences.
- Phone: switch among Code, Screenshots and Files using the bottom bar,
  open More, switch to Compare/Settings/Copilot and Lock from More.
- Check that Code Vault copy/save, Screenshot Vault copy/upload and File
  Vault retrieve/download continue to work. Verify safe-area spacing and
  keyboard behavior on Safari and the installed PWA.
- Reset names to blank and opening page to Code Vault if desired.

## Testing

89/89 automated tests passed, including the retained v2.7 tests and
new backend isolation, validation, partial-update, opening-page, mobile
navigation, settings UI, and label rendering tests. The browser executable
was absent in the local environment, so live visual and end-to-end
validation on desktop and phone remains necessary. The production
deployment, existing GitHub branch, credentials, and live database were
not modified.
