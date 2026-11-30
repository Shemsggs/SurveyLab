import { ArrowLeftRight, Calculator, Cloud, Crosshair, FolderOpen, HardDrive, LayoutDashboard, Settings2 } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { Link, Navigate, NavLink, Route, Routes } from 'react-router'
import { settings, type Theme } from '../data/local/settings'
import { Overview } from './routes/Overview'
import { Settings } from './routes/Settings'
const ProjectList = lazy(() => import('../features/projects/ProjectRoutes').then((module) => ({ default: module.ProjectList })))
const ProjectLayout = lazy(() => import('../features/projects/ProjectRoutes').then((module) => ({ default: module.ProjectLayout })))
const ProjectPoints = lazy(() => import('../features/points/ProjectPoints').then((module) => ({ default: module.ProjectPoints })))
const ProjectTraverse = lazy(() => import('../features/traverse/ProjectTraverse').then((module) => ({ default: module.ProjectTraverse })))
const ProjectLots = lazy(() => import('../features/lots/ProjectLots').then((module) => ({ default: module.ProjectLots })))
const ProjectPlot = lazy(() => import('../features/plotting/ProjectPlot').then((module) => ({ default: module.ProjectPlot })))
const ProjectMap = lazy(() => import('../features/map/ProjectMap').then((module) => ({ default: module.ProjectMap })))
const Converter = lazy(() => import('../features/converter/Converter').then((module) => ({ default: module.Converter })))
const ProjectFiles = lazy(() => import('../features/imports/ProjectFiles').then((module) => ({ default: module.ProjectFiles })))
const Subdivision = lazy(() => import('../features/terrain/AdvancedTools').then((module) => ({ default: module.Subdivision })))
const Terrain = lazy(() => import('../features/terrain/AdvancedTools').then((module) => ({ default: module.Terrain })))
const CloudSync = lazy(() => import('../features/sync/CloudSync').then((module) => ({ default: module.CloudSync })))
const Calculators = lazy(() => import('../features/calculators/Calculators').then((module) => ({ default: module.Calculators })))

export function App() {
  const [theme, setTheme] = useState<Theme>('system')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [themeError, setThemeError] = useState('')

  useEffect(() => {
    let active = true

    void settings.readTheme().then(
      (storedTheme) => {
        if (!active) return
        setTheme(storedTheme)
        setLoading(false)
      },
      () => {
        if (!active) return
        setThemeError('Your saved appearance could not be loaded. Reload to try again.')
        setLoading(false)
      },
    )

    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    document.documentElement.dataset.theme = theme
  }, [theme])

  async function changeTheme(value: Theme) {
    setSaving(true)
    setThemeError('')
    try {
      await settings.saveTheme(value)
      setTheme(value)
    } catch {
      setThemeError('Your appearance could not be saved. Choose it again to retry.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="app-shell">
      <a className="skip-link" href="#workspace">Skip to workspace</a>
      <header className="masthead">
        <Link className="wordmark" to="/dashboard">
          <span className="wordmark-mark"><Crosshair size={20} aria-hidden="true" /></span>
          SurveyLab
        </Link>
        <span className="guest"><HardDrive size={15} aria-hidden="true" /> Guest workspace</span>
      </header>
      <nav className="sidebar" aria-label="Workspace">
        <NavLink to="/dashboard"><LayoutDashboard size={17} aria-hidden="true" />Overview</NavLink>
        <NavLink to="/projects"><FolderOpen size={17} aria-hidden="true" />Projects</NavLink>
        <NavLink to="/calculators"><Calculator size={17} aria-hidden="true" />Calculators</NavLink>
        <NavLink to="/converter"><ArrowLeftRight size={17} aria-hidden="true" />Converter</NavLink>
        {import.meta.env.VITE_ENABLE_CLOUD_SYNC === 'true' && <NavLink to="/sync"><Cloud size={17} aria-hidden="true" />Cloud sync</NavLink>}
        <NavLink to="/settings"><Settings2 size={17} aria-hidden="true" />Settings</NavLink>
      </nav>
      <main id="workspace" className="workspace" tabIndex={-1}>
        <Suspense fallback={<p role="status">Opening workspace…</p>}><Routes>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<Overview />} />
          <Route path="/projects" element={<ProjectList />} />
          <Route path="/projects/:projectId" element={<ProjectLayout />}>
            <Route index element={<Navigate to="points" replace />} />
            <Route path="points" element={<ProjectPoints />} />
            <Route path="plot" element={<ProjectPlot />} />
            <Route path="traverse" element={<ProjectTraverse />} />
            <Route path="lots" element={<ProjectLots />} />
            <Route path="map" element={<ProjectMap />} />
            <Route path="reports" element={<ProjectFiles />} />
            <Route path="subdivision" element={<Subdivision />} />
            <Route path="terrain" element={<Terrain />} />
          </Route>
          <Route path="/converter" element={<Converter />} />
          <Route path="/calculators" element={<Calculators />} />
          <Route path="/sync" element={<CloudSync />} />
          <Route path="/settings" element={
            <Settings theme={theme} loading={loading} saving={saving} error={themeError} onChange={changeTheme} />
          } />
          <Route path="*" element={
            <div className="page-heading">
              <h1>Page unavailable</h1>
              <Link className="text-link" to="/dashboard">Return to overview</Link>
            </div>
          } />
        </Routes></Suspense>
      </main>
    </div>
  )
}
