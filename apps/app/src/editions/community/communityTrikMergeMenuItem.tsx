import type { ReactNode } from 'react'
import type { MenuActionItem } from '@/components/menu/MenuSubmenu'

/** Community edition: TRiK merge is a hosted feature, so there is no menu action. */
export function useTrikMergeMenuAction(_options: {
  visible: boolean
  closeMenu: () => void
  menuIconClass: string
  largeIconClass: string
}): { item: MenuActionItem | null; element: ReactNode } {
  return { item: null, element: null }
}

/** Community edition: TRiK append import is not available. */
export function useTrikMergeImporter(): {
  available: boolean
  canUse: boolean
  requestAccess: () => void
  appendFile: (file: File) => Promise<void>
} {
  return {
    available: false,
    canUse: false,
    requestAccess: () => undefined,
    appendFile: async () => undefined,
  }
}
