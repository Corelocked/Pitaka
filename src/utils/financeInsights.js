import { getLocalDateInputValue, parseLocalDate } from './date.js'
import { getDueOccurrences, getNextOccurrenceAfter, getNextOccurrenceOnOrAfter, toDateKey } from './recurring.js'

const DAY_MS = 24 * 60 * 60 * 1000

// Safety cap on how many occurrences of one schedule a forecast window may count.
const MAX_FORECAST_OCCURRENCES = 62

function toNumber(value) {
  const number = Number(value || 0)
  return Number.isFinite(number) ? number : 0
}

export function clamp(value, min = 0, max = 100) {
  return Math.min(Math.max(value, min), max)
}

export function getMonthProgress(date = new Date()) {
  const daysInMonth = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate()
  const day = clamp(date.getDate(), 1, daysInMonth)
  return { day, daysInMonth, remainingDays: Math.max(daysInMonth - day, 0) }
}

// Whole calendar days from one date key to another (negative when `to` is earlier).
export function daysBetween(fromValue, toValue) {
  const from = parseLocalDate(toDateKey(fromValue))
  const to = parseLocalDate(toDateKey(toValue))
  if (!from || !to) return null
  return Math.round((to - from) / DAY_MS)
}

export function addDays(value, days) {
  const date = parseLocalDate(toDateKey(value))
  if (!date) return null
  return getLocalDateInputValue(new Date(date.getFullYear(), date.getMonth(), date.getDate() + days))
}

/**
 * Occurrence dates of a recurring bill or income that fall inside [from, to] (inclusive)
 * and have not been posted yet (on or after its stored next due date). Weekly and custom
 * schedules are counted once per occurrence, not once per month.
 *
 * With `includeOverdue`, occurrences before `from` that are still unposted (the ones the
 * auto-poster would post as of `from`, see getDueOccurrences) are included first, since
 * they have not left the balance yet. Use it for bills, not for expected income.
 */
export function getScheduleOccurrencesInRange(schedule, fromValue, toValue, { max = MAX_FORECAST_OCCURRENCES, includeOverdue = false } = {}) {
  if (!schedule || schedule.isActive === false) return []
  const fromKey = toDateKey(fromValue)
  const toKey = toDateKey(toValue)
  if (!fromKey || !toKey || fromKey > toKey) return []

  const nextDueKey = toDateKey(schedule.nextDueDate || schedule.nextRunDate || schedule.startDate)
  const dates = includeOverdue ? getDueOccurrences(schedule, fromKey, { max }) : []
  const lastOverdueKey = dates[dates.length - 1]
  let startKey = nextDueKey && nextDueKey > fromKey ? nextDueKey : fromKey
  if (lastOverdueKey && lastOverdueKey >= startKey) startKey = addDays(lastOverdueKey, 1)
  if (!startKey || startKey > toKey) return dates
  let next = getNextOccurrenceOnOrAfter(schedule, startKey)
  while (next && next >= startKey && next <= toKey && dates.length < max) {
    dates.push(next)
    const following = getNextOccurrenceAfter(schedule, next)
    if (!following || following <= next) break
    next = following
  }
  return dates
}

// Total amount the given schedules will post inside [from, to] (plus overdue ones with includeOverdue).
export function sumScheduledAmounts(schedules = [], fromValue, toValue, { includeOverdue = false } = {}) {
  return schedules.reduce((sum, schedule) => (
    sum + toNumber(schedule?.amount) * getScheduleOccurrencesInRange(schedule, fromValue, toValue, { includeOverdue }).length
  ), 0)
}

// Earliest unposted occurrence on or after `from` across the given schedules.
export function getNextScheduledDate(schedules = [], fromValue, { horizonDays = 366 } = {}) {
  const fromKey = toDateKey(fromValue)
  const horizonKey = fromKey ? addDays(fromKey, horizonDays) : null
  if (!fromKey || !horizonKey) return null
  let earliest = null
  for (const schedule of schedules) {
    const [first] = getScheduleOccurrencesInRange(schedule, fromKey, horizonKey, { max: 1 })
    if (first && (!earliest || first < earliest)) earliest = first
  }
  return earliest
}

/**
 * Month-end cash estimate. `cash` is the current balance, which already includes every
 * income and expense posted so far, so only future flows are added:
 * expected scheduled income minus projected day-to-day spending and upcoming bills.
 */
export function projectMonthEnd({ cash = 0, paceSpend = 0, upcomingBills = 0, expectedIncome = 0 } = {}) {
  return toNumber(cash) + toNumber(expectedIncome) - toNumber(paceSpend) - toNumber(upcomingBills)
}

// What can be spent per day until the next payday after setting aside the bills due first.
export function safeToSpendPerDay({ cash = 0, billsBeforePayday = 0, daysUntilPayday = 1 } = {}) {
  const days = Math.max(Math.floor(toNumber(daysUntilPayday)), 1)
  const available = toNumber(cash) - toNumber(billsBeforePayday)
  return available > 0 ? available / days : 0
}

/**
 * Change versus the previous period. Returns null when both periods are empty,
 * `{ isNew: true }` when there is nothing to compare against.
 */
export function compareToPrevious(current = 0, previous = 0) {
  const now = toNumber(current)
  const before = toNumber(previous)
  if (Math.abs(before) < 0.005) {
    return Math.abs(now) < 0.005 ? null : { isNew: true, delta: now, percent: null, direction: 'up' }
  }
  const delta = now - before
  const direction = Math.abs(delta) < 0.005 ? 'flat' : delta > 0 ? 'up' : 'down'
  return {
    isNew: false,
    delta,
    percent: (delta / Math.abs(before)) * 100,
    direction
  }
}

export function buildFinanceInsights({
  cash = 0,
  income = 0,
  expenses = 0,
  paceExpenses,
  savings = 0,
  upcomingBills = 0,
  expectedIncome = 0,
  date = new Date()
} = {}) {
  const { day, remainingDays } = getMonthProgress(date)
  // Pace is measured on day-to-day spending; scheduled bills are projected separately.
  const paceBase = paceExpenses == null ? expenses : paceExpenses
  const dailySpend = day > 0 ? paceBase / day : 0
  const projectedRemainingSpend = dailySpend * remainingDays
  const projectedExpenses = expenses + projectedRemainingSpend + upcomingBills
  const projectedMonthEnd = projectMonthEnd({
    cash,
    paceSpend: projectedRemainingSpend,
    upcomingBills,
    expectedIncome
  })
  const monthIncome = income + expectedIncome
  const runwayDays = dailySpend > 0 ? Math.floor(Math.max(cash, 0) / dailySpend) : null
  const expenseLoad = monthIncome > 0 ? (expenses / monthIncome) * 100 : 0
  const savingsBuffer = expenses > 0 ? (savings / expenses) * 100 : 0
  const billLoad = monthIncome > 0 ? (upcomingBills / monthIncome) * 100 : 0
  const score = Math.round(clamp(
    100 -
    Math.max(expenseLoad - 65, 0) * 0.8 -
    Math.max(billLoad - 20, 0) -
    (projectedMonthEnd < 0 ? 25 : 0) +
    Math.min(savingsBuffer, 100) * 0.15
  ))

  return {
    score,
    status: score >= 80 ? 'Strong' : score >= 60 ? 'Steady' : score >= 40 ? 'Tight' : 'Risky',
    projectedMonthEnd,
    projectedExpenses,
    projectedRemainingSpend,
    runwayDays,
    expenseLoad,
    savingsBuffer,
    billLoad
  }
}
