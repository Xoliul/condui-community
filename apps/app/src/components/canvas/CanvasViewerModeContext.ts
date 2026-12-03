import { createContext, useContext } from 'react'

export const CanvasViewerModeContext = createContext(false)

export function useCanvasViewerMode(): boolean {
  return useContext(CanvasViewerModeContext)
}
