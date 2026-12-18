/** Main-thread fallback callers encode greyscale plans through the same palette encoder as the worker. */
export { encodeCanvasAsIndexedPngIfGrey } from './indexedPng'

/** Max pixels processed off main thread; larger images fall back to the banded main-thread path. */
const MAX_WORKER_PIXELS = 32_000_000
/**
 * A healthy worker inverts a 20-megapixel plan in about a second. The timeout only catches a
 * worker that will never answer, with room for slow devices; the caller then falls back to the
 * main-thread path, so the plan still appears.
 */
const WORKER_JOB_BASE_TIMEOUT_MS = 4_000
const WORKER_JOB_MS_PER_MEGAPIXEL = 250
const WORKER_JOB_MAX_TIMEOUT_MS = 12_000

let workerRef: Worker | null = null
let nextId = 1

export function planImageWorkerSupported(): boolean {
  return (
    typeof Worker !== 'undefined' &&
    typeof createImageBitmap === 'function' &&
    typeof OffscreenCanvas !== 'undefined'
  )
}

function getWorker(): Worker | null {
  if (!planImageWorkerSupported()) return null
  if (!workerRef) {
    try {
      workerRef = new Worker(new URL('../../workers/planImagePixels.worker.ts', import.meta.url), {
        type: 'module',
      })
    } catch {
      workerRef = null
    }
  }
  return workerRef
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () =>
      typeof reader.result === 'string'
        ? resolve(reader.result)
        : reject(new Error('Failed to read worker image'))
    reader.onerror = () => reject(new Error('Failed to read worker image'))
    reader.readAsDataURL(blob)
  })
}

/**
 * Discards a worker that crashed or stopped answering, so the next job starts a fresh one.
 * Browsers can kill a worker (for example under memory pressure) without it ever replying.
 */
function discardWorker(worker: Worker): void {
  if (workerRef === worker) workerRef = null
  try {
    worker.terminate()
  } catch {
    // already gone
  }
}

/** Time a worker job may take before the caller falls back to the main thread. */
export function workerJobTimeoutMs(pixels: number): number {
  return Math.min(
    WORKER_JOB_MAX_TIMEOUT_MS,
    WORKER_JOB_BASE_TIMEOUT_MS + Math.ceil(pixels / 1_000_000) * WORKER_JOB_MS_PER_MEGAPIXEL
  )
}

function waitForWorkerPng(worker: Worker, id: number, timeoutMs: number): Promise<string> {
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (error: Error | null, value?: string) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      worker.removeEventListener('message', onMessage)
      worker.removeEventListener('error', onCrash)
      worker.removeEventListener('messageerror', onCrash)
      if (error) reject(error)
      else resolve(value ?? '')
    }
    const onMessage = (ev: MessageEvent) => {
      const d = ev.data as Record<string, unknown>
      if (d?.id !== id) return
      if (d.type === 'error') {
        finish(new Error(typeof d.message === 'string' ? d.message : 'worker error'))
        return
      }
      if (d.type !== 'png' || !(d.blob instanceof Blob)) {
        finish(new Error('bad worker response'))
        return
      }
      blobToDataUrl(d.blob).then(
        (dataUrl) => finish(null, dataUrl),
        (err: unknown) => finish(err instanceof Error ? err : new Error(String(err)))
      )
    }
    const onCrash = () => {
      discardWorker(worker)
      finish(new Error('plan image worker crashed'))
    }
    const timer = setTimeout(() => {
      discardWorker(worker)
      finish(new Error('plan image worker timed out'))
    }, timeoutMs)
    worker.addEventListener('message', onMessage)
    worker.addEventListener('error', onCrash)
    worker.addEventListener('messageerror', onCrash)
  })
}

async function runInWorker(
  image: HTMLImageElement,
  message: { type: 'removeWhite'; threshold: number; tolerance: number } | { type: 'invert' },
): Promise<string> {
  const worker = getWorker()
  if (!worker) {
    return Promise.reject(new Error('no worker'))
  }
  const w = image.naturalWidth || image.width
  const h = image.naturalHeight || image.height
  if (w * h > MAX_WORKER_PIXELS) {
    return Promise.reject(new Error('image too large for worker'))
  }
  const bitmap = await createImageBitmap(image)
  const id = nextId++
  const resultPromise = waitForWorkerPng(worker, id, workerJobTimeoutMs(w * h))
  worker.postMessage({ ...message, id, bitmap }, [bitmap])
  return resultPromise
}

export function removeWhiteBackgroundInWorker(
  image: HTMLImageElement,
  threshold: number = 240,
  tolerance: number = 20,
): Promise<string> {
  return runInWorker(image, { type: 'removeWhite', threshold, tolerance })
}

export function invertImageColorsInWorker(image: HTMLImageElement): Promise<string> {
  return runInWorker(image, { type: 'invert' })
}
