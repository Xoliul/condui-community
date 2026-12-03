import i18n from '@/i18n'

/** Translates error-screen copy, falling back to the English default if i18n is not ready. */
export function boundaryText(key: string, fallback: string, values?: Record<string, string>): string {
  if (!i18n.isInitialized) return values ? fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => values[name] ?? '') : fallback
  return i18n.t(key, { defaultValue: fallback, ...values })
}
