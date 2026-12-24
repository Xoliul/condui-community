import { useEffect } from 'react'
import { handleEditorPinchZoomWheel } from '@/components/canvas/editorPinchZoomGuard'

/** Keeps a touchpad pinch over editor chrome from zooming the browser page; see editorPinchZoomGuard. */
export function useEditorPinchZoomGuard(): void {
  useEffect(() => {
    document.addEventListener('wheel', handleEditorPinchZoomWheel, { capture: true, passive: false })
    return () => document.removeEventListener('wheel', handleEditorPinchZoomWheel, { capture: true })
  }, [])
}
