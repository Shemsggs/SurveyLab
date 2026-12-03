# Progress

## GitHub release validation · 2026-12-03

- The validation branch passed GitHub Actions on commit `7dd7899`. The workflow verified the pinned Node 24 actions, frozen install, lint, typecheck, Vitest, production build, the Chromium suite and a Firefox smoke suite. It ran both performance benchmarks and published `surveylab-production`. [GitHub Actions run](https://github.com/Shemsggs/SurveyLab/actions/runs/47110954071)
- The local production preview now applies deployment headers from the built `_headers` file. The browser regression verifies direct project routes, the content security policy, and cache headers. A controlled update and rollback retained the saved project offline. Locally, 77 Vitest tests, 22 Chrome tests, seven Firefox smoke tests, and the two targeted Edge release tests passed. The ExcelJS chunk-size warnings remain. [Header test](../tests/e2e/release-preview.spec.ts) · [Update and rollback test](../tests/e2e/offline-update.spec.ts)
- A disposable persistent WebKit profile passed CSV import, backup download, offline reload, and offline restore. The regular Playwright WebKit smoke suite still has failures in its temporary profile, including IndexedDB file writes and keyboard focus. Physical-device and manual accessibility checks remain open. The current release scope is local and GitHub validation.

## Point grouping and observation provenance · 2026-12-03

- Resolved audit finding 8 for group-only edits. Both **Set group** and the point editor retain the stored source, observation timestamp, and coordinates. The edit adds an Undo/Redo entry, and the original observation set stays intact. Integration tests verify that a stale revision rejects the entire batch. Browser tests verify reload after Redo and rejection of a stale point editor in a second tab. [Repository tests](../tests/integration/projects.test.ts) · [Browser regression](../tests/e2e/projects.spec.ts)
- Lint, typecheck, and production build passed. Vitest passed all 77 tests with the 100,000-point benchmark. Chrome passed all 21 Playwright tests. Edge passed 20 tests in the full run, and its offline-update test passed on an isolated retry after a cache activation timeout. Both full browser runs included the 10,000-point benchmark against the local production preview with the deployment CSP. The two ExcelJS chunk-size warnings remain.

## Geographic overlay validation · 2026-12-03

- Resolved the coordinate validation in audit finding 6. The Map tab checks KML, KMZ, and GPX coordinates before projection and keeps the previous preview when an upload is rejected. Exports use the validated geographic coordinates. GPX export writes the antimeridian as −180°. Browser coverage includes invalid coordinates in nested KML and GPX geometry, malformed XML, a valid KMZ polygon, and exact boundary coordinates through export. Overlay previews remain scoped to the Map tab. [File formats](FILE_FORMATS.md) · [Browser regression](../tests/e2e/advanced.spec.ts)
- Lint, typecheck, and production build passed. Vitest passed all 76 tests including the 100,000-point import benchmark. Playwright passed 20 tests each in Edge and Chrome against the local production preview with the deployment CSP and the 10,000-point browser benchmark. The two ExcelJS chunk-size warnings remain.

## Local progress recheck · 2026-12-03

- The current working tree adds an optional traverse misclosure warning. Edge and Chrome verified that a 90 m misclosure exceeds a 1 m tolerance, falls within a 100 m tolerance, and still shows relative precision after the tolerance is cleared. The tolerance is held in the results view. This covers the warning portion of audit finding 7. [Browser test](../tests/e2e/traverse-tolerance.spec.ts) · [Audit findings](AUDIT.md#ranked-findings)
- Lint, typecheck and production build passed. Vitest passed all 76 tests with two workers, including the 100,000-point import benchmark. The initial concurrent run timed out during embedded PostgreSQL setup. Playwright passed all 19 tests in Edge and all 19 in Chrome with the deployment CSP on a local production preview, including the 10,000-point browser benchmark. The two ExcelJS chunk-size warnings remain.
- The working tree pins GitHub Actions to commit SHAs. Those workflow edits await a hosted CI run. Hosted deployment and rollback, physical-device installation, manual accessibility testing, professional survey review, and optional two-account Supabase acceptance remain open. [CI workflow](../.github/workflows/checks.yml) · [Release gates](AUDIT.md#prioritized-remediation-and-deployment-gates)

## Stabilization findings 1–4 · 2026-12-01

- Plot and traverse drafts now retain the CRS and unit from the start of entry. Saves reject a changed project grid transactionally. Two-tab browser tests cover metre-to-foot changes, a same-unit switch to PRS92, and restarting the draft successfully. [Grid and save changes](AUDIT.md#remediation-of-findings-14--2026-12-01)
- Subdivision and terrain discard obsolete results when their inputs or referenced geometry change. Subdivision export checks the current stored boundary. Browser tests verified that moving a linked point removed the old results and that the recalculated proposal had two 590 m² lots. [Geometry tools](../src/features/terrain/AdvancedTools.tsx) · [Browser test](../tests/e2e/advanced.spec.ts)
- Version 3 project backups preserve original source files and raw observations beyond the old total-size limit. Tests round-tripped four near-16 MiB CSV files, split metadata, restored plot references and traverse inputs, and rejected corrupt or truncated backups. Version 1 and 2 ZIP restore remains supported. Browser restore passed offline. [Backup format](FILE_FORMATS.md) · [Integration tests](../tests/integration/files.test.ts) · [Browser restore](../tests/e2e/offline-files.spec.ts)
- The service worker checks each asset before replacing the active offline cache. The update regression rejects HTTP errors, an HTML fallback, a substituted module and an incorrect MIME type. A complete candidate activates after both tabs close and reopens the saved project offline. [Deployment](DEPLOYMENT.md) · [Update test](../tests/e2e/offline-update.spec.ts)

Lint, typecheck and production build passed. Vitest passed 76 tests including the 100,000-point import benchmark. Playwright passed 18 tests each in Edge and Chrome against the production-preview CSP, including the 10,000-point browser benchmark. The two ExcelJS warnings remain. Backup capacity depends on the device, and undo/redo history remains browser-local. Hosted deployment and rollback, physical-device and manual accessibility testing, professional review, and optional hosted Supabase acceptance remain open. Cloud sharing stays disabled by default.

## Local release checks · 2026-12-01

- The point editor now focuses Point ID when opened and restores focus when it closes. Playwright verifies focus on opening, after saving a new point and after canceling a row edit.
- The map zoom controls now expose descriptive button names, larger targets and a visible keyboard focus indicator. Form field borders exceed 3:1 contrast against the adjacent field and panel backgrounds in both themes.
- An Edge axe-core 4.14.1 pass at 320 CSS pixels found no violations among the tested WCAG A and AA rules across 13 guest screens in light and dark mode. No page-level horizontal overflow appeared in those states. Manual assistive-technology testing remains open.
- Lint, typecheck, the production build and all 71 Vitest tests passed with the 100,000-point import benchmark enabled. Playwright passed all 13 tests in both Edge and Chrome with the 10,000-point browser benchmark enabled, using a local production preview with the deployment content security policy. The production dependency audit reported zero advisories. Vite still warns about the two ExcelJS chunks.

Hosted deployment, two-account hosted Supabase verification, physical-device installation and professional survey review remain open.

## Deferred verification

- Verified WGS 84 UTM and native PRS92 project maps offline in Edge and Chrome. Added a two-tab regression test and fixed point entry so a grid change in another tab blocks the stale submission. Verified the CRS remains fixed after working points are removed while raw observations still exist.
- Verified local and projected backup round trips, including the projected CRS, original longitude and latitude, and exact GeoJSON file contents. Verified rejection of out-of-area and cross-datum imports, conflicting point IDs, and mismatched DXF units.
- Verified lot frontage, constrained terrain and matched-surface volumes against independent fixtures. Verified that unsupported constraints and mismatched surface controls are rejected.
- Verified owner/editor revision conflicts in embedded PostgreSQL and tested interrupted delivery, explicit local copy, and duplicate resolution in the local outbox. Fixed cloud downloads so short server pages cannot skip point edits or deletions.
- Staged a service worker update in Edge. It waited for both tabs to close, replaced the old shell cache, and reopened the saved project offline.
- Verified Chromium installability checks and offline point creation, reopening, and plotting using a Pixel 7 browser profile in Edge and Chrome. The home-screen installation and airplane-mode procedure is in [Testing](TESTING.md).

Local lint, typecheck, build, and 70 automated tests passed. Playwright passed 11 tests each in Edge and Chrome against a production preview with the deployment content security policy. The opt-in benchmarks were skipped for this pass. Vite still warns about the two ExcelJS chunks. [GitHub Actions](https://github.com/Shemsggs/SurveyLab/actions/runs/46440786243) passed and published a production artifact for `c92b3f6`. Hosted Supabase with two live accounts and physical-device installation remain open.

## Phases 3–9

| Phase | Verified work | Open work |
|---|---|---|
| 3 · Projects and plots | Local project creation, duplication and archive/restore, point editing and bulk grouping/removal, virtualized point table, Konva pan and zoom, draft geometry, snap, layers and durable undo/redo. Migration testing preserved Phase 1 appearance settings. | Broader device and accessibility acceptance remains part of Phase 9. |
| 4 · Traverse and lots | Open, closed and connecting traverses, angular and coordinate misclosure, Bowditch and Transit adjustment, immutable observation text and separate adjusted results. Draft lot descriptions from validated polygons. | Professional and jurisdiction-specific review remains a release gate. |
| 5 · GIS and CRS | Local overlay preview, opt-in basemap, projected project storage, WGS 84/UTM and same-datum PRS92 conversions. Eight independent PROJ 9.8.1 locations passed. | Custom CRS definitions and validated cross-datum and vertical operations. |
| 6 · Interoperability | Point import preview and atomic commit, source file retention, project data and draft drawing exports, geographic overlay interchange, and checksummed project backup/restore. | Additional instrument samples and format-compatibility checks. Supported subsets and limits are documented in [File formats](FILE_FORMATS.md). |
| 7 · Offline and cloud | Versioned offline shell reopened an imported project in both browsers. PostgreSQL role policies, revision checks, explicit local point copying and account-scoped conflict resolution passed local tests. | Hosted Supabase end-to-end and multi-device checks, sync for other entities, and migration of guest data beyond point copying. Cloud is disabled by default. |
| 8 · Advanced geometry | Draft convex subdivision with frontage checks, contour and profile preview, terrain boundaries and existing-edge breaklines, and cut/fill against a plane or matched surface controls. Independent geometry fixtures and mobile browser exercise passed. | General subdivision, insertion of new breakline edges and volume comparison across different meshes. |
| 9 · QA and release | Production build, successful GitHub Actions run, static deployment configuration, synthetic sample, local dependency audit and performance checks. | Hosted deployment, physical device installation, release accessibility review and professional verification. |

Checks passed with a frozen offline install, lint, typecheck, 63 unit/integration/UI tests, a production build, and 8 end-to-end tests in each of Edge and Chrome. The browser tests used a managed local preview with the deployment content security policy. The production dependency audit reported zero advisories. Vite reports a chunk-size warning for the two lazy ExcelJS bundles.

The opt-in benchmark imported and read back 100,000 synthetic points in a Node test using simulated IndexedDB. An independent Edge run verified a real 10,000-point CSV import, a virtualized table with fewer than 50 mounted rows, and scrolling to the final record. See [testing](TESTING.md) for timings and [deployment](DEPLOYMENT.md) for the preview and optional cloud setup.

## Phase 2 planar engine complete

- Implemented local-grid inverse and forward calculations, midpoint, linear and area units, decimal and DMS angles, bearings, line and segment intersections, signed offsets, and polygon area and perimeter with hole validation. The engine is independent of the interface and persistence.
- Added independent synthetic fixtures and two seeded property tests with 300 cases each. Added `robust-predicates` for geometry orientation and `fast-check` for the property tests.
- Verified with `pnpm lint`, `pnpm typecheck`, `pnpm test` (35 passed), `pnpm build`, and `pnpm install --frozen-lockfile --offline`. All 3 existing Microsoft Edge smoke tests passed against the production preview managed directly.
- The engine is available through TypeScript modules. The browser workspace still displays the synthetic example. Supported projected and geographic operations depend on Phase 5. Large-ring performance remains unbenchmarked.

## Phase 1 foundation complete

- Initialized pnpm, React, Vite, strict TypeScript, Tailwind, linting and test tooling. Direct dependencies are pinned and the lockfile is checked by a frozen install.
- Built a responsive guest overview and settings route. The overview shows the synthetic boundary and point records from the file specification. Inter and JetBrains Mono are served locally.
- Added a versioned Dexie database that saves light, dark and system appearance preferences in the browser. The shell remains usable if browser storage is unavailable.
- Verified with `pnpm lint`, `pnpm typecheck`, `pnpm test` (5 passed), `pnpm build`, and `pnpm install --frozen-lockfile --offline`. Playwright passed 3 tests in Microsoft Edge against the production preview, covering desktop and mobile widths, keyboard navigation, theme reload and unavailable storage. The Windows sandbox left Playwright's preview process running during teardown, so the completed browser run used a preview server managed directly.
- Installed offline reload and optional cloud sync are scheduled for Phase 7.

Open validation items: actual instrument sample exports, official CRS definitions and suitable operations, jurisdiction-specific tolerances, independent mathematical fixtures, hosting limits and licenses, browser performance. Proposed defaults Cloudflare Pages, Supabase, MIT license. Update this log after each authorized phase with files changed, commands/results, outstanding risks and next steps.
