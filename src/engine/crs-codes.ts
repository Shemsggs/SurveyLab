const utm = /^EPSG:32([67])(0[1-9]|[1-5][0-9]|60)$/
const philippines = /^EPSG:312([1-5])$/

export function projectedCode(code: unknown): code is string {
  return typeof code === 'string' && (utm.test(code) || philippines.test(code))
}

export const projectedCodes = [
  ...Array.from({ length: 5 }, (_, index) => 'EPSG:' + (3121 + index)),
  ...[32600, 32700].flatMap((base) => Array.from({ length: 60 }, (_, index) => 'EPSG:' + (base + index + 1))),
]

export function crsName(code: string) {
  const ph = philippines.exec(code)
  if (ph) return 'PRS92 / Philippines zone ' + ph[1]
  const zone = utm.exec(code)
  if (zone) return 'WGS 84 / UTM ' + Number(zone[2]) + (zone[1] === '7' ? 'S' : 'N')
  if (code === 'EPSG:4326') return 'WGS 84 geographic'
  if (code === 'EPSG:4683') return 'PRS92 geographic'
  if (code === 'EPSG:4253') return 'Luzon 1911 geographic'
  throw new RangeError('Unsupported horizontal CRS.')
}
