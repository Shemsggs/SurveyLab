import { orient2d } from 'robust-predicates'
import { makePoint, samePoint, validatePlanarGrid, validatePoint, type PlanarGrid, type PlanarPoint } from './coordinates'
import { orientation, segmentContact } from './topology'
import { requireFinite } from './units'

// Below this dimensionless sine, the computed intersection is too sensitive to input rounding.
const minimumIntersectionSine = 1e-12

interface Baseline {
  readonly east: number
  readonly north: number
  readonly length: number
}

type PointIntersection = { kind: 'point'; point: PlanarPoint }

export type LineIntersection = PointIntersection | { kind: 'parallel' } | { kind: 'coincident' }
export type SegmentIntersection = PointIntersection | { kind: 'none' } |
  { kind: 'overlap'; start: PlanarPoint; end: PlanarPoint }

function baseline(start: PlanarPoint, end: PlanarPoint): Baseline {
  validatePoint(start)
  validatePoint(end)
  const east = end.easting - start.easting
  const north = end.northing - start.northing
  const length = Math.hypot(east, north)
  if (length === 0) throw new RangeError('A baseline requires distinct endpoints.')
  return { east, north, length }
}

function lineDeterminant(first: Baseline, second: Baseline): number {
  return -orient2d(0, 0, first.east, first.north, second.east, second.north)
}

function solveIntersection(
  a: PlanarPoint, b: PlanarPoint, c: PlanarPoint, d: PlanarPoint,
  first: Baseline, second: Baseline, determinant: number,
): PointIntersection {
  const sine = determinant / first.length / second.length
  if (Math.abs(sine) < minimumIntersectionSine) {
    throw new RangeError('Near-parallel lines do not give a reliable intersection.')
  }

  // Evaluating from the closest endpoint reduces cancellation on a long baseline.
  const onFirst = (point: PlanarPoint) => orientation(c, d, point) / second.length / sine
  const onSecond = (point: PlanarPoint) => orientation(a, b, point) / first.length / -sine
  const anchors = [
    { point: a, distance: onFirst(a), direction: first },
    { point: b, distance: onFirst(b), direction: first },
    { point: c, distance: onSecond(c), direction: second },
    { point: d, distance: onSecond(d), direction: second },
  ]
  const { point, distance, direction } = anchors.reduce((closest, anchor) =>
    Math.abs(anchor.distance) < Math.abs(closest.distance) ? anchor : closest)

  return {
    kind: 'point',
    point: makePoint(
      point.easting + (direction.east / direction.length) * distance,
      point.northing + (direction.north / direction.length) * distance,
    ),
  }
}

export function intersectLines(
  grid: PlanarGrid, a: PlanarPoint, b: PlanarPoint, c: PlanarPoint, d: PlanarPoint,
): LineIntersection {
  validatePlanarGrid(grid)
  const first = baseline(a, b)
  const second = baseline(c, d)
  const collinearC = orientation(a, b, c) === 0
  const collinearD = orientation(a, b, d) === 0
  if (collinearC && collinearD) return { kind: 'coincident' }
  if (collinearC) return { kind: 'point', point: { ...c } }
  if (collinearD) return { kind: 'point', point: { ...d } }
  if (orientation(c, d, a) === 0) return { kind: 'point', point: { ...a } }
  if (orientation(c, d, b) === 0) return { kind: 'point', point: { ...b } }

  const determinant = lineDeterminant(first, second)
  if (determinant === 0) return { kind: 'parallel' }
  return solveIntersection(a, b, c, d, first, second, determinant)
}

export function intersectSegments(
  grid: PlanarGrid, a: PlanarPoint, b: PlanarPoint, c: PlanarPoint, d: PlanarPoint,
): SegmentIntersection {
  validatePlanarGrid(grid)
  const first = baseline(a, b)
  const second = baseline(c, d)
  const contact = segmentContact(a, b, c, d)
  if (contact === null) return { kind: 'none' }
  if (contact.kind === 'point') return { kind: 'point', point: { ...contact.point } }
  if (contact.kind === 'overlap') return { kind: 'overlap', start: { ...contact.start }, end: { ...contact.end } }
  return solveIntersection(a, b, c, d, first, second, lineDeterminant(first, second))
}

export function offsetPoint(
  grid: PlanarGrid, start: PlanarPoint, end: PlanarPoint, chainage: number, offset: number,
): PlanarPoint {
  validatePlanarGrid(grid)
  const { east, north, length } = baseline(start, end)
  requireFinite(chainage, 'Chainage')
  requireFinite(offset, 'Offset')
  const point = makePoint(
    start.easting + ((east / length) * chainage + (north / length) * offset),
    start.northing + ((north / length) * chainage - (east / length) * offset),
  )
  if ((chainage !== 0 || offset !== 0) && samePoint(start, point)) {
    throw new RangeError('Offset position is too close to resolve at the baseline origin.')
  }
  return point
}

export function projectOffset(
  grid: PlanarGrid, start: PlanarPoint, end: PlanarPoint, point: PlanarPoint,
): { chainage: number; offset: number } {
  validatePlanarGrid(grid)
  const { east, north, length } = baseline(start, end)
  validatePoint(point)
  const deltaEast = point.easting - start.easting
  const deltaNorth = point.northing - start.northing
  return {
    chainage: (east / length) * deltaEast + (north / length) * deltaNorth || 0,
    offset: orientation(start, end, point) / -length || 0,
  }
}
