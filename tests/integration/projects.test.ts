import 'fake-indexeddb/auto'
import { Dexie } from 'dexie'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SurveyLabDatabase, type PointRecord } from '../../src/data/local/database'
import { pointInput, ProjectRepository } from '../../src/data/local/projects'
import type { PointInput } from '../../src/data/schemas/project'

const fields = (number: string, easting = '500000.0300', northing = '1500000'): PointInput =>
  ({ number, easting, northing, elevation: '', description: '', group: '', fix: 'unspecified', accuracy: '' })
const input = { name: 'Boundary test', notes: '', unit: 'm' } as const

describe('local projects', () => {
  let db: SurveyLabDatabase
  let repo: ProjectRepository

  beforeEach(() => {
    db = new SurveyLabDatabase(crypto.randomUUID())
    repo = new ProjectRepository(db)
  })

  afterEach(() => db.delete())

  it('upgrades the old appearance database without losing settings', async () => {
    const old = new Dexie(db.name)
    old.version(1).stores({ local_settings: 'key' })
    await old.table('local_settings').add({ key: 'theme', value: 'dark' })
    old.close()
    await expect(db.readTheme()).resolves.toBe('dark')
    await expect(repo.create(input)).resolves.toMatchObject(input)
  })

  it('retains raw submissions across edits, undo, redo and removal', async () => {
    const project = await repo.create(input)
    const [point] = await repo.savePoints(project.id, [{ input: fields('A') }])
    const [edited] = await repo.savePoints(project.id, [{ expected: point!, input: fields('A', '500003.0100') }])
    await expect(repo.savePoints(project.id, [{ expected: point!, input: fields('A') }])).rejects.toThrow(/changed/)
    await repo.moveHistory(project.id, 'undo')
    expect((await repo.workspace(project.id))?.points[0]?.easting).toBe(500000.03)
    await repo.moveHistory(project.id, 'redo')
    const restored = (await repo.workspace(project.id))?.points[0]
    expect(restored?.easting).toBe(edited?.easting)
    await repo.removePoints(project.id, [restored!])
    expect((await repo.workspace(project.id))?.points).toEqual([])
    await expect(repo.update(project, { ...input, unit: 'ft' })).rejects.toThrow(/fixed/)
    const observations = await db.point_observations.where('projectId').equals(project.id).toArray()
    expect(observations.map((observation) => observation.input.easting).sort()).toEqual(['500000.0300', '500003.0100'])
  })

  it('retains imported observations while grouping points and rejects a stale batch atomically', async () => {
    const project = await repo.create(input)
    const [first, second] = await repo.savePoints(project.id, [
      { input: fields('A'), source: 'import', original: 'A,500000.0300,1500000' },
      { input: { ...fields('B', '500003'), group: 'Control' }, source: 'import', original: 'B,500003,1500000' },
    ])
    const readObservations = () => db.point_observations.where('projectId').equals(project.id).toArray()
    const raw = await readObservations()
    const group = (points: PointRecord[], name: string) => repo.savePoints(project.id,
      points.map((point) => ({ expected: point, input: { ...pointInput(point), group: name } })), project)
    const [groupedFirst, groupedSecond] = await group([first!, second!], '  Control  ')
    const withAnyRevision = (point: PointRecord) => ({ ...point, revision: expect.any(String) })
    expect(groupedFirst).toEqual({ ...withAnyRevision(first!), group: 'Control' })
    expect(groupedSecond).toEqual(withAnyRevision(second!))
    expect(groupedFirst?.revision).not.toBe(first?.revision)
    expect(await readObservations()).toEqual(raw)

    await expect(group([groupedSecond!, first!], 'Stale')).rejects.toThrow(/changed/)
    expect((await repo.workspace(project.id))?.points).toEqual([groupedFirst, groupedSecond])
    await repo.moveHistory(project.id, 'undo')
    expect((await repo.workspace(project.id))?.points).toEqual([first!, second!].map(withAnyRevision))
    await repo.moveHistory(project.id, 'redo')
    expect((await repo.workspace(project.id))?.points).toEqual([groupedFirst!, groupedSecond!].map(withAnyRevision))
    expect(await readObservations()).toEqual(raw)
  })

  it('rejects duplicate or foreign coordinates atomically and duplicates linked shapes with fresh IDs', async () => {
    const project = await repo.create(input)
    const other = await repo.create(input)
    const [first, second] = await repo.savePoints(project.id, [{ input: fields('A', '0') }, { input: fields('B', '15') }])
    await expect(repo.savePoints(project.id, [{ input: fields('C') }, { input: fields('B') }])).rejects.toThrow(/exists/)
    expect((await repo.workspace(project.id))?.points).toHaveLength(2)
    const layer = (await repo.workspace(project.id))!.layers[0]!
    const line = { kind: 'line', label: 'Control', layerId: layer.id, vertices: [{ pointId: first!.id }, { pointId: second!.id }] } as const
    await expect(repo.savePlot(other.id, { ...line, vertices: [...line.vertices] })).rejects.toThrow(/layer/)
    const otherLayer = (await repo.workspace(other.id))!.layers[0]!
    await expect(repo.savePlot(other.id, { ...line, layerId: otherLayer.id, vertices: [...line.vertices] })).rejects.toThrow(/missing point/)
    await repo.savePlot(project.id, { ...line, vertices: [...line.vertices] })
    await expect(repo.removePoints(project.id, [first!])).rejects.toThrow(/reference/)
    await expect(repo.savePoints(project.id, [{ expected: first!, input: fields('A', '15') }])).rejects.toThrow(/distinct/)
    const copy = await repo.duplicate(project.id)
    const copyData = (await repo.workspace(copy.id))!
    expect(copyData.plots[0]?.vertices).toEqual(copyData.points.map((point) => ({ pointId: point.id })))
    expect(copyData.points[0]?.id).not.toBe(first?.id)
    expect(await db.point_observations.where('projectId').equals(copy.id).count()).toBe(2)
  })

  it('keeps the projected CRS fixed while working points or raw observations exist', async () => {
    const project = await repo.create({ ...input, crsCode: 'EPSG:3123' })
    const [point] = await repo.savePoints(project.id, [{ input: fields('A') }], project)
    await expect(repo.update(project, input)).rejects.toThrow(/CRS.*fixed/)
    await repo.removePoints(project.id, [point!])
    expect((await repo.workspace(project.id))?.points).toEqual([])
    await expect(repo.update(project, input)).rejects.toThrow(/CRS.*fixed/)
  })
})
