import type { ProjectDocument } from '@/lib/documents/projectDocuments'

function dataUrlToBytes(dataUrl: string): ArrayBuffer {
  const comma = dataUrl.indexOf(',')
  const header = dataUrl.slice(0, comma)
  const payload = dataUrl.slice(comma + 1)
  if (!/;base64$/i.test(header)) return new TextEncoder().encode(decodeURIComponent(payload)).buffer
  const binary = atob(payload)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes.buffer
}

/** Raw document bytes without `fetch`, which the app CSP blocks for data: URLs. */
export async function readProjectDocumentBytes(document: Pick<ProjectDocument, 'id' | 'url'>): Promise<ArrayBuffer> {
  if (document.url.startsWith('data:')) return dataUrlToBytes(document.url)
  throw new Error(`No readable source for document ${document.id}`)
}

/** Save a retained source file through a temporary browser download URL. */
export async function downloadProjectDocumentFile(
  document: Pick<ProjectDocument, 'id' | 'name' | 'mimeType' | 'url'>
): Promise<void> {
  const bytes = await readProjectDocumentBytes(document)
  const blobUrl = URL.createObjectURL(
    new Blob([bytes], { type: document.mimeType || 'application/octet-stream' })
  )
  const anchor = window.document.createElement('a')
  anchor.href = blobUrl
  anchor.download = document.name.split(/[\\/]/).pop() || 'original-file'
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(blobUrl), 1000)
}
