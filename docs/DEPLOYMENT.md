# Run and deploy SurveyLab

## Local production preview

Run the build and preview commands with Node 24.15 and pnpm 11.22.

```sh
pnpm install --frozen-lockfile
pnpm build
pnpm preview
```

Visit the preview URL while online and confirm **Ready to reopen offline** in Settings. Use the browser’s install command where available. A new release waits for the current app tabs to close before activating. Save project backups through **Files** for recovery across devices or browsers.

Vite preview applies the path rules in the built `_headers` file. The Playwright release check verifies the security headers, direct project URLs, and cache policy for the worker and hashed assets.

## Static hosting

The production build is in `dist/`. It expects the root of an HTTPS origin with a single-page application fallback to `index.html`. On Cloudflare Pages, use `pnpm build` and output directory `dist`. The repository provides `public/_headers` for Pages to apply to static responses. Cloud sync is disabled with the default configuration. [Cloudflare build configuration](https://developers.cloudflare.com/pages/configuration/build-configuration/) · [SPA serving](https://developers.cloudflare.com/pages/configuration/serving-pages/) · [Static response headers](https://developers.cloudflare.com/pages/configuration/headers/)

Publish the complete `dist/` from one build. The service worker verifies the bytes of every cached asset and the content types of HTML, JavaScript, CSS and the manifest. Serve the emitted files without rewriting their contents. A missing, substituted or incorrectly typed resource prevents the new worker from replacing the existing offline cache.

On the staging HTTPS origin, keep the previous tested artifact and record both commit SHAs. Open a saved project directly, confirm the deployment headers, and save a synthetic point. Deploy the candidate to the same origin while two tabs are open. Close both tabs, then reopen the project offline and verify the point. Redeploy the previous artifact to the same staging origin and repeat the offline check. Cloudflare Pages dashboard rollback applies to production deployments. [Cloudflare preview deployments](https://developers.cloudflare.com/pages/configuration/preview-deployments/) · [Cloudflare Pages rollbacks](https://developers.cloudflare.com/pages/configuration/rollbacks/)

## Optional shared points

Apply the [shared-point migration](../supabase/migrations/20261130000100_project_points.sql) in a Supabase project and configure email/password authentication. Copy `.env.example` to an ignored local environment file, set `VITE_ENABLE_CLOUD_SYNC=true`, and supply the Supabase URL and the `sb_publishable_` key. Keep server secret and service-role keys out of browser configuration. Adjust `connect-src` in `public/_headers` if the API uses a custom domain. [Supabase local development](https://supabase.com/docs/guides/local-development) · [Row-level security](https://supabase.com/docs/guides/database/postgres/row-level-security)

Shared projects use their own account workspace. An owner grants access by account ID. Shared point edits stay in the signed-in account’s local queue until the user sends them. A user can explicitly queue point IDs and horizontal coordinates from a compatible local project into an empty shared project. Refresh pulls changes by server revision. Stale edits support keeping either version, entering revised coordinates, or creating a separate point. Signing out leaves queued edits on the device for the same account. Hosted end-to-end authentication and multi-device sync are release checks.

The GitHub Actions checks upload `dist/` as the production artifact after the checks pass. Review the artifact before deploying it to a hosting account. [GitHub upload-artifact](https://github.com/actions/upload-artifact)
