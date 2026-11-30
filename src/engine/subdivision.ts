import { makePoint, samePoint, type PlanarGrid, type PlanarPoint } from './coordinates'
import { measurePolygon } from './polygons'
import { orientation } from './topology'

type Axis = 'easting' | 'northing'
export interface FrontageConstraint { edgeIndex: number; minimum: number }

function clip(ring: readonly PlanarPoint[], axis: Axis, value: number, below: boolean): PlanarPoint[] {
  const output: PlanarPoint[] = []
  const inside = (point: PlanarPoint) => below ? point[axis] <= value : point[axis] >= value
  const push = (point: PlanarPoint) => {
    const previous = output.at(-1)
    if (!previous || !samePoint(previous, point)) output.push(point)
  }
  for (const [index, end] of ring.entries()) {
    const start = ring[(index + ring.length - 1) % ring.length]!
    if (inside(start) !== inside(end)) {
      const fraction = (value - start[axis]) / (end[axis] - start[axis])
      if (fraction === 0) push(start)
      else if (fraction === 1) push(end)
      else push({
        easting: axis === 'easting' ? value : start.easting + fraction * (end.easting - start.easting),
        northing: axis === 'northing' ? value : start.northing + fraction * (end.northing - start.northing),
      })
    }
    if (inside(end)) push(end)
  }
  if (output.length > 1 && samePoint(output[0]!, output.at(-1)!)) output.pop()
  return output
}

function stripArea(ring: readonly PlanarPoint[]): number {
  const first = ring[0]
  if (!first || ring.length < 3) return 0
  return Math.abs(ring.slice(2).reduce((area, point, index) => area + orientation(first, ring[index + 1]!, point), 0) / 2)
}

function strip(ring: readonly PlanarPoint[], axis: Axis, lower: number, upper: number): PlanarPoint[] {
  const result: PlanarPoint[] = []
  for (const [index, start] of ring.entries()) {
    const end = ring[(index + 1) % ring.length]!
    if (start[axis] >= lower && start[axis] <= upper) result.push(start)
    const cuts = start[axis] < end[axis] ? [lower, upper] : [upper, lower]
    for (const cut of cuts) {
      if (cut <= Math.min(start[axis], end[axis]) || cut >= Math.max(start[axis], end[axis])) continue
      // Neighboring lots interpolate their common edge from the same original segment.
      const fraction = (cut - start[axis]) / (end[axis] - start[axis])
      result.push({
        easting: axis === 'easting' ? cut : start.easting + fraction * (end.easting - start.easting),
        northing: axis === 'northing' ? cut : start.northing + fraction * (end.northing - start.northing),
      })
    }
  }
  return result
}

export function subdivideConvexLot(
  grid: PlanarGrid, boundary: readonly PlanarPoint[], axis: Axis, request: number | readonly number[],
  frontage?: FrontageConstraint,
) {
  if (axis !== 'easting' && axis !== 'northing') throw new RangeError('Choose an easting or northing division axis.')
  const { area } = measurePolygon(grid, boundary)
  const first = boundary[0]!
  const open = samePoint(first, boundary.at(-1)!) ? boundary.slice(0, -1) : boundary
  let direction = 0
  for (const [index, point] of open.entries()) {
    const sign = Math.sign(orientation(point, open[(index + 1) % open.length]!, open[(index + 2) % open.length]!))
    if (!sign) continue
    if (direction && direction !== sign) throw new RangeError('This subdivision method requires one convex exterior boundary.')
    direction = sign
  }
  const count = typeof request === 'number' ? request : request.length
  if (!Number.isInteger(count) || count < 2 || count > 64) throw new RangeError('Choose between 2 and 64 proposed lots.')
  const targets = typeof request === 'number' ? Array<number>(count).fill(area / count) : request
  if (targets.some((value) => !Number.isFinite(value) || value <= 0) ||
      Math.abs(targets.reduce((sum, value) => sum + value, 0) - area) > area * 1e-10) {
    throw new RangeError('Target areas must be positive and their total must match the parent lot area.')
  }

  const local = open.map((point) => ({ easting: point.easting - first.easting, northing: point.northing - first.northing }))
  let frontageEdge: { low: number; high: number; length: number } | undefined
  if (frontage) {
    const { edgeIndex, minimum } = frontage
    if (!Number.isInteger(edgeIndex) || edgeIndex < 0 || edgeIndex >= local.length || !(minimum > 0) || !Number.isFinite(minimum)) {
      throw new RangeError('Choose one boundary edge and a positive minimum frontage.')
    }
    const a = local[edgeIndex]!, b = local[(edgeIndex + 1) % local.length]!
    if (a[axis] === b[axis]) throw new RangeError('Choose a frontage edge that crosses the cut lines.')
    frontageEdge = { low: Math.min(a[axis], b[axis]), high: Math.max(a[axis], b[axis]),
      length: Math.hypot(b.easting - a.easting, b.northing - a.northing) }
  }
  let min = Infinity, max = -Infinity
  for (const point of local) { min = Math.min(min, point[axis]); max = Math.max(max, point[axis]) }
  const cuts = [min]
  let target = 0
  for (const requested of targets.slice(0, -1)) {
    target += requested
    let low = cuts.at(-1)!
    let high = max
    for (let iteration = 0; iteration < 64; iteration += 1) {
      const middle = low + (high - low) / 2
      if (middle === low || middle === high) break
      if (stripArea(clip(local, axis, middle, true)) < target) low = middle
      else high = middle
    }
    const cut = low + (high - low) / 2
    if (cut <= cuts.at(-1)! || cut >= max) throw new RangeError('The requested lot width is too small to resolve.')
    cuts.push(cut)
  }
  cuts.push(max)
  const pieces = targets.map((requested, index) => {
    const lower = cuts[index]!, upper = cuts[index + 1]!
    const vertices = strip(local, axis, lower, upper)
      .map((point) => makePoint(first.easting + point.easting, first.northing + point.northing))
    const measured = measurePolygon(grid, vertices)
    if (Math.abs(measured.area - requested) > requested * 1e-8) {
      throw new RangeError('The numerical cut could not achieve the requested lot area.')
    }
    let frontageLength: number | undefined
    if (frontage && frontageEdge) {
      const overlap = Math.max(0, Math.min(upper, frontageEdge.high) - Math.max(lower, frontageEdge.low))
      frontageLength = frontageEdge.length * (overlap / (frontageEdge.high - frontageEdge.low))
      if (!frontageLength || frontageLength + frontage.minimum * 1e-10 < frontage.minimum) {
        throw new RangeError('Lot ' + (index + 1) + ' does not meet the requested frontage. Revise the split or the frontage edge.')
      }
    }
    return { vertices, ...measured, targetArea: requested, ...(frontageLength !== undefined && { frontageLength }) }
  })
  if (Math.abs(pieces.reduce((total, piece) => total + piece.area, 0) - area) > area * 1e-8) {
    throw new RangeError('The proposed lots do not conserve the parent area.')
  }
  return pieces
}
