import { Dexie } from 'dexie'
import { z } from 'zod'
import { database, type PointImportSource, type SurveyLabDatabase } from '../../data/local/database'
import { projectGrid, resolveVertices, validatePlot, validateSourcePosition } from '../../data/local/projects'
import { calculateProjectTraverse, parseTraverse, traverseRawSchema } from '../../data/local/traverses'
import { geographicSourceSchema, layerInputSchema, plotInputSchema, pointInputSchema, projectInputSchema, readPoint } from '../../data/schemas/project'
import { validatePoint } from '../../engine/coordinates'
import { validateProjectedPosition } from '../../engine/crs'
import { limitFile, maxFileBytes, readZip } from '../import/safe-files'
import { digest, packBackup, readJson, unpackBackup } from './container'

const uuid = z.uuid()
const date = z.iso.datetime()
const origin = z.enum(['manual', 'import', 'synthetic'])
const entity = { id: uuid, projectId: uuid }
const revisioned = { ...entity, revision: uuid }
const pointSchema = z.object({
  ...revisioned, easting: z.number(), northing: z.number(), elevation: z.number().nullable(),
  number: z.string().trim().min(1).max(64), description: z.string().max(500), group: z.string().max(80),
  fix: z.enum(['unspecified', 'fixed', 'float', 'autonomous']), accuracy: z.number().min(0).nullable(),
  source: origin, observedAt: date,
})
const observationSchema = z.object({ ...entity, pointId: uuid, observedAt: date, source: origin, input: pointInputSchema,
  original: z.string().optional(), importId: uuid.optional(), sourcePosition: geographicSourceSchema.optional() })
const payloadSchema = z.object({
  project: projectInputSchema.extend({ id: uuid, revision: uuid, status: z.enum(['active', 'archived']), updatedAt: date }),
  points: z.array(pointSchema),
  layers: z.array(layerInputSchema.extend(revisioned)),
  plots: z.array(plotInputSchema.extend(revisioned)),
  observations: z.array(observationSchema),
  runs: z.array(z.object({ ...entity, version: z.literal(1), raw: traverseRawSchema, createdAt: date })),
  imports: z.array(z.object({ ...entity, filename: z.string().min(1), format: z.string().min(1).max(32),
    createdAt: date, contentType: z.string() })),
})
const legacyPayloadSchema = payloadSchema.extend({
  points: payloadSchema.shape.points.max(100_000),
  layers: payloadSchema.shape.layers.min(1).max(10_000),
  plots: payloadSchema.shape.plots.max(100_000),
  observations: z.array(observationSchema.extend({ original: z.string().max(maxFileBytes).optional() })).max(250_000),
  runs: payloadSchema.shape.runs.max(10_000),
  imports: z.array(payloadSchema.shape.imports.element.extend({
    filename: z.string().min(1).max(1024), contentType: z.string().max(255),
  })).max(1000),
})
const manifestSchema = z.strictObject({
  format: z.literal('surveylab'), version: z.union([z.literal(1), z.literal(2)]),
  entries: z.array(z.strictObject({ name: z.string(), sha256: z.string().regex(/^[a-f0-9]{64}$/) })).min(1).max(1001),
})

const importPath = (id: string) => 'imports/' + id + '.bin'
const blockPath = (table: string, index: number) => table + '/' + index + '.json'

function writeRows(files: Map<string, Blob>, table: string, rows: readonly unknown[]) {
  let index = 0
  let content: string[] = []
  let characters = 0
  function flush() {
    files.set(blockPath(table, index++), new Blob(['[', ...content, ']']))
    content = []
    characters = 0
  }
  for (const row of rows) {
    const encoded = JSON.stringify(row)
    if (content.length && (content.length >= 1_000 || characters + encoded.length > 512 * 1024)) flush()
    if (content.length) content.push(',')
    content.push(encoded)
    characters += encoded.length + 1
  }
  if (content.length) flush()
}

async function readRows<T>(files: Map<string, Blob>, table: string, schema: z.ZodType<T[]>) {
  const rows: T[] = []
  for (let index = 0; ; index += 1) {
    const name = blockPath(table, index)
    const block = files.get(name)
    if (!block) return rows
    files.delete(name)
    for (const row of schema.parse(await readJson(block))) rows.push(row)
  }
}

function checkIds(records: readonly { id: string; projectId: string }[], projectId: string) {
  const ids = new Set(records.map((record) => record.id))
  if (ids.size !== records.length || records.some((record) => record.projectId !== projectId)) {
    throw new Error('The backup contains duplicate or cross-project references.')
  }
  return ids
}

export async function exportBackup(projectId: string, db: SurveyLabDatabase = database) {
  const { projects, survey_points, plot_layers, plot_features, point_observations, traverse_runs, point_imports } = db
  const data = await db.transaction('r', [projects, survey_points, plot_layers, plot_features, point_observations, traverse_runs, point_imports], async () => {
    const project = await projects.get(projectId)
    if (!project) throw new Error('This project no longer exists.')
    const [points, layers, plots, observations, runs, imports] = await Promise.all([
      survey_points.where('projectId').equals(projectId).toArray(), plot_layers.where('projectId').equals(projectId).toArray(),
      plot_features.where('projectId').equals(projectId).toArray(), point_observations.where('projectId').equals(projectId).toArray(),
      traverse_runs.where('[projectId+createdAt]').between([projectId, Dexie.minKey], [projectId, Dexie.maxKey], true, true).toArray(),
      point_imports.where('projectId').equals(projectId).toArray(),
    ])
    return { project, points, layers, plots, observations, runs, imports }
  })
  const files = new Map<string, Blob>([['project.json', new Blob([JSON.stringify(data.project)])]])
  writeRows(files, 'points', data.points)
  writeRows(files, 'layers', data.layers)
  writeRows(files, 'plots', data.plots)
  writeRows(files, 'observations', data.observations)
  writeRows(files, 'runs', data.runs.map(({ id, projectId, version, raw, createdAt }) => ({ id, projectId, version, raw, createdAt })))
  writeRows(files, 'sources', data.imports.map(({ file, ...entry }) => ({ ...entry, contentType: file.type })))
  for (const entry of data.imports) files.set(importPath(entry.id), entry.file)
  return packBackup(files)
}

async function readLegacyBackup(file: File) {
  limitFile(file)
  const zip = readZip(new Uint8Array(await file.arrayBuffer()))
  const files = new Map([...zip].map(([name, bytes]) => [name, new Blob([new Uint8Array(bytes)])]))
  const manifest = files.get('manifest.json')
  const payload = files.get('project.json')
  if (!manifest || !payload || manifest.size > 250_000) throw new Error('This archive is missing its SurveyLab manifest or project.')
  const { entries, version } = manifestSchema.parse(await readJson(manifest))
  const names = new Set(entries.map((entry) => entry.name))
  if (names.size !== entries.length || names.size + 1 !== files.size || !names.has('project.json') || names.has('manifest.json')) {
    throw new Error('The manifest does not match the archive.')
  }
  for (const entry of entries) {
    const blob = files.get(entry.name)
    if (!blob || await digest(await blob.arrayBuffer()) !== entry.sha256) throw new Error('A backup file is missing or damaged: ' + entry.name)
  }
  const data = legacyPayloadSchema.parse(await readJson(payload))
  if (version === 1 && data.project.crsCode) throw new Error('A projected project needs a version 2 backup manifest.')
  files.delete('manifest.json')
  files.delete('project.json')
  return { data, files }
}

async function readBackup(file: File) {
  const files = await unpackBackup(file)
  if (!files) return readLegacyBackup(file)
  const header = files.get('project.json')
  if (!header) throw new Error('The backup is missing its project record.')
  files.delete('project.json')
  const fields = payloadSchema.shape
  const data = {
    project: fields.project.parse(await readJson(header)),
    points: await readRows(files, 'points', fields.points),
    layers: await readRows(files, 'layers', fields.layers),
    plots: await readRows(files, 'plots', fields.plots),
    observations: await readRows(files, 'observations', fields.observations),
    runs: await readRows(files, 'runs', fields.runs),
    imports: await readRows(files, 'sources', fields.imports),
  }
  return { data, files }
}

export async function restoreBackup(file: File, db: SurveyLabDatabase = database) {
  const { data, files } = await readBackup(file)
  if (!data.layers.length) throw new Error('The backup is missing its plot layers.')
  const sourceGrid = projectGrid(data.project)
  const sourceId = data.project.id
  const pointIds = checkIds(data.points, sourceId)
  const layerIds = checkIds(data.layers, sourceId)
  const importIds = checkIds(data.imports, sourceId)
  checkIds(data.plots, sourceId)
  checkIds(data.observations, sourceId)
  checkIds(data.runs, sourceId)
  if (data.imports.length !== files.size || data.imports.some((item) => !files.has(importPath(item.id)))) {
    throw new Error('The backup source file references are incomplete.')
  }
  if (new Set(data.points.map((point) => point.number)).size !== data.points.length) throw new Error('The backup contains duplicate point IDs.')
  const lookup = new Map(data.points.map((point) => [point.id, point]))
  for (const point of data.points) {
    validatePoint(point)
    validateProjectedPosition(sourceGrid, point)
  }
  for (const plot of data.plots) {
    if (!layerIds.has(plot.layerId) || plot.vertices.some((vertex) => 'pointId' in vertex && !pointIds.has(vertex.pointId))) {
      throw new Error('A draft shape refers to a missing point or layer.')
    }
    validatePlot(sourceGrid, plot.kind, resolveVertices(plot.vertices, lookup))
  }
  for (const row of data.observations) {
    if (row.importId && !importIds.has(row.importId)) throw new Error('A raw observation refers to a missing source file.')
    const original = readPoint(row.input)
    validateProjectedPosition(sourceGrid, original)
    if (row.sourcePosition) validateSourcePosition(sourceGrid, original, row.sourcePosition)
  }
  // Deleted points can have retained raw observations. Give those IDs their own mapping too.
  const ids = new Map([...new Set([...pointIds, ...data.observations.map((row) => row.pointId)])].map((id) => [id, crypto.randomUUID()]))
  const layers = new Map([...layerIds].map((id) => [id, crypto.randomUUID()]))
  const imports = new Map([...importIds].map((id) => [id, crypto.randomUUID()]))
  const projectId = crypto.randomUUID()
  const project = { ...data.project, id: projectId, revision: crypto.randomUUID(), status: 'active' as const, updatedAt: new Date().toISOString() }
  const grid = projectGrid(project)
  const traverses = data.runs.map((run) => {
    const input = parseTraverse(run.raw)
    return { ...run, id: crypto.randomUUID(), projectId, grid, input, output: calculateProjectTraverse(grid, input) }
  })
  const sources: PointImportSource[] = data.imports.map(({ contentType, ...entry }) => ({
    ...entry, id: imports.get(entry.id)!, projectId, file: files.get(importPath(entry.id))!.slice(0, undefined, contentType),
  }))
  const revision = () => crypto.randomUUID()
  await db.transaction('rw', [db.projects, db.survey_points, db.point_observations, db.plot_layers, db.plot_features, db.traverse_runs, db.point_imports], async () => {
    await db.projects.add(project)
    await db.survey_points.bulkAdd(data.points.map((point) => ({ ...point, projectId, id: ids.get(point.id)!, revision: revision() })))
    await db.plot_layers.bulkAdd(data.layers.map((layer) => ({ ...layer, projectId, id: layers.get(layer.id)!, revision: revision() })))
    await db.plot_features.bulkAdd(data.plots.map((plot) => ({
      ...plot, projectId, id: crypto.randomUUID(), revision: revision(), layerId: layers.get(plot.layerId)!,
      vertices: plot.vertices.map((vertex) => 'pointId' in vertex ? { pointId: ids.get(vertex.pointId)! } : vertex),
    })))
    await db.point_imports.bulkAdd(sources)
    await db.point_observations.bulkAdd(data.observations.map((row) => ({
      ...row, id: crypto.randomUUID(), projectId, pointId: ids.get(row.pointId)!, importId: row.importId ? imports.get(row.importId) : undefined,
    })))
    await db.traverse_runs.bulkAdd(traverses)
  })
  return project
}
