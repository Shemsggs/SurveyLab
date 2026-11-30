import { expect, it } from 'vitest'
import { subdivideConvexLot } from '../../src/engine/subdivision'
import { buildTerrain, constrainTerrain, cutAndFill, cutAndFillBetweenSurfaces, sampleProfile, terrainContour } from '../../src/engine/terrain'
import { constrainedVolumeFixture, frontageFixture } from '../fixtures/advanced-constraints'
import { concaveBoundary, grid, p } from '../fixtures/phase2'

const rectangle = [p(0, 0), p(30, 0), p(30, 40), p(0, 40)]
const triangle = [
  { ...p(0, 0), elevation: 0 }, { ...p(10, 0), elevation: 10 }, { ...p(0, 10), elevation: 0 },
]

it('cuts equal and specified areas from a rectangle at independent perpendicular distances', () => {
  const pieces = subdivideConvexLot(grid, rectangle, 'easting', 3)
  expect(pieces).toHaveLength(3)
  for (const [index, piece] of pieces.entries()) {
    expect(piece.area).toBeCloseTo(400, 6)
    expect(Math.max(...piece.vertices.map((point) => point.easting))).toBeCloseTo((index + 1) * 10, 7)
  }
  const custom = subdivideConvexLot(grid, rectangle, 'easting', [300, 900])
  expect(custom[0]?.area).toBeCloseTo(300, 6)
  expect(Math.max(...custom[0]!.vertices.map((point) => point.easting))).toBeCloseTo(7.5, 7)
  expect(() => subdivideConvexLot(grid, concaveBoundary, 'easting', 3)).toThrow(/convex/)
  expect(() => subdivideConvexLot(grid, rectangle, 'easting', [600, 500])).toThrow(/total/)
})

it('interpolates profiles and contours of the known plane z = x', () => {
  const tin = buildTerrain(grid, triangle)
  expect(tin.triangles).toHaveLength(1)
  const profile = sampleProfile(tin, p(0, 0), p(10, 0), 3)
  expect(profile.map((point) => point.elevation)).toEqual([0, 5, 10])
  expect(profile.map((point) => point.distance)).toEqual([0, 5, 10])
  expect(sampleProfile(tin, p(15, 0), p(20, 0), 2).map((point) => point.elevation)).toEqual([null, null])
  const segments = terrainContour(tin, 5)
  expect(segments).toHaveLength(1)
  expect(segments[0]).toEqual(expect.arrayContaining([p(5, 0), p(5, 5)]))
})

it('splits cut and fill at zero crossings and rejects conflicting or collinear TIN controls', () => {
  const tin = buildTerrain(grid, triangle)
  const volumes = cutAndFill(tin, 5)
  expect(volumes.cut).toBeCloseTo(125 / 6, 10)
  expect(volumes.fill).toBeCloseTo(625 / 6, 10)
  expect(() => buildTerrain(grid, [...triangle, { ...p(0, 0), elevation: 4 }])).toThrow(/duplicate/i)
  expect(() => buildTerrain(grid, triangle.map((point, index) => ({ ...point, northing: 0, easting: index * 5 })))).toThrow(/collinear/i)
})

it('measures frontage along the selected edge and rejects a minimum the lots cannot meet', () => {
  const { boundary, edge, count, expectedLengths } = frontageFixture
  const pieces = subdivideConvexLot(grid, boundary, 'easting', count, { edgeIndex: edge, minimum: 10 })
  for (const [index, piece] of pieces.entries()) expect(piece.frontageLength).toBeCloseTo(expectedLengths[index]!, 7)
  expect(() => subdivideConvexLot(grid, boundary, 'easting', count, { edgeIndex: edge, minimum: 11 })).toThrow(/frontage/)
  expect(() => subdivideConvexLot(grid, boundary, 'easting', count, { edgeIndex: 1, minimum: 1 })).toThrow(/crosses/)
})

it('clips a terrain to its boundary, keeps a supported breakline, and compares matched surfaces', () => {
  const { surface, planeElevation, cut, fill } = constrainedVolumeFixture
  const mesh = buildTerrain(grid, [...surface, { ...p(12, 12), elevation: 12 }])
  const retained = constrainTerrain(mesh, surface, [surface.slice(0, 2)])
  expect(retained.triangles).toHaveLength(1)
  expect(sampleProfile(retained, p(2, 2), p(8, 8), 2).map((point) => point.elevation)).toEqual([2, null])
  expect(() => constrainTerrain(mesh, surface, [[p(0, 0), p(12, 12)]])).toThrow(/mesh edge/)
  const reference = retained.points.map((point) => ({ ...point, elevation: planeElevation }))
  const volumes = cutAndFillBetweenSurfaces(retained, reference)
  expect(volumes.cut).toBeCloseTo(cut, 10)
  expect(volumes.fill).toBeCloseTo(fill, 10)
  expect(() => cutAndFillBetweenSurfaces(retained, reference.slice(1))).toThrow(/control|vertices/i)
})
