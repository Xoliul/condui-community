/**
 * URL of a static asset under `public/`. The editor uses the path as is. A sandboxed embed (the MCP
 * app viewer) has no origin to load it from, so its build installs a resolver that returns `data:`
 * URLs for the assets it inlined.
 */
let resolver: ((path: string) => string | undefined) | null = null

export function setPublicAssetResolver(next: ((path: string) => string | undefined) | null): void {
  resolver = next
}

export function resolvePublicAssetUrl(path: string): string {
  return resolver?.(path) ?? path
}
