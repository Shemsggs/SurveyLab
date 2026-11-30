import Delaunator from 'delaunator'
import { inverse, samePoint, validatePlanarGrid, validatePoint, type PlanarGrid, type PlanarPoint } from './coordinates'
import { orientation } from './topology'
import { measurePolygon } from './polygons'
import { requireFinite } from './units'

export interface TerrainPoint extends PlanarPoint {
  readonly elevation: number
}

export interface TerrainMesh {
  readonly grid: PlanarGrid
  readonly points: readonly TerrainPoint[]
  readonly triangles: readonly (readonly [number, number, number])[]
}

const positionKey = (point: PlanarPoint) => point.easting + ',' + point.northing
const edgeKey = (a: number, b: number) => Math.min(a, b) + ':' + Math.max(a, b)

function triangleEdges([a, b, c]: TerrainMesh['triangles'][number]) {
  return [edgeKey(a, b), edgeKey(b, c), edgeKey(c, a)]
}

function validateElevation(value: number, label: string) {
  if (Math.abs(requireFinite(value, label)) > 1e100) throw new RangeError(label + ' is outside the supported numeric range.')
}

export function buildTerrain(grid: PlanarGrid, observations: readonly TerrainPoint[]): TerrainMesh {
  validatePlanarGrid(grid)
  if (observations.length < 3 || observations.length > 10_000) throw new RangeError('Provide 3 to 10,000 elevated terrain points.')
  const keys = new Set<string>()
  const points = observations.map((point) => {
    validatePoint(point)
    validateElevation(point.elevation, 'Terrain elevation')
    const key = positionKey(point)
    if (keys.has(key)) throw new RangeError('Duplicate horizontal coordinates require explicit resolution before triangulation.')
    keys.add(key)
    return { easting: point.easting, northing: point.northing, elevation: point.elevation }
  })
  const origin = points[0]!
  const span = points.reduce((largest, point) => Math.max(largest,
    Math.abs(point.easting - origin.easting), Math.abs(point.northing - origin.northing)), 0)
  const delaunay = Delaunator.from(points, (point) => (point.easting - origin.easting) / span,
    (point) => (point.northing - origin.northing) / span)
  const triangles: [number, number, number][] = []
  const participating = new Set<number>()
  for (let index = 0; index < delaunay.triangles.length; index += 3) {
    const vertices = [delaunay.triangles[index]!, delaunay.triangles[index + 1]!, delaunay.triangles[index + 2]!] as [number, number, number]
    const [a, b, c] = vertices.map((vertex) => points[vertex]!)
    if (orientation(a!, b!, c!) === 0) throw new RangeError('Computed terrain contains a degenerate triangle.')
    vertices.forEach((vertex) => participating.add(vertex))
    triangles.push(vertices)
  }
  if (!triangles.length) throw new RangeError('Terrain control points are collinear.')
  if (participating.size !== points.length) throw new RangeError('Some controls are too close to resolve in this triangulation.')
  return { grid, points, triangles }
}

export function constrainTerrain(
  mesh: TerrainMesh, boundary?: readonly PlanarPoint[], breaklines: readonly (readonly PlanarPoint[])[] = [],
): TerrainMesh {
  if (!boundary && !breaklines.length) return mesh
  const indices = new Map(mesh.points.map((point, index) => [positionKey(point), index]))
  const edges = new Map<string, number[]>()
  for (const [index, triangle] of mesh.triangles.entries()) {
    for (const edge of triangleEdges(triangle)) {
      const adjacent = edges.get(edge)
      if (adjacent) adjacent.push(index)
      else edges.set(edge, [index])
    }
  }
  function constraintEdge(a: PlanarPoint, b: PlanarPoint) {
    const left = indices.get(positionKey(a)), right = indices.get(positionKey(b))
    if (left === undefined || right === undefined || left === right) {
      throw new RangeError('Each constraint segment needs distinct elevated control points at its ends.')
    }
    const key = edgeKey(left, right)
    if (!edges.has(key)) throw new RangeError('A constraint segment needs a mesh edge. Add its intermediate elevated vertices or revise the constraint.')
    return key
  }

  const kept = new Set<number>(mesh.triangles.keys())
  if (boundary) {
    const { area } = measurePolygon(mesh.grid, boundary)
    const first = boundary[0]!
    const ring = samePoint(first, boundary.at(-1)!) ? boundary.slice(0, -1) : boundary
    const barrier = new Set(ring.map((point, index) => constraintEdge(point, ring[(index + 1) % ring.length]!)))
    const outside = [...edges].flatMap(([edge, adjacent]) => adjacent.length === 1 && !barrier.has(edge) ? adjacent : [])
    // Flood from the outer hull without crossing the selected boundary.
    while (outside.length) {
      const index = outside.pop()!
      if (!kept.delete(index)) continue
      for (const edge of triangleEdges(mesh.triangles[index]!)) {
        if (!barrier.has(edge)) for (const neighbor of edges.get(edge)!) if (kept.has(neighbor)) outside.push(neighbor)
      }
    }
    let actual = 0
    for (const index of kept) {
      const [a, b, c] = mesh.triangles[index]!
      actual += Math.abs(orientation(mesh.points[a]!, mesh.points[b]!, mesh.points[c]!)) / 2
    }
    if (!kept.size || Math.abs(actual - area) > area * 1e-8) {
      throw new RangeError('The retained triangles do not cover the selected boundary.')
    }
  }

  for (const line of breaklines) {
    if (line.length < 2) throw new RangeError('A breakline needs at least two elevated vertices.')
    for (let index = 1; index < line.length; index += 1) {
      const edge = constraintEdge(line[index - 1]!, line[index]!)
      if (!edges.get(edge)!.some((triangle) => kept.has(triangle))) throw new RangeError('A breakline falls outside the selected boundary.')
    }
  }
  return { ...mesh, triangles: mesh.triangles.filter((_, index) => kept.has(index)) }
}

function elevationAt(mesh: TerrainMesh, point: PlanarPoint): number | null {
  for (const [i, j, k] of mesh.triangles) {
    const a = mesh.points[i]!, b = mesh.points[j]!, c = mesh.points[k]!
    const area = orientation(a, b, c)
    const first = orientation(b, c, point) / area
    const second = orientation(c, a, point) / area
    const third = orientation(a, b, point) / area
    if (first >= 0 && second >= 0 && third >= 0) return requireFinite(
      first * a.elevation + second * b.elevation + third * c.elevation, 'Interpolated elevation')
  }
  return null
}

export function sampleProfile(mesh: TerrainMesh, start: PlanarPoint, end: PlanarPoint, count: number) {
  if (!Number.isInteger(count) || count < 2 || count > 201) throw new RangeError('Choose 2 to 201 profile samples.')
  const { distance, deltaEasting, deltaNorthing } = inverse(mesh.grid, start, end)
  if (!distance) throw new RangeError('A profile needs distinct endpoints.')
  return Array.from({ length: count }, (_, index) => {
    const fraction = index / (count - 1)
    const point = index === count - 1 ? end : {
      easting: start.easting + fraction * deltaEasting, northing: start.northing + fraction * deltaNorthing,
    }
    return { ...point, distance: fraction * distance, elevation: elevationAt(mesh, point) }
  })
}

function interpolate(a: TerrainPoint, b: TerrainPoint, level: number): PlanarPoint {
  const fraction = (level - a.elevation) / (b.elevation - a.elevation)
  return { easting: a.easting + fraction * (b.easting - a.easting), northing: a.northing + fraction * (b.northing - a.northing) }
}

export function terrainContour(mesh: TerrainMesh, elevation: number) {
  validateElevation(elevation, 'Contour level')
  const segments: [PlanarPoint, PlanarPoint][] = []
  const seen = new Set<string>()
  for (const triangle of mesh.triangles) {
    const elevations = triangle.map((index) => mesh.points[index]!.elevation)
    if (elevations.every((value) => value === elevation)) continue
    const points: PlanarPoint[] = []
    function add(point: PlanarPoint) {
      if (!points.some((existing) => samePoint(existing, point))) points.push(point)
    }
    for (const [index, vertex] of triangle.entries()) {
      const next = triangle[(index + 1) % triangle.length]!
      const a = mesh.points[Math.min(vertex, next)]!, b = mesh.points[Math.max(vertex, next)]!
      if (a.elevation === elevation) add({ easting: a.easting, northing: a.northing })
      if (b.elevation === elevation) add({ easting: b.easting, northing: b.northing })
      if (Math.min(a.elevation, b.elevation) < elevation && elevation < Math.max(a.elevation, b.elevation)) add(interpolate(a, b, elevation))
    }
    if (points.length !== 2) continue
    const key = points.map((point) => point.easting + ',' + point.northing).sort().join(';')
    if (!seen.has(key)) { seen.add(key); segments.push([points[0]!, points[1]!]) }
  }
  return segments
}

function volumeToLevel(triangle: readonly TerrainPoint[], level: number, cut: boolean) {
  const vertex = (point: TerrainPoint) => ({ ...point, elevation: requireFinite(point.elevation - level, 'Height difference') })
  const shifted = triangle.map(vertex)
  const kept: TerrainPoint[] = []
  const inside = (point: TerrainPoint) => cut ? point.elevation > 0 : point.elevation < 0
  for (const [index, b] of shifted.entries()) {
    const a = shifted[(index + shifted.length - 1) % shifted.length]!
    if (inside(a) !== inside(b)) kept.push({ ...interpolate(a, b, 0), elevation: 0 })
    if (inside(b)) kept.push(b)
  }
  const origin = kept[0]
  if (!origin || kept.length < 3) return 0
  return kept.slice(2).reduce((volume, b, index) => {
    const a = kept[index + 1]!
    const area = Math.abs(orientation(origin, a, b)) / 2
    return volume + area * Math.abs(origin.elevation / 3 + a.elevation / 3 + b.elevation / 3)
  }, 0)
}

export function cutAndFill(mesh: TerrainMesh, referenceElevation: number) {
  validateElevation(referenceElevation, 'Reference elevation')
  let cut = 0, fill = 0
  for (const triangle of mesh.triangles) {
    const points = triangle.map((index) => mesh.points[index]!)
    cut += volumeToLevel(points, referenceElevation, true)
    fill += volumeToLevel(points, referenceElevation, false)
  }
  return { cut: requireFinite(cut, 'Cut volume'), fill: requireFinite(fill, 'Fill volume') }
}

export function cutAndFillBetweenSurfaces(mesh: TerrainMesh, reference: readonly TerrainPoint[]) {
  if (reference.length !== mesh.points.length) throw new RangeError('Both surfaces need the same horizontal control locations.')
  const lookup = new Map<string, number>()
  for (const point of reference) {
    validatePoint(point)
    validateElevation(point.elevation, 'Reference surface elevation')
    const key = positionKey(point)
    if (lookup.has(key)) throw new RangeError('The reference surface contains duplicate horizontal positions.')
    lookup.set(key, point.elevation)
  }
  const difference = mesh.points.map((point) => {
    const elevation = lookup.get(positionKey(point))
    if (elevation === undefined) throw new RangeError('Both surfaces need the same horizontal control locations.')
    return { ...point, elevation: point.elevation - elevation }
  })
  return cutAndFill({ ...mesh, points: difference }, 0)
}
