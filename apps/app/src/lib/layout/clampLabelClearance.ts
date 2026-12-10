/**
 * Where a clamp coil sits on a cable's specification text (a short cable whose label fills it),
 * the text moves further from the wire; the coil stays where the user put it.
 */
import { WIRE_LABEL_DISTANCE_FROM_WIRE } from '@/lib/wireTextLabel'
import type { WireSegment } from '@/types/schema'
import { CLAMP_COIL_RADIUS, wireTextRects, type BuiltClampLink } from './clampLinks'

/** Room the conductor name written beside a coil takes: its width, or its height above a flat cable. */
const CONDUCTOR_BESIDE = 12
const CONDUCTOR_ABOVE = 8

/** How much further the label of each drawn cable piece has to stand for the coils on it. */
function clearanceFor(wire: WireSegment, links: readonly BuiltClampLink[]): number {
  const vertical = wire.startPoint.x === wire.endPoint.x
  // On a vertical cable the route icon sits across the wire; only the text beside it moves.
  const labels = wireTextRects(wire).filter((rect) => !vertical || rect.x > wire.startPoint.x)
  let extra = 0
  for (const { coil, points, conductor, panelId } of links) {
    if (panelId !== wire.panelId || (coil.axis === 'vertical') !== vertical) continue
    if (vertical ? coil.point.x !== wire.startPoint.x : coil.point.y !== wire.startPoint.y) continue
    const halfX = vertical ? CLAMP_COIL_RADIUS.across : CLAMP_COIL_RADIUS.along
    const halfY = vertical ? CLAMP_COIL_RADIUS.along : CLAMP_COIL_RADIUS.across
    const covers = labels.some(
      (rect) =>
        coil.point.x + halfX > rect.x && coil.point.x - halfX < rect.x + rect.width &&
        coil.point.y + halfY > rect.y && coil.point.y - halfY < rect.y + rect.height
    )
    if (!covers) continue
    // The conductor name is written on the side the lead does not come from; the label's side is
    // right of a vertical cable and above a horizontal one.
    const arrival = points[points.length - 1]
    const nameOnLabelSide = !!conductor && !!arrival && (vertical ? arrival.x <= coil.point.x : arrival.y >= coil.point.y)
    const reach = CLAMP_COIL_RADIUS.across + (nameOnLabelSide ? (vertical ? CONDUCTOR_BESIDE : CONDUCTOR_ABOVE) : 0)
    extra = Math.max(extra, reach + 2 - WIRE_LABEL_DISTANCE_FROM_WIRE)
  }
  return extra
}

/** The cables as drawn: a label under a coil stands further out. Unchanged cables keep their identity. */
export function clearWireLabelsOfCoils(wires: WireSegment[], links: readonly BuiltClampLink[]): WireSegment[] {
  if (!links.length) return wires
  return wires.map((wire) => {
    const extra = clearanceFor(wire, links)
    return extra > 0 ? { ...wire, wireLabelOffsetFromWire: extra } : wire
  })
}
