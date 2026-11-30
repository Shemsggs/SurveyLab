import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { linearUnits } from '../schemas/project'
import { cloudPointSchema, type CloudDraft, type OutboxEntry } from './queue'

export const sharedProjectSchema = z.object({ id: z.uuid(), name: z.string(), owner_id: z.uuid(), unit: z.enum(linearUnits) })
export type SharedProject = z.infer<typeof sharedProjectSchema>

export function cloudClient() {
  const url = import.meta.env.VITE_SUPABASE_URL
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (import.meta.env.VITE_ENABLE_CLOUD_SYNC !== 'true' || typeof url !== 'string' ||
      typeof key !== 'string' || !key.startsWith('sb_publishable_')) return null
  try {
    const endpoint = new URL(url)
    if ((endpoint.protocol !== 'https:' && !(endpoint.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(endpoint.hostname))) ||
      !!endpoint.username || !!endpoint.password || endpoint.pathname !== '/' || !!endpoint.search || !!endpoint.hash) return null
    return createClient(endpoint.origin, key, { auth: { persistSession: false } })
  } catch { return null }
}

export async function sharedProjects(client: SupabaseClient) {
  const { data, error } = await client.from('projects').select('id,name,owner_id,unit').order('name')
  if (error) throw new Error(error.message)
  return z.array(sharedProjectSchema).parse(data)
}

export async function sharedPointChanges(client: SupabaseClient, projectId: string, after = 0) {
  const { data: head, error: headError } = await client.from('projects').select('server_sequence').eq('id', projectId).single()
  if (headError) throw new Error(headError.message)
  const revision = z.object({ server_sequence: z.int().nonnegative() }).parse(head).server_sequence
  if (revision < after) throw new Error('The server revision is older than the current project snapshot.')
  const points: z.infer<typeof cloudPointSchema>[] = []
  for (let cursor = after; cursor < revision;) {
    const { data, error } = await client.from('survey_points').select('id,project_id,point_number,easting,northing,revision,deleted')
      .eq('project_id', projectId).gt('revision', cursor).lte('revision', revision).order('revision').limit(1000)
    if (error) throw new Error(error.message)
    const page = z.array(cloudPointSchema).parse(data)
    const last = page.at(-1)
    if (!last) break
    points.push(...page)
    cursor = last.revision
  }
  return { revision, points }
}

export async function uploadPoint(client: SupabaseClient, entry: OutboxEntry, draft: CloudDraft) {
  const { data: auth } = await client.auth.getSession()
  if (auth.session?.user.id !== entry.accountId) throw new Error('Sign in to the account that owns this queued edit.')
  const { data, error } = await client.rpc('apply_point_mutation', {
    p_project: entry.projectId, p_mutation: entry.id, p_point: entry.pointId, p_base: entry.base,
    p_change: { ...draft.raw, kind: 'upsert' },
  })
  if (error) throw new Error(error.message)
  return data as unknown
}
