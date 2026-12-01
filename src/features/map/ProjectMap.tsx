import 'ol/ol.css'
import { strToU8, zipSync } from 'fflate'
import Feature from 'ol/Feature.js'
import Point from 'ol/geom/Point.js'
import GeoJSON from 'ol/format/GeoJSON.js'
import GPX from 'ol/format/GPX.js'
import KML from 'ol/format/KML.js'
import TileLayer from 'ol/layer/Tile.js'
import VectorLayer from 'ol/layer/Vector.js'
import OlMap from 'ol/Map.js'
import Zoom from 'ol/control/Zoom.js'
import { defaults as defaultControls } from 'ol/control/defaults.js'
import { fromLonLat } from 'ol/proj.js'
import Projection from 'ol/proj/Projection.js'
import OSM from 'ol/source/OSM.js'
import VectorSource from 'ol/source/Vector.js'
import View from 'ol/View.js'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useOutletContext } from 'react-router'
import type { ProjectWorkspace } from '../../data/local/projects'
import { horizontalCrs, transformHorizontal } from '../../engine/crs'
import { parseGeoJson } from '../../services/import/geojson'
import { limitFile, readZip, safeXml } from '../../services/import/safe-files'
import { download } from '../../services/export/project'

function zoomSymbol(symbol: string) {
  const label = document.createElement('span')
  label.setAttribute('aria-hidden', 'true')
  label.textContent = symbol
  return label
}

async function overlayFeatures(file: File) {
  limitFile(file)
  const format = file.name.split('.').at(-1)?.toLowerCase()
  const options = { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' }
  if (format === 'geojson' || format === 'json') {
    return new GeoJSON().readFeatures(parseGeoJson(await file.text()), options)
  }
  if (format === 'gpx') {
    return new GPX().readFeatures(safeXml(new Uint8Array(await file.arrayBuffer())), options)
  }
  if (format === 'kml' || format === 'kmz') {
    let bytes = new Uint8Array(await file.arrayBuffer())
    if (format === 'kmz') {
      const documents = [...readZip(bytes)].filter(([name]) => name.toLowerCase().endsWith('.kml'))
      if (documents.length !== 1) throw new Error('Choose a KMZ archive with exactly one KML file.')
      bytes = new Uint8Array(documents[0]![1])
    }
    return new KML({ extractStyles: false, showPointNames: false }).readFeatures(safeXml(bytes), options)
  }
  throw new Error('Choose a GeoJSON, KML, KMZ, or GPX overlay.')
}

export function ProjectMap() {
  const workspace = useOutletContext<ProjectWorkspace>()
  const code = workspace.project.crsCode
  return <MapView key={workspace.project.id + ':' + (code ?? 'local')} code={code} points={workspace.points} />
}

function MapView({ code, points }: { code?: string; points: ProjectWorkspace['points'] }) {
  const native = code && horizontalCrs(code).datum !== 'WGS 84' ? code : undefined
  const target = useRef<HTMLDivElement>(null)
  const map = useRef<OlMap | null>(null)
  const source = useRef<VectorSource | null>(null)
  const projectSource = useRef<VectorSource | null>(null)
  const display = useMemo(() => {
    if (!code) return { features: [], error: '' }
    try {
      return { features: points.map((point) => {
        let position = [point.easting, point.northing]
        if (!native) {
          const converted = transformHorizontal(code, 'EPSG:4326', point).coordinate
          if (!('longitude' in converted)) throw new Error('Project points could not be displayed in this map view.')
          position = fromLonLat([converted.longitude, converted.latitude])
        }
        return new Feature({ geometry: new Point(position), name: point.number })
      }), error: '' }
    } catch (reason) {
      return { features: [], error: reason instanceof Error ? reason.message : 'Project points could not be displayed.' }
    }
  }, [code, native, points])
  const [basemap, setBasemap] = useState(false)
  const [pending, setPending] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [format, setFormat] = useState('geojson')

  useEffect(() => {
    if (!target.current) return
    const vector = new VectorSource({ wrapX: false })
    const projectVector = new VectorSource({ wrapX: false })
    const controls = defaultControls({ zoom: false })
    controls.insertAt(0, new Zoom({ zoomInLabel: zoomSymbol('+'), zoomOutLabel: zoomSymbol('−') }))
    const instance = new OlMap({
      target: target.current, layers: [new VectorLayer({ source: vector }), new VectorLayer({ source: projectVector })],
      controls,
      view: native ? new View({ projection: new Projection({ code: native, units: 'm' }),
        center: [500000, 1500000], resolution: 100, minResolution: 0.01 }) :
        new View({ center: fromLonLat([121, 14.6]), zoom: 5, multiWorld: false }),
    })
    source.current = vector
    projectSource.current = projectVector
    map.current = instance
    return () => { instance.setTarget(undefined); source.current = null; projectSource.current = null; map.current = null }
  }, [native])

  useEffect(() => {
    const vector = projectSource.current
    if (!vector) return
    vector.clear()
    vector.addFeatures(display.features)
    const extent = vector.getExtent()
    if (extent && display.features.length) map.current?.getView().fit(extent, { padding: [32, 32, 32, 32], minResolution: 0.5 })
  }, [display])

  useEffect(() => {
    const instance = map.current
    if (!basemap || !instance || native) return
    const layer = new TileLayer({ source: new OSM(), preload: 0 })
    instance.getLayers().insertAt(0, layer)
    return () => { instance.removeLayer(layer) }
  }, [basemap, native])

  async function load(file: File) {
    setPending(true)
    setError('')
    try {
      const features = await overlayFeatures(file)
      const geometries = features.filter((feature) => {
        const extent = feature.getGeometry()?.getExtent()
        return extent?.every(Number.isFinite)
      })
      if (!geometries.length || geometries.length !== features.length || geometries.length > 25_000) {
        throw new Error('The file must contain 1 to 25,000 supported geographic features.')
      }
      const vector = source.current
      if (!vector) return
      vector.clear()
      vector.addFeatures(geometries)
      const extent = vector.getExtent()
      if (extent) map.current?.getView().fit(extent, { padding: [32, 32, 32, 32], maxZoom: 17 })
      setStatus(file.name + ' · ' + geometries.length + ' features')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The overlay could not be read.')
    } finally {
      setPending(false)
    }
  }

  function exportOverlay() {
    setError('')
    try {
      const features = source.current?.getFeatures() ?? []
      if (!features.length) throw new Error('Preview an overlay before exporting it.')
      const copies = features.flatMap((feature) => {
        const geometry = feature.getGeometry()
        if (!geometry) return []
        const name: unknown = feature.get('name')
        return [new Feature({ geometry: geometry.clone(), ...(typeof name === 'string' && { name }) })]
      })
      const options = { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' }
      if (format === 'geojson') {
        download(new Blob([new GeoJSON().writeFeatures(copies, options)], { type: 'application/geo+json' }), 'overlay.geojson')
      } else if (format === 'gpx') {
        if (copies.some((feature) => !['Point', 'LineString', 'MultiLineString'].includes(feature.getGeometry()!.getType()))) {
          throw new Error('GPX export supports waypoints and lines. Use KML or GeoJSON for other geometry.')
        }
        download(new Blob([new GPX().writeFeatures(copies, options)], { type: 'application/gpx+xml' }), 'overlay.gpx')
      } else {
        const kml = new KML({ writeStyles: false }).writeFeatures(copies, options)
        if (format === 'kmz') download(new Blob([new Uint8Array(zipSync({ 'doc.kml': strToU8(kml) }))], { type: 'application/zip' }), 'overlay.kmz')
        else download(new Blob([kml], { type: 'application/vnd.google-earth.kml+xml' }), 'overlay.kml')
      }
    } catch (failure) { setError(failure instanceof Error ? failure.message : 'The overlay could not be exported.') }
  }

  return <section className="work-panel" aria-labelledby="map-title">
    <div className="work-toolbar work-heading">
      <div>
        <h2 id="map-title">{code ? 'Project map' : 'Geographic overlay preview'}</h2>
        <p className="work-muted">{native ? 'Native ' + native + ' view · ' + display.features.length + ' project points' :
          code ? display.features.length + ' project points · source ' + code :
          'Upload a WGS 84 overlay. Local-grid project points need georeferencing to appear here.'}</p>
      </div>
      {!native && <label className="work-check"><input type="checkbox" checked={basemap} onChange={(event) => setBasemap(event.target.checked)} />
        OpenStreetMap basemap · sends tile requests
      </label>}
    </div>
    {!native && <div className="work-toolbar">
      <label className="work-field">Local overlay file<input type="file" accept=".geojson,.json,.kml,.kmz,.gpx" disabled={pending}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void load(file)
        }} /></label>
      <button className="work-button" disabled={!status || pending} onClick={() => {
        source.current?.clear(); setStatus(''); setError('')
      }}>Clear overlay</button>
      {status && <>
        <label className="work-field">Overlay export format<select value={format} onChange={(event) => setFormat(event.target.value)}>
          <option value="geojson">GeoJSON</option><option value="kml">KML</option><option value="kmz">KMZ</option><option value="gpx">GPX</option>
        </select></label>
        <button className="work-button" onClick={exportOverlay}>Download overlay</button>
      </>}
      <p className="work-muted" role="status">{pending ? 'Reading overlay…' : status}</p>
    </div>}
    {(error || display.error) && <p className="work-error" role="alert">{error || display.error}</p>}
    <div className="live-map" ref={target} role="region" aria-label="Geographic map" tabIndex={0} />
  </section>
}
