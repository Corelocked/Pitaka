import assert from 'node:assert/strict'
import {
  INTERVAL_OPTIONS,
  MAX_CATCH_UP_OCCURRENCES,
  getDueOccurrences,
  getFirstOccurrence,
  getIntervalLabel,
  getMonthlyEquivalent,
  getOccurrencesBetween,
  getManualPostDueDate,
  getNextOccurrenceAfter,
  getNextOccurrenceOnOrAfter,
  getOccurrence,
  getRescheduledNextDueDate,
  toDateKey
} from './recurring.js'

assert.equal(toDateKey('2026-03-01'), '2026-03-01')
assert.equal(toDateKey('2026-02-31'), null)
assert.equal(toDateKey(''), null)

// Month-end anchoring: Jan 31 -> Feb 28 -> Mar 31 -> Apr 30 (no drift to the 28th)
const monthEnd = { intervalType: 'monthly', startDate: '2026-01-31' }
assert.deepEqual(
  [0, 1, 2, 3, 12].map((n) => getOccurrence(monthEnd, n)),
  ['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30', '2027-01-31']
)
assert.equal(getNextOccurrenceAfter(monthEnd, '2026-02-28'), '2026-03-31')
assert.equal(getNextOccurrenceAfter(monthEnd, '2026-03-28'), '2026-03-31')
assert.equal(getNextOccurrenceOnOrAfter(monthEnd, '2026-03-31'), '2026-03-31')
assert.equal(getNextOccurrenceAfter(monthEnd, '2025-06-01'), '2026-01-31')
assert.equal(getOccurrence(monthEnd, -1), null)

// Leap-day yearly anchor clamps in common years and returns in leap years
const leapYearly = { intervalType: 'yearly', startDate: '2024-02-29' }
assert.equal(getOccurrence(leapYearly, 1), '2025-02-28')
assert.equal(getOccurrence(leapYearly, 4), '2028-02-29')
assert.equal(getNextOccurrenceAfter(leapYearly, '2025-02-28'), '2026-02-28')

// Day-based intervals
const weekly = { intervalType: 'weekly', startDate: '2026-12-01' }
assert.equal(getNextOccurrenceAfter(weekly, '2026-12-01'), '2026-12-08')
assert.equal(getNextOccurrenceAfter(weekly, '2026-12-02'), '2026-12-08')
assert.equal(getNextOccurrenceAfter(weekly, '2026-12-29'), '2027-01-05')
const custom = { intervalType: 'custom', customIntervalDays: '10', startDate: '2026-12-25' }
assert.equal(getNextOccurrenceAfter(custom, '2026-12-25'), '2027-01-04')
assert.equal(getOccurrence({ intervalType: 'custom', customIntervalDays: 'x', startDate: '2026-01-01' }, 3), '2026-01-04')

// Missed periods are all posted when the schedule has posted before
const monthlyBill = {
  intervalType: 'monthly',
  startDate: '2026-01-01',
  lastPostedDate: '2026-08-01',
  nextDueDate: '2026-09-01'
}
assert.deepEqual(getDueOccurrences(monthlyBill, '2026-12-22'), [
  '2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01'
])
assert.deepEqual(getDueOccurrences(monthlyBill, '2026-08-31'), [])
assert.deepEqual(getDueOccurrences({ ...monthlyBill, nextDueDate: '2027-01-01', lastPostedDate: '2026-12-01' }, '2026-12-22'), [])

// Never posted: only the current period, no history back-fill
const freshBill = { intervalType: 'monthly', startDate: '2024-03-15', lastPostedDate: null, nextDueDate: '2024-03-15' }
assert.deepEqual(getDueOccurrences(freshBill, '2026-12-22'), ['2026-12-15'])
assert.deepEqual(getDueOccurrences(freshBill, '2026-12-14'), ['2026-11-15'])
assert.deepEqual(getDueOccurrences({ ...freshBill, startDate: '2027-01-01', nextDueDate: '2027-01-01' }, '2026-12-22'), [])
assert.deepEqual(getDueOccurrences({ intervalType: 'monthly', startDate: '2026-12-22' }, '2026-12-22'), ['2026-12-22'])

// Catch-up is capped per run and resumes from the last posted occurrence
const dailyCustom = {
  intervalType: 'custom',
  customIntervalDays: 1,
  startDate: '2026-01-01',
  lastPostedDate: '2026-01-01',
  nextDueDate: '2026-01-02'
}
const firstRun = getDueOccurrences(dailyCustom, '2026-12-22')
assert.equal(firstRun.length, MAX_CATCH_UP_OCCURRENCES)
assert.equal(firstRun[0], '2026-01-02')
assert.equal(firstRun.at(-1), '2026-01-25')
const secondRun = getDueOccurrences({
  ...dailyCustom,
  lastPostedDate: firstRun.at(-1),
  nextDueDate: getNextOccurrenceAfter(dailyCustom, firstRun.at(-1))
}, '2026-12-22', { max: 3 })
assert.deepEqual(secondRun, ['2026-01-26', '2026-01-27', '2026-01-28'])

// Never re-post on or before lastPostedDate even if nextDueDate lags behind it
assert.deepEqual(getDueOccurrences({
  intervalType: 'monthly',
  startDate: '2026-01-10',
  lastPostedDate: '2026-12-10',
  nextDueDate: '2026-11-10'
}, '2026-12-22'), [])

// Legacy drifted nextDueDate snaps back to the anchor day
assert.deepEqual(getDueOccurrences({
  intervalType: 'monthly',
  startDate: '2026-01-31',
  lastPostedDate: '2026-10-28',
  nextDueDate: '2026-11-28'
}, '2026-12-22'), ['2026-11-30'])

// Legacy nextRunDate / missing startDate still work
assert.deepEqual(getDueOccurrences({ intervalType: 'monthly', nextRunDate: '2026-12-05', lastPostedDate: '2026-11-05' }, '2026-12-22'), ['2026-12-05'])

// Schedule edits: keep history and resume strictly after max(lastPostedDate, today)
assert.equal(getRescheduledNextDueDate({
  intervalType: 'monthly',
  startDate: '2026-01-15',
  lastPostedDate: '2026-12-01'
}, '2026-12-22'), '2027-01-15')
assert.equal(getRescheduledNextDueDate({
  intervalType: 'monthly',
  startDate: '2026-01-15',
  lastPostedDate: '2026-12-01'
}, '2026-12-10'), '2026-12-15')
assert.equal(getRescheduledNextDueDate({
  intervalType: 'monthly',
  startDate: '2026-01-22',
  lastPostedDate: '2026-12-01'
}, '2026-12-22'), '2027-01-22')
assert.equal(getRescheduledNextDueDate({
  intervalType: 'monthly',
  startDate: '2026-01-05',
  lastPostedDate: '2027-01-01'
}, '2026-12-22'), '2027-01-05')
assert.equal(getRescheduledNextDueDate({
  intervalType: 'weekly',
  startDate: '2027-03-01',
  lastPostedDate: '2026-12-01'
}, '2026-12-22'), '2027-03-01')
assert.equal(getRescheduledNextDueDate({
  intervalType: 'monthly',
  startDate: '2024-06-30',
  lastPostedDate: null
}, '2026-12-22'), '2024-06-30')

// After a reschedule the auto-poster does not double-post the current period
const rescheduled = {
  intervalType: 'monthly',
  startDate: '2026-01-15',
  lastPostedDate: '2026-12-01'
}
rescheduled.nextDueDate = getRescheduledNextDueDate(rescheduled, '2026-12-22')
assert.deepEqual(getDueOccurrences(rescheduled, '2026-12-22'), [])
assert.deepEqual(getDueOccurrences(rescheduled, '2027-01-15'), ['2027-01-15'])

// Manual "Post now" on a never-posted, back-dated schedule posts the current period,
// so the auto-poster does not back-fill history afterwards
const backdated = { intervalType: 'monthly', startDate: '2024-03-10', nextDueDate: '2024-03-10', lastPostedDate: null }
assert.equal(getManualPostDueDate(backdated, '2026-12-22'), '2026-12-10')
assert.deepEqual(getDueOccurrences({ ...backdated, lastPostedDate: '2026-12-10', nextDueDate: '2027-01-10' }, '2026-12-22'), [])
// Future start: posts the first (upcoming) occurrence
assert.equal(getManualPostDueDate({ intervalType: 'monthly', startDate: '2027-01-05', nextDueDate: '2027-01-05', lastPostedDate: null }, '2026-12-22'), '2027-01-05')
// Already posting: uses the stored next due date (oldest missed first)
assert.equal(getManualPostDueDate({ intervalType: 'monthly', startDate: '2026-01-05', nextDueDate: '2026-11-05', lastPostedDate: '2026-10-05' }, '2026-12-22'), '2026-11-05')

// Semi-monthly (kinsenas/katapusan): the 15th and the last day of every month
const semi = { intervalType: 'semimonthly', startDate: '2026-01-01' }
assert.deepEqual(
  [0, 1, 2, 3, 4, 5].map((n) => getOccurrence(semi, n)),
  ['2026-01-15', '2026-01-31', '2026-02-15', '2026-02-28', '2026-03-15', '2026-03-31']
)
assert.equal(getFirstOccurrence(semi), '2026-01-15')
// Start date on the 15th or the month end is itself the first occurrence
assert.equal(getFirstOccurrence({ intervalType: 'semimonthly', startDate: '2026-04-15' }), '2026-04-15')
assert.equal(getFirstOccurrence({ intervalType: 'semimonthly', startDate: '2026-04-30' }), '2026-04-30')
assert.equal(getFirstOccurrence({ intervalType: 'semimonthly', startDate: '2026-04-16' }), '2026-04-30')
assert.equal(getFirstOccurrence({ intervalType: 'semimonthly', startDate: '2026-12-20' }), '2026-12-31')
// Year rollover and leap years
const semiDec = { intervalType: 'semimonthly', startDate: '2026-12-31' }
assert.deepEqual([0, 1, 2, 3].map((n) => getOccurrence(semiDec, n)), ['2026-12-31', '2027-01-15', '2027-01-31', '2027-02-15'])
const semiLeap = { intervalType: 'semimonthly', startDate: '2028-02-01' }
assert.deepEqual([0, 1, 2].map((n) => getOccurrence(semiLeap, n)), ['2028-02-15', '2028-02-29', '2028-03-15'])
assert.equal(getNextOccurrenceAfter({ intervalType: 'semimonthly', startDate: '2027-01-01' }, '2027-02-15'), '2027-02-28')
// Next occurrence lookups
assert.equal(getNextOccurrenceAfter(semi, '2026-01-15'), '2026-01-31')
assert.equal(getNextOccurrenceAfter(semi, '2026-01-31'), '2026-02-15')
assert.equal(getNextOccurrenceAfter(semi, '2026-02-16'), '2026-02-28')
assert.equal(getNextOccurrenceAfter(semi, '2026-06-30'), '2026-07-15')
assert.equal(getNextOccurrenceOnOrAfter(semi, '2026-06-30'), '2026-06-30')
assert.equal(getNextOccurrenceOnOrAfter(semi, '2026-06-01'), '2026-06-15')
assert.equal(getNextOccurrenceOnOrAfter(semi, '2025-06-01'), '2026-01-15')
assert.equal(getNextOccurrenceAfter(semi, '2025-06-01'), '2026-01-15')
// Catch-up after missed paydays
assert.deepEqual(getDueOccurrences({
  intervalType: 'semimonthly',
  startDate: '2026-01-01',
  lastPostedDate: '2026-10-31',
  nextDueDate: '2026-11-15'
}, '2026-12-22'), ['2026-11-15', '2026-11-30', '2026-12-15'])
// Never posted: only the current period
assert.deepEqual(getDueOccurrences({ intervalType: 'semimonthly', startDate: '2026-01-01', nextDueDate: '2026-01-01' }, '2026-12-22'), ['2026-12-15'])
assert.deepEqual(getDueOccurrences({ intervalType: 'semimonthly', startDate: '2026-12-16', nextDueDate: '2026-12-16' }, '2026-12-22'), [])
assert.deepEqual(getDueOccurrences({ intervalType: 'semimonthly', startDate: '2026-12-16', nextDueDate: '2026-12-31' }, '2026-12-31'), ['2026-12-31'])
// Reschedule: never posted starts at the first 15th/month end; posted resumes after today
assert.equal(getRescheduledNextDueDate({ intervalType: 'semimonthly', startDate: '2026-12-03' }, '2026-12-01'), '2026-12-15')
assert.equal(getRescheduledNextDueDate({
  intervalType: 'semimonthly',
  startDate: '2026-01-10',
  lastPostedDate: '2026-12-01'
}, '2026-12-22'), '2026-12-31')
assert.equal(getRescheduledNextDueDate({
  intervalType: 'semimonthly',
  startDate: '2026-01-10',
  lastPostedDate: '2026-12-15'
}, '2026-12-10'), '2026-12-31')
// Manual post on a future semi-monthly schedule uses the first occurrence, not the start date
assert.equal(getManualPostDueDate({ intervalType: 'semimonthly', startDate: '2027-01-03', nextDueDate: '2027-01-03' }, '2026-12-22'), '2027-01-15')
assert.equal(getManualPostDueDate({ intervalType: 'semimonthly', startDate: '2026-01-03', nextDueDate: '2026-01-03' }, '2026-12-22'), '2026-12-15')

// Bi-weekly: every 14 days from the start date
const biweekly = { intervalType: 'biweekly', startDate: '2026-12-04' }
assert.deepEqual([0, 1, 2, 3].map((n) => getOccurrence(biweekly, n)), ['2026-12-04', '2026-12-18', '2027-01-01', '2027-01-15'])
assert.equal(getNextOccurrenceAfter(biweekly, '2026-12-04'), '2026-12-18')
assert.equal(getNextOccurrenceAfter(biweekly, '2026-12-17'), '2026-12-18')
assert.equal(getNextOccurrenceOnOrAfter(biweekly, '2026-12-19'), '2027-01-01')
// Leap day crossing
assert.equal(getOccurrence({ intervalType: 'biweekly', startDate: '2028-02-20' }, 1), '2028-03-05')
assert.deepEqual(getDueOccurrences({
  intervalType: 'biweekly',
  startDate: '2026-10-02',
  lastPostedDate: '2026-10-30',
  nextDueDate: '2026-11-13'
}, '2026-12-22'), ['2026-11-13', '2026-11-27', '2026-12-11'])
assert.deepEqual(getDueOccurrences({ intervalType: 'biweekly', startDate: '2026-10-02' }, '2026-12-22'), ['2026-12-11'])
assert.equal(getRescheduledNextDueDate({
  intervalType: 'biweekly',
  startDate: '2026-12-04',
  lastPostedDate: '2026-12-04'
}, '2026-12-22'), '2027-01-01')

// Occurrence ranges (previews and reminders)
assert.deepEqual(getOccurrencesBetween(semi, '2026-02-01', '2026-03-20'), ['2026-02-15', '2026-02-28', '2026-03-15'])
assert.deepEqual(getOccurrencesBetween(biweekly, '2026-12-01', '2027-01-01'), ['2026-12-04', '2026-12-18', '2027-01-01'])
assert.deepEqual(getOccurrencesBetween(monthEnd, '2026-01-01', '2026-12-31', { max: 2 }), ['2026-01-31', '2026-02-28'])
assert.deepEqual(getOccurrencesBetween(monthEnd, '2026-05-01', '2026-04-01'), [])

// Monthly equivalents
assert.equal(getMonthlyEquivalent(1000, { intervalType: 'monthly' }), 1000)
assert.equal(getMonthlyEquivalent(1000, {}), 1000)
assert.equal(getMonthlyEquivalent(15000, { intervalType: 'semimonthly' }), 30000)
assert.equal(getMonthlyEquivalent(1200, { intervalType: 'biweekly' }), 2600)
assert.equal(getMonthlyEquivalent(1200, { intervalType: 'weekly' }), 5200)
assert.equal(getMonthlyEquivalent(1200, { intervalType: 'yearly' }), 100)
assert.equal(getMonthlyEquivalent(100, { intervalType: 'custom', customIntervalDays: 10 }), 304.17)
assert.equal(getMonthlyEquivalent('bad', { intervalType: 'weekly' }), 0)
assert.equal(getMonthlyEquivalent(-5, { intervalType: 'weekly' }), 0)

// Labels
assert.equal(getIntervalLabel({ intervalType: 'semimonthly' }), 'Twice a month')
assert.equal(getIntervalLabel({ intervalType: 'semimonthly' }, { long: true }), 'Every 15th and month end')
assert.equal(getIntervalLabel({ intervalType: 'biweekly' }), 'Every 2 weeks')
assert.equal(getIntervalLabel({ intervalType: 'custom', customIntervalDays: 10 }), 'Every 10 days')
assert.equal(getIntervalLabel({ intervalType: 'custom', customIntervalDays: 1 }), 'Daily')
assert.equal(getIntervalLabel(null), 'Monthly')
assert.deepEqual(INTERVAL_OPTIONS.map((option) => option.value), ['monthly', 'semimonthly', 'biweekly', 'weekly', 'yearly', 'custom'])

console.log('recurring checks passed')
