import { Unzip, UnzipInflate } from 'fflate'

export const maxFileBytes = 16 * 1024 * 1024

export function safeXml(bytes: Uint8Array | string): string {
  const text = typeof bytes === 'string' ? bytes : new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  const declaration = /^\s*<\?xml[^?]*encoding\s*=\s*["']([^"']+)/i.exec(text)?.[1]
  if (/\0|<!\s*(?:DOCTYPE|ENTITY)\b/i.test(text) || (declaration && !/^utf-?8$/i.test(declaration))) {
    throw new Error('Use UTF-8 XML without DTD or entity declarations.')
  }
  return text
}

export function readZip(bytes: Uint8Array): Map<string, Uint8Array> {
  if (bytes.byteLength > maxFileBytes) throw new Error('The archive exceeds the 16 MiB file limit.')
  const output = new Map<string, Uint8Array>()
  const names = new Set<string>()
  let total = 0
  const maxExpanded = 64 * 1024 * 1024
  const archive = new Unzip((entry) => {
    if (names.has(entry.name) || names.size >= 1200 || !entry.name ||
        /(^\/|\\|\0|(^|\/)(?:\.\.|__proto__|prototype|constructor)(\/|$))/u.test(entry.name) ||
        (entry.originalSize !== undefined && entry.originalSize > maxExpanded - total)) {
      throw new Error('The archive contains unsafe or oversized entries.')
    }
    names.add(entry.name)
    const chunks: Uint8Array[] = []
    let size = 0
    entry.ondata = (error, chunk, final) => {
      if (error) throw error
      size += chunk.length
      total += chunk.length
      if (total > maxExpanded) { entry.terminate(); throw new Error('The archive exceeds the 64 MiB expanded limit.') }
      if (chunk.length) chunks.push(chunk)
      if (final) {
        const value = new Uint8Array(size)
        let offset = 0
        for (const chunk of chunks) { value.set(chunk, offset); offset += chunk.length }
        output.set(entry.name, value)
      }
    }
    entry.start()
  })
  archive.register(UnzipInflate)
  for (let offset = 0; offset < bytes.length; offset += 4096) {
    const next = Math.min(offset + 4096, bytes.length)
    archive.push(bytes.subarray(offset, next), next === bytes.length)
  }
  if (!output.size || output.size !== names.size) throw new Error('The archive is empty or incomplete.')
  return output
}

export function limitFile(file: File): void {
  if (!file.size || file.size > maxFileBytes) throw new Error('Select a nonempty file up to 16 MiB.')
}
