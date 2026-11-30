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

## Next test cycle

- Create WGS 84 UTM and PRS92 projects, enter in-area and out-of-area points, and check both map modes. Try changing the CRS after saving and after removing working points while raw observations remain.
- Round-trip version 1 and 2 backups. Check original GeoJSON source coordinates on restore, and verify rejection of cross-datum imports, conflicting point IDs and mismatched DXF drawing units.
- Check explicit local-to-shared copy, revision refresh, interrupted requests, and revised/duplicate conflict resolution with two authenticated clients.
- Exercise the [frontage and constrained volume fixtures](../tests/fixtures/advanced-constraints.ts), including unsupported edges and mismatched surface controls.
- Verify the staged offline update with open tabs and review the production artifact before hosted deployment.
