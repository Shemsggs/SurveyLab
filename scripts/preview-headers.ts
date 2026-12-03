import { readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Plugin } from 'vite'

export function previewHeaders(): Plugin {
  return {
    name: 'surveylab-preview-headers',
    async configurePreviewServer({ config, middlewares }) {
      const text = await readFile(resolve(config.root, config.build.outDir, '_headers'), 'utf8')
      const rules: { path: string; headers: Record<string, string> }[] = []
      for (const rawLine of text.split(/\r?\n/)) {
        const line = rawLine.trim()
        if (!line || line.startsWith('#')) continue
        if (/^\/[^\s*]*\*?$/.test(line)) {
          rules.push({ path: line, headers: {} })
        } else {
          const header = /^([\w-]+):\s*(.+)$/.exec(line)
          const rule = rules.at(-1)
          if (!rule || !header) throw new Error(`Unsupported deployment header rule: ${line}`)
          rule.headers[header[1]!] = header[2]!
        }
      }
      middlewares.use((request, response, next) => {
        const path = request.url?.split('?')[0] ?? '/'
        for (const rule of rules) {
          const matches = rule.path.endsWith('*') ? path.startsWith(rule.path.slice(0, -1)) : path === rule.path
          if (matches) {
            for (const [name, value] of Object.entries(rule.headers)) response.setHeader(name, value)
          }
        }
        next()
      })
    },
  }
}
