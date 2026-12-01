import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { Link, useOutletContext } from 'react-router'
import { projectGrid, projects, resolveVertices, type ProjectWorkspace } from '../../data/local/projects'
import { samePoint, type PlanarPoint } from '../../engine/coordinates'
import { download } from '../../services/export/project'
import type { GeometryRequest, GeometryResult } from '../../workers/geometry.worker'
import { readFormText, useProjectAction } from '../projects/ProjectRoutes'

function useGeometry(sourceKey: string) {
  const source = useMemo(() => ({ sourceKey }), [sourceKey])
  const [calculation, setCalculation] = useState<{
    source: typeof source; pending?: boolean; result?: GeometryResult; error?: string
  } | null>(null)
  const worker = useRef<Worker | null>(null)
  useEffect(() => () => {
    worker.current?.terminate()
    worker.current = null
  }, [source])

  function clear() {
    worker.current?.terminate()
    worker.current = null
    setCalculation(null)
  }

  function run(request: GeometryRequest) {
    clear()
    try {
      const instance = new Worker(new URL('../../workers/geometry.worker.ts', import.meta.url), { type: 'module' })
      worker.current = instance
      setCalculation({ source, pending: true })
      function complete(data: { result?: GeometryResult; error?: string }) {
        if (worker.current !== instance) return
        instance.terminate()
        worker.current = null
        setCalculation({ source, ...data })
      }
      instance.onmessage = ({ data }: MessageEvent<{ result?: GeometryResult; error?: string }>) => {
        complete(data)
      }
      instance.onerror = () => complete({ error: 'The calculation could not start.' })
      instance.postMessage(request)
    } catch {
      clear()
      setCalculation({ source, error: 'Background calculation is unavailable in this browser.' })
    }
  }
  const current = calculation?.source === source ? calculation : null
  return { run, clear, result: current?.result, error: current?.error, pending: current?.pending,
    outdated: !!calculation && !current && !!(calculation.result || calculation.pending) }
}

interface Drawing {
  points: readonly PlanarPoint[]
  closed?: boolean
  color: string
}

function GeometryPreview({ drawings, label }: { drawings: readonly Drawing[]; label: string }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const element = canvas.current
    const ctx = element?.getContext('2d')
    if (!element || !ctx) return
    const { width, height } = element
    ctx.clearRect(0, 0, width, height)
    let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity
    for (const shape of drawings) for (const point of shape.points) {
      west = Math.min(west, point.easting); east = Math.max(east, point.easting)
      south = Math.min(south, point.northing); north = Math.max(north, point.northing)
    }
    if (!Number.isFinite(west)) return
    const scale = Math.min((width - 56) / (east - west || 1), (height - 56) / (north - south || 1))
    const left = (width - (east - west) * scale) / 2
    const top = (height - (north - south) * scale) / 2
    for (const shape of drawings) {
      ctx.beginPath()
      ctx.strokeStyle = shape.color
      for (const [index, point] of shape.points.entries()) {
        const x = left + (point.easting - west) * scale, y = top + (north - point.northing) * scale
        if (!index) ctx.moveTo(x, y); else ctx.lineTo(x, y)
      }
      if (shape.closed) ctx.closePath()
      ctx.stroke()
    }
  }, [drawings])
  return <canvas className="geometry-preview" ref={canvas} width={840} height={400} role="img" aria-label={label} />
}

function ResultTable({ labels, rows, name }: { labels: string[]; rows: (string | number)[][]; name: string }) {
  return <div className="table-scroll" role="region" aria-label={name} tabIndex={0}><table>
    <thead><tr>{labels.map((label) => <th key={label} scope="col">{label}</th>)}</tr></thead>
    <tbody>{rows.map((row, index) => <tr key={index}>{row.map((value, column) => column ?
      <td key={column}>{value}</td> : <th scope="row" key={column}>{value}</th>)}</tr>)}</tbody>
  </table></div>
}

const display = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 6 })

function subdivisionSource({ project, points, plots }: ProjectWorkspace, id: string | undefined) {
  const grid = projectGrid(project)
  const plot = plots.find((item) => item.id === id && item.kind === 'polygon')
  const coordinates = plot ? resolveVertices(plot.vertices, new Map(points.map((point) => [point.id, point])))
    .map(({ easting, northing }) => ({ easting, northing })) : []
  return { grid, coordinates, key: JSON.stringify([grid, plot?.id, coordinates]) }
}

export function Subdivision() {
  const workspace = useOutletContext<ProjectWorkspace>()
  const { project, plots } = workspace
  const exportAction = useProjectAction()
  const [kind, setKind] = useState('equal')
  const [boundaryId, setBoundaryId] = useState('')
  const [frontage, setFrontage] = useState(false)
  const boundaries = plots.filter((plot) => plot.kind === 'polygon')
  const selected = boundaries.find((plot) => plot.id === boundaryId) ?? boundaries[0]
  const { grid, coordinates, key } = subdivisionSource(workspace, selected?.id)
  const action = useGeometry(key)
  const corners = coordinates.length && samePoint(coordinates[0]!, coordinates.at(-1)!) ? coordinates.length - 1 : coordinates.length
  const pieces = action.result?.kind === 'subdivision' ? action.result.plots : null
  const withFrontage = !!pieces?.some((piece) => piece.frontageLength !== undefined)

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    if (!selected) return
    exportAction.clearError()
    action.run({
      kind: 'subdivision', grid,
      boundary: coordinates,
      axis: readFormText(form, 'axis') as 'easting' | 'northing',
      areas: kind === 'equal' ? Number(readFormText(form, 'count')) :
        readFormText(form, 'areas').split(',').map((value) => Number(value.trim())),
      frontage: frontage ? { edgeIndex: Number(readFormText(form, 'edge')), minimum: Number(readFormText(form, 'minimum')) } : undefined,
    })
  }
  return <Section title="Draft subdivision" detail="Divide a convex boundary with parallel grid cuts. Verify every proposed lot professionally.">
    {!boundaries.length ? <p className="work-empty">Draw a boundary in <Link className="text-link" to="../plot">Plot</Link> to start.</p> :
      <form className="work-form work-content" onSubmit={submit} onChange={() => { action.clear(); exportAction.clearError() }}>
        <label>Parent boundary<select value={selected?.id ?? ''} onChange={(event) => setBoundaryId(event.target.value)}>{boundaries.map((plot, index) =>
          <option value={plot.id} key={plot.id}>{plot.label || 'Boundary ' + (index + 1)}</option>)}</select></label>
        <label>Cut direction<select name="axis"><option value="easting">North–south cut lines</option><option value="northing">East–west cut lines</option></select></label>
        <label>Area allocation<select value={kind} onChange={(event) => setKind(event.target.value)}>
          <option value="equal">Equal areas</option><option value="target">Target areas</option>
        </select></label>
        {kind === 'equal' ? <label>Number of lots<input name="count" type="number" min="2" max="64" defaultValue="2" required /></label> :
          <label>Target areas ({project.unit}², comma separated)<input name="areas" required /></label>}
        <label className="work-check form-wide"><input type="checkbox" checked={frontage}
          onChange={(event) => setFrontage(event.target.checked)} /> Require frontage on one parent edge</label>
        {frontage && <>
          <label>Frontage edge<select name="edge" key={selected?.id}>{Array.from({ length: corners }, (_, index) =>
            <option value={index} key={index}>{'Corner ' + (index + 1) + ' to ' + ((index + 1) % corners + 1)}</option>)}</select></label>
          <label>Minimum frontage ({project.unit})<input name="minimum" type="number" step="any" required /></label>
        </>}
        <div className="form-wide"><button className="work-button primary" disabled={action.pending}>Calculate proposal</button></div>
      </form>}
    {action.pending && <p className="work-empty" role="status">Calculating proposed lots…</p>}
    {action.outdated && <p className="work-empty" role="status">The source boundary changed. Calculate the proposal again.</p>}
    {action.error && <p className="work-error" role="alert">{action.error}</p>}
    {pieces && <>
      <GeometryPreview label={'Proposal with ' + pieces.length + ' draft lots'} drawings={pieces.map((item, index) =>
        ({ points: item.vertices, closed: true, color: ['#6ee7b7', '#9ec5ff', '#fbbf24'][index % 3]! }))} />
      <ResultTable name="Proposed lot measurements" labels={['Lot', 'Area (' + project.unit + '²)', 'Perimeter (' + project.unit + ')',
        ...(withFrontage ? ['Frontage (' + project.unit + ')'] : [])]}
        rows={pieces.map((item, index) => [index + 1, display(item.area), display(item.perimeter),
          ...(withFrontage ? [item.frontageLength === undefined ? '—' : display(item.frontageLength)] : [])])} />
      <div className="work-content"><button className="work-button" disabled={exportAction.pending} onClick={() => void exportAction.run(async () => {
        const latest = await projects.workspace(project.id)
        if (!latest || subdivisionSource(latest, selected?.id).key !== key) {
          action.clear()
          throw new Error('The source boundary changed. Calculate the proposal again.')
        }
        download(new Blob([JSON.stringify({ status: 'draft pending professional verification', grid, pieces })],
          { type: 'application/json' }), latest.project.name + '-subdivision-draft.json')
      })}>Download draft coordinates</button></div>
    </>}
    {exportAction.error && <p className="work-error" role="alert">{exportAction.error}</p>}
  </Section>
}

function Section({ title, detail, children }: { title: string; detail: string; children: React.ReactNode }) {
  return <section className="work-panel">
    <div className="work-toolbar work-heading"><div><h2>{title}</h2><p className="work-muted">{detail}</p></div></div>
    {children}
  </section>
}

export function Terrain() {
  const { project, points, plots } = useOutletContext<ProjectWorkspace>()
  const { id, crsCode, unit } = project
  const sourceKey = useMemo(() => JSON.stringify([id, crsCode, unit, points.map((point) => [point.id, point.revision]),
    plots.filter((plot) => plot.kind !== 'circle' && plot.kind !== 'point').map((plot) => [plot.id, plot.revision])]),
  [id, crsCode, unit, points, plots])
  const action = useGeometry(sourceKey)
  const [surfaceGroup, setSurfaceGroup] = useState('')
  const [comparison, setComparison] = useState('plane')
  const elevated = points.flatMap((point) => point.elevation === null ? [] : [{ ...point, elevation: point.elevation }])
  const groups = [...new Set(elevated.map((point) => point.group).filter(Boolean))].sort()
  const selected = surfaceGroup ? elevated.filter((point) => point.group === surfaceGroup) : elevated
  const references = groups.filter((group) => group !== surfaceGroup)
  const boundaries = plots.filter((plot) => plot.kind === 'polygon')
  const lines = plots.filter((plot) => plot.kind === 'line' || plot.kind === 'polyline')
  const report = action.result?.kind === 'terrain' ? action.result : null
  const drawings = useMemo(() => {
    if (!report) return []
    return [...report.mesh.triangles.map((triangle) => ({
      points: triangle.map((index) => report.mesh.points[index]!), closed: true, color: '#456e61',
    })), ...report.segments.map((segment) => ({ points: segment, color: '#fbbf24' }))]
  }, [report])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const start = selected.find((point) => point.id === readFormText(form, 'start'))
    const end = selected.find((point) => point.id === readFormText(form, 'end'))
    const boundary = boundaries.find((plot) => plot.id === readFormText(form, 'boundary'))
    const breaklines = new Set(form.getAll('breakline'))
    const lookup = new Map(points.map((point) => [point.id, point]))
    const compact = ({ easting, northing, elevation }: typeof elevated[number]) => ({ easting, northing, elevation })
    action.run({
      kind: 'terrain', grid: projectGrid(project), observations: selected.map(compact),
      contour: Number(readFormText(form, 'contour')),
      reference: comparison === 'plane' ? Number(readFormText(form, 'reference')) :
        elevated.filter((point) => point.group === readFormText(form, 'referenceGroup')).map(compact),
      boundary: boundary ? resolveVertices(boundary.vertices, lookup) : undefined,
      breaklines: lines.filter((line) => breaklines.has(line.id)).map((line) => resolveVertices(line.vertices, lookup)),
      profile: start && end ? [start, end] : undefined,
    })
  }
  const first = report?.samples[0]
  const last = report?.samples.at(-1)
  const grade = first?.elevation != null && last?.elevation != null ? (last.elevation - first.elevation) / last.distance * 100 : null
  return <Section title="Terrain preview" detail="Delaunay surface over elevated points. Confirm common horizontal and vertical units before use.">
    <p className="work-empty">{selected.length} elevated points · Draft terrain calculations</p>
    <form className="work-form work-content" onSubmit={submit} onChange={action.clear}>
      {!!groups.length && <label>Terrain point group<select value={surfaceGroup} onChange={(event) => {
        setSurfaceGroup(event.target.value)
        if (!event.target.value || groups.length < 2) setComparison('plane')
      }}><option value="">All elevated points</option>{groups.map((group) => <option key={group}>{group}</option>)}</select></label>}
      <label>Contour elevation ({project.unit})<input name="contour" type="number" step="any" required /></label>
      {!!surfaceGroup && !!references.length && <label>Volume comparison<select value={comparison} onChange={(event) => setComparison(event.target.value)}>
        <option value="plane">Horizontal plane</option><option value="surface">Another survey surface</option>
      </select></label>}
      {comparison === 'plane' ?
        <label>Cut/fill plane elevation ({project.unit})<input name="reference" type="number" step="any" required /></label> :
        <label>Reference surface<select name="referenceGroup" key={surfaceGroup} required>
          {references.map((group) => <option key={group}>{group}</option>)}
        </select></label>}
      {!!boundaries.length && <label>Terrain boundary<select name="boundary"><option value="">Use the convex hull</option>
        {boundaries.map((shape, index) => <option key={shape.id} value={shape.id}>{shape.label || 'Boundary ' + (index + 1)}</option>)}
      </select></label>}
      {!!lines.length && <fieldset className="form-wide"><legend>Breakline constraints</legend>
        <p className="work-muted">Select lines whose vertices and segments are present in the elevated mesh.</p>
        {lines.map((line, index) => <label className="work-check" key={line.id}>
          <input type="checkbox" name="breakline" value={line.id} /> {line.label || 'Line ' + (index + 1)}
        </label>)}
      </fieldset>}
      <label>Profile start<select name="start"><option value="">Optional</option>{selected.map((point) =>
        <option key={point.id} value={point.id}>{point.number}</option>)}</select></label>
      <label>Profile end<select name="end"><option value="">Optional</option>{selected.map((point) =>
        <option key={point.id} value={point.id}>{point.number}</option>)}</select></label>
      <label className="work-check form-wide"><input type="checkbox" required /> Elevations use one common vertical reference and the project unit</label>
      <div className="form-wide"><button className="work-button primary" disabled={selected.length < 3 || action.pending}>Calculate terrain</button></div>
    </form>
    {action.pending && <p className="work-empty" role="status">Calculating terrain…</p>}
    {action.outdated && <p className="work-empty" role="status">The source points or constraints changed. Calculate the terrain again.</p>}
    {action.error && <p className="work-error" role="alert">{action.error}</p>}
    {report && <>
      <GeometryPreview drawings={drawings} label={'Terrain with ' + report.mesh.triangles.length + ' triangles and ' + report.segments.length + ' contour segments'} />
      <div className="work-content">
        <h3>Draft estimates</h3>
        <p>{report.mesh.triangles.length} triangles · {report.segments.length} contour segments</p>
        <p>Cut {display(report.volumes.cut)} {project.unit}³ · Fill {display(report.volumes.fill)} {project.unit}³
          {' · '}{report.comparison === 'surface' ? 'Matched reference surface' : 'Reference plane'}</p>
        {grade !== null && <p>Average profile grade {display(grade)}%</p>}
      </div>
      {!!report.samples.length && <ResultTable name="Elevation profile" labels={['Distance (' + project.unit + ')', 'Elevation (' + project.unit + ')']}
        rows={report.samples.map((sample) => [display(sample.distance), sample.elevation === null ? 'Outside surface' : display(sample.elevation)])} />}
    </>}
  </Section>
}
