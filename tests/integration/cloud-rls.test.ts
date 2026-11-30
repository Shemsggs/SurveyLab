import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, expect, it } from 'vitest'

const owner = '10000000-0000-4000-8000-000000000001'
const editor = '10000000-0000-4000-8000-000000000002'
const viewer = '10000000-0000-4000-8000-000000000003'
const outsider = '10000000-0000-4000-8000-000000000004'
const point = '10000000-0000-4000-8000-000000000005'
const pg = new PGlite()

async function account(id: string) {
  await pg.exec('reset role; set role authenticated')
  await pg.query('select set_config($1, $2, false)', ['request.jwt.claim.sub', id])
}

beforeAll(async () => {
  await pg.exec("create role anon; create role authenticated; create schema auth; create table auth.users (id uuid primary key); " +
    "create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$; " +
    'grant usage on schema auth to authenticated, anon;')
  for (const id of [owner, editor, viewer, outsider]) await pg.query('insert into auth.users(id) values($1)', [id])
  await pg.exec(await readFile('supabase/migrations/20261130000100_project_points.sql', 'utf8'))
}, 15_000)

afterAll(() => pg.close())

it('enforces membership, base revisions, immutable raw text and idempotent retries in PostgreSQL', async () => {
  await account(owner)
  const { rows } = await pg.query<{ project: string }>("select public.create_project('Control', 'm') as project")
  const project = rows[0]!.project
  await pg.query("select public.set_project_member($1, $2, 'editor')", [project, editor])
  await pg.query("select public.set_project_member($1, $2, 'viewer')", [project, viewer])
  const initial = { kind: 'upsert', number: 'P1', easting: '500000.00010', northing: '1500000' }
  const upload = (change: object, base: number, mutation = crypto.randomUUID()) =>
    pg.query<{ result: { status: string; point: { revision: number; easting: number } } }>(
      'select public.apply_point_mutation($1,$2,$3,$4,$5) as result', [project, mutation, point, base, JSON.stringify(change)])

  await account(editor)
  const mutation = crypto.randomUUID()
  const first = (await upload(initial, 0, mutation)).rows[0]!.result
  expect(first).toMatchObject({ status: 'applied', point: { revision: 1, easting: 500000.0001 } })
  expect((await upload(initial, 0, mutation)).rows[0]?.result).toEqual(first)
  await account(owner)
  expect((await upload({ ...initial, easting: '500003' }, 0)).rows[0]?.result).toMatchObject({
    status: 'conflict', point: { revision: 1, easting: 500000.0001 },
  })
  expect((await upload({ ...initial, easting: '500003' }, 1)).rows[0]?.result.point.revision).toBe(2)
  expect((await pg.query<{ text: string }>("select original ->> 'easting' as text from public.point_observations order by revision")).rows)
    .toEqual([{ text: '500000.00010' }, { text: '500003' }])

  await account(viewer)
  expect((await pg.query('select point_number from public.survey_points')).rows).toEqual([{ point_number: 'P1' }])
  await expect(upload(initial, 2)).rejects.toThrow(/permission/)
  await expect(pg.query("update public.survey_points set easting = 0")).rejects.toThrow(/permission/)
  await expect(pg.query("select public.set_project_member($1,$2,'editor')", [project, outsider])).rejects.toThrow(/owner/)
  await account(outsider)
  expect((await pg.query('select * from public.projects')).rows).toEqual([])
  expect((await pg.query('select * from public.point_observations')).rows).toEqual([])
  await expect(upload(initial, 2)).rejects.toThrow(/permission/)
  await pg.exec('reset role; set role anon')
  await expect(pg.query('select * from public.survey_points')).rejects.toThrow(/permission/)
})
