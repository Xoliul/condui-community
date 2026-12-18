export interface SeparatorTooltipState {
  text: string
  clientX: number
  clientY: number
}

/** Names the two enclosures of a dashed transition while the pointer rests on it. */
export function SeparatorTooltip({ tooltip }: { tooltip: SeparatorTooltipState | null }) {
  if (!tooltip) return null
  return (
    <div
      className="pointer-events-none fixed z-50"
      style={{ left: tooltip.clientX, top: tooltip.clientY, transform: 'translate(12px, 12px)' }}
    >
      <div className="max-w-[240px] whitespace-pre-wrap rounded bg-black/85 px-2 py-1 text-xs text-white shadow-lg">
        {tooltip.text}
      </div>
    </div>
  )
}
