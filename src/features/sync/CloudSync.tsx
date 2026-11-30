import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { useLiveQuery } from 'dexie-react-hooks'
import { useEffect, useState, type FormEvent } from 'react'
import { cloudClient, sharedPointChanges, sharedProjects, uploadPoint, type SharedProject } from '../../data/cloud/client'
import { deliverQueued, discardPending, editConflict, queuePoint, queueProjectPoints, queuedPoints, resolveQueued, type CloudPoint } from '../../data/cloud/queue'
import { projects } from '../../data/local/projects'
import { linearUnits } from '../../data/schemas/project'
import { readFormText, useProjectAction } from '../projects/ProjectRoutes'

const client = cloudClient()

function AccountForm({ api }: { api: SupabaseClient }) {
  const action = useProjectAction()
  const [registration, setRegistration] = useState(false)
  const [message, setMessage] = useState('')

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const email = readFormText(form, 'email')
    const password = readFormText(form, 'password')
    setMessage('')
    void action.run(async () => {
      const response = registration ? await api.auth.signUp({ email, password }) : await api.auth.signInWithPassword({ email, password })
      if (response.error) throw new Error(response.error.message)
      if (registration && !response.data.session) setMessage('Check your email for account confirmation before signing in.')
    })
  }
  return <section className="work-panel work-content">
    <h2>{registration ? 'Create an account' : 'Sign in to cloud sync'}</h2>
    <form className="work-form" onSubmit={submit}>
      <label>Email<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
      <label>Password<input name="password" type="password" minLength={8} maxLength={256}
        autoComplete={registration ? 'new-password' : 'current-password'} required /></label>
      <div className="form-wide work-actions">
        <button className="work-button primary" disabled={action.pending}>{registration ? 'Register' : 'Sign in'}</button>
        <button className="work-button" disabled={action.pending} type="button" onClick={() => {
          setMessage(''); setRegistration((current) => !current)
        }}>{registration ? 'Use an existing account' : 'Create an account'}</button>
      </div>
    </form>
    {message && <p role="status">{message}</p>}
    {action.error && <p className="work-error" role="alert">{action.error}</p>}
  </section>
}

function SharedWorkspace({ api, project, account }: { api: SupabaseClient; project: SharedProject; account: string }) {
  const action = useProjectAction()
  const [snapshot, setSnapshot] = useState<{ revision: number; points: CloudPoint[] }>({ revision: 0, points: [] })
  const [role, setRole] = useState('')
  const [editing, setEditing] = useState<CloudPoint | 'new' | null>(null)
  const [loadError, setLoadError] = useState('')
  const [copyStatus, setCopyStatus] = useState('')
  const queued = useLiveQuery(() => queuedPoints(account, project.id).catch(() => null), [account, project.id])
  const localProjects = useLiveQuery(() => projects.list().catch(() => []), [])
  const eligible = localProjects?.filter((source) => source.status === 'active' && !source.crsCode && source.unit === project.unit)
  const writable = role === 'owner' || role === 'editor'
  const visible = snapshot.points

  async function refreshPoints() {
    const changes = await sharedPointChanges(api, project.id, snapshot.revision)
    setSnapshot((previous) => {
      if (previous.revision > changes.revision) return previous
      const current = new Map(previous.points.map((point) => [point.id, point]))
      for (const point of changes.points) {
        if (point.revision > previous.revision) {
          if (point.deleted) current.delete(point.id)
          else current.set(point.id, point)
        }
      }
      return { revision: changes.revision, points: [...current.values()].sort((a, b) => a.point_number.localeCompare(b.point_number)) }
    })
    setLoadError('')
  }

  useEffect(() => {
    let active = true
    void Promise.all([sharedPointChanges(api, project.id), api.rpc('project_role', { target: project.id })]).then(([initial, permission]) => {
      if (!active) return
      if (permission.error) throw new Error(permission.error.message)
      setSnapshot((previous) => previous.revision > initial.revision ? previous : {
        revision: initial.revision, points: initial.points.filter((point) => !point.deleted),
      })
      setRole(typeof permission.data === 'string' ? permission.data : '')
    }).catch((failure: unknown) => { if (active) setLoadError(failure instanceof Error ? failure.message : 'Shared project could not be loaded.') })
    return () => { active = false }
  }, [api, project.id])

  return <section className="work-panel">
    <div className="work-toolbar work-heading">
      <div><h2>{project.name}</h2><p className="work-muted">Shared local grid · {project.unit}{role ? ' · ' + role : ''}</p></div>
      <div className="work-actions">
        <button className="work-button" disabled={action.pending} onClick={() => void action.run(refreshPoints)}>Refresh shared points</button>
        {writable && <button className="work-button primary" disabled={action.pending} onClick={() => setEditing('new')}>New shared point</button>}
      </div>
    </div>
    {loadError && <p className="work-error" role="alert">{loadError}</p>}
    {action.error && <p className="work-error" role="alert">{action.error}</p>}
    {role === 'owner' && <details className="work-content">
      <summary>Manage project membership</summary>
      <form className="work-form" onSubmit={(event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        const memberRole = readFormText(form, 'role')
        void action.run(async () => {
          const { error } = await api.rpc('set_project_member', {
            p_project: project.id, p_user: readFormText(form, 'account'), p_role: memberRole === 'remove' ? null : memberRole,
          })
          if (error) throw new Error(error.message)
        })
      }}>
        <label>Account ID<input name="account" required maxLength={36} minLength={36} /></label>
        <label>Membership action<select name="role">
          <option value="viewer">Allow viewing</option><option value="editor">Allow editing</option><option value="remove">Remove access</option>
        </select></label>
        <div className="form-wide"><button className="work-button" disabled={action.pending}>Apply membership action</button></div>
      </form>
    </details>}
    {writable && !visible.length && !!eligible?.length && <details className="work-content">
      <summary>Copy local point coordinates</summary>
      <form className="work-form" onSubmit={(event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        if (!form.has('confirm')) return
        void action.run(async () => {
          const remote = await sharedPointChanges(api, project.id)
          if (remote.points.some((point) => !point.deleted)) throw new Error('Copy points into an empty shared project.')
          const count = await queueProjectPoints(account, project.id, project.unit, readFormText(form, 'source'))
          setCopyStatus(count + ' points queued. Review the queue before sending.')
        })
      }}>
        <label>Local project to copy<select name="source" required>
          {eligible.map((source) => <option key={source.id} value={source.id}>{source.name}</option>)}
        </select></label>
        <label className="work-check form-wide"><input type="checkbox" name="confirm" required />
          These projects use the same local grid. Queue only point IDs, eastings, and northings.
        </label>
        <div className="form-wide"><button className="work-button" disabled={action.pending}>Queue point copy</button></div>
      </form>
      {copyStatus && <p role="status">{copyStatus}</p>}
    </details>}
    {writable && editing && <form className="work-form work-content work-inset" key={editing === 'new' ? 'new' : editing.id} onSubmit={(event) => {
      event.preventDefault()
      const form = new FormData(event.currentTarget)
      void action.run(async () => {
        await queuePoint(account, project.id, { number: readFormText(form, 'number'), easting: readFormText(form, 'east'),
          northing: readFormText(form, 'north') }, editing === 'new' ? undefined : editing)
        setEditing(null)
      })
    }}>
      <label>Shared point ID<input name="number" maxLength={64} required defaultValue={editing === 'new' ? '' : editing.point_number} /></label>
      <label>Shared easting<input name="east" maxLength={100} required inputMode="decimal" defaultValue={editing === 'new' ? '' : editing.easting} /></label>
      <label>Shared northing<input name="north" maxLength={100} required inputMode="decimal" defaultValue={editing === 'new' ? '' : editing.northing} /></label>
      <div className="work-actions form-wide">
        <button className="work-button primary" disabled={action.pending}>Queue shared point</button>
        <button className="work-button" type="button" disabled={action.pending} onClick={() => setEditing(null)}>Cancel</button>
      </div>
    </form>}
    <div className="table-scroll" tabIndex={0} role="region" aria-label="Shared points">
      <table><thead><tr><th scope="col">Point ID</th><th scope="col">Easting</th><th scope="col">Northing</th><th scope="col">Revision</th></tr></thead>
        <tbody>{visible.map((point) => <tr key={point.id}><th scope="row">{writable ?
          <button className="point-link" onClick={() => setEditing(point)}>{point.point_number}</button> : point.point_number}</th>
          <td>{point.easting}</td><td>{point.northing}</td><td>{point.revision}</td></tr>)}</tbody></table>
    </div>
    <div className="work-content">
      <h3>Queued edits for this account</h3>
      {queued === null && <p role="alert">The local sync queue could not be read.</p>}
      {queued?.length === 0 && <p>No queued edits.</p>}
      {writable && queued?.some(({ entry }) => entry.state === 'pending') &&
        <button className="work-button primary" disabled={action.pending} onClick={() => void action.run(async () => {
          await deliverQueued(account, project.id, (entry, draft) => uploadPoint(api, entry, draft))
          await refreshPoints()
        })}>Send queued edits</button>}
      {!!queued?.length && <ul className="sync-queue">{queued.map(({ entry, draft }) => <li key={entry.id}>
        <strong>{draft.raw.number}</strong> · Local E {draft.raw.easting}, N {draft.raw.northing}
        {entry.state === 'conflict' ? <>
          <p>{entry.remote ? 'Remote revision ' + entry.remote.revision + ' · E ' + entry.remote.easting + ', N ' + entry.remote.northing +
            (entry.remote.deleted ? ' · Removed' : '') : 'The remote point is missing.'}</p>
          {writable && <><div className="work-actions">
            <button className="work-button" disabled={action.pending} onClick={() => void action.run(() =>
              resolveQueued(account, project.id, entry.id, 'local'))}>Keep local and queue again</button>
            <button className="work-button" disabled={action.pending} onClick={() => void action.run(() =>
              resolveQueued(account, project.id, entry.id, 'remote'))}>Keep remote</button>
          </div>
          <details className="work-content">
            <summary>Revise coordinates or keep both</summary>
            <form className="work-form" onSubmit={(event) => {
              event.preventDefault()
              const form = new FormData(event.currentTarget)
              void action.run(() => editConflict(account, project.id, entry.id, {
                number: readFormText(form, 'number'), easting: readFormText(form, 'east'), northing: readFormText(form, 'north'),
              }, readFormText(form, 'mode') === 'copy'))
            }}>
              <label>Resolution<select name="mode"><option value="replace">Use revised values on the same point</option>
                <option value="copy">Keep remote and create a separate point</option></select></label>
              <label>Point ID<input name="number" defaultValue={draft.raw.number} required maxLength={64} /></label>
              <label>Easting<input name="east" defaultValue={draft.raw.easting} required inputMode="decimal" maxLength={100} /></label>
              <label>Northing<input name="north" defaultValue={draft.raw.northing} required inputMode="decimal" maxLength={100} /></label>
              <div className="form-wide"><button className="work-button" disabled={action.pending}>Queue resolution</button></div>
            </form>
          </details></>}
        </> : <div className="work-actions"><p>Waiting to send</p>
          <button className="work-button" disabled={action.pending} onClick={() => void action.run(() =>
            discardPending(account, project.id, entry.id))}>Remove from queue</button></div>}
      </li>)}</ul>}
    </div>
  </section>
}

function SignedIn({ api, session }: { api: SupabaseClient; session: Session }) {
  const action = useProjectAction()
  const account = session.user.id
  const [list, setList] = useState<SharedProject[]>([])
  const [id, setId] = useState('')
  const [loadError, setLoadError] = useState('')
  useEffect(() => {
    let active = true
    void sharedProjects(api).then((projects) => { if (active) setList(projects) }).catch((failure: unknown) => {
      if (active) setLoadError(failure instanceof Error ? failure.message : 'Shared projects could not be loaded.')
    })
    return () => { active = false }
  }, [api])
  const selected = list.find((project) => project.id === id) ?? list[0]
  return <>
    <section className="work-panel work-content">
      <div className="work-heading">
        <div><h2>{session.user.email ?? 'Signed in'}</h2><p className="work-muted">Account ID {account}</p></div>
        <button className="work-button" disabled={action.pending} onClick={() => void action.run(async () => {
          const { error } = await api.auth.signOut({ scope: 'local' })
          if (error) throw new Error(error.message)
        })}>Sign out</button>
      </div>
      <form className="work-form" onSubmit={(event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        void action.run(async () => {
          const { data, error } = await api.rpc('create_project', { p_name: readFormText(form, 'name'), p_unit: readFormText(form, 'unit') })
          if (error) throw new Error(error.message)
          setList(await sharedProjects(api))
          if (typeof data === 'string') setId(data)
        })
      }}>
        <label>New shared project name<input name="name" maxLength={120} required /></label>
        <label>Shared grid unit<select name="unit">{linearUnits.map((unit) => <option key={unit}>{unit}</option>)}</select></label>
        <div className="form-wide"><button className="work-button" disabled={action.pending}>Create shared project</button></div>
      </form>
      {selected && <label className="work-field">Shared project<select value={selected.id} onChange={(event) => setId(event.target.value)}>
        {list.map((project) => <option value={project.id} key={project.id}>{project.name}</option>)}
      </select></label>}
      {(action.error || loadError) && <p className="work-error" role="alert">{action.error || loadError}</p>}
    </section>
    {selected && <SharedWorkspace key={selected.id} api={api} project={selected} account={account} />}
  </>
}

export function CloudSync() {
  const [session, setSession] = useState<Session | null>(null)
  useEffect(() => {
    if (!client) return
    const { data } = client.auth.onAuthStateChange((_event, current) => setSession(current))
    return () => data.subscription.unsubscribe()
  }, [])
  return <>
    <div className="page-heading"><h1>Cloud sync</h1><p>Optional sharing for project points. Guest projects stay in this browser.</p></div>
    {!client ? <section className="work-panel work-content"><h2>Cloud sync is disabled</h2>
      <p>Enable it only after configuring a Supabase project and applying the migration.</p></section> :
      session ? <SignedIn key={session.user.id} api={client} session={session} /> : <AccountForm api={client} />}
  </>
}
