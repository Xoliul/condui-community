import { Eye, EyeOff } from 'lucide-react'
/** Library artwork drawn as a mask so one SVG takes any colour and both themes. */
function SymbolMark({ src, color }: { src: string; color?: string }) {
  const mask = `url(${src})`
  return (
    <span
      aria-hidden="true"
      className="block h-5 w-5 shrink-0 text-gray-700 dark:text-gray-200"
      style={{
        backgroundColor: color ?? 'currentColor',
        WebkitMaskImage: mask,
        maskImage: mask,
        WebkitMaskRepeat: 'no-repeat',
        maskRepeat: 'no-repeat',
        WebkitMaskPosition: 'center',
        maskPosition: 'center',
        WebkitMaskSize: 'contain',
        maskSize: 'contain',
      }}
    />
  )
}

/** Show or hide one layer of the plan. */
export function VisibilityEyeButton({
  label,
  checked,
  disabled = false,
  onChange,
}: {
  label: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}) {
  const Icon = checked ? Eye : EyeOff
  return (
    <button
      type="button"
      aria-label={label}
      aria-pressed={checked}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500 disabled:cursor-default disabled:opacity-50 ${
        checked
          ? 'border-sky-400 bg-sky-100 text-sky-800 dark:border-sky-600 dark:bg-sky-900/50 dark:text-sky-100'
          : 'border-gray-300 text-gray-500 hover:bg-gray-100 dark:border-gray-600 dark:text-gray-400 dark:hover:bg-gray-700'
      }`}
    >
      <Icon className="h-4 w-4" aria-hidden="true" />
    </button>
  )
}

/** One toggle tile for a symbol group or wire group; the colour dot opens the group's picker. */
export function VisibilityTile({
  label,
  icon,
  checked,
  disabled = false,
  color,
  wire = false,
  pickerLabel,
  pickerDisabled = false,
  onChange,
  onPickColor,
  onPickerFocus,
  onHover,
}: {
  label: string
  icon: string
  checked: boolean
  disabled?: boolean
  /** Colour of the tile; omitted while the plan is drawn in black and white. */
  color?: string
  /** Wire tiles carry a short line under the symbol. */
  wire?: boolean
  pickerLabel?: string
  pickerDisabled?: boolean
  onChange: (checked: boolean) => void
  onPickColor?: (color: string) => void
  onPickerFocus?: () => void
  onHover?: (hovering: boolean) => void
}) {
  return (
    <div
      className={`relative ${disabled ? 'pointer-events-none opacity-50' : ''}`}
      onMouseEnter={() => onHover?.(true)}
      onMouseLeave={() => onHover?.(false)}
    >
      <button
        type="button"
        aria-label={label}
        aria-pressed={checked}
        title={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative flex h-9 w-full items-center justify-center rounded-md border transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-sky-500 ${
          checked
            ? 'border-sky-400 bg-sky-50 hover:bg-sky-100 dark:border-sky-600 dark:bg-sky-900/40 dark:hover:bg-sky-900/60'
            : 'border-gray-200 opacity-45 hover:opacity-70 dark:border-gray-600'
        }`}
      >
        <SymbolMark src={icon} color={color} />
        {wire && (
          <span
            aria-hidden="true"
            className="absolute inset-x-2 bottom-1 h-0.5 rounded-full bg-gray-400"
            style={color ? { backgroundColor: color } : undefined}
          />
        )}
      </button>
      {onPickColor && color && pickerLabel && (
        <input
          type="color"
          value={color}
          aria-label={pickerLabel}
          title={pickerLabel}
          disabled={pickerDisabled}
          onFocus={onPickerFocus}
          onChange={(event) => onPickColor(event.target.value)}
          className="absolute -bottom-1.5 -right-1.5 h-4 w-4 cursor-pointer appearance-none overflow-hidden rounded-full border-2 border-white bg-transparent p-0 shadow ring-1 ring-black/25 transition-transform hover:scale-125 hover:ring-2 hover:ring-sky-500 focus-visible:scale-125 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 disabled:cursor-default disabled:hover:scale-100 dark:border-gray-800 dark:ring-white/30 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:border-0 [&::-moz-color-swatch]:border-0"
        />
      )}
    </div>
  )
}
