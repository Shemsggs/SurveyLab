import { Dexie } from 'dexie'
import { samePoint, validatePoint, type PlanarGrid, type PlanarPoint } from '../../engine/coordinates'
import { transformHorizontal, validateProjectedPosition } from '../../engine/crs'
import { measurePolygon } from '../../engine/polygons'
import {
  geographicSourceSchema, layerInputSchema, plotInputSchema, readPoint, validateProjectInput,
  type DraftVertex, type GeographicSource, type LayerInput, type PlotInput, type PointInput, type ProjectInput,
} from '../schemas/project'
import {
  database, type LayerRecord, type PlotRecord, type PointImportSource, type PointObservation, type PointRecord, type ProjectChange,
  type ProjectRecord, type SurveyLabDatabase,
} from './database'

const uuid = () => crypto.randomUUID()
const now = () => new Date().toISOString()

interface PointWrite {
  input: PointInput
  expected?: { id: string; revision: string }
  source?: PointRecord['source']
  original?: string
  sourcePosition?: GeographicSource
}

export type ExpectedGrid = ProjectRecord['unit'] | Pick<ProjectRecord, 'unit' | 'crsCode'>

export function sameProjectGrid(left: ExpectedGrid, right: Pick<ProjectRecord, 'unit' | 'crsCode'>) {
  return typeof left === 'string' ? left === right.unit : left.unit === right.unit && left.crsCode === right.crsCode
}

export function assertCurrentGrid(project: ProjectRecord, expected?: ExpectedGrid) {
  if (expected && !sameProjectGrid(expected, project)) {
    throw new Error('The project CRS or unit changed. Review your coordinates before saving.')
  }
}

export function projectGrid(project: ProjectRecord): PlanarGrid {
  if (project.crsCode) {
    if (project.unit !== 'm') throw new Error('This projected CRS requires metres.')
    return { kind: 'projected', id: project.id, code: project.crsCode, unit: 'm' }
  }
  return { kind: 'local', id: project.id, unit: project.unit }
}

export function validateSourcePosition(grid: PlanarGrid, point: PlanarPoint, source: GeographicSource) {
  const original = geographicSourceSchema.parse(source)
  if (grid.kind !== 'projected') throw new Error('Geographic imports require a supported projected CRS.')
  const computed = transformHorizontal(original.crs, grid.code, original).coordinate
  if (!('easting' in computed) || Math.abs(computed.easting - point.easting) > 1e-6 ||
      Math.abs(computed.northing - point.northing) > 1e-6) throw new Error('The geographic source does not match the stored grid position.')
}

export function pointInput(point: PointRecord): PointInput {
  return {
    number: point.number, easting: String(point.easting), northing: String(point.northing),
    elevation: point.elevation === null ? '' : String(point.elevation),
    description: point.description, group: point.group, fix: point.fix,
    accuracy: point.accuracy === null ? '' : String(point.accuracy),
  }
}

function isGroupOnlyEdit(input: PointInput, current: PointRecord) {
  const saved = pointInput(current)
  return input.number === saved.number && input.easting === saved.easting && input.northing === saved.northing &&
    input.elevation === saved.elevation && input.description === saved.description && input.fix === saved.fix &&
    input.accuracy === saved.accuracy
}

export function resolveVertices(vertices: readonly DraftVertex[], points: ReadonlyMap<string, PlanarPoint>): PlanarPoint[] {
  return vertices.map((vertex) => {
    const point = 'pointId' in vertex ? points.get(vertex.pointId) : vertex
    if (!point) throw new Error('A plot vertex refers to a missing point in this project.')
    validatePoint(point)
    return point
  })
}

export function validatePlot(grid: PlanarGrid, kind: PlotInput['kind'], points: readonly PlanarPoint[]) {
  const minimum = { point: 1, line: 2, polyline: 2, polygon: 3, circle: 2 }[kind]
  if (points.length < minimum || ((kind === 'point' || kind === 'line' || kind === 'circle') && points.length !== minimum)) {
    throw new Error('This plot tool needs a different number of vertices.')
  }
  if ((kind === 'line' || kind === 'polyline' || kind === 'circle') &&
      points.some((point, index) => index > 0 && samePoint(point, points[index - 1]!))) {
    throw new Error('Consecutive vertices must have distinct coordinates.')
  }
  for (const point of points) validateProjectedPosition(grid, point)
  if (kind === 'polygon') measurePolygon(grid, points)
}

export class ProjectRepository {
  constructor(private readonly db: SurveyLabDatabase) {}

  async list() {
    return this.db.projects.orderBy('updatedAt').reverse().toArray()
  }

  async create(input: ProjectInput) {
    const project: ProjectRecord = { ...validateProjectInput(input), id: uuid(), revision: uuid(), status: 'active', updatedAt: now() }
    const layer: LayerRecord = { id: uuid(), projectId: project.id, revision: uuid(), name: 'Survey lines', color: '#0d9068', visible: true }
    await this.db.transaction('rw', [this.db.projects, this.db.plot_layers], async () => {
      await this.db.projects.add(project)
      await this.db.plot_layers.add(layer)
    })
    return project
  }

  async createExample(points: readonly PointInput[]) {
    const { projects, survey_points, point_observations, plot_layers, plot_features, undo_history, point_imports } = this.db
    return this.db.transaction('rw', [projects, survey_points, point_observations, plot_layers, plot_features, undo_history, point_imports], async () => {
      const project = await this.create({ name: 'Synthetic rectangle', unit: 'm', notes: 'Synthetic practice coordinates.' })
      const records = await this.savePoints(project.id, points.map((input) => ({ input, source: 'synthetic' })), project.unit)
      const layer = await plot_layers.where('projectId').equals(project.id).first()
      if (!layer) throw new Error('The sample plot layer is missing.')
      await this.savePlot(project.id, { kind: 'polygon', label: 'Practice boundary', layerId: layer.id,
        vertices: records.map(({ id }) => ({ pointId: id })) })
      return project
    })
  }

  async update(expected: ProjectRecord, input: ProjectInput, status = expected.status) {
    const values = validateProjectInput(input)
    await this.db.transaction('rw', [this.db.projects, this.db.survey_points, this.db.plot_features, this.db.point_observations, this.db.traverse_runs], async () => {
      const current = await this.db.projects.get(expected.id)
      if (current?.revision !== expected.revision) throw new Error('The project changed in another tab. Reopen it before editing.')
      if ((current.unit !== values.unit || current.crsCode !== values.crsCode) && (
        await this.db.survey_points.where('projectId').equals(current.id).count() ||
        await this.db.point_observations.where('projectId').equals(current.id).count() ||
        await this.db.plot_features.where('projectId').equals(current.id).count() ||
        await this.db.traverse_runs.where('[projectId+createdAt]').between([current.id, Dexie.minKey], [current.id, Dexie.maxKey], true, true).count()
      )) throw new Error('The CRS and grid units are fixed once the project has coordinate records.')
      await this.db.projects.put({ ...current, ...values, crsCode: values.crsCode, status, revision: uuid(), updatedAt: now() })
    })
  }

  async duplicate(id: string) {
    const { projects, survey_points, plot_layers, plot_features, point_observations, traverse_runs, point_imports } = this.db
    return this.db.transaction('rw', [projects, survey_points, plot_layers, plot_features, point_observations, traverse_runs, point_imports], async () => {
      const source = await projects.get(id)
      if (!source) throw new Error('Project does not exist.')
      const project: ProjectRecord = {
        ...source, id: uuid(), revision: uuid(), name: source.name.slice(0, 113) + ' (copy)', status: 'active', updatedAt: now(),
      }
      const [points, layers, plots, observations, runs, imports] = await Promise.all([survey_points.where('projectId').equals(id).toArray(),
        plot_layers.where('projectId').equals(id).toArray(), plot_features.where('projectId').equals(id).toArray(),
        point_observations.where('projectId').equals(id).toArray(), traverse_runs.where('[projectId+createdAt]')
          .between([id, Dexie.minKey], [id, Dexie.maxKey], true, true).toArray(), point_imports.where('projectId').equals(id).toArray()])
      const pointIds = new Map([...points.map((p) => p.id), ...observations.map((o) => o.pointId)].map((oldId) => [oldId, uuid()]))
      const layerIds = new Map(layers.map((layer) => [layer.id, uuid()]))
      const importIds = new Map(imports.map((entry) => [entry.id, uuid()]))
      const identity = <T extends { id: string; projectId: string }>(record: T, newId: string) =>
        ({ ...record, id: newId, projectId: project.id, revision: uuid() })
      await projects.add(project)
      await survey_points.bulkAdd(points.map((point) => identity(point, pointIds.get(point.id)!)))
      await plot_layers.bulkAdd(layers.map((layer) => identity(layer, layerIds.get(layer.id)!)))
      await plot_features.bulkAdd(plots.map((plot) => ({
        ...identity(plot, uuid()), layerId: layerIds.get(plot.layerId)!,
        vertices: plot.vertices.map((vertex) => 'pointId' in vertex ? { pointId: pointIds.get(vertex.pointId)! } : vertex),
      })))
      await point_observations.bulkAdd(observations.map((observation) => ({
        ...observation, id: uuid(), projectId: project.id, pointId: pointIds.get(observation.pointId)!,
        importId: observation.importId ? importIds.get(observation.importId) : undefined,
      })))
      await point_imports.bulkAdd(imports.map((entry) => ({ ...entry, id: importIds.get(entry.id)!, projectId: project.id })))
      await traverse_runs.bulkAdd(runs.map((run) => ({
        ...run, id: uuid(), projectId: project.id, grid: projectGrid(project),
      })))
      return project
    })
  }

  async workspace(projectId: string) {
    const { projects, survey_points, plot_layers, plot_features, undo_history } = this.db
    return this.db.transaction('r', [projects, survey_points, plot_layers, plot_features, undo_history], async () => {
      const project = await projects.get(projectId)
      if (!project) return null
      const [points, layers, plots, undo, redo] = await Promise.all([
        survey_points.where('[projectId+number]').between([projectId, Dexie.minKey], [projectId, Dexie.maxKey], true, true).toArray(),
        plot_layers.where('projectId').equals(projectId).toArray(),
        plot_features.where('projectId').equals(projectId).toArray(),
        this.history(projectId, 'applied').last(),
        this.history(projectId, 'undone').first(),
      ])
      return { project, points, layers, plots, canUndo: !!undo, canRedo: !!redo }
    })
  }

  private history(projectId: string, state: 'applied' | 'undone') {
    return this.db.undo_history.where('[projectId+state+id]')
      .between([projectId, state, Dexie.minKey], [projectId, state, Dexie.maxKey], true, true)
  }

  private edit<T>(projectId: string, action: (project: ProjectRecord) => Promise<T>) {
    const { projects, survey_points, point_observations, plot_layers, plot_features, undo_history, point_imports } = this.db
    return this.db.transaction('rw', [projects, survey_points, point_observations, plot_layers, plot_features, undo_history, point_imports], async () => {
      const project = await projects.get(projectId)
      if (!project || project.status !== 'active') throw new Error('Open an active project before making changes.')
      return action(project)
    })
  }

  private async record(project: ProjectRecord, changes: ProjectChange[]) {
    await this.history(project.id, 'undone').delete()
    await this.db.undo_history.add({ projectId: project.id, state: 'applied', changes })
    await this.db.projects.update(project.id, { updatedAt: now() })
  }

  private async apply(change: ProjectChange, direction: 'before' | 'after') {
    switch (change.entity) {
      case 'point': {
        const record = change[direction]
        if (record) await this.db.survey_points.put({ ...record, revision: uuid() })
        else await this.db.survey_points.delete((change.before ?? change.after)!.id)
        break
      }
      case 'layer': {
        const record = change[direction]
        if (record) await this.db.plot_layers.put({ ...record, revision: uuid() })
        else await this.db.plot_layers.delete((change.before ?? change.after)!.id)
        break
      }
      case 'plot': {
        const record = change[direction]
        if (record) await this.db.plot_features.put({ ...record, revision: uuid() })
        else await this.db.plot_features.delete((change.before ?? change.after)!.id)
      }
    }
  }

  async moveHistory(projectId: string, direction: 'undo' | 'redo') {
    return this.edit(projectId, async (project) => {
      const undo = direction === 'undo'
      const history = this.history(projectId, undo ? 'applied' : 'undone')
      const entry = undo ? await history.last() : await history.first()
      if (entry?.id === undefined) return false
      const changes = undo ? entry.changes.slice().reverse() : entry.changes
      for (const change of changes) await this.apply(change, undo ? 'before' : 'after')
      await this.db.undo_history.update(entry.id, { state: undo ? 'undone' : 'applied' })
      await this.db.projects.update(project.id, { updatedAt: now() })
      return true
    })
  }

  private async checkLinkedPlots(project: ProjectRecord, changed: ReadonlySet<string>) {
    const plots = await this.db.plot_features.where('projectId').equals(project.id).toArray()
    const affected = plots.filter((plot) => plot.vertices.some((vertex) => 'pointId' in vertex && changed.has(vertex.pointId)))
    if (!affected.length) return
    const points = await this.db.survey_points.where('projectId').equals(project.id).toArray()
    const lookup = new Map(points.map((point) => [point.id, point]))
    for (const plot of affected) validatePlot(projectGrid(project), plot.kind, resolveVertices(plot.vertices, lookup))
  }

  async savePoints(projectId: string, writes: readonly PointWrite[], expectedGrid?: ExpectedGrid,
    importSource?: Pick<PointImportSource, 'filename' | 'format' | 'file'>) {
    if (!writes.length) throw new Error('Select at least one point.')
    const records = writes.map((write) => ({ ...write, point: readPoint(write.input) }))
    return this.edit(projectId, async (project) => {
      assertCurrentGrid(project, expectedGrid)
      const grid = projectGrid(project)
      const changes: ProjectChange[] = []
      const observations: PointObservation[] = []
      const seen = new Set<string>()
      const timestamp = now()
      const importId = importSource ? uuid() : undefined
      const [byIdResults, byNumberResults] = await Promise.all([
        this.db.survey_points.bulkGet(records.flatMap(({ expected }) => expected ? [expected.id] : [])),
        this.db.survey_points.where('[projectId+number]').anyOf(records.map(({ point }) => [projectId, point.number])).toArray(),
      ])
      const byId = new Map(byIdResults.flatMap((point) => point?.projectId === projectId ? [[point.id, point] as const] : []))
      const byNumber = new Map(byNumberResults.map((point) => [point.number, point]))
      const changedIds = new Set<string>()
      const updated: PointRecord[] = []
      for (const { expected, input, original, source, point, sourcePosition } of records) {
        const current = expected ? byId.get(expected.id) : undefined
        if (expected && current?.revision !== expected.revision) {
          throw new Error('A point changed in another tab. Reopen it before editing.')
        }
        if (seen.has(point.number) || (byNumber.has(point.number) && byNumber.get(point.number)?.id !== current?.id)) {
          throw new Error('A point with ID "' + point.number + '" already exists.')
        }
        if (current && changedIds.has(current.id)) throw new Error('A point appears twice in this edit.')
        seen.add(point.number)
        const groupOnly = current && source === undefined && original === undefined && !sourcePosition && !importId &&
          isGroupOnlyEdit(input, current)
        const added: PointRecord = groupOnly
          ? { ...current, group: point.group, revision: uuid() }
          : { ...point, id: current?.id ?? uuid(), projectId, revision: uuid(), observedAt: timestamp, source: source ?? 'manual' }
        if (!groupOnly) {
          validateProjectedPosition(grid, point)
          if (sourcePosition) validateSourcePosition(grid, point, sourcePosition)
          observations.push({ id: uuid(), pointId: added.id, projectId, input, original, observedAt: timestamp, source: added.source, importId, sourcePosition })
        }
        updated.push(added)
        changedIds.add(added.id)
        changes.push({ entity: 'point', before: current ?? null, after: added })
      }
      await this.db.survey_points.bulkPut(updated)
      if (observations.length) {
        await this.checkLinkedPlots(project, changedIds)
        await this.db.point_observations.bulkAdd(observations)
      }
      if (importId && importSource) await this.db.point_imports.add({ ...importSource, id: importId, projectId, createdAt: timestamp })
      await this.record(project, changes)
      return updated
    })
  }

  async removePoints(projectId: string, selected: readonly Pick<PointRecord, 'id' | 'revision'>[]) {
    if (!selected.length) throw new Error('Select at least one point.')
    return this.edit(projectId, async (project) => {
      const ids = [...new Set(selected.map((point) => point.id))]
      const points = await this.db.survey_points.bulkGet(ids)
      const expected = new Map(selected.map((point) => [point.id, point.revision]))
      const changes = points.map((point): ProjectChange => {
        if (!point || point.projectId !== projectId || point.revision !== expected.get(point.id)) {
          throw new Error('A selected point changed. Refresh your selection.')
        }
        return { entity: 'point', before: point, after: null }
      })
      await this.db.survey_points.bulkDelete(ids)
      try {
        await this.checkLinkedPlots(project, new Set(ids))
      } catch {
        throw new Error('Remove draft shapes that reference these points before deleting the points.')
      }
      await this.record(project, changes)
    })
  }

  async saveLayer(projectId: string, input: LayerInput, expected?: LayerRecord) {
    const values = layerInputSchema.parse(input)
    return this.edit(projectId, async (project) => {
      const before = expected ? await this.db.plot_layers.get(expected.id) : undefined
      if (expected && (before?.projectId !== projectId || before.revision !== expected.revision)) throw new Error('The layer changed. Choose it again.')
      const after: LayerRecord = { ...values, projectId, id: before?.id ?? uuid(), revision: uuid() }
      await this.db.plot_layers.put(after)
      await this.record(project, [{ entity: 'layer', before: before ?? null, after }])
      return after
    })
  }

  async savePlot(projectId: string, input: PlotInput, expectedGrid?: ExpectedGrid) {
    const values = plotInputSchema.parse(input)
    return this.edit(projectId, async (project) => {
      assertCurrentGrid(project, expectedGrid)
      const layer = await this.db.plot_layers.get(values.layerId)
      if (layer?.projectId !== projectId) throw new Error('Choose a layer in this project.')
      const ids = values.vertices.flatMap((vertex) => 'pointId' in vertex ? [vertex.pointId] : [])
      const records = await this.db.survey_points.bulkGet(ids)
      const lookup = new Map(records.flatMap((point) => point?.projectId === projectId ? [[point.id, point] as const] : []))
      validatePlot(projectGrid(project), values.kind, resolveVertices(values.vertices, lookup))
      const after: PlotRecord = { ...values, id: uuid(), projectId, revision: uuid() }
      await this.db.plot_features.add(after)
      await this.record(project, [{ entity: 'plot', before: null, after }])
      return after
    })
  }

  async removePlot(projectId: string, expected: PlotRecord) {
    return this.edit(projectId, async (project) => {
      const plot = await this.db.plot_features.get(expected.id)
      if (plot?.projectId !== projectId || plot.revision !== expected.revision) throw new Error('The shape changed. Choose it again.')
      await this.db.plot_features.delete(plot.id)
      await this.record(project, [{ entity: 'plot', before: plot, after: null }])
    })
  }
}

export type ProjectWorkspace = NonNullable<Awaited<ReturnType<ProjectRepository['workspace']>>>
export const projects = new ProjectRepository(database)
