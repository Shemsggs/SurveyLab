import { z } from 'zod'
import { maxFileBytes } from '../import/safe-files'

const signature = 'SurveyLab backup 3\n'
const frameSchema = z.strictObject({
  name: z.string().min(1).max(128).regex(/^[a-z0-9./-]+$/),
  size: z.int().min(0).max(maxFileBytes),
  more: z.boolean(),
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
})

export async function digest(bytes: ArrayBuffer) {
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export async function readJson(blob: Blob): Promise<unknown> {
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await blob.arrayBuffer()))
}

// Frames keep checksum work bounded and let restored sources reuse slices of the archive.
export async function packBackup(files: ReadonlyMap<string, Blob>) {
  const archive: BlobPart[] = [signature]
  for (const [name, blob] of files) {
    let offset = 0
    do {
      const frame = blob.slice(offset, offset + maxFileBytes)
      offset += frame.size
      const header = new TextEncoder().encode(JSON.stringify({
        name, size: frame.size, more: offset < blob.size, sha256: await digest(await frame.arrayBuffer()),
      }))
      const length = new Uint8Array(4)
      new DataView(length.buffer).setUint32(0, header.length)
      archive.push(length, header, frame)
    } while (offset < blob.size)
  }
  archive.push(new Uint8Array(4))
  return new Blob(archive, { type: 'application/octet-stream' })
}

export async function unpackBackup(file: Blob): Promise<Map<string, Blob> | null> {
  if (await file.slice(0, signature.length).text() !== signature) return null
  const files = new Map<string, Blob>()
  let offset = signature.length
  let parts: Blob[] = []
  let continuation: string | undefined
  while (offset + 4 <= file.size) {
    const length = new DataView(await file.slice(offset, offset + 4).arrayBuffer()).getUint32(0)
    offset += 4
    if (length === 0 && offset === file.size && !continuation && files.size) return files
    if (!length || length > 512 || offset + length > file.size) break
    const header = frameSchema.parse(await readJson(file.slice(offset, offset + length)))
    offset += length
    if (offset + header.size > file.size || files.has(header.name) ||
        (continuation && continuation !== header.name) || (header.more && header.size !== maxFileBytes)) break
    const frame = file.slice(offset, offset + header.size)
    if (await digest(await frame.arrayBuffer()) !== header.sha256) throw new Error('A backup file is damaged: ' + header.name)
    offset += header.size
    parts.push(frame)
    continuation = header.more ? header.name : undefined
    if (!continuation) {
      files.set(header.name, parts.length === 1 ? frame : new Blob(parts))
      parts = []
    }
  }
  throw new Error('The SurveyLab backup is incomplete or its file layout is invalid.')
}
