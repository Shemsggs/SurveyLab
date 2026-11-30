import { strToU8, zipSync } from 'fflate'
import { Dexie } from 'dexie'
import { z } from 'zod'
import { database, type PointImportSource, type SurveyLabDatabase } from '../../data/local/database'
import { projectGrid, resolveVertices, validatePlot, validateSourcePosition } from '../../data/local/projects'
import { calculateProjectTraverse, parseTraverse, traverseRawSchema } from '../../data/local/traverses'
import { geographicSourceSchema, layerInputSchema, plotInputSchema, pointInputSchema, projectInputSchema, readPoint } from '../../data/schemas/project'
import { validatePoint } from '../../engine/coordinates'
import { validateProjectedPosition } from '../../engine/crs'
import { limitFile, maxFileBytes, readZip } from '../import/safe-files'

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
const payloadSchema = z.object({
  project: projectInputSchema.extend({ id: uuid, revision: uuid, status: z.enum(['active', 'archived']), updatedAt: date }),
  points: z.array(pointSchema).max(100_000),
  layers: z.array(layerInputSchema.extend(revisioned)).min(1).max(10_000),
  plots: z.array(plotInputSchema.extend(revisioned)).max(100_000),
  observations: z.array(z.object({ ...entity, pointId: uuid, observedAt: date, source: origin, input: pointInputSchema,
    original: z.string().max(maxFileBytes).optional(), importId: uuid.optional(), sourcePosition: geographicSourceSchema.optional() })).max(250_000),
  runs: z.array(z.object({ ...entity, version: z.literal(1), raw: traverseRawSchema, createdAt: date })).max(10_000),
  imports: z.array(z.object({ ...entity, filename: z.string().min(1).max(1024), format: z.string().min(1).max(32),
    createdAt: date, contentType: z.string().max(255) })).max(1000),
})
const manifestSchema = z.strictObject({
  format: z.literal('surveylab'), version: z.union([z.literal(1), z.literal(2)]),
  entries: z.array(z.strictObject({ name: z.string(), sha256: z.string().regex(/^[a-f0-9]{64}$/) })).min(1).max(1001),
})

async function digest(bytes: Uint8Array) {
  const hash = await crypto.subtle.digest('SHA-256', new Uint8Array(bytes))
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

const importPath = (id: string) => 'imports/' + id + '.bin'
const json = (bytes: Uint8Array) => JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)) as unknown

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
  if (data.imports.length > 1000) throw new Error('This project has too many source files for a single backup.')
  const content = strToU8(JSON.stringify({
    ...data,
    runs: data.runs.map(({ id, projectId, version, raw, createdAt }) => ({ id, projectId, version, raw, createdAt })),
    imports: data.imports.map(({ file, ...entry }) => ({ ...entry, contentType: file.type })),
  }))
  const expanded = data.imports.reduce((size, entry) => size + entry.file.size, content.length)
  if (expanded > 63 * 1024 * 1024) throw new Error('The project exceeds the expanded backup size limit.')
  const entries = new Map<string, Uint8Array>([['project.json', content]])
  for (const entry of data.imports) entries.set(importPath(entry.id), new Uint8Array(await entry.file.arrayBuffer()))
  const manifest = await Promise.all([...entries].map(async ([name, bytes]) => ({ name, sha256: await digest(bytes) })))
  entries.set('manifest.json', strToU8(JSON.stringify({ format: 'surveylab', version: data.project.crsCode ? 2 : 1, entries: manifest })))
  const bytes = zipSync(Object.fromEntries(entries))
  if (bytes.length > maxFileBytes) throw new Error('This project exceeds the 16 MiB backup file limit.')
  return new Blob([new Uint8Array(bytes)], { type: 'application/zip' })
}

export async function restoreBackup(file: File, db: SurveyLabDatabase = database) {
  limitFile(file)
  const files = readZip(new Uint8Array(await file.arrayBuffer()))
  const manifestBytes = files.get('manifest.json')
  const payload = files.get('project.json')
  if (!manifestBytes || !payload || manifestBytes.length > 250_000) throw new Error('This archive is missing its SurveyLab manifest or project.')
  const { entries, version } = manifestSchema.parse(json(manifestBytes))
  const names = new Set(entries.map((entry) => entry.name))
  if (names.size !== entries.length || names.size + 1 !== files.size || !names.has('project.json') || names.has('manifest.json')) {
    throw new Error('The manifest does not match the archive.')
  }
  for (const entry of entries) {
    const bytes = files.get(entry.name)
    if (!bytes || await digest(bytes) !== entry.sha256) throw new Error('A backup file is missing or damaged: ' + entry.name)
  }
  const data = payloadSchema.parse(json(payload))
  if (version === 1 && data.project.crsCode) throw new Error('A projected project needs a version 2 backup manifest.')
  const sourceGrid = projectGrid(data.project)
  const sourceId = data.project.id
  const pointIds = checkIds(data.points, sourceId)
  const layerIds = checkIds(data.layers, sourceId)
  const importIds = checkIds(data.imports, sourceId)
  checkIds(data.plots, sourceId)
  checkIds(data.observations, sourceId)
  checkIds(data.runs, sourceId)
  if (data.imports.length + 1 !== entries.length || data.imports.some((item) => !names.has(importPath(item.id)))) {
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
    ...entry, id: imports.get(entry.id)!, projectId, file: new Blob([new Uint8Array(files.get(importPath(entry.id))!)], { type: contentType }),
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
