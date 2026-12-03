/**
 * Where catalog symbol SVGs come from, and how a themed SVG becomes an image URL.
 *
 * The editor fetches `/symbols/...` over HTTP and hands Konva blob URLs. A sandboxed embed (the MCP
 * app viewer) has no origin to fetch from and a CSP that only allows `data:` images, so its build
 * installs an inlined source here before anything renders. The editor never installs one.
 */
export interface SymbolImageSource {
  /** Raw SVG text for a catalog path such as `/symbols/switches/relay.svg`, or undefined when unknown. */
  readSvgText?: (svgPath: string) => string | undefined
  /** Image URL for already themed SVG text. Defaults to an object URL. */
  toImageUrl?: (svgText: string) => string
}

let installedSource: SymbolImageSource | null = null

export function setSymbolImageSource(source: SymbolImageSource | null): void {
  installedSource = source
}

export function getSymbolImageSource(): SymbolImageSource | null {
  return installedSource
}

/** Self-contained image URL that needs neither network access nor `blob:` in the page CSP. */
export function svgTextToDataUrl(svgText: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svgText)}`
}

/** Index SVG files by catalog path from a Vite glob keyed by file path under `public/`. */
export function indexPublicSvgFiles(files: Record<string, string>): Record<string, string> {
  const byPath: Record<string, string> = {}
  for (const [key, text] of Object.entries(files)) {
    const normalized = key.replaceAll('\\', '/')
    const marker = normalized.indexOf('/public/')
    byPath[marker >= 0 ? normalized.slice(marker + '/public'.length) : normalized] = text
  }
  return byPath
}
