import { orient2d } from 'robust-predicates'
import { samePoint, type PlanarPoint } from './coordinates'

export function orientation(a: PlanarPoint, b: PlanarPoint, c: PlanarPoint): number {
  // Survey northing increases upward. The predicate uses a downward Y axis.
  return -orient2d(a.easting, a.northing, b.easting, b.northing, c.easting, c.northing)
}

function within(value: number, a: number, b: number): boolean {
  return value >= Math.min(a, b) && value <= Math.max(a, b)
}

export function withinBounds(a: PlanarPoint, b: PlanarPoint, point: PlanarPoint): boolean {
  return within(point.easting, a.easting, b.easting) && within(point.northing, a.northing, b.northing)
}

function intervalsOverlap(a: number, b: number, c: number, d: number): boolean {
  return Math.max(Math.min(a, b), Math.min(c, d)) <= Math.min(Math.max(a, b), Math.max(c, d))
}

type SegmentContact =
  | { kind: 'crossing' }
  | { kind: 'point'; point: PlanarPoint }
  | { kind: 'overlap'; start: PlanarPoint; end: PlanarPoint }

function collinearContact(a: PlanarPoint, b: PlanarPoint, c: PlanarPoint, d: PlanarPoint): SegmentContact {
  const axis = Math.abs(b.easting - a.easting) >= Math.abs(b.northing - a.northing) ? 'easting' : 'northing'
  const order = b[axis] > a[axis] ? 1 : -1
  const candidates = [a, b, c, d]
    .filter((point) => withinBounds(a, b, point) && withinBounds(c, d, point))
    .sort((first, second) => order * (first[axis] - second[axis]))
  // The bounding boxes already overlap and these segments are collinear.
  const start = candidates[0]!
  const end = candidates[candidates.length - 1]!
  return samePoint(start, end) ? { kind: 'point', point: start } : { kind: 'overlap', start, end }
}

export function segmentContact(a: PlanarPoint, b: PlanarPoint, c: PlanarPoint, d: PlanarPoint): SegmentContact | null {
  if (!intervalsOverlap(a.easting, b.easting, c.easting, d.easting) ||
      !intervalsOverlap(a.northing, b.northing, c.northing, d.northing)) return null

  const abc = Math.sign(orientation(a, b, c))
  const abd = Math.sign(orientation(a, b, d))
  const cda = Math.sign(orientation(c, d, a))
  const cdb = Math.sign(orientation(c, d, b))

  if (abc * abd < 0 && cda * cdb < 0) return { kind: 'crossing' }
  if (abc === 0 && abd === 0 && cda === 0 && cdb === 0) return collinearContact(a, b, c, d)
  if (abc === 0 && withinBounds(a, b, c)) return { kind: 'point', point: c }
  if (abd === 0 && withinBounds(a, b, d)) return { kind: 'point', point: d }
  if (cda === 0 && withinBounds(c, d, a)) return { kind: 'point', point: a }
  if (cdb === 0 && withinBounds(c, d, b)) return { kind: 'point', point: b }
  return null
}
