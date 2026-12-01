import { useVirtualizer } from '@tanstack/react-virtual'
import { Plus } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useOutletContext } from 'react-router'
import type { PointRecord, ProjectRecord } from '../../data/local/database'
import { pointInput, projects, type ProjectWorkspace } from '../../data/local/projects'
import type { PointInput } from '../../data/schemas/project'
import { readFormText, useProjectAction } from '../projects/ProjectRoutes'

function PointForm({ current, unit, pending, onSave, onCancel }: {
  current: PointRecord | null
  unit: string
  pending: boolean
  onSave: (input: PointInput) => void
  onCancel: () => void
}) {
  const value = current ? pointInput(current) : null
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    onSave({
      number: readFormText(form, 'number'), easting: readFormText(form, 'easting'), northing: readFormText(form, 'northing'),
      elevation: readFormText(form, 'elevation'), description: readFormText(form, 'description'), group: readFormText(form, 'group'),
      fix: readFormText(form, 'fix') as PointInput['fix'], accuracy: readFormText(form, 'accuracy'),
    })
  }
  return <form className="work-form points-form" onSubmit={submit}>
    <label>Point ID<input name="number" defaultValue={value?.number} maxLength={64} required autoFocus /></label>
    <label>Easting ({unit})<input name="easting" inputMode="decimal" defaultValue={value?.easting} maxLength={100} required /></label>
    <label>Northing ({unit})<input name="northing" inputMode="decimal" defaultValue={value?.northing} maxLength={100} required /></label>
    <label>Elevation ({unit})<input name="elevation" inputMode="decimal" defaultValue={value?.elevation} maxLength={100} /></label>
    <label>Description<input name="description" defaultValue={value?.description} maxLength={500} /></label>
    <label>Group<input name="group" defaultValue={value?.group} maxLength={80} /></label>
    <label>Fix status<select name="fix" defaultValue={value?.fix ?? 'unspecified'}>
      <option value="unspecified">Unspecified</option><option value="fixed">Fixed</option>
      <option value="float">Float</option><option value="autonomous">Autonomous</option>
    </select></label>
    <label>Accuracy ({unit})<input name="accuracy" inputMode="decimal" defaultValue={value?.accuracy} maxLength={100} /></label>
    <div className="work-actions form-wide">
      <button className="work-button primary" disabled={pending}>{current ? 'Save point' : 'Add point'}</button>
      <button className="work-button" type="button" disabled={pending} onClick={onCancel}>Cancel</button>
    </div>
  </form>
}

export function ProjectPoints() {
  const { project, points } = useOutletContext<ProjectWorkspace>()
  const [editor, setEditor] = useState<{ point: PointRecord | null; project: ProjectRecord } | null>(null)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [search, setSearch] = useState('')
  const [confirmRemove, setConfirmRemove] = useState(false)
  const scroll = useRef<HTMLDivElement>(null)
  const editorTrigger = useRef<HTMLButtonElement | null>(null)
  const newPoint = useRef<HTMLButtonElement>(null)
  const action = useProjectAction()
  const active = project.status === 'active'
  const needle = search.trim().toLocaleLowerCase()
  const shown = points.filter((point) => !needle || [point.number, point.description, point.group]
    .some((value) => value.toLocaleLowerCase().includes(needle)))
  const chosen = points.filter((point) => selected.has(point.id))
  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack owns its scroll state and this component uses no React Compiler.
  const virtualizer = useVirtualizer({ count: shown.length, getScrollElement: () => scroll.current, estimateSize: () => 47, overscan: 8 })
  const rows = virtualizer.getVirtualItems()
  const first = rows[0]
  const last = rows.at(-1)

  useEffect(() => {
    if (editor || action.pending || !editorTrigger.current) return
    const trigger = editorTrigger.current
    editorTrigger.current = null
    const destination = trigger.isConnected ? trigger : newPoint.current
    destination?.focus()
  }, [editor, action.pending])

  function openEditor(point: PointRecord | null, trigger: HTMLButtonElement) {
    editorTrigger.current = trigger
    setEditor({ point, project })
  }

  function bulkGroup(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const group = readFormText(new FormData(event.currentTarget), 'group')
    void action.run(async () => {
      await projects.savePoints(project.id, chosen.map((point) => ({ expected: point, input: { ...pointInput(point), group } })), project)
      setSelected(new Set())
    })
  }

  return <>
    <section className="work-panel" aria-labelledby="project-points-title">
      <div className="work-toolbar work-heading">
        <div><h2 id="project-points-title">Coordinate records</h2><p className="work-muted">{shown.length} of {points.length} points</p></div>
        {active && <button className="work-button primary" ref={newPoint} disabled={action.pending}
          onClick={(event) => openEditor(null, event.currentTarget)}>
          <Plus size={17} aria-hidden="true" /> New point
        </button>}
      </div>
      {active && editor && <div className="work-content work-inset">
        <h3>{editor.point ? 'Edit ' + editor.point.number : 'New point'}</h3>
        <PointForm key={editor.point?.id ?? 'new'} current={editor.point}
          unit={editor.project.unit} pending={action.pending} onCancel={() => setEditor(null)} onSave={(input) => {
            void action.run(async () => {
              await projects.savePoints(editor.project.id, [{ input, expected: editor.point ?? undefined }], editor.project)
              setEditor(null)
            })
          }} />
      </div>}
      <div className="work-toolbar">
        <label className="work-field">Filter points<input type="search" value={search} onChange={(event) => {
          setSearch(event.target.value)
          if (scroll.current) scroll.current.scrollTop = 0
        }} /></label>
        {active && !!chosen.length && <form className="work-actions" onSubmit={bulkGroup}>
          <label className="work-field">Group for {chosen.length} selected<input name="group" maxLength={80} /></label>
          <button className="work-button" disabled={action.pending}>Set group</button>
          <button className="work-button" type="button" disabled={action.pending} onClick={() => setConfirmRemove(!confirmRemove)}>
            {confirmRemove ? 'Cancel removal' : 'Remove selected'}
          </button>
        </form>}
        {active && !!chosen.length && confirmRemove && <button className="work-button danger" disabled={action.pending}
          onClick={() => void action.run(async () => {
            await projects.removePoints(project.id, chosen)
            setSelected(new Set()); setConfirmRemove(false)
          })}>Confirm removal of {chosen.length} points</button>}
      </div>
      {action.error && <p className="work-error" role="alert">{action.error}</p>}
      {!shown.length ? <p className="work-empty">{points.length ? 'No points match this filter.' : 'Add a point to begin recording coordinates.'}</p> :
        <div className="work-table-scroll" style={{ maxHeight: (shown.length + 1) * 47 }} ref={scroll}
          tabIndex={0} role="region" aria-label="Coordinate table">
          <table aria-rowcount={shown.length + 1}>
            <thead><tr aria-rowindex={1}>
              {active && <th scope="col"><input type="checkbox" aria-label="Select all filtered points"
                checked={shown.every((point) => selected.has(point.id))} onChange={(event) => {
                  const checked = event.target.checked
                  setSelected((previous) => {
                    const next = new Set(previous)
                    for (const point of shown) if (checked) next.add(point.id); else next.delete(point.id)
                    return next
                  })
                }} /></th>}
              <th scope="col">Point ID</th><th scope="col">Easting</th><th scope="col">Northing</th>
              <th scope="col">Elevation</th><th scope="col">Description</th><th scope="col">Group</th>
              <th scope="col">Fix</th><th scope="col">Accuracy</th><th scope="col">Source</th>
            </tr></thead>
            <tbody>
              {!!first?.start && <tr aria-hidden="true"><td className="virtual-spacer" colSpan={10} style={{ height: first.start }} /></tr>}
              {rows.map((row) => {
                const point = shown[row.index]!
                return <tr key={point.id} aria-rowindex={row.index + 2}>
                  {active && <td><input type="checkbox" aria-label={'Select ' + point.number} checked={selected.has(point.id)}
                    onChange={(event) => {
                      const checked = event.target.checked
                      setSelected((previous) => {
                        const next = new Set(previous)
                        if (checked) next.add(point.id); else next.delete(point.id)
                        return next
                      })
                    }} /></td>}
                  <th scope="row">{active ? <button className="point-link" onClick={(event) => openEditor(point, event.currentTarget)}>{point.number}</button> : point.number}</th>
                  <td>{point.easting}</td><td>{point.northing}</td><td>{point.elevation ?? '—'}</td>
                  <td className="bounded-cell">{point.description || '—'}</td><td className="bounded-cell">{point.group || '—'}</td>
                  <td>{point.fix}</td><td>{point.accuracy ?? '—'}</td><td title={point.observedAt}>{point.source}</td>
                </tr>
              })}
              {last && last.end < virtualizer.getTotalSize() && <tr aria-hidden="true"><td className="virtual-spacer" colSpan={10}
                style={{ height: virtualizer.getTotalSize() - last.end }} /></tr>}
            </tbody>
          </table>
        </div>}
    </section>
  </>
}
