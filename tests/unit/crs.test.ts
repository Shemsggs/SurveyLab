import { expect, it } from 'vitest'
import { geodesicInverse, horizontalCrs, transformHorizontal } from '../../src/engine/crs'

// PROJ 9.8.1 via pyproj Transformer.from_crs(..., always_xy=True).
const projCases = [
  { code: 'EPSG:32651', longitude: 121, latitude: 14.6, easting: 284552.124736449, northing: 1615033.1189925359 },
  { code: 'EPSG:32759', longitude: 174, latitude: -44, easting: 740526.3210524899, northing: 5123750.873037999 },
  { code: 'EPSG:32632', longitude: 12, latitude: 56, easting: 687071.439107327, northing: 6210141.326872105 },
]

it.each(projCases)('matches independent PROJ 9.8.1 results for $code', (fixture) => {
  const { code, longitude, latitude, easting, northing } = fixture
  const result = transformHorizontal('EPSG:4326', code, { longitude, latitude })
  expect(result.coordinate).toEqual({ easting: expect.any(Number), northing: expect.any(Number) })
  if (!('easting' in result.coordinate)) throw new Error('Expected projected coordinates')
  expect(Math.abs(result.coordinate.easting - easting)).toBeLessThan(1e-3)
  expect(Math.abs(result.coordinate.northing - northing)).toBeLessThan(1e-3)
  const back = transformHorizontal(code, 'EPSG:4326', { easting, northing }).coordinate
  if (!('longitude' in back)) throw new Error('Expected geographic coordinates')
  expect(Math.abs(back.longitude - longitude)).toBeLessThan(1e-8)
  expect(Math.abs(back.latitude - latitude)).toBeLessThan(1e-8)
})

it('blocks unsupported operations, coordinate shapes and areas of use', () => {
  expect(() => horizontalCrs('EPSG:4979')).toThrow(/unsupported/i)
  expect(() => horizontalCrs('EPSG:3857')).toThrow(/display/i)
  expect(() => transformHorizontal('EPSG:4326', 'EPSG:32651', { longitude: 115, latitude: 14 })).toThrow(/area of use/i)
  expect(() => transformHorizontal('EPSG:4326', 'EPSG:32651', { longitude: 121, latitude: -1 })).toThrow(/area of use/i)
  expect(() => transformHorizontal('EPSG:4326', 'EPSG:32651', { easting: 121, northing: 14 })).toThrow(/longitude/i)
  expect(() => transformHorizontal('EPSG:32600', 'EPSG:4326', { easting: 0, northing: 0 })).toThrow(/unsupported/i)
})

it.each([
  [3121, 117.4, 10, 543854.4161642877, 1105756.7076727792],
  [3122, 119.55, 9, 560475.4621654478, 995183.2385657236],
  [3123, 121, 14.6, 500000, 1614550.8153322123],
  [3124, 123.35, 13.5, 537891.0219195551, 1492887.138623271],
  [3125, 125.55, 9.5, 560390.1342881724, 1050481.0206851056],
])('matches independent PROJ PRS92 zone %s coordinates without a datum change', (code, longitude, latitude, easting, northing) => {
  const crs = 'EPSG:' + code
  const forward = transformHorizontal('EPSG:4683', crs, { longitude, latitude }).coordinate
  if (!('easting' in forward)) throw new Error('Expected projected coordinates')
  expect(Math.abs(forward.easting - easting)).toBeLessThan(1e-3)
  expect(Math.abs(forward.northing - northing)).toBeLessThan(1e-3)
  const back = transformHorizontal(crs, 'EPSG:4683', { easting, northing }).coordinate
  if (!('longitude' in back)) throw new Error('Expected geographic coordinates')
  expect(Math.abs(back.longitude - longitude)).toBeLessThan(1e-8)
  expect(Math.abs(back.latitude - latitude)).toBeLessThan(1e-8)
})

it('requires an independently validated operation for any datum change', () => {
  expect(horizontalCrs('EPSG:4253')).toMatchObject({ datum: 'Luzon 1911' })
  expect(() => transformHorizontal('EPSG:4683', 'EPSG:4326', { longitude: 121, latitude: 14 })).toThrow(/datum/i)
  expect(() => transformHorizontal('EPSG:4253', 'EPSG:4683', { longitude: 121, latitude: 14 })).toThrow(/datum/i)
  expect(() => transformHorizontal('EPSG:4683', 'EPSG:3123', { longitude: 125, latitude: 10 })).toThrow(/area of use/i)
})

it('matches GeographicLib’s published Wellington to Salamanca WGS 84 distance', () => {
  const a = { longitude: 174.81, latitude: -41.32 }
  const b = { longitude: -5.5, latitude: 40.96 }
  expect(geodesicInverse(a, b).distance).toBeCloseTo(19959679.267, 2)
  expect(geodesicInverse(a, a)).toEqual({ distance: 0, azimuth: null })
})
