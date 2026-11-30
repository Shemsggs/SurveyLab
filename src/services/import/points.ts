import Papa from 'papaparse'
import { zipSync } from 'fflate'
import { readPoint, type GeographicSource, type PointInput } from '../../data/schemas/project'
import { transformHorizontal } from '../../engine/crs'
import type { LinearUnit } from '../../engine/units'
import { dxfUnitCode } from '../dxf-units'
import { parseGeoJson } from './geojson'
import { limitFile, readZip, safeXml } from './safe-files'

export const layouts = ['PNEZD', 'PENZD', 'PNEZ', 'PENZ', 'ENZ', 'NEZ', 'PEN', 'PNE', 'custom'] as const
type Layout = typeof layouts[number]
export type Mapping = Partial<Record<'number' | 'easting' | 'northing' | 'elevation' | 'description', number>>

export interface PreviewOptions {
  layout: Layout
  custom: Mapping
  header: boolean
  delimiter: '' | ',' | '\t' | ';' | ' '
  known: string[]
  crsCode?: string
  unit?: LinearUnit
}

export interface PointPreview {
  format: string
  total: number
  rows: { row: number; input: PointInput; original: string; sourcePosition?: GeographicSource }[]
  errors: { row: number; reason: string }[]
  invalid: number
  crsCode?: string
  unit?: LinearUnit
}

const maxRows = 100_000
type RawRow = { row: number; values: unknown[] }

function fromDxf(text: string, unit?: LinearUnit): RawRow[] {
  const fields = text.split(/\r?\n/)
  while (fields.at(-1) === '') fields.pop()
  if (fields.length % 2) throw new Error('The DXF input must contain ASCII group-code pairs.')
  const rows: RawRow[] = []
  let section = ''
  let point: { x?: string; y?: string; z?: string; row: number } | null = null
  function finish() {
    if (!point) return
    rows.push({ row: point.row, values: ['DXF-' + (rows.length + 1), point.x, point.y, point.z] })
    point = null
  }
  for (let index = 0; index < fields.length; index += 2) {
    const code = fields[index]?.trim()
    const value = fields[index + 1]?.trim() ?? ''
    if (code === '0') {
      finish()
      if (value === 'SECTION') {
        section = fields[index + 2]?.trim() === '2' ? fields[index + 3]?.trim() ?? '' : ''
      } else if (value === 'ENDSEC') section = ''
      else if (section === 'ENTITIES' && value === 'POINT') point = { row: index + 1 }
      else if (section === 'ENTITIES') throw new Error('This DXF import supports standalone POINT entities only.')
    } else if (unit && section === 'HEADER' && code === '9' && value === '$INSUNITS') {
      const units = fields[index + 3]?.trim()
      if (fields[index + 2]?.trim() !== '70' || !units || !/^\d+$/.test(units) ||
          (Number(units) !== 0 && Number(units) !== dxfUnitCode[unit])) {
        throw new Error('The DXF drawing units differ from the project unit or are unsupported.')
      }
    } else if (point) {
      if (code === '210' || code === '220' || code === '230') {
        throw new Error('DXF POINT entities must use the default coordinate direction.')
      }
      if (code === '10') point.x = value
      if (code === '20') point.y = value
      if (code === '30') point.z = value
    }
  }
  finish()
  if (!rows.length) throw new Error('No POINT entities were found in the DXF.')
  return rows
}

async function readRows(file: File, format: string, options: PreviewOptions): Promise<RawRow[]> {
  if (format === 'xlsx') {
    const bytes = new Uint8Array(await file.arrayBuffer())
    const archive = readZip(bytes)
    for (const [name, entry] of archive) {
      if (!/\.(xml|rels)$/i.test(name)) continue
      const xml = safeXml(entry)
      if (!/^xl\/worksheets\/[^/]+\.xml$/i.test(name)) continue
      for (const row of xml.matchAll(/<(?:\w+:)?row\b[^>]*\br\s*=\s*["'](\d+)["']/gi)) {
        if (Number(row[1]) > maxRows + 1) throw new Error('A worksheet row index exceeds the supported limit.')
      }
      for (const column of xml.matchAll(/<(?:\w+:)?col\b[^>]*\bmax\s*=\s*["'](\d+)["']/gi)) {
        if (Number(column[1]) > 256) throw new Error('A worksheet column index exceeds the supported limit.')
      }
    }
    const { Workbook } = await import('exceljs')
    const book = new Workbook()
    // Parse a rebuilt archive so ZIP directory entries cannot bypass the bounded inspection.
    const sanitized = new Uint8Array(zipSync(Object.fromEntries(archive), { level: 0 }))
    await book.xlsx.load(sanitized.buffer)
    const sheet = book.worksheets[0]
    if (!sheet || sheet.rowCount > maxRows + 1 || sheet.columnCount > 256) throw new Error('Use a worksheet with at most 100,000 data rows and 256 columns.')
    const rows: RawRow[] = []
    sheet.eachRow((row, index) => {
      const values = row.values
      if (Array.isArray(values)) rows.push({ row: index, values: values.slice(1) })
    })
    return rows
  }
  const text = await file.text()
  if (format === 'dxf') return fromDxf(text, options.unit)
  if (format === 'json') {
    const rows: unknown = JSON.parse(text)
    if (!Array.isArray(rows) || rows.some((row) => !Array.isArray(row))) {
      throw new Error('Use a JSON array of coordinate rows. Geographic overlays belong on the Map tab.')
    }
    return rows.map((values, index) => ({ row: index + 1, values }))
  }
  if (format !== 'csv' && format !== 'txt') throw new Error('Choose CSV, TXT, XLSX, JSON, or point-only DXF.')
  const result = Papa.parse<unknown[]>(text, { delimiter: options.delimiter, skipEmptyLines: 'greedy', preview: maxRows + 2 })
  const error = result.errors.find(({ code }) => code !== 'UndetectableDelimiter')
  if (error) throw new Error('Delimited record ' + ((error.row ?? 0) + 1) + ': ' + error.message)
  return result.data.map((values, index) => ({ row: index + 1, values }))
}

function field(value: unknown): string {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string' || typeof value === 'number') return String(value)
  throw new Error('Mapped cells must contain plain text or numbers.')
}

function rowCollector(format: string, total: number, options: PreviewOptions) {
  const known = new Set(options.known)
  const preview: PointPreview = { format, total, rows: [], errors: [], invalid: 0, crsCode: options.crsCode, unit: options.unit }
  return {
    preview,
    add(row: number, getRow: () => Omit<PointPreview['rows'][number], 'row'>) {
      try {
        const value = getRow()
        const point = readPoint(value.input)
        if (options.crsCode && !value.sourcePosition) transformHorizontal(options.crsCode, options.crsCode, point)
        if (known.has(point.number)) throw new Error('Duplicate point ID: ' + point.number)
        known.add(point.number)
        preview.rows.push({ ...value, row })
      } catch (error) {
        preview.invalid += 1
        if (preview.errors.length < 100) preview.errors.push({ row, reason: error instanceof Error ? error.message : 'Invalid coordinates.' })
      }
    },
  }
}

export async function previewPointFile(file: File, options: PreviewOptions): Promise<PointPreview> {
  limitFile(file)
  const format = file.name.split('.').at(-1)?.toLowerCase() ?? ''
  if (format === 'geojson') {
    const code = options.crsCode
    if (!code) throw new Error('GeoJSON point import needs a WGS 84 UTM project.')
    const { features } = parseGeoJson(await file.text())
    const result = rowCollector(format, features.length, options)
    for (const [index, feature] of features.entries()) {
      result.add(index + 1, () => {
        if (feature.geometry.type !== 'Point') throw new Error('Only individual Point features can become survey records.')
        const [longitude, latitude] = feature.geometry.coordinates
        const sourcePosition = { crs: 'EPSG:4326' as const, longitude, latitude }
        const point = transformHorizontal(sourcePosition.crs, code, sourcePosition).coordinate
        if (!('easting' in point)) throw new Error('Choose a supported projected project CRS.')
        return { sourcePosition, original: JSON.stringify(feature), input: {
          number: feature.properties?.name?.trim() || 'IMP-' + (index + 1),
          easting: String(point.easting), northing: String(point.northing), elevation: '',
          description: feature.properties?.description ?? '', group: feature.properties?.group ?? '', fix: 'unspecified', accuracy: '',
        } }
      })
    }
    return result.preview
  }
  const rows = await readRows(file, format, options)
  const data = format !== 'dxf' && options.header ? rows.slice(1) : rows
  if (!data.length || data.length > maxRows) throw new Error('Use a file with 1 to 100,000 data rows.')
  const columns = { N: 'northing', E: 'easting', P: 'number', Z: 'elevation', D: 'description' } as const
  const layout = format === 'dxf' ? 'PENZD' : options.layout
  const mapping: Mapping = layout === 'custom' ? options.custom : Object.fromEntries(
    [...layout].map((name, index) => [columns[name as keyof typeof columns], index]))
  if (!Number.isInteger(mapping.easting) || !Number.isInteger(mapping.northing) ||
      Object.values(mapping).some((index) => !Number.isInteger(index) || index < 0 || index > 255) ||
      new Set(Object.values(mapping)).size !== Object.keys(mapping).length) {
    throw new Error('Map distinct columns, including easting and northing.')
  }
  const result = rowCollector(format, data.length, options)
  for (const { row, values } of data) {
    result.add(row, () => {
      if (values.length > 256) throw new Error('The row exceeds 256 columns.')
      const read = (column: keyof Mapping) => field(values[mapping[column] ?? -1])
      const input: PointInput = {
        number: mapping.number === undefined ? 'IMP-' + row : read('number'),
        easting: read('easting'), northing: read('northing'), elevation: read('elevation'),
        description: read('description'), group: '', fix: 'unspecified', accuracy: '',
      }
      return { input, original: JSON.stringify(values) }
    })
  }
  return result.preview
}
