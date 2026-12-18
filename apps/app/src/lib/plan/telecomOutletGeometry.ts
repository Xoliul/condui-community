import type { Placement, Wall } from '@/types/schema'
import { suggestRotationForPlacement } from '@/utils/planAutoOrient'
import type { TelecomOutletMedium } from '@/lib/projectV2/telecomOutletConstants'

/**
 * Plan drawing geometry of the data outlets (UTP/RJ45, coax/TV). The artwork
 * (`/symbols/telecom/data_outlet.svg`) shares the 48 x 48 frame and orientation of the socket
 * artwork: the stem on the left faces the wall, the open box sits on the right.
 */
const ARTWORK_SIZE = 48

/** Artwork of the further connections: only the box, without the stem. */
export const TELECOM_BOX_ARTWORK_PATH = '/symbols/telecom/data_outlet_box.svg'

/** Centre of the box inside the artwork frame, relative to the frame centre (24, 24). */
export const TELECOM_BOX_CENTER_OFFSET = { x: (27.3 - 24) / ARTWORK_SIZE, y: 0 }
/** Inner size of the box, as a fraction of the symbol size. */
export const TELECOM_BOX_INNER = { width: 16 / ARTWORK_SIZE, height: 32 / ARTWORK_SIZE }

/** Width of one box (stem excluded) as a fraction of the symbol size. */
export const TELECOM_BOX_WIDTH_FRACTION = 16 / ARTWORK_SIZE
/** Free space between two boxes of one outlet, as a fraction of the symbol size. */
export const TELECOM_BOX_GAP_FRACTION = 6 / ARTWORK_SIZE
/** Room for the multiplier badge beside the box when there are too many connections to draw, as a fraction of the symbol size. */
export const TELECOM_BADGE_EXTRA_WIDTH_FRACTION = 0.5

/** The code in the box of the fixed media; `generic` is an empty box and `custom` shows its own text. */
export const TELECOM_OUTLET_CODE: Record<TelecomOutletMedium, string> = { generic: '', utp: 'RJ45', coax: 'TV', custom: '' }

/** Bold code size as a fraction of the symbol size. */
export const TELECOM_OUTLET_FONT_FRACTION: Record<'utp' | 'coax', number> = {
  utp: 9.5 / ARTWORK_SIZE,
  coax: 12 / ARTWORK_SIZE,
}

const CUSTOM_TEXT_BASE_FONT_FRACTION = 12 / ARTWORK_SIZE
/** Length along the box the own text may use, as a fraction of the symbol size. */
const CUSTOM_TEXT_FIT_LENGTH_FRACTION = 30 / ARTWORK_SIZE
/** Average bold glyph width in em, a little generous so the text stays inside the box. */
const CUSTOM_TEXT_EM_PER_CHAR = 0.62

/** Font size (fraction of the symbol size) that fits `text` along the box; the base size for short text. */
export function telecomOutletCustomFontFraction(text: string): number {
  const length = Array.from(text).length
  if (length === 0) return CUSTOM_TEXT_BASE_FONT_FRACTION
  return Math.min(CUSTOM_TEXT_BASE_FONT_FRACTION, CUSTOM_TEXT_FIT_LENGTH_FRACTION / (CUSTOM_TEXT_EM_PER_CHAR * length))
}

/** The text drawn in the box of an outlet and its font size as a fraction of the symbol size. */
export function telecomOutletBoxText(outlet: { medium: TelecomOutletMedium; customText?: string }): {
  text: string
  fontFraction: number
} {
  if (outlet.medium === 'utp' || outlet.medium === 'coax')
    return { text: TELECOM_OUTLET_CODE[outlet.medium], fontFraction: TELECOM_OUTLET_FONT_FRACTION[outlet.medium] }
  if (outlet.medium === 'custom' && outlet.customText)
    return { text: outlet.customText, fontFraction: telecomOutletCustomFontFraction(outlet.customText) }
  return { text: '', fontFraction: CUSTOM_TEXT_BASE_FONT_FRACTION }
}

/** Counts above this draw one symbol and a multiplier badge, as sockets do. */
export const TELECOM_OUTLET_MAX_DRAWN_COPIES = 4

/** Brings an angle into (-90, 90] so the text is never upside down. */
export function normalizeUprightTextAngleDeg(angleDeg: number): number {
  let angle = ((angleDeg % 360) + 360) % 360
  if (angle > 180) angle -= 360
  if (angle > 90) angle -= 180
  else if (angle <= -90) angle += 180
  return angle
}

/**
 * Text angle relative to the symbol: along the long (vertical) side of the box, and upright on
 * screen for any symbol rotation.
 */
export function telecomOutletTextRotationDeg(symbolRotationDeg: number): number {
  return normalizeUprightTextAngleDeg(symbolRotationDeg + 90) - symbolRotationDeg
}

export function telecomOutletDrawnCopies(count: number): number {
  return count > TELECOM_OUTLET_MAX_DRAWN_COPIES ? 1 : Math.max(1, count)
}

/** Distance between repeated boxes: one box width plus a small gap, so the boxes never touch. */
export function telecomOutletCopyOffset(symbolSizePx: number): number {
  return (TELECOM_BOX_WIDTH_FRACTION + TELECOM_BOX_GAP_FRACTION) * symbolSizePx
}

/** Width the drawn boxes (or the badge) add to the symbol frame towards the open side. */
export function telecomOutletExtraWidth(count: number, symbolSizePx: number): number {
  if (count > TELECOM_OUTLET_MAX_DRAWN_COPIES) return TELECOM_BADGE_EXTRA_WIDTH_FRACTION * symbolSizePx
  return Math.max(0, count - 1) * telecomOutletCopyOffset(symbolSizePx)
}

/** The rotation that turns the stem towards the nearest wall (sockets use the same side). Null when no wall is near. */
export function suggestTelecomOutletRotation(
  pos: { x: number; y: number },
  walls: Wall[],
  symbolBaseSizePx: number,
  count = 1
): number | null {
  if (walls.length === 0) return null
  const probe: Placement = { id: 'telecom-outlet', floorId: '', layer: '', pos, rotationDeg: 0, scale: 1 }
  return suggestRotationForPlacement(probe, { walls, symbolBaseSizePx, socketCount: count }, 'left')
}

/**
 * Where the label's top centre sits, in the rotated symbol frame, so that on screen it hangs
 * just below every drawn box whatever the rotation: `x`/`y` are relative to the symbol anchor.
 */
export function telecomOutletLabelAnchor(
  rotationDeg: number,
  count: number,
  symbolSizePx: number,
  gapPx = symbolSizePx * 0.1
): { x: number; y: number } {
  const extraWidth = telecomOutletExtraWidth(count, symbolSizePx)
  const halfWidth = (symbolSizePx + extraWidth) / 2
  const halfHeight = symbolSizePx / 2
  const radians = (rotationDeg * Math.PI) / 180
  const sin = Math.sin(radians)
  const cos = Math.cos(radians)
  // The drawn block is centred (extraWidth / 2, 0) from the anchor in the rotated frame.
  const worldCentre = { x: (extraWidth / 2) * cos, y: (extraWidth / 2) * sin }
  const worldBottom = worldCentre.y + Math.abs(sin) * halfWidth + Math.abs(cos) * halfHeight
  const world = { x: worldCentre.x, y: worldBottom + gapPx }
  // Back into the rotated frame.
  return { x: world.x * cos + world.y * sin, y: -world.x * sin + world.y * cos }
}
