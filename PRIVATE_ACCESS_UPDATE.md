# Orbit public landing + member access

This supersedes the prior Private Access Update. Extract the four changed code/test files into your current Orbit v2.0.0 checkout, preserving the tests folder. Run `npm test`, then `npm run check` on your full checkout. Review before committing.

The root displays real project-in-development information and an explicitly labeled member password form. Correct existing APP_PASSWORD unlocks Copilot in the same root document. Incorrect passwords do not unlock it. Existing storage and APIs are unchanged. Vault and Screenshots still have their existing paths and independent Vault session authentication; this does NOT make their HTML inaccessible to visitors.

A truly public landing plus protected private routes requires additional server-side route/session controls. Vercel Authentication for all deployments protects the entire site but also gates this landing, so it is not the same architecture. Do not mistake hiding an interface for authorization.

Only test with dummy data or data authorized for the environment. No live deployment or browser/device testing has been performed.
