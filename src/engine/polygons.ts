import { samePoint, validatePlanarGrid, validatePoint, type PlanarGrid, type PlanarPoint } from './coordinates'
import { orientation, segmentContact, withinBounds } from './topology'

interface Edge {
  readonly start: PlanarPoint
  readonly end: PlanarPoint
}

interface Ring {
  readonly first: PlanarPoint
  readonly edges: readonly Edge[]
  readonly area: number
  readonly perimeter: number
}

export interface PolygonMeasurement {
  readonly area: number
  readonly perimeter: number
}

function sum(values: readonly number[]): number {
  let total = 0
  let correction = 0
  for (const value of values) {
    const next = total + value
    correction += Math.abs(total) >= Math.abs(value) ? (total - next) + value : (value - next) + total
    total = next
  }
  return total + correction
}

function validateRing(points: readonly PlanarPoint[]): Ring {
  for (const point of points) validatePoint(point)
  const first = points[0]
  const last = points[points.length - 1]
  if (!first || !last) throw new RangeError('A ring requires at least three vertices.')
  const vertices = samePoint(first, last) ? points.slice(0, -1) : points
  if (vertices.length < 3) throw new RangeError('A ring requires at least three vertices.')

  const edges = vertices.map((start, index): Edge => ({
    start,
    end: index === vertices.length - 1 ? first : vertices[index + 1]!,
  }))
  for (const { start, end } of edges) {
    if (samePoint(start, end)) throw new RangeError('A ring contains a repeated adjacent vertex.')
  }
  for (const [index, { start, end }] of edges.entries()) {
    const following = edges[(index + 1) % edges.length]!.end
    if (orientation(start, end, following) === 0 &&
        (withinBounds(start, end, following) || withinBounds(end, following, start))) {
      throw new RangeError('A ring has backtracking edges.')
    }
    const lastNonAdjacent = index === 0 ? edges.length - 2 : edges.length - 1
    for (let other = index + 2; other <= lastNonAdjacent; other += 1) {
      const edge = edges[other]!
      if (segmentContact(start, end, edge.start, edge.end)) {
        throw new RangeError('A ring crosses or touches itself.')
      }
    }
  }

  const area = Math.abs(sum(edges.map(({ start, end }) => orientation(first, start, end)))) / 2
  if (!(area > 0) || !Number.isFinite(area)) throw new RangeError('A ring must enclose a representable positive area.')
  const perimeter = sum(edges.map(({ start, end }) => Math.hypot(end.easting - start.easting, end.northing - start.northing)))
  return { first, edges, area, perimeter }
}

function boundariesMeet(a: Ring, b: Ring): boolean {
  return a.edges.some((first) =>
    b.edges.some((second) => segmentContact(first.start, first.end, second.start, second.end) !== null))
}

// Call only after boundary contact has been ruled out. The half-open crossing rule counts a vertex once.
function contains(ring: Ring, point: PlanarPoint): boolean {
  let inside = false
  for (const { start, end } of ring.edges) {
    const aboveStart = start.northing > point.northing
    const aboveEnd = end.northing > point.northing
    if (aboveStart !== aboveEnd && (orientation(start, end, point) > 0) === aboveEnd) inside = !inside
  }
  return inside
}

export function measurePolygon(
  grid: PlanarGrid, exterior: readonly PlanarPoint[], holes: readonly (readonly PlanarPoint[])[] = [],
): PolygonMeasurement {
  validatePlanarGrid(grid)
  const boundary = validateRing(exterior)
  const interiors = holes.map(validateRing)
  for (const [index, hole] of interiors.entries()) {
    if (boundariesMeet(boundary, hole) || !contains(boundary, hole.first)) {
      throw new RangeError('Each hole must lie strictly inside the exterior ring.')
    }
    for (let previous = 0; previous < index; previous += 1) {
      const prior = interiors[previous]!
      if (boundariesMeet(prior, hole) || contains(prior, hole.first) || contains(hole, prior.first)) {
        throw new RangeError('Holes must not cross, touch or contain one another.')
      }
    }
  }

  const area = sum([boundary.area, ...interiors.map((hole) => -hole.area)])
  if (!(area > 0)) throw new RangeError('Net polygon area is too small to represent.')
  const perimeter = sum([boundary.perimeter, ...interiors.map((hole) => hole.perimeter)])
  return { area, perimeter }
}
