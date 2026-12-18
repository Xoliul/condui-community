import { memo, useMemo } from 'react'
import { Group } from 'react-konva'
import { useTranslation } from 'react-i18next'
import { updateEndpointProperties } from '@/handlers/properties/editProperties'
import { selectOneWireEndpoint } from '@/handlers/eendraad/selectOneWireEndpoint'
import { getEditableDomoticaRowLabels } from '@/lib/layout/editableDomoticaRowLabels'
import type { BottomUpPanelLayout } from '@/lib/layout/bottomUpLayout'
import type { LabelRect } from '@/lib/layout/inlineLabelGeometry'
import { RenameLabelTarget } from './RenameLabelTarget'

/** One name. Flat props, so a new layout redraws only the names that moved or changed. */
const OutputNameTarget = memo(function OutputNameTarget({
  endpointId,
  text,
  x,
  y,
  width,
  height,
}: { endpointId: string; text: string } & LabelRect) {
  const { t } = useTranslation()
  return (
    <RenameLabelTarget
      id={`output-name:${endpointId}`}
      rect={{ x, y, width, height }}
      text={text}
      ariaLabel={t('domoticaRowLabel.editOnDiagram', 'Output name')}
      onSelect={() => selectOneWireEndpoint(endpointId)}
      onCommit={(typed) => {
        if (typed.trim() !== text.trim()) void updateEndpointProperties(endpointId, { label: typed.trim() })
      }}
    />
  )
})

/**
 * Renames the output names of domotica modules in place. Nothing is drawn or listened to when the
 * project is read-only.
 */
export function OneWireRowLabelEditLayer({ panelLayout, canEdit }: { panelLayout: BottomUpPanelLayout; canEdit: boolean }) {
  const labels = useMemo(() => getEditableDomoticaRowLabels(panelLayout), [panelLayout])
  if (!canEdit || labels.length === 0) return null
  return (
    <Group name="export-strip-label">
      {labels.map((label) => (
        <OutputNameTarget key={label.id} endpointId={label.endpointId} text={label.text} {...label.rect} />
      ))}
    </Group>
  )
}
