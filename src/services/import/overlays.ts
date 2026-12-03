import GeoJSON from 'ol/format/GeoJSON.js'
import GPX from 'ol/format/GPX.js'
import KML, { readFlatCoordinates } from 'ol/format/KML.js'
import { parseGeoJson } from './geojson'
import { limitFile, readZip, safeXml } from './safe-files'

const kmlNamespaces = [null, 'http://www.opengis.net/kml/2.2',
  'http://earth.google.com/kml/2.0', 'http://earth.google.com/kml/2.1', 'http://earth.google.com/kml/2.2']
const gpxNamespaces = [null, 'http://www.topografix.com/GPX/1/0', 'http://www.topografix.com/GPX/1/1']
const gxNamespace = 'http://www.google.com/kml/ext/2.2'

function coordinateNumber(value: string | null) {
  const text = value?.trim() ?? ''
  return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(text) ? Number(text) : NaN
}

function validatePosition(format: 'KML' | 'GPX', longitude: number, latitude: number) {
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180 || (format === 'GPX' && longitude === 180)) {
    const upper = format === 'GPX' ? 'below 180' : 'at most 180'
    throw new Error(`${format} longitude must be a number at least −180 and ${upper} degrees.`)
  }
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) {
    throw new Error(`${format} latitude must be a number between −90 and 90 degrees.`)
  }
}

function validateKml(document: Document) {
  for (const node of document.getElementsByTagNameNS('*', 'coordinates')) {
    if (!kmlNamespaces.includes(node.namespaceURI)) continue
    const coordinates = readFlatCoordinates(node)
    if (!coordinates?.length) throw new Error('KML coordinates must contain longitude and latitude pairs.')
    for (let index = 0; index < coordinates.length; index += 3) {
      validatePosition('KML', coordinates[index]!, coordinates[index + 1]!)
      if (!Number.isFinite(coordinates[index + 2])) throw new Error('KML altitude must be finite.')
    }
  }
  for (const node of document.getElementsByTagNameNS(gxNamespace, 'coord')) {
    const text = node.textContent?.trim()
    if (!text) continue // KML permits empty track coordinates to represent missing samples.
    const [longitude, latitude, altitude, ...extra] = text.split(/\s+/).map(coordinateNumber)
    validatePosition('KML', longitude ?? NaN, latitude ?? NaN)
    if (extra.length || !Number.isFinite(altitude)) throw new Error('A KML track coordinate requires longitude, latitude and finite altitude.')
  }
}

function validateGpx(document: Document) {
  for (const tag of ['wpt', 'rtept', 'trkpt']) {
    for (const node of document.getElementsByTagNameNS('*', tag)) {
      if (gpxNamespaces.includes(node.namespaceURI)) {
        // The GPX reader defaults missing coordinates to zero and accepts numeric prefixes.
        validatePosition('GPX', coordinateNumber(node.getAttribute('lon')), coordinateNumber(node.getAttribute('lat')))
      }
    }
  }
}

export async function overlayFeatures(file: File) {
  limitFile(file)
  const format = file.name.split('.').at(-1)?.toLowerCase()
  if (format === 'geojson' || format === 'json') {
    return new GeoJSON().readFeatures(parseGeoJson(await file.text()))
  }
  if (format !== 'gpx' && format !== 'kml' && format !== 'kmz') {
    throw new Error('Choose a GeoJSON, KML, KMZ, or GPX overlay.')
  }
  let bytes = new Uint8Array(await file.arrayBuffer())
  if (format === 'kmz') {
    const documents = [...readZip(bytes)].filter(([name]) => name.toLowerCase().endsWith('.kml'))
    if (documents.length !== 1) throw new Error('Choose a KMZ archive with exactly one KML file.')
    bytes = new Uint8Array(documents[0]![1])
  }
  const document = new DOMParser().parseFromString(safeXml(bytes), 'application/xml')
  const parseErrors = document.getElementsByTagNameNS('*', 'parsererror')
  if (Array.from(parseErrors).some((node) => node.namespaceURI === 'http://www.w3.org/1999/xhtml' ||
    node.namespaceURI === 'http://www.mozilla.org/newlayout/xml/parsererror.xml')) {
    throw new Error('The overlay XML is malformed.')
  }
  if (format === 'gpx') {
    validateGpx(document)
    return new GPX().readFeatures(document)
  }
  validateKml(document)
  return new KML({ extractStyles: false, showPointNames: false }).readFeatures(document)
}
