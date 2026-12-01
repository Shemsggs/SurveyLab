const prefix = 'surveylab-shell-'
const version = prefix + '__CACHE_VERSION__'
const shell = '/index.html'
const assets = /* PRECACHE_ASSETS */ {}
const contentTypes = {
  js: ['text/javascript', 'application/javascript', 'text/ecmascript', 'application/ecmascript'],
  css: ['text/css'],
  html: ['text/html'],
  webmanifest: ['application/manifest+json', 'application/json'],
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(version)
    try {
      const results = await Promise.allSettled(Object.entries(assets).map(async ([path, integrity]) => {
        const request = new Request(path, { cache: 'reload', integrity, redirect: 'error' })
        const response = await fetch(request)
        const types = contentTypes[path.split('.').at(-1)]
        const type = response.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase()
        if (response.status !== 200 || (types && !types.includes(type))) throw new Error('Invalid offline asset: ' + path)
        await cache.put(request, response)
      }))
      const failure = results.find((result) => result.status === 'rejected')
      if (failure) throw failure.reason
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
  if (!Object.hasOwn(assets, path)) return
  event.respondWith((async () => (await (await caches.open(version)).match(path)) ?? fetch(request))())
})
