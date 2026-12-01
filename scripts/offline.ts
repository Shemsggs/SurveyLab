import { createHash } from 'node:crypto'
import { readdir, readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Plugin, ResolvedConfig } from 'vite'

export function offlineShell(): Plugin {
  let config: ResolvedConfig
  return {
    name: 'surveylab-offline-shell',
    apply: 'build',
    configResolved(value) { config = value },
    async closeBundle() {
      const output = resolve(config.root, config.build.outDir)
      const files = (await readdir(output, { recursive: true, withFileTypes: true }))
        .filter((entry) => entry.isFile())
        .map((entry) => resolve(entry.parentPath, entry.name).slice(output.length + 1).replaceAll('\\', '/'))
        .filter((entry) => entry !== 'sw.js' && !entry.startsWith('_') && !entry.endsWith('.map'))
        .sort()
      if (!files.includes('index.html')) throw new Error('The offline cache needs the built application shell.')
      const template = await readFile(resolve(config.root, 'src/service-worker.js'), 'utf8')
      const manifest = JSON.stringify(Object.fromEntries(await Promise.all(files.map(async (file) => {
        const hash = createHash('sha256').update(await readFile(resolve(output, file))).digest('base64')
        return ['/' + file, 'sha256-' + hash]
      }))))
      const version = createHash('sha256').update(template).update(manifest).digest('hex').slice(0, 18)
      const worker = template.replace('__CACHE_VERSION__', version).replace('/* PRECACHE_ASSETS */ {}', manifest)
      await writeFile(resolve(output, 'sw.js'), worker)
    },
  }
}
