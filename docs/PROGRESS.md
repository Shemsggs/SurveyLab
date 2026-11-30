# Progress
## Phases 3–9

| Phase | Verified work | Open work |
|---|---|---|
| 3 · Projects and plots | Local project creation, duplication and archive/restore, point editing and bulk grouping/removal, virtualized point table, Konva pan and zoom, draft geometry, snap, layers and durable undo/redo. Migration testing preserved Phase 1 appearance settings. | Broader device and accessibility acceptance remains part of Phase 9. |
| 4 · Traverse and lots | Open, closed and connecting traverses, angular and coordinate misclosure, Bowditch and Transit adjustment, immutable observation text and separate adjusted results. Draft lot descriptions from validated polygons. | Professional and jurisdiction-specific review remains a release gate. |
| 5 · GIS and CRS | Local overlay preview, opt-in basemap, WGS 84/UTM and same-datum PRS92 conversions. Eight independent PROJ 9.8.1 locations passed. | Georeferenced project storage, custom CRS definitions, validated cross-datum and vertical operations. |
| 6 · Interoperability | Point import preview and atomic commit, source file retention, project data and draft drawing exports, geographic overlay interchange, and checksummed project backup/restore. | Additional instrument samples and format-compatibility checks. Supported subsets and limits are documented in [File formats](FILE_FORMATS.md). |
| 7 · Offline and cloud | Versioned offline shell reopened an imported project in both browsers. Optional shared point accounts, PostgreSQL role policies, revision checks and account-scoped outbox with explicit conflict resolution passed local tests. | Hosted Supabase end-to-end and multi-device checks, sync for other entities, and guest-to-account migration. Cloud is disabled by default. |
| 8 · Advanced geometry | Draft convex subdivision by equal or specified area, contour and profile preview, and cut/fill to a single reference plane. Independent geometry fixtures and mobile browser exercise passed. | Frontage constraints, general subdivision, breaklines and constrained terrain, and surface-to-surface volumes. |
| 9 · QA and release | Production build, GitHub Actions workflow, static deployment configuration, synthetic sample, local dependency audit and performance checks. | Hosted deployment and CI execution, physical device installation, release accessibility review and professional verification. |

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
