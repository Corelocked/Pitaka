import { getLocalDateInputValue, parseLocalDate } from './date.js'

// Upper bound on how many missed occurrences a single auto-post run may write.
export const MAX_CATCH_UP_OCCURRENCES = 24

const DAY_MS = 24 * 60 * 60 * 1000

// Schedule types offered by the recurring income and subscription forms (value -> label).
export const INTERVAL_OPTIONS = [
  { value: 'monthly', label: 'Monthly' },
  { value: 'semimonthly', label: 'Twice a month (15th & end of month)' },
  { value: 'biweekly', label: 'Every 2 weeks' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'yearly', label: 'Yearly' },
  { value: 'custom', label: 'Custom (every N days)' }
]

export function toDateKey(value) {
  const date = parseLocalDate(value)
  return date ? getLocalDateInputValue(date) || null : null
}

function getCustomDays(schedule) {
  return Math.max(parseInt(schedule?.customIntervalDays || 0, 10) || 0, 1)
}

function getStep(schedule) {
  switch (schedule?.intervalType) {
    case 'weekly':
      return { days: 7 }
    case 'biweekly':
      return { days: 14 }
    case 'semimonthly':
      return { semimonthly: true }
    case 'yearly':
      return { months: 12 }
    case 'custom':
      return { days: getCustomDays(schedule) }
    case 'monthly':
    default:
      return { months: 1 }
  }
}

// Semi-monthly ("kinsenas/katapusan") slots: two per month, the 15th (half 0) and the
// month's last day (half 1). Slot numbers count halves from year 0.
function getSemimonthlySlot(date) {
  return (date.getFullYear() * 12 + date.getMonth()) * 2 + (date.getDate() <= 15 ? 0 : 1)
}

function getSemimonthlySlotDate(slot) {
  const monthNumber = Math.floor(slot / 2)
  const year = Math.floor(monthNumber / 12)
  const month = monthNumber - year * 12
  const day = slot % 2 === 0 ? 15 : new Date(year, month + 1, 0).getDate()
  return getLocalDateInputValue(new Date(year, month, day))
}

// Occurrences are always computed from this anchor so month-end days never drift.
export function getScheduleAnchor(schedule) {
  return toDateKey(schedule?.startDate) || toDateKey(schedule?.nextDueDate || schedule?.nextRunDate)
}

/**
 * Occurrence n (0-based) of a schedule.
 * - monthly/yearly: anchor + n months; days clamp to the month's last day.
 * - weekly/biweekly/custom: anchor + n * 7/14/N days.
 * - semimonthly: the n-th 15th-or-last-day on or after the anchor (occurrence 0 is the first
 *   such date on or after the start date, so it can be later than the start date).
 */
export function getOccurrence(schedule, index, anchorKey = getScheduleAnchor(schedule)) {
  const anchor = parseLocalDate(anchorKey)
  if (!anchor || !Number.isInteger(index) || index < 0) return null

  const step = getStep(schedule)
  if (step.semimonthly) {
    return getSemimonthlySlotDate(getSemimonthlySlot(anchor) + index)
  }
  if (step.days) {
    return getLocalDateInputValue(new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() + step.days * index))
  }

  const monthIndex = anchor.getMonth() + step.months * index
  const lastDay = new Date(anchor.getFullYear(), monthIndex + 1, 0).getDate()
  return getLocalDateInputValue(new Date(anchor.getFullYear(), monthIndex, Math.min(anchor.getDate(), lastDay)))
}

// First scheduled date (occurrence 0). Equals the start date except for semi-monthly
// schedules, whose start date may fall between the 15th and the month end.
export function getFirstOccurrence(schedule) {
  return getOccurrence(schedule, 0)
}

function getFirstIndexOnOrAfter(schedule, anchorKey, dateKey) {
  if (dateKey <= anchorKey) return 0

  const anchor = parseLocalDate(anchorKey)
  const target = parseLocalDate(dateKey)
  const step = getStep(schedule)

  if (step.semimonthly) {
    // The target's own slot is the first slot date on or after the target.
    return Math.max(getSemimonthlySlot(target) - getSemimonthlySlot(anchor), 0)
  }

  if (step.days) {
    const diffDays = Math.round((target - anchor) / DAY_MS)
    return Math.max(Math.ceil(diffDays / step.days), 0)
  }

  const diffMonths = (target.getFullYear() - anchor.getFullYear()) * 12 + target.getMonth() - anchor.getMonth()
  let index = Math.max(Math.floor(diffMonths / step.months), 0)
  while (getOccurrence(schedule, index, anchorKey) < dateKey) index++
  return index
}

function getFirstIndexAfter(schedule, anchorKey, dateKey) {
  const index = getFirstIndexOnOrAfter(schedule, anchorKey, dateKey)
  return getOccurrence(schedule, index, anchorKey) === dateKey ? index + 1 : index
}

export function getNextOccurrenceOnOrAfter(schedule, dateValue) {
  const anchorKey = getScheduleAnchor(schedule)
  const dateKey = toDateKey(dateValue)
  if (!anchorKey || !dateKey) return anchorKey ? getOccurrence(schedule, 0, anchorKey) : null
  return getOccurrence(schedule, getFirstIndexOnOrAfter(schedule, anchorKey, dateKey), anchorKey)
}

export function getNextOccurrenceAfter(schedule, dateValue) {
  const anchorKey = getScheduleAnchor(schedule)
  const dateKey = toDateKey(dateValue)
  if (!anchorKey || !dateKey) return anchorKey ? getOccurrence(schedule, 0, anchorKey) : null
  return getOccurrence(schedule, getFirstIndexAfter(schedule, anchorKey, dateKey), anchorKey)
}

/**
 * Every occurrence in [fromValue, toValue] (inclusive, oldest first), capped at `max`.
 * Useful for previews and reminders ("next 3 paydays").
 */
export function getOccurrencesBetween(schedule, fromValue, toValue, { max = 100 } = {}) {
  const anchorKey = getScheduleAnchor(schedule)
  const fromKey = toDateKey(fromValue)
  const toKey = toDateKey(toValue)
  if (!anchorKey || !fromKey || !toKey || fromKey > toKey) return []

  const dates = []
  let index = getFirstIndexOnOrAfter(schedule, anchorKey, fromKey)
  let next = getOccurrence(schedule, index, anchorKey)
  while (next && next <= toKey && dates.length < max) {
    dates.push(next)
    index++
    next = getOccurrence(schedule, index, anchorKey)
  }
  return dates
}

/**
 * Occurrences the auto-poster should handle as of todayKey (oldest first).
 * - Never posted (no lastPostedDate): only the latest occurrence on or before today,
 *   so a back-dated start date does not back-fill history.
 * - Posted before: every occurrence from nextDueDate (and strictly after lastPostedDate)
 *   up to today, capped at `max` per run.
 */
export function getDueOccurrences(schedule, todayValue, { max = MAX_CATCH_UP_OCCURRENCES } = {}) {
  const anchorKey = getScheduleAnchor(schedule)
  const firstKey = toDateKey(schedule?.nextDueDate || schedule?.nextRunDate || schedule?.startDate)
  const todayKey = toDateKey(todayValue)
  if (!anchorKey || !firstKey || !todayKey || firstKey > todayKey) return []

  let index = getFirstIndexOnOrAfter(schedule, anchorKey, firstKey)
  const lastPostedKey = toDateKey(schedule?.lastPostedDate)

  if (!lastPostedKey) {
    const latest = getFirstIndexAfter(schedule, anchorKey, todayKey) - 1
    if (latest < index) return []
    return [getOccurrence(schedule, latest, anchorKey)]
  }

  index = Math.max(index, getFirstIndexAfter(schedule, anchorKey, lastPostedKey))
  const dates = []
  let next = getOccurrence(schedule, index, anchorKey)
  while (next && next <= todayKey && dates.length < max) {
    dates.push(next)
    index++
    next = getOccurrence(schedule, index, anchorKey)
  }
  return dates
}

/**
 * nextDueDate to store after a schedule edit. A schedule that already posted keeps its
 * history and resumes at the first occurrence on the new schedule strictly after
 * max(lastPostedDate, today); one that never posted restarts at its first occurrence
 * (the start date, or for semi-monthly the first 15th/month end on or after it).
 */
export function getRescheduledNextDueDate(schedule, todayValue) {
  const lastPostedKey = toDateKey(schedule?.lastPostedDate)
  if (!lastPostedKey) return getFirstOccurrence(schedule) || toDateKey(schedule?.startDate)

  const todayKey = toDateKey(todayValue)
  const pivot = todayKey && todayKey > lastPostedKey ? todayKey : lastPostedKey
  return getNextOccurrenceAfter(schedule, pivot)
}

/**
 * Date a manual "Post now" should use. A schedule that never posted posts its current
 * occurrence (not a back-dated start date, which would make the auto-poster back-fill
 * history afterwards); otherwise the stored next due date.
 */
export function getManualPostDueDate(schedule, todayValue) {
  if (!toDateKey(schedule?.lastPostedDate)) {
    const [current] = getDueOccurrences(schedule, todayValue, { max: 1 })
    if (current) return current
    const first = getFirstOccurrence(schedule)
    if (first) return first
  }
  return toDateKey(schedule?.nextDueDate || schedule?.nextRunDate || schedule?.startDate)
}

/**
 * Average amount per month for a schedule, rounded to cents.
 * weekly x52/12, biweekly x26/12, semimonthly x2, yearly /12, custom x(365/12)/N days.
 */
export function getMonthlyEquivalent(amount, schedule) {
  const value = Number(amount || 0)
  if (!Number.isFinite(value) || value <= 0) return 0

  let monthly
  switch (schedule?.intervalType) {
    case 'weekly':
      monthly = (value * 52) / 12
      break
    case 'biweekly':
      monthly = (value * 26) / 12
      break
    case 'semimonthly':
      monthly = value * 2
      break
    case 'yearly':
      monthly = value / 12
      break
    case 'custom':
      monthly = (value * 365) / 12 / getCustomDays(schedule)
      break
    case 'monthly':
    default:
      monthly = value
  }
  return Math.round(monthly * 100) / 100
}

/**
 * Human label for a schedule's interval.
 * short (default): 'Monthly', 'Twice a month', 'Every 2 weeks', 'Weekly', 'Yearly', 'Every 10 days'
 * long:            'Monthly', 'Every 15th and month end', 'Every 2 weeks', ...
 */
export function getIntervalLabel(schedule, { long = false } = {}) {
  switch (schedule?.intervalType) {
    case 'weekly':
      return 'Weekly'
    case 'biweekly':
      return 'Every 2 weeks'
    case 'semimonthly':
      return long ? 'Every 15th and month end' : 'Twice a month'
    case 'yearly':
      return 'Yearly'
    case 'custom': {
      const days = getCustomDays(schedule)
      return days === 1 ? 'Daily' : `Every ${days} days`
    }
    case 'monthly':
    default:
      return 'Monthly'
  }
}
