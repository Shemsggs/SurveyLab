import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { deliverQueued, editConflict, queuePoint, queueProjectPoints, queuedPoints, resolveQueued, type CloudPoint } from '../../src/data/cloud/queue'
import { SurveyLabDatabase } from '../../src/data/local/database'
import { ProjectRepository } from '../../src/data/local/projects'

let db: SurveyLabDatabase
beforeEach(() => { db = new SurveyLabDatabase(crypto.randomUUID()) })
afterEach(() => db.delete())

it('retains drafts after interruption, isolates accounts, and rebases only after an explicit decision', async () => {
  const account = crypto.randomUUID()
  const outsider = crypto.randomUUID()
  const project = crypto.randomUUID()
  const point: CloudPoint = { id: crypto.randomUUID(), project_id: project, point_number: 'P1', easting: 10, northing: 3, revision: 2, deleted: false }
  const raw = { number: 'P1', easting: '20.000000', northing: '3' }
  await queuePoint(account, project, raw, point, db)
  const queued = (await queuedPoints(account, project, db))[0]!
  await expect(queuedPoints(outsider, project, db)).resolves.toEqual([])
  await expect(deliverQueued(account, project, vi.fn().mockRejectedValue(new Error('Offline')), db)).rejects.toThrow('Offline')
  expect((await queuedPoints(account, project, db))[0]?.entry.id).toBe(queued.entry.id)
  await deliverQueued(account, project, vi.fn().mockResolvedValue({ status: 'conflict', point: { ...point, easting: 30, revision: 3 } }), db)
  expect((await queuedPoints(account, project, db))[0]?.entry.state).toBe('conflict')
  await expect(resolveQueued(outsider, project, queued.entry.id, 'local', db)).rejects.toThrow(/account/)
  await resolveQueued(account, project, queued.entry.id, 'local', db)
  const rebased = (await queuedPoints(account, project, db))[0]!
  expect(rebased.entry.base).toBe(3)
  expect(rebased.entry.id).not.toBe(queued.entry.id)
  expect(rebased.draft.raw).toEqual(raw)
  await deliverQueued(account, project, vi.fn().mockResolvedValue({ status: 'applied', point: { ...point, easting: 20, revision: 4 } }), db)
  await expect(queuedPoints(account, project, db)).resolves.toEqual([])
  expect((await db.cloud_drafts.get(queued.draft.id))?.raw).toEqual(raw)
})

it('queues an explicit local copy and duplicates a conflict without altering the guest point', async () => {
  const account = crypto.randomUUID()
  const projectId = crypto.randomUUID()
  const repo = new ProjectRepository(db)
  const input = { name: 'Guest control', notes: '', unit: 'm' } as const
  const local = await repo.create(input)
  const projected = await repo.create({ ...input, crsCode: 'EPSG:32651' })
  const raw = { number: 'P1', easting: '20.00000', northing: '3' }
  await repo.savePoints(local.id, [{ input: { ...raw, description: '', elevation: '', group: '', fix: 'unspecified', accuracy: '' } }])
  await expect(queueProjectPoints(account, projectId, 'ft', local.id, db)).rejects.toThrow(/same linear unit/)
  await expect(queueProjectPoints(account, projectId, 'm', projected.id, db)).rejects.toThrow(/projected CRSs/i)
  await expect(queuedPoints(account, projectId, db)).resolves.toEqual([])
  await expect(queueProjectPoints(account, projectId, 'm', local.id, db)).resolves.toBe(1)
  const { entry, draft } = (await queuedPoints(account, projectId, db))[0]!
  const point: CloudPoint = { id: entry.pointId, project_id: projectId, point_number: 'P1', easting: 30, northing: 3,
    revision: 2, deleted: false }
  await deliverQueued(account, projectId, async () => ({ status: 'conflict', point }), db)
  await expect(editConflict(account, projectId, entry.id, raw, true, db)).rejects.toThrow(/distinct point ID/)
  await editConflict(account, projectId, entry.id, { ...raw, number: 'P2' }, true, db)
  const [duplicate] = await queuedPoints(account, projectId, db)
  expect(duplicate!.entry).toMatchObject({ base: 0, state: 'pending' })
  expect(duplicate!.entry.pointId).not.toBe(entry.pointId)
  expect(duplicate!.draft.raw).toMatchObject({ ...raw, number: 'P2' })
  expect((await db.cloud_drafts.get(draft.id))?.raw).toMatchObject({ number: 'P1', easting: '20' })
  expect((await repo.workspace(local.id))?.points).toEqual([expect.objectContaining({ number: 'P1', easting: 20 })])
  expect((await db.point_observations.where('projectId').equals(local.id).first())?.input.easting).toBe(raw.easting)
})
