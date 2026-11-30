import { useState } from 'react'
import { Link, useOutletContext } from 'react-router'
import { projectGrid, resolveVertices, type ProjectWorkspace } from '../../data/local/projects'
import { azimuthToBearing } from '../../engine/angles'
import { inverse, samePoint } from '../../engine/coordinates'
import { measurePolygon } from '../../engine/polygons'

export function ProjectLots() {
  const { project, plots, points } = useOutletContext<ProjectWorkspace>()
  const [selected, setSelected] = useState('')
  const boundaries = plots.filter((plot) => plot.kind === 'polygon')
  const plot = boundaries.find((boundary) => boundary.id === selected) ?? boundaries[0]
  if (!plot) return <section className="work-panel work-content">
    <h2>Lot boundaries</h2>
    <p>Create a draft polygon in <Link className="text-link" to="../plot">Plot</Link> to calculate a lot description.</p>
  </section>

  const grid = projectGrid(project)
  const coordinates = resolveVertices(plot.vertices, new Map(points.map((point) => [point.id, point])))
  const measure = measurePolygon(grid, coordinates)
  const limit = samePoint(coordinates[0]!, coordinates.at(-1)!) ? coordinates.length - 1 : coordinates.length
  const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 6 })
  const description = coordinates.slice(0, limit).map((point, index) => {
    const next = (index + 1) % limit
    const result = inverse(grid, point, coordinates[next]!)
    const bearing = azimuthToBearing(result.azimuthDegrees!)
    const direction = bearing.kind === 'cardinal' ? bearing.direction :
      bearing.northSouth + ' ' + number.format(bearing.angleDegrees) + '° ' + bearing.eastWest
    return 'Corner ' + (index + 1) + ' to ' + (next + 1) + ' · ' + direction + ' · ' + number.format(result.distance) + ' ' + project.unit
  })
  return <section className="work-panel" aria-labelledby="lot-title">
    <div className="work-toolbar work-heading">
      <div><h2 id="lot-title">Draft technical description</h2><p className="work-muted">Pending professional verification</p></div>
      <label className="work-field">Boundary<select value={plot.id} onChange={(event) => setSelected(event.target.value)}>
        {boundaries.map((shape, index) => <option key={shape.id} value={shape.id}>{shape.label || 'Boundary ' + (index + 1)}</option>)}
      </select></label>
    </div>
    <div className="work-content lot-summary">
      <p>{number.format(measure.area)} {project.unit}² area · {number.format(measure.perimeter)} {project.unit} perimeter</p>
      <p>Start at E {number.format(coordinates[0]!.easting)}, N {number.format(coordinates[0]!.northing)} on {project.crsCode ?? 'the project local grid'}.</p>
      <ol>{description.map((line) => <li key={line}>{line}</li>)}</ol>
    </div>
  </section>
}
