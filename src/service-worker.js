const prefix = 'surveylab-shell-'
const version = prefix + '__CACHE_VERSION__'
const shell = '/index.html'
const paths = /* PRECACHE_PATHS */ []
const assets = new Set(paths)

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(version)
    try {
      await cache.addAll(paths.map((path) => new Request(path, { cache: 'reload' })))
    } catch (error) {
      await caches.delete(version)
      throw error
    }
  })())
})

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(prefix) && key !== version) await caches.delete(key)
    }
    await self.clients.claim()
  })())
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return
  const path = request.mode === 'navigate' ? shell : url.pathname
  if (!assets.has(path)) return
  event.respondWith((async () => (await (await caches.open(version)).match(path)) ?? fetch(request))())
})
