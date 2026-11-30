import { Dexie, type EntityTable } from 'dexie'
import { z } from 'zod'
import type { PlanarGrid, PlanarPoint } from '../../engine/coordinates'
import type { TraverseInput, computeTraverse } from '../../engine/traverse'
import type { GeographicSource, LayerInput, PlotInput, PointInput, ProjectInput } from '../schemas/project'
import type { TraverseRawInput } from './traverses'
import type { CloudDraft, OutboxEntry } from '../cloud/queue'

const themeSchema = z.enum(['system', 'light', 'dark'])
export type Theme = z.infer<typeof themeSchema>

interface ThemeSetting {
  key: 'theme'
  value: Theme
}

export interface ProjectRecord extends ProjectInput {
  id: string
  revision: string
  status: 'active' | 'archived'
  updatedAt: string
}

interface ProjectEntity {
  id: string
  projectId: string
  revision: string
}

export interface PointRecord extends ProjectEntity, PlanarPoint {
  number: string
  elevation: number | null
  description: string
  group: string
  fix: PointInput['fix']
  accuracy: number | null
  source: 'manual' | 'import' | 'synthetic'
  observedAt: string
}

export interface PointObservation {
  id: string
  projectId: string
  pointId: string
  source: PointRecord['source']
  observedAt: string
  input: PointInput
  original?: string
  importId?: string
  sourcePosition?: GeographicSource
}

export interface PointImportSource {
  id: string
  projectId: string
  filename: string
  format: string
  createdAt: string
  file: Blob
}

export type LayerRecord = ProjectEntity & LayerInput
export type PlotRecord = ProjectEntity & PlotInput
export interface TraverseRun {
  id: string
  projectId: string
  version: 1
  raw: TraverseRawInput
  grid: PlanarGrid
  input: TraverseInput
  output: ReturnType<typeof computeTraverse>
  createdAt: string
}

type Change<Entity extends string, Record> = { entity: Entity; before: Record | null; after: Record | null }
export type ProjectChange = Change<'point', PointRecord> | Change<'layer', LayerRecord> | Change<'plot', PlotRecord>

export interface HistoryEntry {
  id?: number
  projectId: string
  state: 'applied' | 'undone'
  changes: ProjectChange[]
}

export class SurveyLabDatabase extends Dexie {
  local_settings!: EntityTable<ThemeSetting, 'key'>
  projects!: EntityTable<ProjectRecord, 'id'>
  survey_points!: EntityTable<PointRecord, 'id'>
  point_observations!: EntityTable<PointObservation, 'id'>
  plot_layers!: EntityTable<LayerRecord, 'id'>
  plot_features!: EntityTable<PlotRecord, 'id'>
  undo_history!: EntityTable<HistoryEntry, 'id'>
  traverse_runs!: EntityTable<TraverseRun, 'id'>
  point_imports!: EntityTable<PointImportSource, 'id'>
  cloud_drafts!: EntityTable<CloudDraft, 'id'>
  sync_outbox!: EntityTable<OutboxEntry, 'id'>

  constructor(name = 'surveylab') {
    super(name)
    this.version(1).stores({ local_settings: 'key' })
    this.version(2).stores({
      projects: 'id, status, updatedAt',
      survey_points: 'id, projectId, &[projectId+number]',
      point_observations: 'id, projectId, [projectId+pointId]',
      plot_layers: 'id, projectId',
      plot_features: 'id, projectId, [projectId+layerId]',
      undo_history: '++id, [projectId+state+id]',
    })
    this.version(3).stores({ traverse_runs: 'id, [projectId+createdAt]' })
    this.version(4).stores({ point_imports: 'id, projectId' })
    this.version(5).stores({
      cloud_drafts: 'id, [accountId+projectId]',
      sync_outbox: 'id, [accountId+projectId], &[accountId+projectId+pointId]',
    })
  }

  async readTheme(): Promise<Theme> {
    const setting = await this.local_settings.get('theme')
    return themeSchema.safeParse(setting?.value).data ?? 'system'
  }

  async saveTheme(theme: Theme): Promise<void> {
    await this.local_settings.put({ key: 'theme', value: themeSchema.parse(theme) })
  }
}

export const database = new SurveyLabDatabase()
