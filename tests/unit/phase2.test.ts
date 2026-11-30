import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import {
  azimuthToBearing, bearingToAzimuth, decimalDegreesToDms, degreesToRadians, dmsToDecimalDegrees,
  normalizeDegrees, radiansToDegrees,
} from '../../src/engine/angles'
import { forward, inverse, midpoint, type LocalGrid } from '../../src/engine/coordinates'
import { intersectLines, intersectSegments, offsetPoint, projectOffset } from '../../src/engine/lines'
import { measurePolygon } from '../../src/engine/polygons'
import { convertArea, convertLength, type LinearUnit } from '../../src/engine/units'
import { concaveBoundary, concaveWithHole, grid, p, rectangle, squareHole } from '../fixtures/phase2'

const origin = p(0, 0)
const east = p(10, 0)

describe('unit and angle conversions', () => {
  it('matches exact NIST international and legacy U.S. survey definitions', () => {
    expect(convertLength(1000, 'mm', 'm')).toBe(1)
    expect(convertLength(1000, 'm', 'km')).toBe(1)
    expect(convertLength(125, 'cm', 'm')).toBe(1.25)
    expect(convertLength(1, 'ft', 'm')).toBe(0.3048)
    expect(convertLength(3937, 'us-survey-ft', 'm')).toBeCloseTo(1200, 10)
    expect(convertArea(10000, 'm2', 'ha')).toBe(1)
    expect(convertArea(43560, 'ft2', 'acre')).toBeCloseTo(1, 12)
    expect(convertArea(1, 'acre', 'm2')).toBeCloseTo(4046.8564224, 8)
    expect(convertArea(1, 'us-survey-ft2', 'm2')).toBeGreaterThan(convertArea(1, 'ft2', 'm2'))
  })

  it('rejects unsupported units, non-finite inputs and unrepresentable results', () => {
    expect(() => convertLength(1, 'deg' as LinearUnit, 'm')).toThrow()
    expect(() => convertLength(1, 'toString' as LinearUnit, 'm')).toThrow()
    expect(() => convertLength(Infinity, 'm', 'ft')).toThrow()
    expect(() => convertLength(Number.MAX_VALUE, 'km', 'mm')).toThrow()
    expect(() => convertLength(Number.MIN_VALUE, 'mm', 'km')).toThrow()
  })

  it('converts radians and keeps wrapped angles in [0, 360)', () => {
    expect(degreesToRadians(180)).toBe(Math.PI)
    expect(radiansToDegrees(Math.PI / 2)).toBe(90)
    expect(normalizeDegrees(-450)).toBe(270)
    expect(normalizeDegrees(720)).toBe(0)
    expect(normalizeDegrees(-0)).toBe(0)
    expect(normalizeDegrees(1e-16)).toBe(1e-16)
    expect(normalizeDegrees(-1e-16)).toBeLessThan(360)
    expect(() => normalizeDegrees(NaN)).toThrow()
  })

  it('converts signed DMS, including angles between zero and minus one degree', () => {
    expect(dmsToDecimalDegrees({ sign: -1, degrees: 0, minutes: 30, seconds: 0 })).toBe(-0.5)
    expect(decimalDegreesToDms(12.375)).toEqual({ sign: 1, degrees: 12, minutes: 22, seconds: 30 })
    expect(dmsToDecimalDegrees({ sign: 1, degrees: 15, minutes: 0, seconds: 45 })).toBeCloseTo(15.0125, 12)
    expect(() => dmsToDecimalDegrees({ sign: 1, degrees: 12, minutes: 60, seconds: 0 })).toThrow()
    expect(() => dmsToDecimalDegrees({ sign: -1, degrees: 12, minutes: 1, seconds: 60 })).toThrow()
  })

  it.each([[0, 'N'], [90, 'E'], [180, 'S'], [270, 'W']] as const)('handles the %s° cardinal bearing', (azimuth, direction) => {
    const bearing = { kind: 'cardinal', direction } as const
    expect(azimuthToBearing(azimuth)).toEqual(bearing)
    expect(bearingToAzimuth(bearing)).toBe(azimuth)
  })

  it.each([
    [33, 'N', 33, 'E'], [140, 'S', 40, 'E'], [208, 'S', 28, 'W'], [312, 'N', 48, 'W'],
  ] as const)('converts %s° to a quadrant bearing', (azimuth, northSouth, angleDegrees, eastWest) => {
    const bearing = { kind: 'quadrant', northSouth, angleDegrees, eastWest } as const
    expect(azimuthToBearing(azimuth)).toEqual(bearing)
    expect(bearingToAzimuth(bearing)).toBe(azimuth)
  })
})

describe('local planar coordinates', () => {
  it('solves an independent 30-40-50 inverse and a 5-12-13 forward case', () => {
    const result = inverse(grid, p(3, 4), p(33, 44))
    expect(result).toMatchObject({ deltaEasting: 30, deltaNorthing: 40, distance: 50 })
    expect(result.azimuthDegrees).toBeCloseTo(36.86989764584402, 12)
    const endpoint = forward(grid, p(3, 4), 67.38013505195957, 13)
    expect(endpoint.easting).toBeCloseTo(15, 12)
    expect(endpoint.northing).toBeCloseTo(9, 12)
    expect(midpoint(grid, p(3, 4), p(33, 44))).toEqual(p(18, 24))
  })

  it.each([
    [p(0, 10), 0], [p(10, 0), 90], [p(0, -10), 180], [p(-10, 0), 270],
  ])('keeps cardinal forward and inverse results exact for %j', (point, azimuth) => {
    expect(inverse(grid, origin, point).azimuthDegrees).toBe(azimuth)
    expect(forward(grid, origin, azimuth, 10)).toEqual(point)
  })

  it('handles coincidence and rejects unknown grids and non-finite or invalid measurements', () => {
    expect(inverse(grid, origin, origin)).toEqual({ distance: 0, deltaEasting: 0, deltaNorthing: 0, azimuthDegrees: null })
    expect(forward(grid, p(1, 2), 45, 0)).toEqual(p(1, 2))
    expect(() => forward(grid, origin, 45, -1)).toThrow()
    expect(() => inverse(grid, origin, p(Infinity, 4))).toThrow()
    expect(() => inverse({ ...grid, id: ' ' }, origin, east)).toThrow()
    const geographicGrid = { kind: 'geographic', id: 'EPSG:4326', unit: 'deg' } as unknown as LocalGrid
    expect(() => inverse(geographicGrid, origin, east)).toThrow(/local grid/i)
    expect(() => forward(grid, p(1e12, 1e12), 90, 1e-6)).toThrow(/too small/i)
  })

  it('keeps measurements in the declared grid units and preserves input points', () => {
    const surveyFootGrid = { ...grid, unit: 'us-survey-ft' } as const
    const start = Object.freeze(p(1, 2))
    const end = Object.freeze(p(31, 42))
    expect(inverse(surveyFootGrid, start, end).distance).toBe(50)
    expect(forward(surveyFootGrid, start, 90, 30)).toEqual(p(31, 2))
    expect(start).toEqual(p(1, 2))
    expect(end).toEqual(p(31, 42))
  })

  it('preserves distance symmetry and reconstructs endpoints across generated local grids', () => {
    const point = fc.tuple(fc.integer({ min: -1e7, max: 1e7 }), fc.integer({ min: -1e7, max: 1e7 }))
    fc.assert(fc.property(point, point, ([ax, ay], [bx, by]) => {
      const a = p(ax, ay)
      const b = p(bx, by)
      const result = inverse(grid, a, b)
      expect(inverse(grid, b, a).distance).toBe(result.distance)
      if (result.azimuthDegrees === null) return
      const back = forward(grid, a, result.azimuthDegrees, result.distance)
      expect(Math.abs(back.easting - bx)).toBeLessThan(5e-8)
      expect(Math.abs(back.northing - by)).toBeLessThan(5e-8)
    }), { seed: 20261130, numRuns: 300 })
  })
})

describe('intersections and offsets', () => {
  it('matches an intersection solved from y = x/2 + 1.5 and y = 12 - 2x', () => {
    const result = intersectSegments(grid, p(1, 2), p(7, 5), p(2, 8), p(6, 0))
    expect(result.kind).toBe('point')
    if (result.kind !== 'point') throw new Error('Expected a unique intersection')
    expect(result.point.easting).toBeCloseTo(4.2, 12)
    expect(result.point.northing).toBeCloseTo(3.6, 12)
  })

  it('distinguishes infinite-line results from finite-segment results', () => {
    expect(intersectLines(grid, origin, east, p(0, 1), p(10, 1))).toEqual({ kind: 'parallel' })
    expect(intersectLines(grid, origin, east, p(12, 0), p(20, 0))).toEqual({ kind: 'coincident' })
    expect(intersectLines(grid, origin, east, p(12, -2), p(12, 2))).toEqual({ kind: 'point', point: p(12, 0) })
    expect(intersectSegments(grid, origin, east, p(12, -2), p(12, 2))).toEqual({ kind: 'none' })
    expect(intersectSegments(grid, origin, east, p(12, 0), p(20, 0))).toEqual({ kind: 'none' })
    expect(intersectSegments(grid, origin, east, east, p(16, 0))).toEqual({ kind: 'point', point: east })
    expect(intersectSegments(grid, origin, east, p(4, 0), p(4, 3))).toEqual({ kind: 'point', point: p(4, 0) })
    expect(intersectSegments(grid, east, origin, p(4, 0), p(16, 0))).toEqual({ kind: 'overlap', start: east, end: p(4, 0) })
  })

  it('rejects degenerate and near-parallel intersections with unusable coordinates', () => {
    expect(() => intersectLines(grid, origin, origin, p(0, 1), p(10, 2))).toThrow(/distinct/i)
    expect(() => intersectLines(grid, origin, east, p(0, 1), p(10, 1 + 1e-13))).toThrow(/near-parallel/i)
    expect(intersectSegments(grid, origin, east, p(0, 1), p(10, 1 + 1e-13))).toEqual({ kind: 'none' })
  })

  it('keeps a small intersection coordinate when one endpoint is far away', () => {
    const x = 1e-12
    expect(intersectSegments(grid, p(1e12, 0), origin, p(x, -10), p(x, 10))).toEqual({ kind: 'point', point: p(x, 0) })
  })

  it('uses positive offsets to the right of the directed baseline', () => {
    expect(offsetPoint(grid, origin, east, 4, 3)).toEqual(p(4, -3))
    expect(projectOffset(grid, origin, east, p(-2, 5))).toEqual({ chainage: -2, offset: -5 })
    expect(offsetPoint(grid, origin, p(3, 4), 10, 5)).toEqual(p(10, 5))
    expect(projectOffset(grid, origin, p(3, 4), p(10, 5))).toEqual({ chainage: 10, offset: 5 })
    expect(() => offsetPoint(grid, origin, origin, 4, 3)).toThrow(/distinct/i)
  })
})

describe('polygon measurements', () => {
  it('measures open and closed rings independent of winding, with hole boundaries included', () => {
    expect(measurePolygon(grid, rectangle)).toEqual({ area: 1200, perimeter: 140 })
    expect(measurePolygon(grid, [...rectangle, p(500000, 1500000)])).toEqual({ area: 1200, perimeter: 140 })
    expect(measurePolygon(grid, [...concaveBoundary].reverse(), [[...squareHole].reverse()])).toEqual(concaveWithHole)
    expect(measurePolygon(grid, [p(0, 0), p(10, 0), p(10, 10), p(0, 10)], [
      squareHole, squareHole.map(({ easting, northing }) => p(easting + 3, northing + 4)),
    ])).toEqual({ area: 98, perimeter: 48 })
  })

  it('preserves the area and perimeter of translated rectangles with integer coordinates', () => {
    fc.assert(fc.property(fc.integer({ min: -1e12, max: 1e12 }), fc.integer({ min: -1e12, max: 1e12 }),
      fc.integer({ min: 1, max: 1000 }), fc.integer({ min: 1, max: 1000 }), (x, y, w, h) => {
        const ring = [p(x, y), p(x + w, y), p(x + w, y + h), p(x, y + h)]
        expect(measurePolygon(grid, ring)).toEqual({ area: w * h, perimeter: 2 * (w + h) })
      }), { seed: 20261130, numRuns: 300 })
  })

  it('retains the exact half-unit area of a skinny integer triangle', () => {
    const n = 100_000_000
    // Its determinant is n² − (n − 1)(n + 1) = 1.
    expect(measurePolygon(grid, [origin, p(n, n - 1), p(n + 1, n)]).area).toBe(0.5)
  })

  it('rejects self-crossings, repeated vertices, backtracking edges and flat rings', () => {
    expect(() => measurePolygon(grid, [origin, p(3, 3), p(0, 3), p(4, 0)])).toThrow()
    expect(() => measurePolygon(grid, [origin, east, east, p(0, 3)])).toThrow()
    expect(() => measurePolygon(grid, [origin, east, p(4, 0), p(0, 3)])).toThrow()
    expect(() => measurePolygon(grid, [origin, east, p(7, 0)])).toThrow()
    expect(() => measurePolygon(grid, [origin, east, p(0, 3), east, p(-1, 2)])).toThrow()
    expect(() => measurePolygon(grid, [origin, east, p(0, 3), origin, origin])).toThrow()
  })

  it('rejects holes outside, touching, crossing, overlapping or nested inside another hole', () => {
    const square = (x: number, y: number, size: number) => [p(x, y), p(x + size, y), p(x + size, y + size), p(x, y + size)]
    const outer = square(0, 0, 10)
    expect(() => measurePolygon(grid, outer, [square(11, 11, 1)])).toThrow()
    expect(() => measurePolygon(grid, outer, [square(0, 2, 2)])).toThrow()
    expect(() => measurePolygon(grid, outer, [square(8, 8, 3)])).toThrow()
    expect(() => measurePolygon(grid, outer, [square(1, 1, 3), square(3, 3, 3)])).toThrow()
    expect(() => measurePolygon(grid, outer, [square(1, 1, 5), square(2, 2, 1)])).toThrow()
    expect(() => measurePolygon(grid, outer, [square(1, 1, 2), square(3, 3, 2)])).toThrow()
  })
})
