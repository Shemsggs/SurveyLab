import { z } from 'zod'
import { database, type SurveyLabDatabase } from '../local/database'
import { readPoint } from '../schemas/project'
import type { LinearUnit } from '../../engine/units'

export const cloudPointSchema = z.object({
  id: z.uuid(), project_id: z.uuid(), point_number: z.string(), easting: z.number(), northing: z.number(),
  revision: z.int().positive(), deleted: z.boolean(),
})
export type CloudPoint = z.infer<typeof cloudPointSchema>

const resultSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('applied'), point: cloudPointSchema }),
  z.object({ status: z.literal('conflict'), point: cloudPointSchema.nullable() }),
])

const rawSchema = z.strictObject({ number: z.string(), easting: z.string(), northing: z.string() })
export type CloudPointInput = z.infer<typeof rawSchema>

export interface CloudDraft {
  id: string
  accountId: string
  projectId: string
  pointId: string
  raw: CloudPointInput
  createdAt: string
}

export interface OutboxEntry {
  id: string
  draftId: string
  accountId: string
  projectId: string
  pointId: string
  base: number
  state: 'pending' | 'conflict'
  remote?: CloudPoint | null
}

function newDraft(accountId: string, projectId: string, raw: CloudPointInput, pointId: string, base: number) {
  rawSchema.parse(raw)
  readPoint({ ...raw, elevation: '', description: '', group: '', fix: 'unspecified', accuracy: '' })
  const draft: CloudDraft = { id: crypto.randomUUID(), accountId, projectId, pointId, raw, createdAt: new Date().toISOString() }
  const entry: OutboxEntry = { id: crypto.randomUUID(), draftId: draft.id, accountId, projectId, pointId, base, state: 'pending' }
  return { draft, entry }
}

export async function queuePoint(
  accountId: string, projectId: string, raw: CloudPointInput, expected?: CloudPoint, db: SurveyLabDatabase = database,
) {
  z.uuid().parse(accountId)
  z.uuid().parse(projectId)
  if (expected) {
    cloudPointSchema.parse(expected)
    if (expected.project_id !== projectId) throw new Error('The point belongs to a different shared project.')
  }
  const pointId = expected?.id ?? crypto.randomUUID()
  const { draft, entry } = newDraft(accountId, projectId, raw, pointId, expected?.revision ?? 0)
  await db.transaction('rw', [db.cloud_drafts, db.sync_outbox], async () => {
    if (await db.sync_outbox.where('[accountId+projectId+pointId]').equals([accountId, projectId, pointId]).count()) {
      throw new Error('Resolve or send the existing queued change for this point first.')
    }
    await db.cloud_drafts.add(draft)
    await db.sync_outbox.add(entry)
  })
}

export async function queueProjectPoints(
  accountId: string, projectId: string, unit: LinearUnit, sourceId: string, db: SurveyLabDatabase = database,
) {
  z.uuid().parse(accountId)
  z.uuid().parse(projectId)
  return db.transaction('rw', [db.projects, db.survey_points, db.cloud_drafts, db.sync_outbox], async () => {
    const source = await db.projects.get(sourceId)
    if (!source || source.status !== 'active' || source.crsCode || source.unit !== unit) {
      throw new Error('Choose an active local project with the same linear unit. Projected CRSs require their own shared workspace support.')
    }
    if (await db.sync_outbox.where('[accountId+projectId]').equals([accountId, projectId]).count()) {
      throw new Error('Send or resolve the existing queue before copying project points.')
    }
    const points = await db.survey_points.where('projectId').equals(source.id).toArray()
    if (!points.length) throw new Error('The local project has no working points to copy.')
    const rows = points.map((point) => newDraft(accountId, projectId, {
      number: point.number, easting: String(point.easting), northing: String(point.northing),
    }, crypto.randomUUID(), 0))
    await db.cloud_drafts.bulkAdd(rows.map(({ draft }) => draft))
    await db.sync_outbox.bulkAdd(rows.map(({ entry }) => entry))
    return points.length
  })
}

export async function queuedPoints(accountId: string, projectId: string, db: SurveyLabDatabase = database) {
  return db.transaction('r', [db.cloud_drafts, db.sync_outbox], async () => {
    const entries = await db.sync_outbox.where('[accountId+projectId]').equals([accountId, projectId]).toArray()
    const drafts = await db.cloud_drafts.bulkGet(entries.map(({ draftId }) => draftId))
    return entries.map((entry, index) => {
      const draft = drafts[index]
      if (draft?.accountId !== accountId || draft.projectId !== projectId || draft.pointId !== entry.pointId) {
        throw new Error('A queued draft no longer matches the signed-in account and project.')
      }
      return { entry, draft }
    }).sort((a, b) => a.draft.createdAt.localeCompare(b.draft.createdAt))
  })
}

export async function deliverQueued(
  accountId: string, projectId: string, send: (entry: OutboxEntry, draft: CloudDraft) => Promise<unknown>,
  db: SurveyLabDatabase = database,
) {
  const queue = await queuedPoints(accountId, projectId, db)
  for (const { entry, draft } of queue) {
    if (entry.state !== 'pending') continue
    const result = resultSchema.parse(await send(entry, draft))
    if (result.point && (result.point.project_id !== projectId || result.point.id !== entry.pointId)) {
      throw new Error('The server returned a point from a different project or mutation.')
    }
    await db.transaction('rw', db.sync_outbox, async () => {
      const latest = await db.sync_outbox.get(entry.id)
      if (!latest || latest.accountId !== accountId || latest.state !== 'pending') return
      if (result.status === 'applied') await db.sync_outbox.delete(entry.id)
      else await db.sync_outbox.update(entry.id, { state: 'conflict', remote: result.point })
    })
  }
}

export async function resolveQueued(
  accountId: string, projectId: string, mutationId: string, choice: 'local' | 'remote', db: SurveyLabDatabase = database,
) {
  await db.transaction('rw', db.sync_outbox, async () => {
    const entry = await db.sync_outbox.get(mutationId)
    if (entry?.accountId !== accountId || entry.projectId !== projectId || entry.state !== 'conflict') {
      throw new Error('This conflict is no longer available for the current account.')
    }
    await db.sync_outbox.delete(mutationId)
    if (choice === 'local') await db.sync_outbox.add({
      ...entry, id: crypto.randomUUID(), base: entry.remote?.revision ?? 0, state: 'pending', remote: undefined,
    })
  })
}

export async function discardPending(accountId: string, projectId: string, mutationId: string, db: SurveyLabDatabase = database) {
  await db.transaction('rw', db.sync_outbox, async () => {
    const entry = await db.sync_outbox.get(mutationId)
    if (entry?.accountId !== accountId || entry.projectId !== projectId || entry.state !== 'pending') {
      throw new Error('This queued edit is no longer available for the current account.')
    }
    await db.sync_outbox.delete(mutationId)
  })
}

export async function editConflict(
  accountId: string, projectId: string, mutationId: string, raw: CloudPointInput, duplicate: boolean,
  db: SurveyLabDatabase = database,
) {
  await db.transaction('rw', [db.sync_outbox, db.cloud_drafts], async () => {
    const entry = await db.sync_outbox.get(mutationId)
    if (entry?.accountId !== accountId || entry.projectId !== projectId || entry.state !== 'conflict') {
      throw new Error('This conflict is no longer available for the current account.')
    }
    if (duplicate && entry.remote && !entry.remote.deleted && raw.number.trim() === entry.remote.point_number) {
      throw new Error('Enter a distinct point ID to keep both coordinates.')
    }
    const { draft, entry: replacement } = newDraft(accountId, projectId, raw,
      duplicate ? crypto.randomUUID() : entry.pointId, duplicate ? 0 : entry.remote?.revision ?? 0)
    await db.cloud_drafts.add(draft)
    await db.sync_outbox.delete(mutationId)
    await db.sync_outbox.add(replacement)
  })
}
