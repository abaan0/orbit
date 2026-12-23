# Orbit v2.12.0: Personal landing page

Changed-files-only update based on commit cd891abd639e8b91ff2525ff10ff87c7de2953e5 (v2.11).

1. Back up or create a branch of your existing repository.
2. Extract the update ZIP into the project root, replacing only matching files.
3. Run `npm ci` and `npm run check`.
4. Push and review the GitHub Actions results and Vercel preview.
5. On a signed-out desktop and phone, verify the personal page and GitHub link. Enter an incorrect access code, then the existing correct code, and confirm that Orbit opens normally. Lock the workspace and confirm the personal page returns.

The landing page is public and includes a short developer introduction, areas of interest and an original short note on automation. The existing access code form still calls the original session authentication API. There are no new dependencies, credentials, database changes, public subscription forms or changes to the authenticated workspace.

An existing valid session will still open the workspace automatically.
