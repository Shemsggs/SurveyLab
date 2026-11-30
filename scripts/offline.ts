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
      const hash = createHash('sha256').update(template)
      for (const file of files) hash.update(file).update(await readFile(resolve(output, file)))
      const worker = template.replace('__CACHE_VERSION__', hash.digest('hex').slice(0, 18))
        .replace('/* PRECACHE_PATHS */ []', JSON.stringify(files.map((file) => '/' + file)))
      await writeFile(resolve(output, 'sw.js'), worker)
    },
  }
}
