import { getNameLabelTextRect, type LabelRect } from './inlineLabelGeometry'
import type { BottomUpPanelLayout } from './bottomUpLayout'
import { collectDomoticaRowLabelPlacements } from './domoticaRowLabelPlacement'

/** A drawn output name that a double-click renames, with the box that hit-tests and anchors its editor. */
export interface EditableDomoticaRowLabel {
  id: string
  /** Endpoint whose `label` edit renames this row (the same edit as the properties panel). */
  endpointId: string
  text: string
  rect: LabelRect
}

/** Output names of one panel's diagram that can be renamed in place (vertical and horizontal modules alike). */
export function getEditableDomoticaRowLabels(panelLayout: BottomUpPanelLayout): EditableDomoticaRowLabel[] {
  return collectDomoticaRowLabelPlacements(panelLayout).flatMap((placement) =>
    placement.editEndpointId
      ? [
          {
            id: placement.endpointId,
            endpointId: placement.editEndpointId,
            text: placement.text,
            rect: getNameLabelTextRect(placement.text, placement.x, placement.y),
          },
        ]
      : []
  )
}
