import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname } from 'node:path'
import { expect, test, type Page } from '@playwright/test'

const types: Record<string, string> = {
  '.js': 'text/javascript', '.html': 'text/html', '.css': 'text/css', '.woff2': 'font/woff2',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json',
}

function installUpdate(page: Page) {
  return page.evaluate(async () => {
    const registration = await navigator.serviceWorker.ready
    const finished = new Promise<ServiceWorkerState>((resolve) => {
      registration.addEventListener('updatefound', () => {
        const worker = registration.installing!
        worker.addEventListener('statechange', () => {
          if (worker.state === 'redundant' || worker.state === 'installed') resolve(worker.state)
        })
      }, { once: true })
    })
    await registration.update()
    return finished
  })
}

test('rejects incomplete releases and preserves offline data through an update and rollback', async ({ page, context }) => {
  const worker = await readFile('dist/sw.js', 'utf8')
  const shell = await readFile('dist/index.html', 'utf8')
  const version = /const version = prefix \+ '([^']+)'/.exec(worker)![1]!
  const entry = /<script[^>]+src="([^"]+)"/.exec(shell)![1]!
  let release = 'initial'
  const server = createServer(async (request, response) => {
    const path = new URL(request.url!, 'http://127.0.0.1').pathname
    response.setHeader('Cache-Control', 'no-store')
    if (path === '/sw.js') {
      response.setHeader('Content-Type', types['.js']!)
      response.end(worker.replace(version, version + '-' + release))
      return
    }
    if (path === entry && release === 'missing') { response.writeHead(503).end(); return }
    if (path === entry && release === 'fallback') { response.writeHead(200, { 'Content-Type': types['.html']! }).end(shell); return }
    if (path === entry && release === 'mixed') { response.writeHead(200, { 'Content-Type': types['.js']! }).end('/* stale module */'); return }
    const file = extname(path) ? path : '/index.html'
    try {
      const bytes = await readFile('dist' + file)
      const type = release === 'wrong-type' && path === entry ? 'text/plain' : types[extname(file)]
      response.writeHead(200, { 'Content-Type': type ?? 'application/octet-stream' }).end(bytes)
    } catch { response.writeHead(404).end() }
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string') throw new Error('The offline test server has no TCP port.')
  const origin = 'http://127.0.0.1:' + address.port
  const readCacheKeys = (tab: Page) => tab.evaluate(() => caches.keys())
  try {
    await page.goto(origin + '/projects')
    await page.waitForFunction(() => !!navigator.serviceWorker.controller)
    await page.getByRole('button', { name: 'Create sample project' }).click()
    await expect(page).toHaveURL(/\/plot$/)
    const project = page.url().replace(/\/plot$/, '/points')
    const other = await context.newPage()
    await other.goto(project)
    await expect(other.getByText('4 of 4 points')).toBeVisible()
    const initialCache = 'surveylab-shell-' + version + '-initial'
    const newCache = 'surveylab-shell-' + version + '-complete'

    async function reopenAfterRelease(tabs: [Page, ...Page[]], previous: string, next: string) {
      const [candidate, state] = await Promise.all([
        context.waitForEvent('serviceworker', (worker) => worker.url() === origin + '/sw.js'),
        installUpdate(tabs[0]),
      ])
      expect(state).toBe('installed')
      expect(await readCacheKeys(tabs[0])).toEqual(expect.arrayContaining([previous, next]))
      await Promise.all(tabs.map((tab) => tab.close()))
      // A new project tab can pick up the old worker before the candidate activates.
      await expect.poll(() => candidate.evaluate(() => caches.keys())).toEqual([next])
      await context.setOffline(true)
      const reopened = await context.newPage()
      await reopened.goto(project)
      await expect(reopened.getByText('4 of 4 points')).toBeVisible()
      await context.setOffline(false)
      return reopened
    }

    for (const incomplete of ['missing', 'fallback', 'mixed', 'wrong-type']) {
      release = incomplete
      expect.soft(await installUpdate(page), incomplete).toBe('redundant')
      expect.soft(await readCacheKeys(page), incomplete).toEqual([initialCache])
    }

    release = 'complete'
    const reopened = await reopenAfterRelease([page, other], initialCache, newCache)
    release = 'initial'
    await reopenAfterRelease([reopened], newCache, initialCache)
  } finally {
    await context.setOffline(false)
    server.closeAllConnections()
    await new Promise<void>((resolve) => server.close(() => resolve()))
  }
})
