import { defineConfig } from '@playwright/test'

const baseURL = 'http://127.0.0.1:4173'
const browserName = process.env.PLAYWRIGHT_BROWSER ?? 'chromium'
if (browserName !== 'chromium' && browserName !== 'firefox' && browserName !== 'webkit') {
  throw new Error('Set PLAYWRIGHT_BROWSER to chromium, firefox, or webkit.')
}

export default defineConfig({
  testDir: 'tests/e2e',
  use: {
    baseURL,
    browserName,
    channel: process.env.PLAYWRIGHT_CHANNEL,
  },
  webServer: {
    command: 'node node_modules/vite/bin/vite.js preview --host 127.0.0.1 --port 4173 --strictPort',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
  },
})
