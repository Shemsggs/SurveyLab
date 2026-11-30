import 'fake-indexeddb/auto'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { SurveyLabDatabase } from '../../src/data/local/database'
import { ProjectRepository } from '../../src/data/local/projects'
import { exportBackup, restoreBackup } from '../../src/services/backup/project'
import { projectExport } from '../../src/services/export/project'
import { previewPointFile, type PreviewOptions } from '../../src/services/import/points'
import { readZip, safeXml } from '../../src/services/import/safe-files'

let db: SurveyLabDatabase
let repo: ProjectRepository
const options: PreviewOptions = { layout: 'PNEZD', header: true, delimiter: ',', custom: {}, known: [] }

beforeEach(() => { db = new SurveyLabDatabase(crypto.randomUUID()); repo = new ProjectRepository(db) })
afterEach(() => db.delete())

it('maps rows explicitly, reports duplicate IDs and preserves exact coordinate text', async () => {
  const source = new File(['point,north,east,elev,desc\nA,1500000.00,500000.5000,125.50,Corner\nA,3,4,,\nC,wrong,5,,'], 'survey.csv')
  const result = await previewPointFile(source, options)
  expect(result.rows[0]?.input).toMatchObject({ number: 'A', northing: '1500000.00', easting: '500000.5000' })
  expect(result.invalid).toBe(2)
  expect(result.errors.map((item) => item.row)).toEqual([3, 4])
})

it('round trips a backup, retains the imported file, and refuses a modified archive', async () => {
  const project = await repo.create({ name: 'CSV backup', notes: '', unit: 'm' })
  const text = 'point,north,east,elev,desc\nA,1500000,500000.5000,125.5,Corner'
  const file = new File([text], 'survey.csv', { type: 'text/csv' })
  const preview = await previewPointFile(file, options)
  await repo.savePoints(project.id, preview.rows.map(({ input, original }) => ({ input, original, source: 'import' })), 'm',
    { file, filename: file.name, format: 'csv' })
  const exported = await exportBackup(project.id, db)
  const restored = await restoreBackup(new File([exported], 'survey.surveylab'), db)
  expect(restored.id).not.toBe(project.id)
  expect((await repo.workspace(restored.id))?.points[0]).toMatchObject({ number: 'A', easting: 500000.5 })
  const source = await db.point_imports.where('projectId').equals(restored.id).first()
  expect(await source?.file.text()).toBe(text)
  const raw = await db.point_observations.where('projectId').equals(restored.id).first()
  expect(raw).toMatchObject({ importId: source?.id, input: { easting: '500000.5000' } })

  const archive = unzipSync(new Uint8Array(await exported.arrayBuffer()))
  expect(JSON.parse(strFromU8(archive['manifest.json']!))).toMatchObject({ version: 1 })
  archive['project.json'] = strToU8('{}')
  await expect(restoreBackup(new File([new Uint8Array(zipSync(archive))], 'damaged.surveylab'), db)).rejects.toThrow(/damaged/i)
  expect(await db.projects.count()).toBe(2)
})

it('preserves the UTM grid, original geodetic position, and GeoJSON bytes across a backup', async () => {
  const crsCode = 'EPSG:32651'
  const project = await repo.create({ name: 'UTM backup', notes: '', unit: 'm', crsCode })
  const feature = (name: string, coordinates: number[]) => ({
    type: 'Feature', properties: { name }, geometry: { type: 'Point', coordinates },
  })
  const text = JSON.stringify({ type: 'FeatureCollection', features: [feature('A', [121, 14.6, 27])] }, null, 2) + '\n'
  const file = new File([text], 'control.geojson', { type: 'application/geo+json' })
  const preview = await previewPointFile(file, { ...options, crsCode })
  expect(preview.invalid).toBe(0)
  await repo.savePoints(project.id, preview.rows.map((row) => ({ ...row, source: 'import' })), project,
    { file, filename: file.name, format: 'geojson' })
  const backup = await exportBackup(project.id, db)
  const archive = unzipSync(new Uint8Array(await backup.arrayBuffer()))
  expect(JSON.parse(strFromU8(archive['manifest.json']!))).toMatchObject({ version: 2 })
  const restored = await restoreBackup(new File([backup], 'control.surveylab'), db)
  expect(restored).toMatchObject({ crsCode, unit: 'm' })
  const [point] = (await repo.workspace(restored.id))!.points
  expect(point).toMatchObject({ number: 'A', elevation: null })
  expect(point!.easting).toBeCloseTo(284552.124736449, 3)
  expect(point!.northing).toBeCloseTo(1615033.1189925359, 3)
  const source = await db.point_imports.where('projectId').equals(restored.id).first()
  expect(await source?.file.text()).toBe(text)
  const raw = await db.point_observations.where('projectId').equals(restored.id).first()
  expect(raw).toMatchObject({ pointId: point!.id, importId: source?.id,
    sourcePosition: { crs: 'EPSG:4326', longitude: 121, latitude: 14.6 } })

  const wrongZone = new File([JSON.stringify(feature('B', [127, 14.6]))], 'outside.geojson')
  const outside = await previewPointFile(wrongZone, { ...options, crsCode })
  expect(outside.errors[0]?.reason).toMatch(/area|zone/i)
  const crossDatum = await previewPointFile(file, { ...options, crsCode: 'EPSG:3123' })
  expect(crossDatum.errors[0]?.reason).toMatch(/datum|operation/i)
})

it('protects spreadsheet exports and supports an XLSX round trip', async () => {
  const project = await repo.create({ name: 'Spreadsheet', notes: '', unit: 'm' })
  const source = new File(['point,north,east,elev,desc\n=1+2,1500000,-4.5,,  =2+2'], 'survey.csv')
  const preview = await previewPointFile(source, options)
  await repo.savePoints(project.id, preview.rows.map(({ input }) => ({ input })), 'm')
  const workspace = (await repo.workspace(project.id))!
  const csv = await projectExport(workspace, 'csv')
  const text = await csv.blob.text()
  expect(text).toContain("'=1+2")
  expect(text).toContain("'  =2+2")
  expect(text).toContain(',-4.5,')
  const excel = await projectExport(workspace, 'xlsx')
  const back = await previewPointFile(new File([excel.blob], 'points.xlsx'), { ...options, layout: 'PENZD' })
  expect(back.rows[0]?.input).toMatchObject({ number: '=1+2', easting: '-4.5' })
}, 30_000)

it('rejects declared DXF drawing units that differ from the project grid', async () => {
  const dxf = new File([[
    0, 'SECTION', 2, 'HEADER', 9, '$INSUNITS', 70, 2, 0, 'ENDSEC',
    0, 'SECTION', 2, 'ENTITIES', 0, 'POINT', 10, 4, 20, 8, 0, 'ENDSEC', 0, 'EOF',
  ].join('\n')], 'control.dxf')
  await expect(previewPointFile(dxf, { ...options, unit: 'm' })).rejects.toThrow(/drawing units/)
  const result = await previewPointFile(dxf, { ...options, unit: 'ft' })
  expect(result.rows[0]?.input).toMatchObject({ easting: '4', northing: '8' })
})

it('rejects XML declarations that can define external entities and unsafe ZIP entry names', () => {
  expect(() => safeXml('<!DOCTYPE kml SYSTEM "https://invalid.example"><kml/>')).toThrow(/DTD/)
  expect(() => readZip(zipSync({ '../points.xml': strToU8('<point/>') }))).toThrow(/unsafe/)
})
