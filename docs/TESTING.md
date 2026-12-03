# Testing and acceptance
Vitest + fast-check pure math; Testing Library UI; fake-indexeddb integration; Playwright E2E; Supabase local RLS tests; independent QGIS/PROJ fixtures; performance profiling. Numerical tolerances documented per method, not arbitrary legal standards.
Fixtures: dE=30,dN=40 -> D=50; cardinal azimuths 0/90/180/270; coincident point undefined azimuth; rectangle 30x40 -> area 1200, perimeter 140; 10000 m2=1 ha; four orthogonal 100 m legs -> theoretical closure zero; rise 5/run 100 -> grade 5%; RL100+BS1.5-FS2=99.5. Properties: distance symmetry, inverse/forward agreement, translated area invariant, corrected displacement equals known closure, subdivision area conservation; holes, crossings, degeneracy and large coordinates.
E2E: offline create/import/plot/report; reload offline; invalid import atomic rollback; preserve raw traverse; sync across devices; conflict resolution; unauthorized access denial; backup restore; service worker update and migration; desktop/mobile installation. Test CRS operation against independent known coordinates; round trip alone insufficient. Benchmark 10k points and 100k imports before advertising capacity. Record actual command outputs, failures and limitations. Release gate: no silent coordinate corruption, unauthorized access or data loss.

## Phase 2 numerical checks

The [fixtures](../tests/fixtures/phase2.ts) and [engine tests](../tests/unit/phase2.test.ts) use exact expected results for cardinal directions, integer-coordinate rectangles, and an integer triangle with area 0.5. The inverse azimuth, forward coordinates, and line-intersection reference checks use absolute error below `5e-13` in the applicable degrees or grid units. Generated inverse/forward checks allow absolute error below `5e-8` grid units per axis for integer endpoints within ±10 million grid units. Generated rectangles verify exact area and perimeter at translations up to ±1 trillion grid units. These thresholds apply to the fixtures and generated cases.

## Synthetic performance checks

| Environment and workload | Preview | Commit | Read or table and scroll |
|---|---:|---:|---:|
| Node, simulated IndexedDB, 10,000 CSV points | 109 ms | 1,043 ms | 226 ms |
| Node, simulated IndexedDB, 100,000 CSV points | 576 ms | 21,909 ms | 1,629 ms |
| Edge, real IndexedDB, 10,000 CSV points | 209 ms | 1,886 ms | 457 ms |

The measurements are one local run per workload with synthetic projected coordinates, short descriptions, and an empty project. Browser timings include automation. Run the [data benchmark](../tests/benchmarks/local-workspace.bench.test.ts) with `SURVEYLAB_BENCHMARK=1` or the [browser benchmark](../tests/e2e/scale.spec.ts) with `SURVEYLAB_BROWSER_BENCHMARK=1`.

The [cloud authorization test](../tests/integration/cloud-rls.test.ts) runs the migration in a PostgreSQL engine with a test authentication schema. It checks owner, editor, viewer, outsider and anonymous authorization, raw data preservation, revision conflicts and replay. The [outbox test](../tests/integration/cloud-queue.test.ts) checks interrupted delivery and account isolation. Hosted Supabase authentication and multi-device delivery still need integration checks.

## Deferred verification follow-up

- The release workflow runs the Chromium suite with the 10,000-point browser benchmark, the 100,000-point data benchmark, and a Firefox smoke suite for guest navigation, point editing, offline files, and deployment headers. Set `PLAYWRIGHT_BROWSER=firefox` or `PLAYWRIGHT_BROWSER=webkit` for local checks with the corresponding Playwright browser installed. The Pixel 7 installability check uses Chromium’s DevTools protocol.
- Exercise the account sign-in, explicit local point copy, revision refresh, and conflict resolution with two clients connected to a hosted Supabase project. Local PostgreSQL and outbox coverage is recorded in [Progress](PROGRESS.md).
- Review the GitHub Actions production archive before hosted deployment and run the phone acceptance test below on physical devices.

## Phone installation and offline test

Open a production preview over HTTPS on the phone. For a local Android test, run `pnpm build` and `pnpm preview`, forward phone port `4173` to `localhost:4173` on the computer over USB, and open `http://localhost:4173` in Android Chrome. Unplug USB during the offline check. [Chrome USB port forwarding](https://developer.chrome.com/docs/devtools/remote-debugging/local-server)

1. Install from Chrome using **Add to home screen → Install**, or from Safari using **Share → Add to Home Screen** with **Open as Web App** enabled when shown. Launch SurveyLab from the home-screen icon while online and wait for **Settings → Ready to reopen offline**. [Android Chrome](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid) · [iPhone Safari](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios)
2. Close the app. Turn on airplane mode, confirm Wi‑Fi and cellular data are off, and relaunch from the home-screen icon. The guest workspace should open.
3. While offline, create a local-grid project named `Phone offline test`. Save point `OFF-1` with easting `100` and northing `200`, then check that the plot shows one point.
4. Close and relaunch again while offline. Reopen the project and confirm that `OFF-1` still shows easting `100` and northing `200`. Record the phone model, OS, browser, and result.

The [automated mobile test](../tests/e2e/mobile-offline.spec.ts) checks Chromium installability and offline save and reopen in a Pixel 7 browser profile. The physical-device test also checks the operating system’s home-screen installation and launch.
