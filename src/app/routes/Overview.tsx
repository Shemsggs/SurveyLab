import { ArrowUp, Crosshair, Grid2X2 } from 'lucide-react'
import { samplePoints as points } from '../../features/projects/sample'

export function Overview() {
  return (
    <>
      <div className="page-heading">
        <h1>Survey workspace</h1>
        <p>Explore a sample boundary and its coordinate records.</p>
      </div>

      <section className="survey-panel" aria-labelledby="boundary-title">
        <div className="panel-heading">
          <h2 id="boundary-title"><Grid2X2 size={17} aria-hidden="true" /> Sample boundary</h2>
          <span className="sample-label">Synthetic data</span>
        </div>
        <div className="survey-body">
          <figure className="plot" aria-label="Sample rectangle, 30 metres east–west and 40 metres north–south. Coordinates appear in the table below.">
            <div className="north-arrow" aria-hidden="true">N<ArrowUp size={20} /></div>
            <div className="boundary" aria-hidden="true">
              <span className="plot-point north-west">P002</span>
              <span className="plot-point north-east">P003</span>
              <span className="plot-point south-west">P001</span>
              <span className="plot-point south-east">P004</span>
              <span className="plot-width">30 m</span>
              <span className="plot-length">40 m</span>
            </div>
            <div className="plot-scale" aria-hidden="true"><span />10 m</div>
          </figure>
          <div className="survey-details">
            <h3>Boundary details</h3>
            <dl>
              <div><dt>Area</dt><dd>1,200 <span>m²</span></dd></div>
              <div><dt>Perimeter</dt><dd>140 <span>m</span></dd></div>
              <div><dt>Coordinate system</dt><dd className="grid-label">Local grid</dd></div>
            </dl>
            <p className="draft-note">Draft illustration</p>
          </div>
        </div>
      </section>

      <section className="points-panel" aria-labelledby="points-title">
        <div className="panel-heading">
          <h2 id="points-title"><Crosshair size={17} aria-hidden="true" /> Sample points</h2>
          <span className="point-count">{points.length} points</span>
        </div>
        <div className="table-scroll" tabIndex={0} role="region" aria-labelledby="points-title">
          <table aria-label="Sample coordinates in metres">
            <thead>
              <tr>
                <th scope="col">Point ID</th>
                <th scope="col">Easting (m)</th>
                <th scope="col">Northing (m)</th>
                <th scope="col">Elevation (m)</th>
                <th scope="col">Code</th>
              </tr>
            </thead>
            <tbody>
              {points.map((point) => (
                <tr key={point.id}>
                  <th scope="row">{point.id}</th>
                  <td>{point.east}</td>
                  <td>{point.north}</td>
                  <td>{point.elevation}</td>
                  <td>COR</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  )
}
