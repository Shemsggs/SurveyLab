import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useOutletContext } from 'react-router'
import { Dexie } from 'dexie'
import { database } from '../../data/local/database'
import { projects, type ProjectWorkspace } from '../../data/local/projects'
import { exportBackup } from '../../services/backup/project'
import { download, projectExport, type PointExportOptions } from '../../services/export/project'
import { layouts, type Mapping, type PointPreview, type PreviewOptions } from '../../services/import/points'
import { horizontalCrs } from '../../engine/crs'
import { readFormText, useProjectAction } from '../projects/ProjectRoutes'

const exportFormats = [
  ['csv', 'CSV points'], ['txt', 'Tab-delimited points'], ['json', 'JSON points'], ['xlsx', 'Excel workbook'],
  ['geojson', 'WGS 84 GeoJSON points'],
  ['dxf', 'DXF points with grid sidecar'], ['pdf', 'Draft PDF report'], ['svg', 'Draft SVG plan'], ['png', 'Draft PNG plan'],
] as const
const mappingFields = [['number', 'Point ID'], ['easting', 'Easting'], ['northing', 'Northing'],
  ['elevation', 'Elevation'], ['description', 'Description']] as const

interface WorkerResponse { preview?: PointPreview; error?: string }

export function ProjectFiles() {
  const workspace = useOutletContext<ProjectWorkspace>()
  const { project, points } = workspace
  const [file, setFile] = useState<File | null>(null)
  const [layout, setLayout] = useState<PreviewOptions['layout']>('PENZD')
  const [preview, setPreview] = useState<PointPreview | null>(null)
  const [reading, setReading] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [exportFormat, setExportFormat] = useState<typeof exportFormats[number][0]>('csv')
  const worker = useRef<Worker | null>(null)
  const timeout = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const action = useProjectAction()
  const georeferenced = !!project.crsCode && horizontalCrs(project.crsCode).datum === 'WGS 84'
  const isGeoJson = !!file?.name.toLowerCase().endsWith('.geojson')
  const groups = [...new Set(points.map((point) => point.group).filter(Boolean))].sort()
  const delimited = exportFormat === 'csv' || exportFormat === 'txt'

  useEffect(() => () => { worker.current?.terminate(); clearTimeout(timeout.current) }, [])

  function inspect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!file) return
    setReading(true); setPreview(null); setStatus(''); setError('')
    const form = new FormData(event.currentTarget)
    const custom: Mapping = Object.fromEntries(mappingFields.flatMap(([field]) => {
      const value = readFormText(form, field)
      return value === '' ? [] : [[field, Number(value) - 1]]
    }))
    const options: PreviewOptions = {
      header: form.has('header'), layout, custom, known: points.map((point) => point.number),
      delimiter: readFormText(form, 'delimiter') as PreviewOptions['delimiter'],
      crsCode: project.crsCode,
      unit: project.unit,
    }
    let instance: Worker
    try {
      instance = new Worker(new URL('../../workers/point-import.worker.ts', import.meta.url), { type: 'module' })
    } catch {
      setError('Background import is unavailable in this browser.'); setReading(false); return
    }
    worker.current = instance
    function complete() { clearTimeout(timeout.current); instance.terminate(); worker.current = null; setReading(false) }
    instance.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
      if (data.preview) setPreview(data.preview)
      if (data.error) setError(data.error)
      complete()
    }
    instance.onerror = () => { setError('The import could not be read. Review the file format or choose a smaller file.'); complete() }
    timeout.current = setTimeout(() => { setError('The file preview exceeded the processing time limit. Try a smaller file.'); complete() }, 60_000)
    instance.postMessage({ file, options })
  }

  return <>
    {project.status === 'active' && <section className="work-panel work-content" aria-labelledby="file-import-title">
      <h2 id="file-import-title">Import point records</h2>
      <p>CSV, TXT, XLSX, JSON rows, or ASCII DXF POINT entities.{georeferenced ? ' WGS 84 GeoJSON points can be converted into this project.' : ''}</p>
      <form className="work-form" onSubmit={inspect} onChange={() => { setPreview(null); setConfirmed(false); setStatus('') }}>
        <fieldset className="form-wide import-fields" disabled={reading || action.pending}>
          <label className="form-wide">Point file<input type="file" accept={'.csv,.txt,.xlsx,.json,.dxf' + (georeferenced ? ',.geojson' : '')} required
            onChange={(event) => { setFile(event.currentTarget.files?.[0] ?? null); setError('') }} /></label>
          {!isGeoJson && <>
          <label>Column order<select value={layout} onChange={(event) => setLayout(event.target.value as typeof layout)}>
            {layouts.map((name) => <option key={name} value={name}>{name === 'custom' ? 'Custom columns' : name}</option>)}
          </select></label>
          <label>Delimiter<select name="delimiter"><option value="">Detect automatically</option><option value=",">Comma</option>
            <option value={'\t'}>Tab</option><option value=";">Semicolon</option><option value=" ">Space</option></select></label>
          <label className="work-check"><input type="checkbox" name="header" /> First record is a header</label>
          {layout === 'custom' && <div className="form-wide work-form">
            {mappingFields.map(([field, label]) => <label key={field}>{label} column
              <input name={field} type="number" min="1" max="256" required={field === 'easting' || field === 'northing'} />
            </label>)}
          </div>}
          </>}
          <div className="form-wide"><button className="work-button" disabled={!file}>{reading ? 'Reading file…' : 'Preview import'}</button></div>
        </fieldset>
      </form>
      {error && <p className="work-error" role="alert">{error}</p>}
      {status && <p className="work-muted" role="status">{status}</p>}
      {preview && <div className="import-preview">
        <p role="status">{preview.rows.length} valid · {preview.invalid} invalid · {preview.total} total records</p>
        {!!preview.errors.length && <div className="import-errors" role="region" aria-label="Invalid records" tabIndex={0}>
          <ul>{preview.errors.map((item) => <li key={item.row}>Row {item.row} · {item.reason}</li>)}</ul>
          {preview.invalid > preview.errors.length && <p>{preview.invalid - preview.errors.length} additional invalid records.</p>}
        </div>}
        {!!preview.rows.length && <div className="table-scroll" tabIndex={0} role="region" aria-label="Point import preview">
          <table><thead><tr><th scope="col">Row</th><th scope="col">Point ID</th>
            {preview.format === 'geojson' && <><th scope="col">Source longitude</th><th scope="col">Source latitude</th></>}
            <th scope="col">Easting</th><th scope="col">Northing</th><th scope="col">Elevation</th></tr></thead>
            <tbody>{preview.rows.slice(0, 20).map(({ row, input, sourcePosition }) => <tr key={row}><th scope="row">{row}</th><td>{input.number}</td>
              {sourcePosition && <><td>{sourcePosition.longitude}</td><td>{sourcePosition.latitude}</td></>}
              <td>{input.easting}</td><td>{input.northing}</td><td>{input.elevation}</td></tr>)}</tbody>
          </table>
        </div>}
        {!!preview.rows.length && !preview.invalid && <div className="work-actions">
          <label className="work-check"><input type="checkbox" checked={confirmed} onChange={(event) => setConfirmed(event.target.checked)} />
            {preview.format === 'geojson' ?
              'Source points use WGS 84 longitude and latitude. Import horizontal positions into ' + project.crsCode + '.' :
              project.crsCode ? 'Source coordinates use ' + project.crsCode + ' and ' + project.unit :
                'Source coordinates use this project’s local grid and ' + project.unit}
          </label>
          <button className="work-button primary" disabled={!confirmed || action.pending} onClick={() => {
            if (!file) return
            void action.run(async () => {
              if (preview.crsCode !== project.crsCode || preview.unit !== project.unit) {
                throw new Error('The project CRS or unit changed. Preview this file again.')
              }
              await projects.savePoints(project.id, preview.rows.map(({ input, original, sourcePosition }) =>
                ({ input, original, sourcePosition, source: 'import' })), project,
                { file, filename: file.name, format: preview.format })
              setStatus(preview.rows.length + ' points imported.')
              setPreview(null); setConfirmed(false)
            })
          }}>Import all points</button>
        </div>}
      </div>}
    </section>}
    <section className="work-panel work-content" aria-labelledby="export-title">
      <h2 id="export-title">Reports and exports</h2>
      <form className="work-form" onSubmit={(event) => {
        event.preventDefault()
        const form = new FormData(event.currentTarget)
        const format = readFormText(form, 'format') as typeof exportFormats[number][0]
        const decimals = readFormText(form, 'decimals')
        const delimiter = readFormText(form, 'separator')
        const options: PointExportOptions = {
          group: readFormText(form, 'group') || undefined,
          order: readFormText(form, 'order') === 'PNEZD' ? 'PNEZD' : 'PENZD',
          decimals: decimals === '' ? undefined : Number(decimals),
          delimiter: delimiter ? delimiter as PointExportOptions['delimiter'] : undefined,
        }
        void action.run(async () => {
          const runs = format === 'pdf' ? await database.traverse_runs.where('[projectId+createdAt]')
            .between([project.id, Dexie.minKey], [project.id, Dexie.maxKey], true, true).toArray() : []
          const result = await projectExport(workspace, format, runs, options)
          download(result.blob, project.name + '.' + result.extension)
        })
      }}>
        <label>Export format<select name="format" value={exportFormat} onChange={(event) => setExportFormat(event.target.value as typeof exportFormat)}>
          {exportFormats.filter(([format]) => format !== 'geojson' || georeferenced)
            .map(([format, label]) => <option value={format} key={format}>{label}</option>)}
        </select></label>
        {!!groups.length && ['csv', 'txt', 'json', 'xlsx', 'geojson'].includes(exportFormat) &&
          <label>Point group<select name="group"><option value="">All points</option>
            {groups.map((group) => <option key={group}>{group}</option>)}</select></label>}
        {delimited && <>
          <label>Export column order<select name="order"><option>PENZD</option><option>PNEZD</option></select></label>
          <label>Export delimiter<select name="separator"><option value="">Format default</option><option value=",">Comma</option>
            <option value=";">Semicolon</option><option value={'\t'}>Tab</option></select></label>
          <label>Export decimal places<input name="decimals" type="number" min="0" max="12" placeholder="Full precision" /></label>
        </>}
        <div className="work-actions">
          <button className="work-button" disabled={action.pending}>Download export</button>
          <button className="work-button" type="button" disabled={action.pending} onClick={() => void action.run(async () => {
            download(await exportBackup(project.id), project.name + '.surveylab')
          })}>Download project backup</button>
        </div>
      </form>
    </section>
    {action.error && <p className="work-error" role="alert">{action.error}</p>}
  </>
}
