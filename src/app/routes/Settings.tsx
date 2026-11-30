import { Monitor, Moon, Sun } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { Theme } from '../../data/local/settings'

const themes = [
  { value: 'system', label: 'System', detail: 'Follow your device settings', Icon: Monitor },
  { value: 'light', label: 'Light', detail: '', Icon: Sun },
  { value: 'dark', label: 'Dark', detail: '', Icon: Moon },
] as const

interface SettingsProps {
  theme: Theme
  loading: boolean
  saving: boolean
  error: string
  onChange: (theme: Theme) => Promise<void>
}

export function Settings({ theme, loading, saving, error, onChange }: SettingsProps) {
  const [offline, setOffline] = useState(() => !!navigator.serviceWorker?.controller)
  const [updateReady, setUpdateReady] = useState(false)
  const [storage, setStorage] = useState('')
  useEffect(() => {
    const worker = navigator.serviceWorker
    if (!worker) return
    let active = true
    let detach = () => {}
    const change = () => { setOffline(!!worker.controller); setUpdateReady(false) }
    worker.addEventListener('controllerchange', change)
    void worker.getRegistration().then((registration) => {
      if (!active || !registration) return
      let installing: ServiceWorker | null = null
      const updateStatus = () => setUpdateReady(!!worker.controller &&
        (!!registration.waiting || installing?.state === 'installed'))
      const watch = () => {
        installing?.removeEventListener('statechange', updateStatus)
        installing = registration.installing
        installing?.addEventListener('statechange', updateStatus)
        updateStatus()
      }
      registration.addEventListener('updatefound', watch)
      watch()
      detach = () => {
        registration.removeEventListener('updatefound', watch)
        installing?.removeEventListener('statechange', updateStatus)
      }
    }).catch(() => {})
    return () => { active = false; detach(); worker.removeEventListener('controllerchange', change) }
  }, [])

  async function requestPersistence() {
    try {
      const granted = await navigator.storage?.persist?.()
      setStorage(granted ? 'Persistent storage is enabled.' : 'This browser did not grant persistent storage. Keep a project backup.')
    } catch {
      setStorage('This browser could not change storage settings. Keep a project backup.')
    }
  }
  return (
    <>
      <div className="page-heading">
        <h1>Settings</h1>
        <p>Preferences for this browser.</p>
      </div>
      <section className="settings-panel">
        <fieldset disabled={loading} aria-busy={saving}>
          <legend>Appearance</legend>
          <div className="theme-options">
            {themes.map(({ value, label, detail, Icon }) => (
              <label className="theme-option" key={value}>
                <Icon size={20} aria-hidden="true" />
                <span>
                  <span className="theme-label" id={`theme-${value}`}>{label}</span>
                  {detail && <span className="theme-detail" id={`theme-${value}-detail`}>{detail}</span>}
                </span>
                <input
                  type="radio"
                  name="appearance"
                  value={value}
                  aria-labelledby={`theme-${value}`}
                  aria-describedby={detail ? `theme-${value}-detail` : undefined}
                  checked={theme === value}
                  aria-disabled={saving || undefined}
                  onChange={() => { if (!saving) void onChange(value) }}
                />
              </label>
            ))}
          </div>
        </fieldset>
        <p className="theme-status" role="status">
          {loading ? 'Loading appearance…' : saving ? 'Saving appearance…' : ''}
        </p>
        {error && <p className="theme-error" role="alert">{error}</p>}
      </section>
      <section className="work-panel work-content settings-panel" aria-labelledby="offline-settings">
        <h2 id="offline-settings">Offline and storage</h2>
        <p>{offline ? 'Ready to reopen offline.' : 'Offline reopening requires a loaded production workspace.'}</p>
        {updateReady && <p>Update available. Save any open work and close all SurveyLab tabs to apply it.</p>}
        <p>Use your browser’s install or add-to-home-screen command. Keep project backups for recovery.</p>
        <button className="work-button" onClick={() => { void requestPersistence() }}>Request persistent storage</button>
        {storage && <p role="status">{storage}</p>}
      </section>
    </>
  )
}
