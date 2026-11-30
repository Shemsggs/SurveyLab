import { previewPointFile, type PreviewOptions } from '../services/import/points'

interface Request {
  file: File
  options: PreviewOptions
}

self.onmessage = (message: MessageEvent<Request>) => {
  void previewPointFile(message.data.file, message.data.options).then(
    (preview) => self.postMessage({ preview }),
    (error: unknown) => self.postMessage({ error: error instanceof Error ? error.message : 'The file could not be read.' }),
  )
}
