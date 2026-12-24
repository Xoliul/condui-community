import { getSymbolById } from '@/lib/symbols'
import { getSymbolArtwork, type SymbolArtwork } from '@/lib/symbolArtwork'
import { getSearchPreset } from './searchPresets'

/** Catalog assets and geometry at the drawing's native 20px symbol size. */
export function getSearchPresetArtwork(
  symbolId: string,
  presetId: string,
  plan = false
): SymbolArtwork | null {
  const preset = getSearchPreset(symbolId, presetId)
  if (!preset) return null
  // A preset with its own library entry shows that entry's drawing.
  const entry = preset.libraryEntry ? getSymbolById(preset.id) : null
  if (entry) return { paths: [entry.svgPath], lines: [], waterproof: false }
  return getSymbolArtwork(symbolId, preset.defaults, plan)
}
