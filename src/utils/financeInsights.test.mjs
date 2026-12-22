import assert from 'node:assert/strict'
import {
  buildFinanceInsights,
  compareToPrevious,
  daysBetween,
  getMonthProgress,
  getNextScheduledDate,
  getScheduleOccurrencesInRange,
  projectMonthEnd,
  safeToSpendPerDay,
  sumScheduledAmounts
} from './financeInsights.js'

assert.deepEqual(getMonthProgress(new Date('2026-07-11T00:00:00')), {
  day: 11,
  daysInMonth: 31,
  remainingDays: 20
})

const insights = buildFinanceInsights({
  cash: 1000,
  income: 3000,
  expenses: 1000,
  savings: 500,
  upcomingBills: 300,
  date: new Date('2026-07-10T00:00:00')
})

// Day 10 of 31: pace is 100/day for the 21 remaining days, plus 300 of bills.
assert.equal(insights.projectedExpenses, 3400)
assert.equal(insights.projectedRemainingSpend, 2100)
// Cash already includes this month's income and expenses, so neither is counted again.
assert.equal(insights.projectedMonthEnd, 1000 - 2100 - 300)
assert.equal(insights.runwayDays, 10)
assert.equal(insights.status, 'Strong')

// No double count of income: the projection does not depend on income already received.
const moreIncome = buildFinanceInsights({
  cash: 1000,
  income: 9000,
  expenses: 1000,
  upcomingBills: 300,
  date: new Date('2026-07-10T00:00:00')
})
assert.equal(moreIncome.projectedMonthEnd, insights.projectedMonthEnd)

// A payday before month end lifts the projection by the expected amount.
const withPayday = buildFinanceInsights({
  cash: 1000,
  income: 3000,
  expenses: 1000,
  upcomingBills: 300,
  expectedIncome: 2500,
  date: new Date('2026-07-10T00:00:00')
})
assert.equal(withPayday.projectedMonthEnd, insights.projectedMonthEnd + 2500)

// Pace can exclude bills already posted this month (e.g. rent on the 1st).
const paced = buildFinanceInsights({
  cash: 20000,
  expenses: 15500,
  paceExpenses: 500,
  date: new Date('2026-07-10T00:00:00')
})
assert.equal(paced.projectedRemainingSpend, 50 * 21)
assert.equal(paced.runwayDays, 400)

assert.equal(projectMonthEnd({ cash: 5000, paceSpend: 1200, upcomingBills: 800, expectedIncome: 3000 }), 6000)
assert.equal(projectMonthEnd(), 0)

// Safe to spend
assert.equal(safeToSpendPerDay({ cash: 3000, billsBeforePayday: 1000, daysUntilPayday: 4 }), 500)
assert.equal(safeToSpendPerDay({ cash: 3000, billsBeforePayday: 1000, daysUntilPayday: 0 }), 2000)
assert.equal(safeToSpendPerDay({ cash: 500, billsBeforePayday: 1000, daysUntilPayday: 3 }), 0)

assert.equal(daysBetween('2026-12-22', '2026-12-30'), 8)
assert.equal(daysBetween('2026-12-22', '2026-12-22'), 0)

// Weekly bill is counted once per remaining occurrence, not once per month.
const weeklyBill = {
  amount: 150,
  intervalType: 'weekly',
  startDate: '2026-07-03',
  nextDueDate: '2026-07-10',
  isActive: true
}
assert.deepEqual(
  getScheduleOccurrencesInRange(weeklyBill, '2026-07-10', '2026-07-31'),
  ['2026-07-10', '2026-07-17', '2026-07-24', '2026-07-31']
)
assert.equal(sumScheduledAmounts([weeklyBill], '2026-07-10', '2026-07-31'), 600)

// Occurrences already posted (before nextDueDate) are not counted again.
assert.deepEqual(
  getScheduleOccurrencesInRange({ ...weeklyBill, nextDueDate: '2026-07-24' }, '2026-07-10', '2026-07-31'),
  ['2026-07-24', '2026-07-31']
)

// Inactive schedules and empty ranges contribute nothing.
assert.deepEqual(getScheduleOccurrencesInRange({ ...weeklyBill, isActive: false }, '2026-07-10', '2026-07-31'), [])
assert.deepEqual(getScheduleOccurrencesInRange(weeklyBill, '2026-07-31', '2026-07-10'), [])

// Overdue bills that have not posted yet (offline, auto-post not run) still leave cash,
// so `includeOverdue` counts them; the default (used for expected income) does not.
const rent = {
  amount: 1000,
  intervalType: 'monthly',
  startDate: '2026-01-20',
  nextDueDate: '2026-12-20',
  lastPostedDate: '2026-11-20',
  isActive: true
}
assert.deepEqual(getScheduleOccurrencesInRange(rent, '2026-12-22', '2026-12-31'), [])
assert.deepEqual(getScheduleOccurrencesInRange(rent, '2026-12-22', '2026-12-31', { includeOverdue: true }), ['2026-12-20'])
assert.equal(sumScheduledAmounts([rent], '2026-12-22', '2026-12-31', { includeOverdue: true }), 1000)
// Several missed weekly occurrences plus the ones still ahead, none counted twice.
assert.deepEqual(
  getScheduleOccurrencesInRange(
    { ...weeklyBill, nextDueDate: '2026-07-10', lastPostedDate: '2026-07-03' },
    '2026-07-20',
    '2026-07-31',
    { includeOverdue: true }
  ),
  ['2026-07-10', '2026-07-17', '2026-07-24', '2026-07-31']
)
// Due today is counted once.
assert.deepEqual(
  getScheduleOccurrencesInRange({ ...rent, nextDueDate: '2026-12-22', startDate: '2026-01-22', lastPostedDate: '2026-11-22' }, '2026-12-22', '2026-12-31', { includeOverdue: true }),
  ['2026-12-22']
)
// Never posted: only the latest occurrence on or before `from`, like the auto-poster.
assert.deepEqual(
  getScheduleOccurrencesInRange({ ...weeklyBill, nextDueDate: '2026-07-03', lastPostedDate: undefined }, '2026-07-20', '2026-07-31', { includeOverdue: true }),
  ['2026-07-17', '2026-07-24', '2026-07-31']
)

// Monthly payday on the 30th: once this month, none if it falls after month end.
const payday = { amount: 25000, intervalType: 'monthly', startDate: '2026-01-30', nextDueDate: '2026-07-30' }
assert.equal(sumScheduledAmounts([payday], '2026-07-10', '2026-07-31'), 25000)
assert.equal(sumScheduledAmounts([payday], '2026-07-10', '2026-07-29'), 0)
// February clamps the 30th to the month's last day.
assert.deepEqual(getScheduleOccurrencesInRange({ ...payday, nextDueDate: '2027-02-01' }, '2027-02-01', '2027-02-28'), ['2027-02-28'])

// Next payday across several schedules
const midMonth = { amount: 12000, intervalType: 'monthly', startDate: '2026-01-15', nextDueDate: '2026-07-15' }
assert.equal(getNextScheduledDate([payday, midMonth], '2026-07-11'), '2026-07-15')
assert.equal(getNextScheduledDate([payday, { ...midMonth, nextDueDate: '2026-08-15' }], '2026-07-16'), '2026-07-30')
assert.equal(getNextScheduledDate([], '2026-07-11'), null)

// vs previous period
assert.deepEqual(compareToPrevious(1120, 1000), { isNew: false, delta: 120, percent: 12, direction: 'up' })
assert.equal(compareToPrevious(800, 1000).direction, 'down')
assert.equal(compareToPrevious(1000, 1000).direction, 'flat')
assert.equal(compareToPrevious(500, 0).isNew, true)
assert.equal(compareToPrevious(0, 0), null)

console.log('financeInsights checks passed')
