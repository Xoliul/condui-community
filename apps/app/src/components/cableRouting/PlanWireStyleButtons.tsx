import { CornerDownRight, Slash, Spline } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { PlanWireRouteStyle } from '@/types/schema'

const STYLES: PlanWireRouteStyle[] = ['spline', 'orthogonal', 'straight']

/** How plan wires are drawn: curved, at right angles, or straight between points. */
export function PlanWireStyleButtons({
  value,
  disabled = false,
  iconOnly = false,
  onChange,
}: {
  value: PlanWireRouteStyle
  disabled?: boolean
  /** Compact icon buttons; the label stays as tooltip and accessible name. */
  iconOnly?: boolean
  onChange: (style: PlanWireRouteStyle) => void
}) {
  const { t } = useTranslation()
  const labels: Record<PlanWireRouteStyle, string> = {
    spline: t('sitplanVisibility.wireStyleSpline'),
    orthogonal: t('sitplanVisibility.wireStyleOrthogonal'),
    straight: t('sitplanVisibility.wireStyleStraight', 'Straight'),
  }
  const icons = { spline: Spline, orthogonal: CornerDownRight, straight: Slash }
  return (
    <div className={iconOnly ? 'inline-flex gap-0.5 rounded-md border border-gray-300 p-0.5 dark:border-gray-600' : 'grid grid-cols-3 gap-1'}>
      {STYLES.map((style) => {
        const selected = value === style
        if (iconOnly) {
          const Icon = icons[style]
          return (
            <button
              key={style}
              type="button"
              disabled={disabled}
              aria-pressed={selected}
              aria-label={labels[style]}
              title={labels[style]}
              data-testid={`plan-wire-style-${style}`}
              onClick={() => onChange(style)}
              className={`flex h-6 w-7 items-center justify-center rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500 disabled:opacity-50 ${
                selected
                  ? 'bg-sky-100 text-sky-900 dark:bg-sky-900/60 dark:text-sky-50'
                  : 'text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-700'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
            </button>
          )
        }
        return (
          <button
            key={style}
            type="button"
            disabled={disabled}
            aria-pressed={selected}
            data-testid={`plan-wire-style-${style}`}
            onClick={() => onChange(style)}
            className={`rounded border px-2 py-1 text-xs font-medium ${
              selected
                ? 'border-sky-500 bg-sky-100 text-sky-900 dark:bg-sky-900/60 dark:text-sky-50'
                : 'border-gray-300 text-gray-700 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700'
            }`}
          >
            {labels[style]}
          </button>
        )
      })}
    </div>
  )
}
