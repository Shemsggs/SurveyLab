import { useLiveQuery } from 'dexie-react-hooks'
import { Archive, ArrowLeft, Copy, FolderPlus, RotateCcw, Undo2, Redo2 } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Link, NavLink, Outlet, useNavigate, useParams } from 'react-router'
import type { ProjectRecord } from '../../data/local/database'
import { projects } from '../../data/local/projects'
import { linearUnits, type ProjectInput } from '../../data/schemas/project'
import { crsName, projectedCodes } from '../../engine/crs-codes'
import { samplePoints } from './sample'

export function readFormText(form: FormData, field: string): string {
  const value = form.get(field)
  return typeof value === 'string' ? value : ''
}

export function useProjectAction() {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function run(action: () => Promise<unknown>) {
    setPending(true)
    setError('')
    try {
      await action()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The change could not be saved.')
    } finally {
      setPending(false)
    }
  }
  return { pending, error, run, clearError: () => setError('') }
}

function ProjectForm({ initial, label, pending, onSave }: {
  initial?: ProjectRecord
  label: string
  pending: boolean
  onSave: (input: ProjectInput) => void
}) {
  const [crsCode, setCrsCode] = useState(initial?.crsCode ?? '')
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    onSave({
      name: readFormText(form, 'name'), notes: readFormText(form, 'notes'),
      unit: crsCode ? 'm' : readFormText(form, 'unit') as ProjectInput['unit'], crsCode: crsCode || undefined,
    })
  }
  return (
    <form className="work-form" onSubmit={submit}>
      <label>Project name<input name="name" required maxLength={120} defaultValue={initial?.name} /></label>
      <label>Coordinate reference system<select value={crsCode} onChange={(event) => setCrsCode(event.target.value)}>
        <option value="">Local engineering grid</option>
        {projectedCodes.map((code) => <option key={code} value={code}>{code} · {crsName(code)}</option>)}
      </select></label>
      {!crsCode ? <label>Grid unit<select name="unit" defaultValue={initial?.unit ?? 'm'}>
        {linearUnits.map((unit) => <option key={unit} value={unit}>{unit === 'us-survey-ft' ? 'U.S. survey ft (legacy)' : unit}</option>)}
      </select></label> : <p className="work-muted">Enter easting and northing in metres.</p>}
      <label className="form-wide">Notes<textarea name="notes" rows={2} maxLength={4000} defaultValue={initial?.notes} /></label>
      <div className="form-wide"><button className="work-button primary" disabled={pending}>{label}</button></div>
    </form>
  )
}

export function ProjectList() {
  const navigate = useNavigate()
  const action = useProjectAction()
  const [creating, setCreating] = useState(false)
  const [search, setSearch] = useState('')
  const [archived, setArchived] = useState(false)
  const result = useLiveQuery(() => projects.list().catch(() => null), [])
  const matching = result?.filter((project) => (project.status === 'archived') === archived &&
    project.name.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()))

  return <>
    <div className="page-heading work-heading">
      <div><h1>Projects</h1><p>Local survey records saved in this browser.</p></div>
      <div className="work-actions">
        <button className="work-button" disabled={action.pending} onClick={() => void action.run(async () => {
          const project = await projects.createExample(samplePoints.map((point) => ({
            number: point.id, easting: point.east, northing: point.north, elevation: point.elevation,
            description: 'COR', group: 'Synthetic example', accuracy: '', fix: 'unspecified',
          })))
          navigate('/projects/' + project.id + '/plot')
        })}>Create sample project</button>
        <label className="work-field restore-control">Restore backup<input type="file" accept=".surveylab" disabled={action.pending}
          onChange={(event) => {
            const chosen = event.currentTarget.files?.[0]
            event.currentTarget.value = ''
            if (chosen) void action.run(async () => {
              const { restoreBackup } = await import('../../services/backup/project')
              const restored = await restoreBackup(chosen)
              navigate('/projects/' + restored.id)
            })
          }} /></label>
        <button className="work-button primary" onClick={() => setCreating(!creating)} aria-expanded={creating}>
          <FolderPlus size={17} aria-hidden="true" />{creating ? 'Close form' : 'New project'}
        </button>
      </div>
    </div>
    {creating && <section className="work-panel work-content" aria-label="New local project">
      <h2>New local project</h2>
      <ProjectForm label="Create project" pending={action.pending} onSave={(input) => {
        void action.run(async () => { const project = await projects.create(input); navigate('/projects/' + project.id) })
      }} />
    </section>}
    {action.error && <p className="work-error" role="alert">{action.error}</p>}
    <section className="work-panel" aria-label="Saved projects">
      <div className="work-toolbar">
        <label className="work-field">Search projects<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <label className="work-check"><input type="checkbox" checked={archived} onChange={(event) => setArchived(event.target.checked)} /> Archived projects</label>
      </div>
      {result === undefined && <p className="work-empty" role="status">Loading projects…</p>}
      {result === null && <p className="work-empty" role="alert">Browser storage is unavailable. Check your browser settings and reload.</p>}
      {matching?.length === 0 && <p className="work-empty">{archived ? 'No matching archived projects.' : 'No matching local projects.'}</p>}
      {!!matching?.length && <ul className="project-list">
        {matching.map((project) => <li key={project.id}>
          <Link to={'/projects/' + project.id}>{project.name}</Link>
          <span>{project.crsCode ?? 'Local grid'} · {project.unit}</span>
          <div className="work-actions">
            <button className="work-button" disabled={action.pending} onClick={() => void action.run(async () => {
              const copy = await projects.duplicate(project.id)
              navigate('/projects/' + copy.id)
            })}><Copy size={15} aria-hidden="true" /> Duplicate</button>
            <button className="work-button" disabled={action.pending} onClick={() => void action.run(() =>
              projects.update(project, project, archived ? 'active' : 'archived'))}>
              {archived ? <RotateCcw size={15} aria-hidden="true" /> : <Archive size={15} aria-hidden="true" />}
              {archived ? 'Restore' : 'Archive'}
            </button>
          </div>
        </li>)}
      </ul>}
    </section>
  </>
}

export function ProjectLayout() {
  const { projectId = '' } = useParams()
  const action = useProjectAction()
  const result = useLiveQuery(() => projects.workspace(projectId).catch(() => 'storage-error' as const), [projectId])
  if (result === undefined) return <p role="status">Loading project…</p>
  if (result === 'storage-error') return <p role="alert">The project could not be read from browser storage.</p>
  if (!result) return <div className="page-heading"><h1>Project unavailable</h1><Link className="text-link" to="/projects">Return to projects</Link></div>
  const { project, canUndo, canRedo } = result
  const active = project.status === 'active'
  return <>
    <div className="page-heading work-heading">
      <div>
        <Link className="work-back" to="/projects"><ArrowLeft size={15} aria-hidden="true" /> Projects</Link>
        <h1>{project.name}</h1>
        <p>{project.crsCode ?? 'Local grid'} · {project.unit} · {active ? 'Stored in this browser' : 'Archived'}</p>
      </div>
      {active && <div className="work-actions">
        <button className="work-button" disabled={!canUndo || action.pending} onClick={() => void action.run(() => projects.moveHistory(project.id, 'undo'))}>
          <Undo2 size={16} aria-hidden="true" /> Undo
        </button>
        <button className="work-button" disabled={!canRedo || action.pending} onClick={() => void action.run(() => projects.moveHistory(project.id, 'redo'))}>
          <Redo2 size={16} aria-hidden="true" /> Redo
        </button>
      </div>}
    </div>
    <details className="work-panel work-content">
      <summary>Project details</summary>
      {active ? <ProjectForm key={project.revision} initial={project} label="Save project details" pending={action.pending}
        onSave={(input) => { void action.run(() => projects.update(project, input)) }} />
        : <p>{project.notes || 'Restore this project from the project list to make changes.'}</p>}
    </details>
    {action.error && <p className="work-error" role="alert">{action.error}</p>}
    <nav className="project-nav" aria-label="Project tools">
      <NavLink to="points">Points</NavLink>
      <NavLink to="plot">Plot</NavLink>
      <NavLink to="traverse">Traverse</NavLink>
      <NavLink to="lots">Lots</NavLink>
      <NavLink to="map">Map</NavLink>
      <NavLink to="reports">Files</NavLink>
      <NavLink to="subdivision">Subdivision</NavLink>
      <NavLink to="terrain">Terrain</NavLink>
    </nav>
    <Outlet key={project.id} context={result} />
  </>
}
