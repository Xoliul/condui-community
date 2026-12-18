/**
 * Every bundled demo. This list drives the routes, the example picker, analytics values and the
 * development "update demo" tool. To add a demo: put its ZIP in `public/examples/`, add an entry
 * here, add its title and description to the `project.examples` catalog keys, and add the
 * redirects in `public/_redirects`, `apps/marketing/netlify.toml` and `apps/marketing/public/_redirects`.
 */
export const DEMO_PROJECTS = [
  {
    id: 'demo',
    exampleProjectZipPath: '/examples/starter-project.zip',
    demoName: 'Demo',
    initialSecondaryCanvas: 'plan',
    analyticsId: 'starter',
  },
  {
    id: 'demo_backup',
    exampleProjectZipPath: '/examples/demo_backup.zip',
    demoName: 'Backupvoeding 1',
    initialSecondaryCanvas: 'panel',
    analyticsId: 'demo_backup',
  },
  {
    id: 'demo_offgrid',
    exampleProjectZipPath: '/examples/demo_offgrid.zip',
    demoName: 'Off-grid',
    initialSecondaryCanvas: 'panel',
    analyticsId: 'demo_offgrid',
  },
  {
    id: 'demo_domotica',
    exampleProjectZipPath: '/examples/demo_domotica.zip',
    demoName: 'Domotica',
    initialSecondaryCanvas: 'panel',
    analyticsId: 'demo_domotica',
  },
  {
    id: 'demo_industrial',
    exampleProjectZipPath: '/examples/demo_industrial.zip',
    demoName: 'Industrieel',
    initialSecondaryCanvas: 'panel',
    // On a big screen the demo opens with the one-wire and panel on top and the plan wide below.
    initialBottomCanvas: 'plan',
    analyticsId: 'demo_industrial',
  },
] as const

/** A demo's wide bottom canvas for big screens, when it has one. */
export function getDemoBottomCanvas(demo: object): 'plan' | undefined {
  return 'initialBottomCanvas' in demo ? (demo.initialBottomCanvas as 'plan') : undefined
}

/** Screens at least this big open a demo with a wide bottom canvas. */
export const DEMO_TRIPLE_LAYOUT_MIN_SIZE = { width: 1500, height: 850 }

export type DemoProjectTarget = (typeof DEMO_PROJECTS)[number]['id']

/** Route, ZIP path and display data of one bundled demo, keyed by id. */
export const DEMO_PROJECT_TARGETS = Object.fromEntries(
  DEMO_PROJECTS.map((demo) => [demo.id, { route: demo.id, exampleProjectZipPath: demo.exampleProjectZipPath }]),
) as Record<DemoProjectTarget, { route: DemoProjectTarget; exampleProjectZipPath: string }>

/** Analytics value for a bundled example ZIP; unknown sources report `other`. */
export function getDemoAnalyticsId(exampleProjectZipPath: string): string {
  return DEMO_PROJECTS.find((demo) => demo.exampleProjectZipPath === exampleProjectZipPath)?.analyticsId ?? 'other'
}

/** Bundled demo editor projects use ids `demo` or `demo-<uuid>`. */
export function isDemoProjectId(projectId: string | null | undefined): boolean {
  if (!projectId) return false
  return projectId === 'demo' || projectId.startsWith('demo-')
}

/** Returns the editable bundled demo represented by a localized app pathname. */
export function getDemoProjectTargetForPathname(pathname: string): DemoProjectTarget | null {
  const normalizedPathname = pathname.replace(/\/+$/, '') || '/'
  const match = normalizedPathname.match(/^\/(?:[a-z]{2}(?:-[A-Z]{2})?\/)?(demo[a-z_]*)$/)
  const target = DEMO_PROJECTS.find((demo) => demo.id === match?.[1])
  return target?.id ?? null
}

export const DEMO_PROJECT_LIFETIME_MS = 60 * 60 * 1000

type DemoProjectExpiryEnvironment = {
  activeTarget?: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>
  visibilityTarget?: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>
  isVisible?: () => boolean
}

/**
 * Reloads a demo after its disposable editing window expires. The focus and
 * page-show checks cover browsers that throttle timers while a tab is hidden.
 */
export function startDemoProjectExpiry(
  onExpire: () => void = () => window.location.reload(),
  lifetimeMs = DEMO_PROJECT_LIFETIME_MS,
  environment: DemoProjectExpiryEnvironment = {},
): () => void {
  const browserWindow =
    typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : undefined
  const browserDocument =
    typeof document !== 'undefined' && typeof document.addEventListener === 'function' ? document : undefined
  const activeTarget = environment.activeTarget ?? browserWindow
  const visibilityTarget = environment.visibilityTarget ?? browserDocument
  const isVisible = environment.isVisible ?? (() => browserDocument?.visibilityState === 'visible')
  const expiresAt = Date.now() + lifetimeMs
  let timeoutId: ReturnType<typeof setTimeout> | null = null
  let stopped = false

  const checkExpiry = () => {
    if (stopped) return

    if (timeoutId != null) {
      clearTimeout(timeoutId)
      timeoutId = null
    }

    const remainingMs = expiresAt - Date.now()
    if (remainingMs <= 0) {
      stopped = true
      onExpire()
      return
    }

    timeoutId = setTimeout(checkExpiry, remainingMs)
  }

  const checkVisibleExpiry = () => {
    if (isVisible()) checkExpiry()
  }

  checkExpiry()
  activeTarget?.addEventListener('focus', checkExpiry)
  activeTarget?.addEventListener('pageshow', checkExpiry)
  visibilityTarget?.addEventListener('visibilitychange', checkVisibleExpiry)

  return () => {
    stopped = true
    if (timeoutId != null) clearTimeout(timeoutId)
    activeTarget?.removeEventListener('focus', checkExpiry)
    activeTarget?.removeEventListener('pageshow', checkExpiry)
    visibilityTarget?.removeEventListener('visibilitychange', checkVisibleExpiry)
  }
}
