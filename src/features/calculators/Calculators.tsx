import { useState, type FormEvent } from 'react'
import { azimuthToBearing, decimalDegreesToDms } from '../../engine/angles'
import { forward, inverse, midpoint, type LocalGrid } from '../../engine/coordinates'
import { geodesicInverse } from '../../engine/crs'
import { differentialLevel, slope } from '../../engine/field'
import { intersectSegments, offsetPoint } from '../../engine/lines'
import { convertArea, convertLength, type AreaUnit, type LinearUnit } from '../../engine/units'
import { linearUnits } from '../../data/schemas/project'
import { readFormText } from '../projects/ProjectRoutes'

const methods = [
  ['inverse', 'Distance, azimuth and midpoint'], ['forward', 'Forward coordinates'], ['intersection', 'Segment intersection'],
  ['offset', 'Chainage and offset'], ['bearing', 'Bearing and DMS'], ['length', 'Length conversion'], ['area', 'Area conversion'],
  ['slope', 'Slope and grade'], ['level', 'Differential leveling'], ['geodesic', 'WGS 84 geodesic distance'],
] as const
type Method = typeof methods[number][0]
type Value = string | number | null
type Results = [string, Value][]

function bearing(value: number) {
  const result = azimuthToBearing(value)
  return result.kind === 'cardinal' ? result.direction : result.northSouth + ' ' + result.angleDegrees + '° ' + result.eastWest
}

function calculate(method: Method, form: FormData): Results {
  function number(name: string) {
    const text = readFormText(form, name).trim()
    const value = Number(text)
    if (!text || !Number.isFinite(value)) throw new Error('Enter a finite number for ' + name + '.')
    return value
  }
  const unit = readFormText(form, 'Grid unit') as LinearUnit
  const grid: LocalGrid = { kind: 'local', id: 'calculator-local-grid', unit: unit || 'm' }
  const point = (name: string) => ({ easting: number(name + ' easting'), northing: number(name + ' northing') })
  const values = (result: { easting: number; northing: number }): Results => [['Easting', result.easting], ['Northing', result.northing]]
  switch (method) {
    case 'inverse': {
      const a = point('First'), b = point('Second')
      const result = inverse(grid, a, b), center = midpoint(grid, a, b)
      return [['Distance', result.distance], ['Grid azimuth (°)', result.azimuthDegrees],
        ['Quadrant bearing', result.azimuthDegrees === null ? null : bearing(result.azimuthDegrees)],
        ['Midpoint easting', center.easting], ['Midpoint northing', center.northing]]
    }
    case 'forward': return values(forward(grid, point('First'), number('Grid azimuth'), number('Distance')))
    case 'intersection': {
      const result = intersectSegments(grid, point('First'), point('Second'), point('Third'), point('Fourth'))
      if (result.kind === 'point') return values(result.point)
      if (result.kind === 'overlap') return [['Result', 'Overlapping segments'], ['Start E', result.start.easting],
        ['Start N', result.start.northing], ['End E', result.end.easting], ['End N', result.end.northing]]
      return [['Result', 'Disjoint segments']]
    }
    case 'offset': return values(offsetPoint(grid, point('First'), point('Second'), number('Chainage'), number('Offset (right positive)')))
    case 'bearing': {
      const azimuth = number('Grid azimuth')
      const dms = decimalDegreesToDms(azimuth)
      return [['Quadrant bearing', bearing(azimuth)], ['Input angle in DMS',
        (dms.sign < 0 ? '−' : '') + dms.degrees + '° ' + dms.minutes + '′ ' + dms.seconds + '″']]
    }
    case 'length': return [[readFormText(form, 'To unit'), convertLength(number('Measurement'),
      readFormText(form, 'From unit') as LinearUnit, readFormText(form, 'To unit') as LinearUnit)]]
    case 'area': return [[readFormText(form, 'To unit'), convertArea(number('Measurement'),
      readFormText(form, 'From unit') as AreaUnit, readFormText(form, 'To unit') as AreaUnit)]]
    case 'slope': {
      const calculated = slope(number('Horizontal run'), number('Elevation difference'))
      return [['Slope distance', calculated.distance], ['Grade (%)', calculated.grade], ['Slope angle (°)', calculated.angle]]
    }
    case 'level': {
      const observations = readFormText(form, 'observations').trim().split(/\r?\n/).map((line, index) => {
        const fields = line.split(',').map((part) => part.trim())
        if (fields.length !== 2 || fields.some((part) => !part || !/^[+-]?(?:\d+(?:[.]\d*)?|[.]\d+)(?:e[+-]?\d+)?$/i.test(part))) {
          throw new Error('Enter backsight and foresight separated by a comma on line ' + (index + 1) + '.')
        }
        return { backsight: Number(fields[0]), foresight: Number(fields[1]) }
      })
      const result = differentialLevel(number('Starting elevation'), observations)
      return [['Elevation change', result.change], ...result.stations.map((station, index): [string, number] =>
        ['Station ' + (index + 1) + ' elevation', station.elevation])]
    }
    case 'geodesic': {
      const result = geodesicInverse({ longitude: number('First longitude'), latitude: number('First latitude') },
        { longitude: number('Second longitude'), latitude: number('Second latitude') })
      return [['Ellipsoidal distance (m)', result.distance], ['Initial geodetic azimuth (°)', result.azimuth]]
    }
  }
}

function Numeric({ names }: { names: string[] }) {
  return names.map((name) => <label key={name}>{name}<input name={name} type="number" step="any" required /></label>)
}

export function Calculators() {
  const [method, setMethod] = useState<Method>('inverse')
  const [results, setResults] = useState<Results>([])
  const [error, setError] = useState('')
  const planar = ['inverse', 'forward', 'intersection', 'offset'].includes(method)
  const units = method === 'area' ? ['m2', 'ha', 'km2', 'ft2', 'us-survey-ft2', 'acre'] : linearUnits

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    try { setResults(calculate(method, new FormData(event.currentTarget))); setError('') }
    catch (failure) { setResults([]); setError(failure instanceof Error ? failure.message : 'The calculation failed.') }
  }
  return <>
    <div className="page-heading"><h1>Calculators</h1><p>Local computations for draft survey work.</p></div>
    <section className="work-panel work-content">
      <label className="work-field calculator-method">Calculation<select value={method} onChange={(event) => {
        setMethod(event.target.value as Method); setResults([]); setError('')
      }}>{methods.map(([id, label]) => <option value={id} key={id}>{label}</option>)}</select></label>
      <form key={method} className="work-form" onSubmit={submit} onChange={() => { setResults([]); setError('') }}>
        {planar && <>
          <label className="form-wide">Grid unit<select name="Grid unit">{linearUnits.map((unit) => <option key={unit}>{unit}</option>)}</select></label>
          <Numeric names={['First easting', 'First northing']} />
          {method !== 'forward' && <Numeric names={['Second easting', 'Second northing']} />}
        </>}
        {method === 'forward' && <Numeric names={['Grid azimuth', 'Distance']} />}
        {method === 'intersection' && <Numeric names={['Third easting', 'Third northing', 'Fourth easting', 'Fourth northing']} />}
        {method === 'offset' && <Numeric names={['Chainage', 'Offset (right positive)']} />}
        {method === 'bearing' && <Numeric names={['Grid azimuth']} />}
        {(method === 'length' || method === 'area') && <>
          <Numeric names={['Measurement']} />
          <span />
          {['From unit', 'To unit'].map((key) => <label key={key}>{key}<select name={key}>{units.map((unit) => <option key={unit}>{unit}</option>)}</select></label>)}
        </>}
        {method === 'slope' && <Numeric names={['Horizontal run', 'Elevation difference']} />}
        {method === 'level' && <>
          <Numeric names={['Starting elevation']} />
          <label className="form-wide">Backsight, foresight. One station per line<textarea name="observations" required rows={5} maxLength={30000} /></label>
        </>}
        {method === 'geodesic' && <Numeric names={['First longitude', 'First latitude', 'Second longitude', 'Second latitude']} />}
        <div className="form-wide"><button className="work-button primary">Calculate</button></div>
      </form>
      {error && <p className="work-error" role="alert">{error}</p>}
      {!!results.length && <dl className="coordinate-result" role="status">
        {results.map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value ?? 'Undefined'}</dd></div>)}
      </dl>}
    </section>
  </>
}
