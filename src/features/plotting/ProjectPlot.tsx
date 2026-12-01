import { useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent } from 'react'
import { Layer, Shape, Stage } from 'react-konva'
import { useOutletContext } from 'react-router'
import { projectGrid, projects, resolveVertices, sameProjectGrid, type ProjectWorkspace } from '../../data/local/projects'
import { layerColors, type DraftVertex, type LayerInput, type PlotInput } from '../../data/schemas/project'
import { inverse, type PlanarPoint } from '../../engine/coordinates'
import { measurePolygon } from '../../engine/polygons'
import { readFormText, useProjectAction } from '../projects/ProjectRoutes'

interface Camera {
  east: number
  north: number
  unitsPerPixel: number
}

const tools = ['point', 'line', 'polyline', 'polygon', 'circle'] as const

function fitCamera(points: readonly PlanarPoint[], width: number, height: number): Camera {
  if (!points.length) return { east: 0, north: 0, unitsPerPixel: 1 }
  let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity
  for (const point of points) {
    west = Math.min(west, point.easting); east = Math.max(east, point.easting)
    south = Math.min(south, point.northing); north = Math.max(north, point.northing)
  }
  return {
    east: (west + east) / 2, north: (south + north) / 2,
    unitsPerPixel: Math.max((east - west) / Math.max(width - 80, 1), (north - south) / Math.max(height - 80, 1)) || 1,
  }
}

function gridStep(unitsPerPixel: number) {
  const ideal = unitsPerPixel * 65
  const magnitude = 10 ** Math.floor(Math.log10(ideal))
  return ([1, 2, 5, 10].find((multiple) => multiple * magnitude >= ideal) ?? 10) * magnitude
}

export function ProjectPlot() {
  const { project, points, layers, plots } = useOutletContext<ProjectWorkspace>()
  const action = useProjectAction()
  const active = project.status === 'active'
  const container = useRef<HTMLDivElement>(null)
  const panning = useRef<{ x: number; y: number; camera: Camera } | null>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  const [camera, setCamera] = useState<Camera | null>(null)
  const [tool, setTool] = useState<PlotInput['kind'] | 'pan'>('pan')
  const [snap, setSnap] = useState(true)
  const [labels, setLabels] = useState(true)
  const [draftShape, setDraftShape] = useState<{ grid: ProjectWorkspace['project']; vertices: DraftVertex[] } | null>(null)
  const vertices = draftShape?.vertices ?? []
  const staleDraft = !!draftShape && !sameProjectGrid(draftShape.grid, project)
  const [layerId, setLayerId] = useState('')
  const [pointId, setPointId] = useState('')
  const [plotId, setPlotId] = useState('')
  const pointLookup = useMemo(() => new Map(points.map((point) => [point.id, point])), [points])
  const drawn = useMemo(() => plots.map((item) => ({ item, points: resolveVertices(item.vertices, pointLookup) })), [plots, pointLookup])
  const home = useMemo(() => fitCamera([...points, ...drawn.flatMap((feature) => feature.points)], size.w, size.h), [points, drawn, size])
  const byLayer = new Map(layers.map((layer) => [layer.id, layer]))
  const defaultLayer = byLayer.get(layerId) ?? layers[0]
  const selected = drawn.find(({ item }) => item.id === plotId)
  const view = camera ?? home
  const step = gridStep(view.unitsPerPixel)
  const projectPoint = (point: PlanarPoint) => ({
    x: size.w / 2 + (point.easting - view.east) / view.unitsPerPixel,
    y: size.h / 2 - (point.northing - view.north) / view.unitsPerPixel,
  })
  const unproject = (x: number, y: number) => ({
    easting: view.east + (x - size.w / 2) * view.unitsPerPixel,
    northing: view.north - (y - size.h / 2) * view.unitsPerPixel,
  })

  useEffect(() => {
    const element = container.current
    if (!element) return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setSize({ w: Math.floor(entry.contentRect.width), h: Math.floor(entry.contentRect.height) })
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  function zoom(factor: number) {
    setCamera({ ...view, unitsPerPixel: Math.max(1e-90, Math.min(view.unitsPerPixel * factor, 1e100)) })
  }

  function addVertex(vertex: DraftVertex) {
    if (staleDraft) return
    const max = tool === 'point' ? 1 : tool === 'line' || tool === 'circle' ? 2 : 2000
    setDraftShape((previous) => {
      const vertices = previous?.vertices ?? []
      return { grid: previous?.grid ?? project,
        vertices: vertices.length >= max ? (max < 3 ? [vertex] : vertices) : [...vertices, vertex] }
    })
  }

  function startPointer(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    if (tool === 'pan') {
      panning.current = { x: event.clientX, y: event.clientY, camera: view }
      event.currentTarget.setPointerCapture(event.pointerId)
    }
  }

  function endPointer(event: PointerEvent<HTMLDivElement>) {
    panning.current = null
    if (tool === 'pan' || !active || event.button !== 0) return
    const bounds = event.currentTarget.getBoundingClientRect()
    const x = event.clientX - bounds.left
    const y = event.clientY - bounds.top
    if (!snap) { addVertex(unproject(x, y)); return }
    let nearest: string | undefined
    let best = 18
    for (const point of points) {
      const projected = projectPoint(point)
      const distance = Math.hypot(x - projected.x, y - projected.y)
      if (distance < best) { nearest = point.id; best = distance }
    }
    if (nearest) addVertex({ pointId: nearest })
  }

  function storeShape(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!defaultLayer || tool === 'pan' || !draftShape) return
    const label = readFormText(new FormData(event.currentTarget), 'label')
    void action.run(async () => {
      const shape = await projects.savePlot(project.id, { kind: tool, vertices, label, layerId: defaultLayer.id }, draftShape.grid)
      setPlotId(shape.id)
      setDraftShape(null)
    })
  }

  const draft = (staleDraft ? [] : vertices).flatMap((vertex) => {
    const point = 'pointId' in vertex ? pointLookup.get(vertex.pointId) : vertex
    return point ? [point] : []
  })
  let measurement = ''
  if (selected?.item.kind === 'polygon') {
    const result = measurePolygon(projectGrid(project), selected.points)
    measurement = result.area.toLocaleString() + ' ' + project.unit + '² · ' + result.perimeter.toLocaleString() + ' ' + project.unit + ' perimeter'
  } else if (selected && selected.points.length > 1) {
    const distance = selected.points.slice(1).reduce((total, point, index) =>
      total + inverse(projectGrid(project), selected.points[index]!, point).distance, 0)
    measurement = (selected.item.kind === 'circle' ? 'Radius ' : '') + distance.toLocaleString() + ' ' + project.unit
  }

  return <section className="work-panel" aria-labelledby="project-plot-title">
    <div className="work-toolbar work-heading">
      <div><h2 id="project-plot-title">Plan view</h2><p className="work-muted">North up · grid units in {project.unit}</p></div>
      <div className="work-actions">
        <button className="work-button" onClick={() => zoom(.67)} aria-label="Zoom in">+</button>
        <button className="work-button" onClick={() => zoom(1.5)} aria-label="Zoom out">−</button>
        <button className="work-button" onClick={() => setCamera(null)}>Fit plot</button>
        <label className="work-check"><input type="checkbox" checked={labels} onChange={(event) => setLabels(event.target.checked)} /> Point labels</label>
      </div>
    </div>
    <div className="live-plot-body">
      <div className="live-plot-panel">
        <div className="live-plot" ref={container} role="img" aria-label={'Plan view of ' + points.length + ' survey points and ' + plots.length + ' draft shapes. Use the points table for exact coordinates.'}
          data-tool={tool} onPointerDown={startPointer} onPointerUp={endPointer} onPointerCancel={() => { panning.current = null }}
          onPointerMove={(event) => {
            const start = panning.current
            if (start) setCamera({
              ...start.camera, east: start.camera.east - (event.clientX - start.x) * start.camera.unitsPerPixel,
              north: start.camera.north + (event.clientY - start.y) * start.camera.unitsPerPixel,
            })
          }}>
          {!!size.w && <Stage width={size.w} height={size.h} listening={false}>
            <Layer listening={false}>
              <Shape listening={false} sceneFunc={({ _context: ctx }) => {
                const pixelStep = step / view.unitsPerPixel
                const origin = projectPoint({ easting: 0, northing: 0 })
                ctx.strokeStyle = '#29483f'
                ctx.lineWidth = 1
                ctx.beginPath()
                for (let x = (origin.x % pixelStep + pixelStep) % pixelStep; x < size.w; x += pixelStep) { ctx.moveTo(x, 0); ctx.lineTo(x, size.h) }
                for (let y = (origin.y % pixelStep + pixelStep) % pixelStep; y < size.h; y += pixelStep) { ctx.moveTo(0, y); ctx.lineTo(size.w, y) }
                ctx.stroke()

                function shape(points: readonly PlanarPoint[], kind: PlotInput['kind'], color: string, selected = false) {
                  const first = points[0] && projectPoint(points[0])
                  if (!first) return
                  ctx.beginPath()
                  ctx.strokeStyle = color
                  ctx.fillStyle = color
                  ctx.lineWidth = selected ? 3 : 2
                  ctx.moveTo(first.x, first.y)
                  if (kind === 'point') {
                    ctx.arc(first.x, first.y, 5, 0, 2 * Math.PI)
                    ctx.fill()
                    return
                  }
                  if (kind === 'circle' && points[1]) {
                    const second = projectPoint(points[1])
                    const radius = Math.hypot(second.x - first.x, second.y - first.y)
                    ctx.moveTo(first.x + radius, first.y)
                    ctx.arc(first.x, first.y, radius, 0, 2 * Math.PI)
                  } else {
                    for (const point of points.slice(1)) { const p = projectPoint(point); ctx.lineTo(p.x, p.y) }
                    if (kind === 'polygon') ctx.closePath()
                  }
                  ctx.stroke()
                }

                for (const feature of drawn) {
                  const layer = byLayer.get(feature.item.layerId)
                  if (!layer?.visible) continue
                  const focused = feature.item.id === plotId
                  shape(feature.points, feature.item.kind, focused ? '#a7f3d0' : layer.color, focused)
                  if (labels && feature.item.label && feature.points[0]) {
                    const position = projectPoint(feature.points[0])
                    ctx.fillStyle = '#b8d6c8'; ctx.font = '12px sans-serif'
                    ctx.fillText(feature.item.label, position.x + 7, position.y + 15, 200)
                  }
                }
                if (tool !== 'pan') shape(draft, draft.length === 1 ? 'point' : tool, '#fbbf24')
                ctx.fillStyle = '#73e9bd'
                ctx.font = '12px sans-serif'
                for (const point of points) {
                  const { x, y } = projectPoint(point)
                  if (x < 0 || x > size.w || y < 0 || y > size.h) continue
                  ctx.fillRect(x - 2, y - 2, 4, 4)
                  if (labels && points.length <= 500) ctx.fillText(point.number, x + 6, y - 6, 90)
                }
              }} />
            </Layer>
          </Stage>}
          <span className="plot-grid-key">↑ N · grid {Number(step.toPrecision(3))} {project.unit}</span>
        </div>
      </div>
      <div className="work-content plot-inspector">
        <h3>Layers</h3>
        {layers.map((layer) => <label className="work-check" key={layer.id}>
          <input type="checkbox" checked={layer.visible} disabled={!active || action.pending}
            onChange={(event) => {
              const visible = event.target.checked
              void action.run(() => projects.saveLayer(project.id, { ...layer, visible }, layer))
            }} /> {layer.name}
        </label>)}
        {active && <form className="work-actions" onSubmit={(event) => {
          event.preventDefault()
          const formElement = event.currentTarget
          const form = new FormData(formElement)
          void action.run(async () => {
            const layer = await projects.saveLayer(project.id, {
              name: readFormText(form, 'name'), color: readFormText(form, 'color') as LayerInput['color'], visible: true,
            })
            setLayerId(layer.id)
            formElement.reset()
          })
        }}>
          <label className="work-field">Layer name<input name="name" required maxLength={80} /></label>
          <label className="work-field">Color<select name="color">
            {layerColors.map((color, index) => <option key={color} value={color}>{['Green', 'Blue', 'Amber', 'Purple', 'Red'][index]}</option>)}
          </select></label>
          <button className="work-button" disabled={action.pending}>Add layer</button>
        </form>}
        <h3>Draft shapes</h3>
        <label className="work-field">Inspect a shape<select value={plotId} onChange={(event) => setPlotId(event.target.value)}>
          <option value="">Choose a shape</option>
          {plots.map((plot, index) => <option key={plot.id} value={plot.id}>{plot.label || plot.kind + ' ' + (index + 1)}</option>)}
        </select></label>
        {measurement && <p className="work-muted">{measurement}</p>}
        {selected && active && <button className="work-button danger" disabled={action.pending} onClick={() => {
          void action.run(async () => { await projects.removePlot(project.id, selected.item); setPlotId('') })
        }}>Remove shape</button>}
      </div>
    </div>
    {active && <form className="work-toolbar" onSubmit={storeShape}>
      <label className="work-field">Plot tool<select value={tool} onChange={(event) => {
        setTool(event.target.value as typeof tool); setDraftShape(null)
      }}><option value="pan">Pan</option>{tools.map((kind) => <option key={kind} value={kind}>{kind}</option>)}</select></label>
      {tool !== 'pan' && <>
        <label className="work-check"><input type="checkbox" checked={snap} onChange={(event) => setSnap(event.target.checked)} /> Snap to survey points</label>
        <label className="work-field">Add stored vertex<select value={pointId} onChange={(event) => setPointId(event.target.value)}>
          <option value="">Choose a point</option>{points.map((point) => <option key={point.id} value={point.id}>{point.number}</option>)}
        </select></label>
        <button type="button" className="work-button" disabled={staleDraft || !pointLookup.has(pointId)} onClick={() => addVertex({ pointId })}>Add vertex</button>
        <label className="work-field">Shape label<input name="label" maxLength={80} /></label>
        <label className="work-field">Draw on layer<select value={defaultLayer?.id ?? ''} onChange={(event) => setLayerId(event.target.value)}>
          {layers.map((layer) => <option key={layer.id} value={layer.id}>{layer.name}</option>)}
        </select></label>
        <span className="work-muted" role="status">{vertices.length} vertices</span>
        <button type="button" className="work-button" disabled={!vertices.length} onClick={() => setDraftShape((previous) =>
          previous && previous.vertices.length > 1 ? { ...previous, vertices: previous.vertices.slice(0, -1) } : null)}>Remove last vertex</button>
        {staleDraft && <>
          <p className="work-muted" role="status">The project grid changed while drawing. Discard this draft to use the current grid.</p>
          <button type="button" className="work-button" onClick={() => {
            setDraftShape(null); action.clearError()
          }}>Discard draft vertices</button>
        </>}
        <button className="work-button primary" disabled={!vertices.length || action.pending}>Save draft shape</button>
      </>}
    </form>}
    {action.error && <p className="work-error" role="alert">{action.error}</p>}
  </section>
}
