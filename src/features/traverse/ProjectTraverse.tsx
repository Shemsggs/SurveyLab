import { useLiveQuery } from 'dexie-react-hooks'
import { Dexie } from 'dexie'
import { useState, type FormEvent } from 'react'
import { useOutletContext } from 'react-router'
import { database } from '../../data/local/database'
import { sameProjectGrid, type ProjectWorkspace } from '../../data/local/projects'
import { saveTraverse, type TraverseRawInput } from '../../data/local/traverses'
import { readFormText, useProjectAction } from '../projects/ProjectRoutes'

const display = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 6 })

export function ProjectTraverse() {
  const { project } = useOutletContext<ProjectWorkspace>()
  const [kind, setKind] = useState<TraverseRawInput['kind']>('closed')
  const [draftGrid, setDraftGrid] = useState<ProjectWorkspace['project'] | null>(null)
  const [selected, setSelected] = useState('')
  const action = useProjectAction()
  const saved = useLiveQuery(() => database.traverse_runs.where('[projectId+createdAt]')
    .between([project.id, Dexie.minKey], [project.id, Dexie.maxKey], true, true).reverse().toArray().catch(() => null), [project.id])
  const run = saved?.find((item) => item.id === selected) ?? saved?.[0]
  const [tolerance, setTolerance] = useState('')
  const declared = Number(tolerance)
  const toleranceActive = tolerance.trim() !== '' && Number.isFinite(declared) && declared > 0

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    void action.run(async () => {
      const run = await saveTraverse(project.id, draftGrid ?? project, {
        name: readFormText(form, 'name'), kind, method: readFormText(form, 'method') as TraverseRawInput['method'],
        startEasting: readFormText(form, 'startEasting'), startNorthing: readFormText(form, 'startNorthing'),
        endEasting: readFormText(form, 'endEasting'), endNorthing: readFormText(form, 'endNorthing'),
        legs: readFormText(form, 'legs'), angles: readFormText(form, 'angles'),
      })
      setSelected(run.id)
    })
  }

  return <>
    {project.status === 'active' && <section className="work-panel work-content">
      <h2>Traverse observations</h2>
      <p>Enter grid distances in {draftGrid?.unit ?? project.unit} and azimuths clockwise from grid north.</p>
      <form className="work-form" onSubmit={submit} onChange={() => setDraftGrid((previous) => previous ?? project)}
        onReset={() => { setDraftGrid(null); setKind('closed'); action.clearError() }}>
        <label>Run name<input name="name" required maxLength={120} /></label>
        <label>Traverse type<select value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}>
          <option value="closed">Closed</option><option value="connecting">Connecting</option><option value="open">Open</option>
        </select></label>
        <label>Start easting<input name="startEasting" required inputMode="decimal" maxLength={100} /></label>
        <label>Start northing<input name="startNorthing" required inputMode="decimal" maxLength={100} /></label>
        {kind === 'connecting' && <>
          <label>Control easting<input name="endEasting" required inputMode="decimal" maxLength={100} /></label>
          <label>Control northing<input name="endNorthing" required inputMode="decimal" maxLength={100} /></label>
        </>}
        <label>Adjustment<select name="method" key={kind}>
          <option value="none">None</option>{kind !== 'open' && <>
            <option value="bowditch">Bowditch</option><option value="transit">Transit</option>
          </>}
        </select></label>
        {kind === 'closed' && <label>Interior angles in degrees, optional<textarea name="angles" rows={2} maxLength={30000} /></label>}
        <label className="form-wide">Distance, azimuth. One leg per line<textarea name="legs" rows={5} required maxLength={100000} /></label>
        <div className="form-wide work-actions">
          <button className="work-button primary" disabled={action.pending}>Calculate and save run</button>
          {draftGrid && !sameProjectGrid(draftGrid, project) && <>
            <p className="work-muted" role="status">The project grid changed while entering observations. Clear the draft to use the current grid.</p>
            <button type="reset" className="work-button" disabled={action.pending}>Clear traverse draft</button>
          </>}
        </div>
      </form>
      {action.error && <p className="work-error" role="alert">{action.error}</p>}
    </section>}
    <section className="work-panel" aria-labelledby="traverse-results">
      <div className="work-toolbar work-heading">
        <div><h2 id="traverse-results">Traverse results</h2><p className="work-muted">Draft computation</p></div>
        {!!saved?.length && <label className="work-field">Saved run<select value={run?.id ?? ''} onChange={(event) => setSelected(event.target.value)}>
          {saved.map((item) => <option key={item.id} value={item.id}>{item.raw.name} · {new Date(item.createdAt).toLocaleString()}</option>)}
        </select></label>}
      </div>
      {saved === undefined && <p className="work-empty" role="status">Loading runs…</p>}
      {saved === null && <p className="work-empty" role="alert">The saved runs could not be read.</p>}
      {saved?.length === 0 && <p className="work-empty">No traverse runs saved.</p>}
      {run && <>
        <div className="work-content">
          <h3>{run.raw.name}</h3>
          <p>Total observed length {display(run.output.totalDistance)} {run.grid.unit}</p>
          {run.output.closure ? <>
            <p>Misclosure {display(run.output.closure.distance)} {run.grid.unit} · ΔE {display(run.output.closure.deltaEasting)} · ΔN {display(run.output.closure.deltaNorthing)}</p>
            <p>{run.output.closure.precisionRatio === null ? 'Zero computed coordinate misclosure' : 'Relative precision 1:' + display(run.output.closure.precisionRatio)}</p>
            <label className="work-field">Allowed misclosure in {run.grid.unit}
              <input value={tolerance} onChange={(event) => setTolerance(event.target.value)} inputMode="decimal" placeholder="Optional" />
            </label>
            {toleranceActive && (run.output.closure.distance > declared
              ? <p className="work-error" role="alert">Misclosure {display(run.output.closure.distance)} {run.grid.unit} exceeds the allowed {display(declared)} {run.grid.unit}. Recheck the observations before relying on adjusted coordinates.</p>
              : <p className="work-muted" role="status">Misclosure is within the allowed {display(declared)} {run.grid.unit}.</p>)}
          </> : <p>Open traverse without independent endpoint control. Closure is unverified.</p>}
          {run.output.angular && <p>Angular misclosure {display(run.output.angular.misclosure)}° · Equal-weight correction {display(run.output.angular.correctionPerAngle)}° per angle</p>}
          {run.output.adjusted && <p className="work-muted">Adjustment distributes the coordinate misclosure across the legs: the Adjusted E and N columns show corrected endpoints, while the raw columns and Original observations preserve the measured distances, azimuths and angles.</p>}
        </div>
        <div className="table-scroll" role="region" aria-label="Traverse results table" tabIndex={0}>
          <table>
            <thead><tr><th scope="col">Leg</th><th scope="col">Distance</th><th scope="col">Azimuth</th><th scope="col">Raw E</th><th scope="col">Raw N</th>
              {run.output.adjusted && <><th scope="col">Adjusted E</th><th scope="col">Adjusted N</th></>}</tr></thead>
            <tbody>{run.output.raw.map((leg, index) => {
              const adjusted = run.output.adjusted?.[index]
              return <tr key={index}><th scope="row">{index + 1}</th><td>{display(leg.distance)}</td><td>{display(leg.azimuth)}°</td>
                <td>{display(leg.end.easting)}</td><td>{display(leg.end.northing)}</td>
                {adjusted && <><td>{display(adjusted.end.easting)}</td><td>{display(adjusted.end.northing)}</td></>}</tr>
            })}</tbody>
          </table>
        </div>
        <details className="work-content"><summary>Original observations</summary><pre className="raw-text">{run.raw.legs}</pre>
          {run.raw.angles && <pre className="raw-text">{run.raw.angles}</pre>}
        </details>
      </>}
    </section>
  </>
}
