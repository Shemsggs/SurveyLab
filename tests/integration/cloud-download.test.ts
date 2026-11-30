import { createClient } from '@supabase/supabase-js'
import { expect, it } from 'vitest'
import { sharedPointChanges } from '../../src/data/cloud/client'

it('downloads all revisions and deletions when the server returns short pages', async () => {
  const projectId = '10000000-0000-4000-8000-000000000001'
  const rows = [2, 5, 6].map((revision) => ({
    id: `10000000-0000-4000-8000-00000000000${revision}`,
    project_id: projectId, point_number: `P${revision}`, easting: 10, northing: 20,
    revision, deleted: revision === 5,
  }))
  const client = createClient('https://survey.invalid', 'test-key', {
    auth: { persistSession: false },
    global: { fetch: async (input) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith('/projects')) return Response.json({ server_sequence: 5 })
      const [lower, upper] = url.searchParams.getAll('revision').map((filter) => Number(filter.split('.')[1]))
      return Response.json(rows.filter((row) => row.revision > lower! && row.revision <= upper!).slice(0, 1))
    } },
  })

  await expect(sharedPointChanges(client, projectId, 1)).resolves.toEqual({ revision: 5, points: rows.slice(0, 2) })
})
