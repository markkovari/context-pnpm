/**
 * Utility functions for formatting values.
 * This module is imported by multiple files, making it a good extraction candidate.
 */

/** Format a number as a currency string */
export function formatCurrency(amount: number, currency = 'USD'): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(amount)
}

/** Format a date as a locale string */
export function formatDate(date: Date, locale = 'en-US'): string {
  return date.toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric' })
}

/** Truncate a string to a maximum length with ellipsis */
export function truncate(str: string, maxLength: number): string {
  if (str.length <= maxLength) return str
  return str.slice(0, maxLength - 1) + '…'
}

/** Pad a number to a fixed width with leading zeros */
export function zeroPad(n: number, width: number): string {
  return String(n).padStart(width, '0')
}

/** Convert a camelCase string to kebab-case */
export function toKebabCase(str: string): string {
  return str
    .replace(/([A-Z])/g, (m) => `-${m.toLowerCase()}`)
    .replace(/^-/, '')
}

/** Convert a kebab-case or snake_case string to Title Case */
export function toTitleCase(str: string): string {
  return str
    .replace(/[-_]/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase())
}

/** Pluralize a word based on count */
export function pluralize(word: string, count: number, plural?: string): string {
  if (count === 1) return word
  return plural ?? `${word}s`
}

/** Strip HTML tags from a string */
export function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, '')
}

/** Parse a query string into a key-value record */
export function parseQueryString(qs: string): Record<string, string> {
  const result: Record<string, string> = {}
  const params = new URLSearchParams(qs.startsWith('?') ? qs.slice(1) : qs)
  for (const [key, value] of params) {
    result[key] = value
  }
  return result
}

/** Serialize a key-value record into a query string (with leading '?') */
export function toQueryString(params: Record<string, string>): string {
  const qs = new URLSearchParams(params).toString()
  return qs ? `?${qs}` : ''
}
