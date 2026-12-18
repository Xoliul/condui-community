import { create } from 'zustand'
import type { ConductorColourPreview } from '@/lib/wires/conductorColourPreview'

/** The diagram normally follows well within this; after it the stored project is drawn again. */
const LONGEST_PREVIEW_MS = 1500

interface ConductorColourPreviewState {
  pieces: ConductorColourPreview
  show: (pieces: ConductorColourPreview) => void
  /** The diagram has drawn this piece itself. */
  settle: (pieceId: string) => void
}

const NONE: ConductorColourPreview = new Map()
let expiry: ReturnType<typeof setTimeout> | undefined

/** Core colours drawn ahead of the edit that switches them, so the click answers at once. */
export const useConductorColourPreviewStore = create<ConductorColourPreviewState>((set, get) => ({
  pieces: NONE,
  show: (pieces) => {
    clearTimeout(expiry)
    expiry = setTimeout(() => set({ pieces: NONE }), LONGEST_PREVIEW_MS)
    set({ pieces })
  },
  settle: (pieceId) => {
    if (!get().pieces.has(pieceId)) return
    const pieces = new Map(get().pieces)
    pieces.delete(pieceId)
    set({ pieces })
  },
}))
