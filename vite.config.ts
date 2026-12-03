import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { configDefaults, defineConfig } from 'vitest/config'
import { offlineShell } from './scripts/offline.ts'
import { previewHeaders } from './scripts/preview-headers.ts'
import { loadEnv } from 'vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const publishableKey = env.VITE_SUPABASE_PUBLISHABLE_KEY
  if (publishableKey && !/^sb_publishable_[A-Za-z0-9_-]+$/.test(publishableKey)) {
    throw new Error('VITE_SUPABASE_PUBLISHABLE_KEY must be a Supabase publishable key.')
  }
  if (env.VITE_ENABLE_CLOUD_SYNC === 'true' && (!publishableKey || !env.VITE_SUPABASE_URL)) {
    throw new Error('Cloud sync requires a Supabase URL and publishable key.')
  }
  return {
    plugins: [react(), tailwindcss(), offlineShell(), previewHeaders()],
    worker: { format: 'es' },
    test: {
      exclude: [...configDefaults.exclude, 'tests/e2e/**'],
    },
  }
})
