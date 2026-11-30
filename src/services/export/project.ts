import Papa from 'papaparse'
import { strToU8, zipSync } from 'fflate'
import type { TraverseRun } from '../../data/local/database'
import { projectGrid, resolveVertices, type ProjectWorkspace } from '../../data/local/projects'
import { inverse } from '../../engine/coordinates'
import { transformHorizontal } from '../../engine/crs'
import { measurePolygon } from '../../engine/polygons'
import { dxfUnitCode } from '../dxf-units'

type Format = 'csv' | 'txt' | 'json' | 'xlsx' | 'dxf' | 'pdf' | 'svg' | 'png' | 'geojson'
export interface PointExportOptions {
  group?: string
  order?: 'PENZD' | 'PNEZD'
  decimals?: number
  delimiter?: ',' | ';' | '\t'
}

const fields = ['Point ID', 'Easting', 'Northing', 'Elevation', 'Description']
const utf8 = 'text/plain;charset=utf-8'
// eslint-disable-next-line no-control-regex -- Spreadsheet formula prefixes can follow ASCII whitespace or controls.
const formulaPrefix = /^[\u0000-\u0020]*[=+\-@]|^[\t\r\n]/u

function pointRows(workspace: ProjectWorkspace) {
  return workspace.points.map((point) => [point.number, point.easting, point.northing, point.elevation, point.description])
}

function exportDxf(workspace: ProjectWorkspace) {
  const header = [0, 'SECTION', 2, 'HEADER', 9, '$ACADVER', 1, 'AC1027', 9, '$INSUNITS', 70, dxfUnitCode[workspace.project.unit], 0, 'ENDSEC']
  const rows = workspace.points.flatMap((point) => [0, 'POINT', 8, 'SurveyPoints', 10, point.easting, 20, point.northing,
    ...(point.elevation === null ? [] : [30, point.elevation])])
  const dxf = [...header, 0, 'SECTION', 2, 'ENTITIES', ...rows, 0, 'ENDSEC', 0, 'EOF'].join('\r\n') + '\r\n'
  const sidecar = JSON.stringify({ version: 1, grid: projectGrid(workspace.project), axisOrder: ['easting', 'northing'],
    points: workspace.points.map(({ number, elevation }) => ({ number, hasElevation: elevation !== null })) }, null, 2)
  return zipSync({ 'points.dxf': strToU8(dxf), 'points.crs.json': strToU8(sidecar) })
}

// eslint-disable-next-line no-control-regex -- These literal ASCII controls are invalid in XML.
const escapeXml = (value: string) => value.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f<>&"']/g, (char) =>
  ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[char] ?? '')

function planDocument(workspace: ProjectWorkspace) {
  const lookup = new Map(workspace.points.map((point) => [point.id, point]))
  const layers = new Map(workspace.layers.filter((layer) => layer.visible).map((layer) => [layer.id, layer]))
  const shapes = workspace.plots.filter((plot) => layers.has(plot.layerId)).map((plot) => {
    const points = resolveVertices(plot.vertices, lookup)
    const color = layers.get(plot.layerId)!.color
    const radius = plot.kind === 'circle' ? inverse(projectGrid(workspace.project), points[0]!, points[1]!).distance : 0
    return { plot, points, radius, color }
  })
  let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity
  function bounds(x: number, y: number, radius = 0) {
    west = Math.min(west, x - radius); east = Math.max(east, x + radius)
    south = Math.min(south, y - radius); north = Math.max(north, y + radius)
  }
  for (const point of workspace.points) bounds(point.easting, point.northing)
  for (const { points, radius } of shapes) for (const point of points) bounds(point.easting, point.northing, radius)
  if (!Number.isFinite(west)) throw new Error('Add survey points or a draft shape before exporting a plan.')
  const scale = 660 / (Math.max(east - west, north - south) || 1)
  const step = 10 ** Math.floor(Math.log10(100 / scale))
  const x = (easting: number) => 70 + (easting - west) * scale
  const y = (northing: number) => 75 + (north - northing) * scale
  const geometry = shapes.map(({ plot, points, radius, color }) => {
    const first = points[0]!
    if (plot.kind === 'point' || plot.kind === 'circle') {
      return '<circle cx="' + x(first.easting) + '" cy="' + y(first.northing) + '" r="' + (plot.kind === 'point' ? 4 : radius * scale) +
        '" fill="' + (plot.kind === 'point' ? color : 'none') + '" stroke="' + color + '"/>'
    }
    const tag = plot.kind === 'polygon' ? 'polygon' : 'polyline'
    return '<' + tag + ' points="' + points.map((point) => x(point.easting) + ',' + y(point.northing)).join(' ') +
      '" fill="none" stroke="' + color + '" stroke-width="2"/>'
  }).join('')
  const markers = workspace.points.map((point) => '<circle cx="' + x(point.easting) + '" cy="' + y(point.northing) +
    '" r="3" fill="#065f46"/>' + (workspace.points.length <= 500 ?
      '<text x="' + (x(point.easting) + 6) + '" y="' + (y(point.northing) - 5) + '" font-size="11">' + escapeXml(point.number) + '</text>' : '')).join('')
  return '<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800">' +
    '<title>' + escapeXml(workspace.project.name) + '</title><rect width="800" height="800" fill="white"/>' +
    '<g font-family="sans-serif" fill="#172230"><text x="35" y="30" font-size="16">' + escapeXml(workspace.project.name) +
    '</text><text x="35" y="50" font-size="12">Draft plan · ' + (workspace.project.crsCode ?? 'Local grid') + ' · ' + workspace.project.unit +
    '</text><text x="745" y="45" font-size="12">↑ N</text><g>' + geometry + markers +
    '</g><path d="M70 765v6h' + step * scale + 'v-6" fill="none" stroke="#172230"/>' +
    '<text x="70" y="788" font-size="11">' + step + ' ' + workspace.project.unit + '</text></g></svg>'
}

async function planPng(svg: string) {
  const image = await createImageBitmap(new Blob([svg], { type: 'image/svg+xml' })).catch(async () => {
    const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
    try {
      const element = new Image()
      element.src = url
      await element.decode()
      return element
    } finally { URL.revokeObjectURL(url) }
  })
  const canvas = document.createElement('canvas')
  canvas.width = 800; canvas.height = 800
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Image export is unavailable in this browser.')
  context.drawImage(image, 0, 0)
  if ('close' in image) image.close()
  return new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) =>
    blob ? resolve(blob) : reject(new Error('PNG encoding failed.')), 'image/png'))
}

export async function projectExport(workspace: ProjectWorkspace, format: Format, traverses: readonly TraverseRun[] = [],
  options: PointExportOptions = {},
): Promise<{ blob: Blob; extension: string }> {
  if (options.group && ['csv', 'txt', 'json', 'xlsx', 'geojson'].includes(format)) {
    workspace = { ...workspace, points: workspace.points.filter((point) => point.group === options.group) }
  }
  const rows = pointRows(workspace)
  if (format === 'csv' || format === 'txt') {
    const decimals = options.decimals
    if (decimals !== undefined && (!Number.isInteger(decimals) || decimals < 0 || decimals > 12)) {
      throw new Error('Choose between 0 and 12 decimal places.')
    }
    const order = options.order === 'PNEZD' ? [0, 2, 1, 3, 4] : [0, 1, 2, 3, 4]
    const columns = order.map((index) => fields[index]!)
    const data = rows.map((row) => order.map((index) => {
      const cell = row[index]
      if (typeof cell === 'string' && formulaPrefix.test(cell)) return "'" + cell
      if (typeof cell === 'number' && decimals !== undefined) return cell.toFixed(decimals)
      return cell
    }))
    return { blob: new Blob([Papa.unparse({ fields: columns, data }, {
      delimiter: options.delimiter ?? (format === 'csv' ? ',' : '\t'),
    })], { type: utf8 }), extension: format }
  }
  if (format === 'geojson') {
    const code = workspace.project.crsCode
    if (!code) throw new Error('A WGS 84 projected project is required for GeoJSON export.')
    const features = workspace.points.map((point) => {
      const position = transformHorizontal(code, 'EPSG:4326', point).coordinate
      if (!('longitude' in position)) throw new Error('The project coordinates could not be exported to WGS 84.')
      return { type: 'Feature', geometry: { type: 'Point', coordinates: [position.longitude, position.latitude] },
        properties: { name: point.number, description: point.description, group: point.group } }
    })
    return { blob: new Blob([JSON.stringify({ type: 'FeatureCollection', features })], { type: 'application/geo+json' }), extension: format }
  }
  if (format === 'json') return { blob: new Blob([JSON.stringify([fields, ...rows])], { type: 'application/json' }), extension: format }
  if (format === 'dxf') return { blob: new Blob([new Uint8Array(exportDxf(workspace))], { type: 'application/zip' }), extension: 'dxf.zip' }
  if (format === 'svg' || format === 'png') {
    const svg = planDocument(workspace)
    return { blob: format === 'svg' ? new Blob([svg], { type: 'image/svg+xml' }) : await planPng(svg), extension: format }
  }
  if (format === 'xlsx') {
    const { Workbook } = await import('exceljs')
    const book = new Workbook()
    const sheet = book.addWorksheet('Points')
    sheet.addRow(fields)
    sheet.addRows(rows)
    const context = book.addWorksheet('Grid')
    context.addRows([['Coordinate reference', workspace.project.crsCode ?? 'Local grid'], ['Grid identifier', workspace.project.id], ['Linear unit', workspace.project.unit]])
    const buffer = await book.xlsx.writeBuffer()
    return { blob: new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), extension: format }
  }
  if (rows.length > 10_000) throw new Error('PDF reports support up to 10,000 points. Use CSV or Excel for the complete point table.')
  const { jsPDF } = await import('jspdf')
  const pdf = new jsPDF({ unit: 'mm' })
  let y = 18
  function line(value: string) {
    for (const part of pdf.splitTextToSize(value, 175) as string[]) {
      if (y > 278) { pdf.addPage(); y = 18 }
      pdf.text(part, 17, y)
      y += 5
    }
  }
  pdf.setFontSize(15)
  line(workspace.project.name)
  pdf.setFontSize(10)
  line('Draft survey report - pending professional verification')
  line((workspace.project.crsCode ?? 'Local grid ' + workspace.project.id) + ' | ' + workspace.project.unit + ' | ' + new Date().toISOString())
  line('SurveyLab planar engine | draft report format 1')
  if (rows.length || workspace.plots.some((plot) => workspace.layers.some((layer) => layer.visible && layer.id === plot.layerId))) {
    const image = await planPng(planDocument(workspace))
    pdf.addImage(new Uint8Array(await image.arrayBuffer()), 'PNG', 17, y + 3, 110, 110)
    y += 118
  }
  line('Grid coordinates (E, N, elevation)')
  for (const row of rows) line(row.map((item) => item ?? '').join(' | '))
  const lookup = new Map(workspace.points.map((point) => [point.id, point]))
  for (const plot of workspace.plots.filter((item) => item.kind === 'polygon')) {
    const measured = measurePolygon(projectGrid(workspace.project), resolveVertices(plot.vertices, lookup))
    line((plot.label || 'Boundary') + ' | Area ' + measured.area + ' square ' + workspace.project.unit +
      ' | Perimeter ' + measured.perimeter + ' ' + workspace.project.unit)
  }
  for (const run of traverses) {
    line('Traverse ' + run.raw.name + ' | ' + run.input.kind + ' | ' + run.input.method + ' | engine ' + run.version)
    line(run.output.closure ? 'Linear misclosure ' + run.output.closure.distance + ' ' + run.grid.unit : 'No independent endpoint closure')
    if (run.output.angular) line('Angular misclosure ' + run.output.angular.misclosure + ' degrees')
    line('Distance | Grid azimuth | Raw E | Raw N | Adjusted E | Adjusted N')
    for (const [index, leg] of run.output.raw.entries()) {
      const adjusted = run.output.adjusted?.[index]
      line([leg.distance, leg.azimuth, leg.end.easting, leg.end.northing, adjusted?.end.easting ?? '', adjusted?.end.northing ?? ''].join(' | '))
    }
  }
  return { blob: pdf.output('blob'), extension: 'pdf' }
}

export function download(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  // eslint-disable-next-line no-control-regex -- Download filenames must exclude control characters.
  link.download = filename.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}
