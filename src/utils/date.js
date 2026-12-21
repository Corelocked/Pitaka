/**
 * Local-date parsing and formatting utilities.
 * Prevents UTC midnight timezone shifts when parsing 'YYYY-MM-DD' strings.
 */

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/

export function getLocalDateInputValue(date = new Date()) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return ''
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function parseLocalDate(value) {
  if (!value) return null
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value
  }
  const str = String(value).trim()
  const match = ISO_DATE_RE.exec(str)
  if (match) {
    const year = Number(match[1])
    const month = Number(match[2])
    const day = Number(match[3])
    const parsed = new Date(year, month - 1, day)
    if (
      parsed.getFullYear() === year &&
      parsed.getMonth() === month - 1 &&
      parsed.getDate() === day
    ) {
      return parsed
    }
    return null
  }
  const fallback = new Date(str)
  return Number.isNaN(fallback.getTime()) ? null : fallback
}

export function getLocalYearMonth(value) {
  const date = parseLocalDate(value)
  if (!date) return null
  return {
    year: date.getFullYear(),
    month: date.getMonth(),
    monthKey: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
  }
}

export function formatLocalDate(value, options = undefined, locale = undefined) {
  const date = parseLocalDate(value)
  if (!date) return ''
  return date.toLocaleDateString(locale, options)
}

export function getPreviousMonthKey(year, month) {
  const prev = new Date(year, month - 1, 1)
  return `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, '0')}`
}
