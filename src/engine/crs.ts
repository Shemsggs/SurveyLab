import geographiclib from 'geographiclib-geodesic'
import proj4 from 'proj4'
import { normalizeDegrees } from './angles'
import type { PlanarGrid, PlanarPoint } from './coordinates'
import { projectedCode } from './crs-codes'

export interface GeographicPoint {
  readonly longitude: number
  readonly latitude: number
}

type Datum = 'WGS 84' | 'PRS92' | 'Luzon 1911'
type Bounds = readonly [west: number, south: number, east: number, north: number]
type GeographicCrs = { readonly code: string; readonly kind: 'geographic'; readonly axes: 'longitude, latitude'; readonly unit: 'degree';
  readonly datum: Datum; readonly bounds: Bounds }
export type ProjectedCrs = { readonly code: string; readonly axes: 'easting, northing'; readonly unit: 'm'; readonly datum: Datum;
  readonly zone: number; readonly bounds: Bounds } &
  ({ readonly kind: 'utm'; readonly south: boolean } | { readonly kind: 'prs-zone'; readonly meridian: number })
type HorizontalCrs = GeographicCrs | ProjectedCrs

const wgs84 = '+proj=longlat +datum=WGS84 +no_defs'
const clarke = '+proj=longlat +ellps=clrk66 +no_defs'
const boundaryTolerance = 1e-8
const geographicCrs: Record<string, Pick<GeographicCrs, 'datum' | 'bounds'>> = {
  'EPSG:4326': { datum: 'WGS 84', bounds: [-180, -90, 180, 90] },
  'EPSG:4683': { datum: 'PRS92', bounds: [116.04, 3, 129.95, 22.18] },
  'EPSG:4253': { datum: 'Luzon 1911', bounds: [116.89, 4.99, 126.65, 19.45] },
}
const prsBounds: readonly Bounds[] = [
  [116.04, 6.21, 118, 18.64], [118, 3.02, 120.07, 20.42], [119.7, 3, 122.21, 21.62],
  [121.74, 3.44, 124.29, 22.18], [123.73, 4.76, 126.65, 21.97],
]

export function horizontalCrs(code: string): HorizontalCrs {
  if (Object.hasOwn(geographicCrs, code)) return { code, kind: 'geographic', axes: 'longitude, latitude', unit: 'degree', ...geographicCrs[code]! }
  if (code === 'EPSG:3857') throw new RangeError('Web Mercator is reserved for map display.')
  const ph = /^EPSG:312([1-5])$/.exec(code)
  if (ph) {
    const zone = Number(ph[1])
    return { code, kind: 'prs-zone', axes: 'easting, northing', unit: 'm', datum: 'PRS92',
      zone, meridian: 115 + 2 * zone, bounds: prsBounds[zone - 1]! }
  }
  const match = projectedCode(code) ? /^EPSG:32([67])(\d{2})$/.exec(code) : null
  const zone = Number(match?.[2])
  if (!match || zone < 1 || zone > 60) throw new RangeError('Unsupported horizontal CRS.')
  const south = match[1] === '7'
  const west = -180 + (zone - 1) * 6
  return { code, kind: 'utm', axes: 'easting, northing', unit: 'm', datum: 'WGS 84', zone, south,
    bounds: [west, south ? -80 : 0, west + 6, south ? 0 : 84] }
}

export function validateGeographic(point: GeographicPoint) {
  if (!Number.isFinite(point?.longitude) || !Number.isFinite(point?.latitude) ||
    Math.abs(point.longitude) > 180 || Math.abs(point.latitude) > 90) {
    throw new RangeError('Enter longitude (±180°) and latitude (±90°).')
  }
}

function definition(crs: ProjectedCrs) {
  if (crs.kind === 'prs-zone') return '+proj=tmerc +lat_0=0 +lon_0=' + crs.meridian +
    ' +k=0.99995 +x_0=500000 +y_0=0 +ellps=clrk66 +units=m +no_defs'
  return '+proj=utm +zone=' + crs.zone + (crs.south ? ' +south' : '') + ' +datum=WGS84 +units=m +no_defs'
}

const converters = new Map<string, ReturnType<typeof createConverter>>()

function createConverter(crs: ProjectedCrs) {
  return proj4(crs.datum === 'WGS 84' ? wgs84 : clarke, definition(crs))
}

function converter(crs: ProjectedCrs) {
  const cached = converters.get(crs.code)
  if (cached) return cached
  const created = createConverter(crs)
  converters.set(crs.code, created)
  return created
}

function checkArea(crs: HorizontalCrs, point: GeographicPoint) {
  const [west, south, east, north] = crs.bounds
  let longitude = point.longitude
  if (crs.kind === 'utm' && crs.zone === 60 && Math.abs(longitude + 180) <= boundaryTolerance) longitude = 180
  if (crs.kind === 'utm' && crs.zone === 1 && Math.abs(longitude - 180) <= boundaryTolerance) longitude = -180
  if (longitude < west - boundaryTolerance || longitude > east + boundaryTolerance ||
      point.latitude < south - boundaryTolerance || point.latitude > north + boundaryTolerance) {
    throw new RangeError('The coordinate is outside the area of use for ' + crs.code + '.')
  }
  return { ...point, longitude }
}

export function transformHorizontal(sourceCode: string, targetCode: string, coordinate: GeographicPoint | PlanarPoint) {
  const source = horizontalCrs(sourceCode)
  const target = horizontalCrs(targetCode)
  if (source.datum !== target.datum) throw new RangeError('There is no validated datum transformation between these CRSs.')
  let geographic: GeographicPoint
  if (source.kind === 'geographic') {
    if (!('longitude' in coordinate)) throw new RangeError('Supply longitude and latitude for the source CRS.')
    validateGeographic(coordinate)
    geographic = checkArea(source, coordinate)
  } else {
    if (!('easting' in coordinate) || !Number.isFinite(coordinate.easting) || !Number.isFinite(coordinate.northing) ||
        coordinate.easting < 100_000 || coordinate.easting > 900_000 ||
        coordinate.northing < 0 || coordinate.northing > 10_000_000) {
      throw new RangeError('Supply valid projected easting and northing in metres.')
    }
    const [longitude, latitude] = converter(source).inverse([coordinate.easting, coordinate.northing])
    geographic = checkArea(source, { longitude: longitude!, latitude: latitude! })
    validateGeographic(geographic)
  }

  let output: GeographicPoint | PlanarPoint
  if (target.kind !== 'geographic') {
    const point = checkArea(target, geographic)
    if (sourceCode === targetCode && 'easting' in coordinate) {
      output = { easting: coordinate.easting, northing: coordinate.northing }
    } else {
      const [easting, northing] = converter(target).forward([point.longitude, point.latitude])
      if (!Number.isFinite(easting) || !Number.isFinite(northing)) throw new RangeError('Projection produced an invalid coordinate.')
      output = { easting: easting!, northing: northing! }
    }
  } else output = checkArea(target, geographic)
  return { coordinate: output, source, target, operation: source.datum + ' horizontal 2D conversion' } as const
}

export function validateProjectedPosition(grid: PlanarGrid, point: PlanarPoint) {
  if (grid.kind === 'projected') transformHorizontal(grid.code, grid.code, point)
}

export function geodesicInverse(a: GeographicPoint, b: GeographicPoint) {
  validateGeographic(a)
  validateGeographic(b)
  const { s12, azi1 } = geographiclib.Geodesic.WGS84.Inverse(a.latitude, a.longitude, b.latitude, b.longitude)
  if (!Number.isFinite(s12) || !Number.isFinite(azi1)) throw new RangeError('Geodesic calculation failed.')
  return { distance: s12!, azimuth: s12 === 0 ? null : normalizeDegrees(azi1!) }
}
