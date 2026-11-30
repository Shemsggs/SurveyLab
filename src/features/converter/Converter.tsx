import { useState, type FormEvent } from 'react'
import { horizontalCrs, transformHorizontal } from '../../engine/crs'
import { crsName, projectedCodes } from '../../engine/crs-codes'
import { readFormText } from '../projects/ProjectRoutes'

const codes = ['EPSG:4326', 'EPSG:4683', 'EPSG:4253', ...projectedCodes]

function CRSOptions() {
  return codes.map((code) => <option key={code} value={code}>{code} · {crsName(code)}</option>)
}

export function Converter() {
  const [source, setSource] = useState('EPSG:4326')
  const [target, setTarget] = useState('EPSG:32651')
  const [result, setResult] = useState<ReturnType<typeof transformHorizontal> | null>(null)
  const [error, setError] = useState('')
  const geographic = horizontalCrs(source).kind === 'geographic'

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const first = Number(readFormText(form, 'first'))
    const second = Number(readFormText(form, 'second'))
    try {
      setResult(transformHorizontal(source, target, geographic ? { longitude: first, latitude: second } : { easting: first, northing: second }))
      setError('')
    } catch (failure) {
      setResult(null)
      setError(failure instanceof Error ? failure.message : 'The conversion failed.')
    }
  }
  return <>
    <div className="page-heading"><h1>Coordinate converter</h1><p>Horizontal conversions within WGS 84 or PRS92.</p></div>
    <section className="work-panel work-content" aria-label="Coordinate conversion">
      <form className="work-form" onSubmit={submit} onChange={() => { setResult(null); setError('') }}>
        <label>Source CRS<select value={source} onChange={(event) => setSource(event.target.value)}><CRSOptions /></select></label>
        <label>Target CRS<select value={target} onChange={(event) => setTarget(event.target.value)}><CRSOptions /></select></label>
        <label>{geographic ? 'Longitude (degrees)' : 'Easting (metres)'}<input key={geographic ? 'lon' : 'east'} name="first" type="number" step="any" required /></label>
        <label>{geographic ? 'Latitude (degrees)' : 'Northing (metres)'}<input key={geographic ? 'lat' : 'north'} name="second" type="number" step="any" required /></label>
        <div className="form-wide"><button className="work-button primary">Convert</button></div>
      </form>
      {error && <p className="work-error" role="alert">{error}</p>}
      {result && <div className="work-content" role="status">
        <h2>Converted coordinate</h2>
        <p>{result.source.code} to {result.target.code} · {result.operation}</p>
        <dl className="coordinate-result">
          {Object.entries(result.coordinate).map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value} {result.target.unit}</dd></div>)}
        </dl>
      </div>}
    </section>
  </>
}
