import { degreesToRadians, normalizeDegrees, radiansToDegrees } from './angles'
import { isLinearUnit, requireFinite, type LinearUnit } from './units'
import { projectedCode } from './crs-codes'

export interface LocalGrid {
  readonly kind: 'local'
  readonly id: string
  readonly unit: LinearUnit
}

export type PlanarGrid = LocalGrid | { readonly kind: 'projected'; readonly id: string; readonly code: string; readonly unit: 'm' }

export interface PlanarPoint {
  readonly easting: number
  readonly northing: number
}

export interface InverseResult {
  readonly deltaEasting: number
  readonly deltaNorthing: number
  readonly distance: number
  readonly azimuthDegrees: number | null
}

export function validatePlanarGrid(grid: PlanarGrid): void {
  if (typeof grid?.id !== 'string' || !grid.id.trim() ||
      (grid.kind === 'local' ? !isLinearUnit(grid.unit) : grid.kind !== 'projected' || grid.unit !== 'm' || !projectedCode(grid.code))) {
    throw new RangeError('Declare a named local grid or a supported projected CRS with its required units.')
  }
}

export function validatePoint(point: PlanarPoint): void {
  for (const value of [point?.easting, point?.northing]) {
    const magnitude = Math.abs(requireFinite(value, 'Planar coordinate'))
    // Keep exact-predicate products away from floating-point overflow and underflow.
    if (magnitude > 1e100 || (magnitude !== 0 && magnitude < 1e-100)) {
      throw new RangeError('Coordinate is outside the supported numeric range.')
    }
  }
}

export function makePoint(easting: number, northing: number): PlanarPoint {
  const point = { easting: easting === 0 ? 0 : easting, northing: northing === 0 ? 0 : northing }
  validatePoint(point)
  return point
}

export function samePoint(a: PlanarPoint, b: PlanarPoint): boolean {
  return a.easting === b.easting && a.northing === b.northing
}

export function inverse(grid: PlanarGrid, start: PlanarPoint, end: PlanarPoint): InverseResult {
  validatePlanarGrid(grid)
  validatePoint(start)
  validatePoint(end)
  const deltaEasting = end.easting - start.easting || 0
  const deltaNorthing = end.northing - start.northing || 0
  const distance = Math.hypot(deltaEasting, deltaNorthing)
  const azimuthDegrees = distance === 0
    ? null
    : normalizeDegrees(radiansToDegrees(Math.atan2(deltaEasting, deltaNorthing)))
  return { deltaEasting, deltaNorthing, distance, azimuthDegrees }
}

function direction(azimuth: number): [east: number, north: number] {
  switch (azimuth) {
    case 0: return [0, 1]
    case 90: return [1, 0]
    case 180: return [0, -1]
    case 270: return [-1, 0]
    default: {
      const radians = degreesToRadians(azimuth)
      return [Math.sin(radians), Math.cos(radians)]
    }
  }
}

export function forward(grid: PlanarGrid, start: PlanarPoint, azimuthDegrees: number, distance: number): PlanarPoint {
  validatePlanarGrid(grid)
  validatePoint(start)
  const [east, north] = direction(normalizeDegrees(azimuthDegrees))
  if (requireFinite(distance, 'Distance') < 0) throw new RangeError('Distance must be nonnegative.')

  const end = makePoint(start.easting + distance * east, start.northing + distance * north)
  if (distance !== 0 && samePoint(start, end)) throw new RangeError('Distance is too small to resolve at this point.')
  return end
}

export function midpoint(grid: PlanarGrid, a: PlanarPoint, b: PlanarPoint): PlanarPoint {
  validatePlanarGrid(grid)
  validatePoint(a)
  validatePoint(b)
  return makePoint((a.easting + b.easting) / 2, (a.northing + b.northing) / 2)
}
