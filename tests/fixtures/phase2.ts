import type { LocalGrid } from '../../src/engine/coordinates'

export const grid = { kind: 'local', id: 'synthetic-metric-grid', unit: 'm' } as const satisfies LocalGrid
export const p = (easting: number, northing: number) => ({ easting, northing })

// Pythagorean triples and the rectangle from docs/FILE_FORMATS.md.
export const rectangle = [p(500000, 1500000), p(500000, 1500040), p(500030, 1500040), p(500030, 1500000)]

export const concaveBoundary = [p(0, 0), p(8, 0), p(8, 3), p(3, 3), p(3, 8), p(0, 8)]
export const squareHole = [p(1, 1), p(2, 1), p(2, 2), p(1, 2)]
// The L is two 8-by-3 rectangles minus their shared 3-by-3 corner.
// Its six edge lengths sum to 32. The hole removes 1 and adds 4 of boundary.
export const concaveWithHole = { area: 38, perimeter: 36 }
