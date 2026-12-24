import { appendClientLog } from '@/lib/crashReporting/clientLogBuffer'
import { stripLanguagePrefixFromPath } from '@/utils/languageRouting'

const RETRY_DELAYS_MS = [400, 1500]
const RELOADED_KEY = 'condui:page-load-reloaded'

/** True when a code file did not arrive, as opposed to code that arrived and threw. */
export function isCodeDownloadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return /failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|unable to preload css/i.test(
    message
  )
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Imports a code file and asks again after a short pause when the download failed. */
export async function loadWithRetry<T>(load: () => Promise<T>): Promise<T> {
  for (const delay of RETRY_DELAYS_MS) {
    try {
      return await load()
    } catch (error) {
      if (!isCodeDownloadError(error)) throw error
      appendClientLog({ kind: 'warn', message: `Code download failed, retrying: ${String(error)}` })
      await wait(delay)
    }
  }
  return load()
}

type PageLoaderEnvironment = {
  currentPath: () => string
  isOnline: () => boolean
  storage: () => Storage
  reload: () => void
}

/**
 * Loader for route pages. Safari keeps a failed file failed until the page reloads, so after the
 * retries it reloads once. Only when the failing page is the one this tab opened on: later in the
 * session a reload could discard work, and the crash screen lets the user choose.
 */
export function createPageLoader(env: PageLoaderEnvironment) {
  const openedPath = stripLanguagePrefixFromPath(env.currentPath())
  let pageShown = false

  /** Records the reload first; without storage a reload could loop, so there is none. */
  const claimReload = (): boolean => {
    if (pageShown || !env.isOnline()) return false
    if (stripLanguagePrefixFromPath(env.currentPath()) !== openedPath) return false
    try {
      const storage = env.storage()
      if (storage.getItem(RELOADED_KEY)) {
        appendClientLog({ kind: 'warn', message: 'Page still failed after an automatic reload' })
        return false
      }
      storage.setItem(RELOADED_KEY, '1')
      return storage.getItem(RELOADED_KEY) === '1'
    } catch {
      return false
    }
  }

  return async function loadPage<T>(load: () => Promise<T>): Promise<T> {
    try {
      const page = await loadWithRetry(load)
      pageShown = true
      try {
        env.storage().removeItem(RELOADED_KEY)
      } catch {
        // Storage is unavailable, so no reload was recorded either.
      }
      return page
    } catch (error) {
      if (!isCodeDownloadError(error) || !claimReload()) throw error
      env.reload()
      // Keep the loading state until the browser leaves this page.
      return new Promise<T>(() => {})
    }
  }
}

export const loadPage = createPageLoader({
  // Shared modules import this file, also in tests that have no page address.
  currentPath: () => globalThis.location?.pathname ?? '/',
  isOnline: () => navigator.onLine !== false,
  storage: () => window.sessionStorage,
  reload: () => window.location.reload(),
})
