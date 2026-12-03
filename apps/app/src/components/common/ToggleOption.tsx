import type { ComponentType } from 'react'

/** Checkbox drawn as a toggle button, so the native checkbox semantics stay. */
export function ToggleOption({
  icon: Icon,
  label,
  title,
  checked,
  disabled = false,
  onChange,
}: {
  icon: ComponentType<{ className?: string; 'aria-hidden'?: boolean }>
  label: string
  /** Longer explanation shown as tooltip. */
  title?: string
  checked: boolean
  disabled?: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label
      title={title}
      className={`flex h-8 min-w-0 items-center gap-2 rounded-md border px-2 text-xs font-medium transition-colors focus-within:outline focus-within:outline-2 focus-within:outline-sky-500 ${
        disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
      } ${
        checked
          ? 'border-sky-400 bg-sky-100 text-sky-800 dark:border-sky-600 dark:bg-sky-900/50 dark:text-sky-100'
          : `border-gray-300 text-gray-600 dark:border-gray-600 dark:text-gray-200 ${
              disabled ? '' : 'hover:bg-gray-100 dark:hover:bg-gray-700'
            }`
      }`}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
        className="sr-only"
      />
      <Icon className="h-4 w-4 shrink-0" aria-hidden />
      <span className="truncate">{label}</span>
    </label>
  )
}
