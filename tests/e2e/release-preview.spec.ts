import { expect, test } from '@playwright/test'

test('serves the production shell and assets with deployment headers', async ({ request }) => {
  const deepLink = await request.get('/projects/release-preview/points')
  expect(deepLink.ok()).toBe(true)
  expect(deepLink.headers()['content-type']).toMatch(/^text\/html\b/)
  expect(deepLink.headers()['content-security-policy']).toContain("script-src 'self'")
  expect(deepLink.headers()['x-content-type-options']).toBe('nosniff')
  expect(deepLink.headers()['referrer-policy']).toBe('strict-origin-when-cross-origin')

  const index = await request.get('/index.html')
  expect(index.headers()['cache-control']).toBe('no-cache')
  const shell = await deepLink.text()
  expect(shell).toBe(await index.text())
  const entryPath = /<script[^>]+src="(\/assets\/[^" ]+\.js)"/.exec(shell)?.[1]
  expect(entryPath).toBeDefined()
  const entry = await request.get(entryPath!)
  expect(entry.ok()).toBe(true)
  expect(entry.headers()['content-type']).toMatch(/javascript/)
  expect(entry.headers()['cache-control']).toBe('public, max-age=31536000, immutable')

  const worker = await request.get('/sw.js?release-check=1')
  expect(worker.ok()).toBe(true)
  expect(worker.headers()['content-type']).toMatch(/javascript/)
  expect(worker.headers()['cache-control']).toBe('no-cache')
})
