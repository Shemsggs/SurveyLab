import 'fake-indexeddb/auto'
import { afterEach, expect, it, vi } from 'vitest'
import { deliverQueued, queuePoint, queuedPoints, resolveQueued, type CloudPoint } from '../../src/data/cloud/queue'
import { SurveyLabDatabase } from '../../src/data/local/database'

const db = new SurveyLabDatabase(crypto.randomUUID())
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
