import { z } from 'zod'
import { computeTraverse, type TraverseInput } from '../../engine/traverse'
import { validateProjectedPosition } from '../../engine/crs'
import type { PlanarGrid } from '../../engine/coordinates'
import { database, type SurveyLabDatabase, type TraverseRun } from './database'
import { assertCurrentGrid, projectGrid, type ExpectedGrid } from './projects'

export const traverseRawSchema = z.strictObject({
  name: z.string().trim().min(1).max(120),
  kind: z.enum(['open', 'closed', 'connecting']),
  method: z.enum(['none', 'bowditch', 'transit']),
  startEasting: z.string().max(100),
  startNorthing: z.string().max(100),
  endEasting: z.string().max(100),
  endNorthing: z.string().max(100),
  legs: z.string().max(100_000),
  angles: z.string().max(30_000),
})

export type TraverseRawInput = z.infer<typeof traverseRawSchema>

function readNumber(value: string, label: string): number {
  const text = value.trim()
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(text) || !Number.isFinite(Number(text)) ||
      (Number(text) === 0 && /[1-9]/.test(text.split(/e/i)[0] ?? ''))) {
    throw new Error(label + ' requires a finite, representable decimal number.')
  }
  return Number(text)
}

export function parseTraverse(source: TraverseRawInput): TraverseInput {
  const data = traverseRawSchema.parse(source)
  const start = { easting: readNumber(data.startEasting, 'Start easting'), northing: readNumber(data.startNorthing, 'Start northing') }
  const legs = data.legs.split(/\r?\n/).flatMap((line, index) => {
    if (!line.trim()) return []
    const [distance, azimuth, extra] = line.split(',')
    const label = 'Leg row ' + (index + 1)
    if (distance === undefined || azimuth === undefined || extra !== undefined) throw new Error(label + ' needs distance and azimuth separated by a comma.')
    return [{ distance: readNumber(distance, label), azimuth: readNumber(azimuth, label) }]
  })
  const base = { start, legs, method: data.method }
  if (data.kind === 'connecting') return { ...base, kind: data.kind, control: {
    easting: readNumber(data.endEasting, 'Control easting'), northing: readNumber(data.endNorthing, 'Control northing'),
  } }
  if (data.kind === 'closed') return { ...base, kind: data.kind,
    interiorAngles: data.angles.trim() ? data.angles.trim().split(/[\s,]+/).map((angle) => readNumber(angle, 'Interior angle')) : undefined }
  return { ...base, kind: data.kind }
}

export function calculateProjectTraverse(grid: PlanarGrid, input: TraverseInput) {
  validateProjectedPosition(grid, input.start)
  if (input.kind === 'connecting') validateProjectedPosition(grid, input.control)
  const output = computeTraverse(grid, input)
  for (const leg of output.raw) validateProjectedPosition(grid, leg.end)
  for (const leg of output.adjusted ?? []) validateProjectedPosition(grid, leg.end)
  return output
}

export async function saveTraverse(projectId: string, expected: ExpectedGrid, source: TraverseRawInput, db: SurveyLabDatabase = database) {
  const input = parseTraverse(source)
  return db.transaction('rw', [db.projects, db.traverse_runs], async () => {
    const project = await db.projects.get(projectId)
    if (project?.status !== 'active') throw new Error('Open an active project before saving a traverse.')
    assertCurrentGrid(project, expected)
    const grid = projectGrid(project)
    const output = calculateProjectTraverse(grid, input)
    const run: TraverseRun = {
      id: crypto.randomUUID(), projectId, raw: { ...source }, grid, input, output,
      version: 1, createdAt: new Date().toISOString(),
    }
    await db.traverse_runs.add(run)
    return run
  })
}
