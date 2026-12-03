/**
 * Indexed (palette) PNG encoder for greyscale images with alpha.
 *
 * Processed floor plans are pure greyscale with a transparent background; a palette PNG of
 * 16 grey levels x 16 alpha levels is several times smaller than the browser's RGBA PNG.
 * Pure and worker-safe: it uses no DOM, only `CompressionStream` (zlib), which PNG requires.
 */

const LEVELS = 16
const LEVEL_SCALE = 17 // level * 17 maps 0..15 onto 0..255
const GREY_TOLERANCE = 2

/** True when every visible pixel (alpha > 0) has R = G = B within a small tolerance. */
export function analyzeGreyscale(data: Uint8ClampedArray): boolean {
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue
    const r = data[i] ?? 0
    const g = data[i + 1] ?? 0
    const b = data[i + 2] ?? 0
    const max = r > g ? (r > b ? r : b) : g > b ? g : b
    const min = r < g ? (r < b ? r : b) : g < b ? g : b
    if (max - min > GREY_TOLERANCE) return false
  }
  return true
}

/**
 * Quantizes RGBA pixels to indices `greyLevel * 16 + alphaLevel` (fully transparent pixels all
 * become index 0). Returns false, leaving `out` partly written, as soon as a visible pixel is not
 * greyscale. Lets callers feed a large image band by band without a full RGBA copy.
 */
export function quantizeGreyAlphaBand(
  data: Uint8ClampedArray,
  out: Uint8Array,
  outOffset: number,
  tolerance: number = GREY_TOLERANCE,
): boolean {
  let o = outOffset
  for (let i = 0; i < data.length; i += 4, o++) {
    const a = data[i + 3] ?? 0
    if (a === 0) {
      out[o] = 0
      continue
    }
    const r = data[i] ?? 0
    const g = data[i + 1] ?? 0
    const b = data[i + 2] ?? 0
    const max = r > g ? (r > b ? r : b) : g > b ? g : b
    const min = r < g ? (r < b ? r : b) : g < b ? g : b
    if (max - min > tolerance) return false
    const grey = Math.round((r + g + b) / 3 / LEVEL_SCALE)
    const alpha = Math.round(a / LEVEL_SCALE)
    out[o] = alpha === 0 ? 0 : grey * LEVELS + alpha
  }
  return true
}

let crcTable: Uint32Array | null = null

function crc32(bytes: Uint8Array, start = 0, end = bytes.length, seed = 0xffffffff): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256)
    for (let n = 0; n < 256; n++) {
      let c = n
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
      crcTable[n] = c >>> 0
    }
  }
  let c = seed
  for (let i = start; i < end; i++) c = (crcTable[(c ^ (bytes[i] ?? 0)) & 0xff] ?? 0) ^ (c >>> 8)
  return c
}

function chunk(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + body.length)
  const view = new DataView(out.buffer)
  view.setUint32(0, body.length)
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i)
  out.set(body, 8)
  view.setUint32(8 + body.length, (crc32(out, 4, 8 + body.length) ^ 0xffffffff) >>> 0)
  return out
}

async function zlibDeflate(data: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream === 'undefined') {
    throw new Error('indexedPng: CompressionStream unavailable')
  }
  const stream = new CompressionStream('deflate')
  const writer = stream.writable.getWriter()
  const reader = stream.readable.getReader()
  const parts: Uint8Array[] = []
  let total = 0
  const collect = (async () => {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      parts.push(value)
      total += value.length
    }
  })()
  await Promise.all([
    writer.write(data as Uint8Array<ArrayBuffer>).then(() => writer.close()),
    collect,
  ])
  const out = new Uint8Array(total)
  let at = 0
  for (const part of parts) {
    out.set(part, at)
    at += part.length
  }
  return out
}

/** Row filter None or Up per row, whichever has the smaller sum of absolute values. */
function filterRows(indices: Uint8Array, width: number, height: number): Uint8Array {
  const out = new Uint8Array(height * (width + 1))
  const up = new Uint8Array(width)
  for (let y = 0; y < height; y++) {
    const row = y * width
    let sumNone = 0
    let sumUp = 0
    for (let x = 0; x < width; x++) {
      const v = indices[row + x] ?? 0
      const p = y > 0 ? (indices[row - width + x] ?? 0) : 0
      const d = (v - p) & 0xff
      up[x] = d
      sumNone += v > 127 ? 256 - v : v
      sumUp += d > 127 ? 256 - d : d
    }
    const o = y * (width + 1)
    if (sumUp < sumNone) {
      out[o] = 2
      out.set(up, o + 1)
    } else {
      out[o] = 0
      out.set(indices.subarray(row, row + width), o + 1)
    }
  }
  return out
}

/**
 * Encodes grey+alpha indices from `quantizeGreyAlphaBand` (index = grey * 16 + alpha level) as
 * an 8-bit palette PNG. The palette holds only the combinations actually used.
 */
export async function encodeGreyAlphaIndicesPng(
  width: number,
  height: number,
  indices: Uint8Array,
): Promise<Uint8Array> {
  if (indices.length !== width * height) throw new Error('indexedPng: size mismatch')
  const used = new Uint8Array(256)
  for (let i = 0; i < indices.length; i++) used[indices[i] ?? 0] = 1
  const map = new Uint8Array(256)
  const palette: number[] = []
  const alphas: number[] = []
  // Entry 0 is always the fully transparent one so it stays index 0.
  used[0] = 1
  for (let k = 0; k < 256; k++) {
    if (!used[k]) continue
    map[k] = palette.length / 3
    const grey = k === 0 ? 0 : Math.min(255, (k >> 4) * LEVEL_SCALE)
    palette.push(grey, grey, grey)
    alphas.push(k === 0 ? 0 : Math.min(255, (k & 15) * LEVEL_SCALE))
  }
  const remapped = new Uint8Array(indices.length)
  for (let i = 0; i < indices.length; i++) remapped[i] = map[indices[i] ?? 0] ?? 0

  let alphaLen = alphas.length
  while (alphaLen > 0 && alphas[alphaLen - 1] === 255) alphaLen--

  const ihdr = new Uint8Array(13)
  const view = new DataView(ihdr.buffer)
  view.setUint32(0, width)
  view.setUint32(4, height)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 3 // colour type: indexed

  const idat = await zlibDeflate(filterRows(remapped, width, height))
  const parts = [
    Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a),
    chunk('IHDR', ihdr),
    chunk('PLTE', Uint8Array.from(palette)),
    ...(alphaLen > 0 ? [chunk('tRNS', Uint8Array.from(alphas.slice(0, alphaLen)))] : []),
    chunk('IDAT', idat),
    chunk('IEND', new Uint8Array(0)),
  ]
  const total = parts.reduce((n, p) => n + p.length, 0)
  const png = new Uint8Array(total)
  let at = 0
  for (const part of parts) {
    png.set(part, at)
    at += part.length
  }
  return png
}

/** Encodes full RGBA greyscale pixels as a palette PNG; throws when they are not greyscale. */
export async function encodeGreyAlphaPalettePng(
  width: number,
  height: number,
  rgba: Uint8ClampedArray,
): Promise<Uint8Array> {
  if (rgba.length !== width * height * 4) throw new Error('indexedPng: size mismatch')
  const indices = new Uint8Array(width * height)
  if (!quantizeGreyAlphaBand(rgba, indices, 0)) throw new Error('indexedPng: image is not greyscale')
  return encodeGreyAlphaIndicesPng(width, height, indices)
}

/**
 * Reads a canvas band by band and, when all visible pixels are greyscale, returns it as a palette
 * PNG Blob; returns null for colour images so the caller keeps its normal encoder. Never throws.
 */
export async function encodeCanvasAsIndexedPngIfGrey(
  ctx: {
    getImageData(x: number, y: number, w: number, h: number): { data: Uint8ClampedArray }
  },
  width: number,
  height: number,
  rowsPerBand: number,
): Promise<Blob | null> {
  try {
    const indices = new Uint8Array(width * height)
    for (let y = 0; y < height; y += rowsPerBand) {
      const bandHeight = Math.min(rowsPerBand, height - y)
      const band = ctx.getImageData(0, y, width, bandHeight)
      if (!quantizeGreyAlphaBand(band.data, indices, y * width)) return null
    }
    const png = await encodeGreyAlphaIndicesPng(width, height, indices)
    return new Blob([png as BlobPart], { type: 'image/png' })
  } catch {
    return null
  }
}
