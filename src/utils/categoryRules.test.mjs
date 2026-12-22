import assert from 'node:assert/strict'
import {
  suggestCategory,
  findHistoryMatch,
  getRecentDescriptions,
  getFrequentCategories
} from './categoryRules.js'
import {
  resolveDefaultWalletId,
  getDefaultEntryDate,
  isDateInViewedPeriod,
  describeEntryDate
} from './entryPrefs.js'

const categories = [{ name: 'Food' }, { name: 'Transport' }, { name: 'Subscription' }]

assert.equal(suggestCategory('Weekly groceries', categories), 'Food')
assert.equal(suggestCategory('Grab ride home', categories), 'Transport')
assert.equal(suggestCategory('Spotify Premium', categories), 'Subscription')
assert.equal(suggestCategory('Mystery charge', categories), '')

const descriptiveCategories = [{ name: 'Food & groceries' }, { name: 'Health & Wellness' }, { name: 'Home Utilities' }]
assert.equal(suggestCategory('Jollibee lunch', descriptiveCategories), 'Food & groceries')
assert.equal(suggestCategory('Mercury Drug vitamins', descriptiveCategories), 'Health & Wellness')
assert.equal(suggestCategory('Meralco bill', descriptiveCategories), 'Home Utilities')

// PH starter set (decision 1): plural / combined names and the Load and Groceries rules.
const starter = ['Food', 'Groceries', 'Transport', 'Bills & Utilities', 'Load/Mobile', 'Rent', 'Health', 'Shopping', 'Subscriptions', 'Family/Padala']
  .map((name) => ({ name }))
assert.equal(suggestCategory('Netflix', starter), 'Subscriptions')
assert.equal(suggestCategory('Spotify Premium', starter), 'Subscriptions')
assert.equal(suggestCategory('Globe load', starter), 'Load/Mobile')
assert.equal(suggestCategory('Smart load', starter), 'Load/Mobile')
assert.equal(suggestCategory('TNT prepaid', starter), 'Load/Mobile')
assert.equal(suggestCategory('Globe At Home internet', starter), 'Bills & Utilities')
assert.equal(suggestCategory('Meralco', starter), 'Bills & Utilities')
assert.equal(suggestCategory('SM groceries', starter), 'Groceries')
assert.equal(suggestCategory('Palengke', starter), 'Groceries')
assert.equal(suggestCategory('Jollibee lunch', starter), 'Food')
// Without the specific category, the broader rule still applies.
assert.equal(suggestCategory('Globe load', [{ name: 'Utilities' }]), 'Utilities')
assert.equal(suggestCategory('Smart load', [{ name: 'Mobile Load' }]), 'Mobile Load')
assert.equal(suggestCategory('SM groceries', [{ name: 'Food' }]), 'Food')

// History-learned categories
const learnedCategories = [{ name: 'Food' }, { name: 'Transport' }, { name: 'Work' }, { name: 'Kids' }]
const history = [
  { description: 'Grab to office', category: 'Work', date: '2026-12-01' },
  { description: 'grab to office', category: 'Transport', date: '2026-11-01' },
  { description: 'Tita Mel', category: 'Kids', date: '2026-12-05' },
  { description: 'Tita Mel', category: 'Deleted category', date: '2026-12-10' },
  { description: 'Sari-sari store', category: 'Food', date: '2026-12-02' }
]
// An exact history match beats the keyword rules (Grab would be Transport), newest wins.
assert.equal(suggestCategory('Grab to office', learnedCategories, history), 'Work')
assert.equal(suggestCategory('  GRAB   to office ', learnedCategories, history), 'Work')
// Categories that were deleted are ignored, falling back to the next newest match.
assert.equal(suggestCategory('Tita Mel', learnedCategories, history), 'Kids')
assert.equal(suggestCategory('Tita Mel', [{ name: 'Food' }], history), '')
// Prefix match (3+ characters) and first-word match.
assert.equal(suggestCategory('sari', learnedCategories, history), 'Food')
assert.equal(suggestCategory('ti', learnedCategories, history), '')
assert.equal(suggestCategory('Tita Rose', learnedCategories, history), 'Kids')
// The keyword rules still apply with empty or unrelated history.
assert.equal(suggestCategory('Weekly groceries', categories, []), 'Food')
assert.equal(suggestCategory('Weekly groceries', categories, history), 'Food')
assert.equal(suggestCategory('', learnedCategories, history), '')

assert.equal(findHistoryMatch('tita mel', history)?.date, '2026-12-10')
assert.equal(findHistoryMatch('Unknown', history), null)

assert.deepEqual(getRecentDescriptions(history), ['Tita Mel', 'Sari-sari store', 'Grab to office'])
assert.equal(getRecentDescriptions(history, 1).length, 1)

const now = new Date(2026, 11, 22)
const chipHistory = [
  { description: 'a', category: 'Food', date: '2026-12-20' },
  { description: 'b', category: 'Food', date: '2026-12-01' },
  { description: 'c', category: 'Transport', date: '2026-12-21' },
  { description: 'd', category: 'Work', date: '2026-10-01' },
  { description: 'e', category: 'Gone', date: '2026-12-21' },
  { description: 'f', category: 'Uncategorized', date: '2026-12-21' }
]
assert.deepEqual(getFrequentCategories(chipHistory, learnedCategories, { now }), ['Food', 'Transport'])
assert.deepEqual(getFrequentCategories([], learnedCategories, { now }), [])

// Entry defaults
const wallets = [{ id: 'cash' }, { id: 'bank' }]
assert.equal(resolveDefaultWalletId(wallets, 'bank'), 'bank')
assert.equal(resolveDefaultWalletId(wallets, 'deleted'), '')
assert.equal(resolveDefaultWalletId([{ id: 'only' }], 'deleted'), 'only')
assert.equal(resolveDefaultWalletId([], ''), '')

const dec31 = new Date(2026, 11, 31)
const today31 = { date: '2026-12-31', shifted: false, hint: '' }
assert.deepEqual(getDefaultEntryDate({ selectedYear: 2026, selectedMonth: 11 }, dec31), today31)
assert.deepEqual(getDefaultEntryDate({ selectedYear: 2026, selectedMonth: 10 }, dec31), {
  date: '2026-11-30', shifted: true, hint: "Date set to November because you're viewing November."
})
assert.deepEqual(getDefaultEntryDate({ selectedYear: 2025, selectedMonth: 1 }, dec31), {
  date: '2025-02-28', shifted: true, hint: "Date set to February 2025 because you're viewing February 2025."
})
// Future months keep today: a future-dated expense would still lower balances right away.
assert.deepEqual(getDefaultEntryDate({ selectedYear: 2027, selectedMonth: 0 }, dec31), today31)
assert.deepEqual(getDefaultEntryDate({ selectedYear: 2026, selectedMonth: 11, timePeriod: 'monthly' }, new Date(2026, 10, 5)).date, '2026-11-05')

// Yearly view ignores the leftover month: today for this or a future year, same day in a past year.
const dec22 = new Date(2026, 11, 22)
assert.deepEqual(getDefaultEntryDate({ selectedYear: 2026, selectedMonth: 10, timePeriod: 'yearly' }, dec22), {
  date: '2026-12-22', shifted: false, hint: ''
})
assert.deepEqual(getDefaultEntryDate({ selectedYear: 2027, selectedMonth: 0, timePeriod: 'yearly' }, dec22).shifted, false)
assert.deepEqual(getDefaultEntryDate({ selectedYear: 2025, selectedMonth: 11, timePeriod: 'yearly' }, dec22), {
  date: '2025-12-22', shifted: true, hint: "Date set to 2025 because you're viewing 2025."
})
assert.equal(getDefaultEntryDate({ selectedYear: 2023, selectedMonth: 0, timePeriod: 'yearly' }, new Date(2024, 1, 29)).date, '2023-02-28')

assert.equal(isDateInViewedPeriod('2026-11-03', { selectedYear: 2026, selectedMonth: 10, timePeriod: 'monthly' }), true)
assert.equal(isDateInViewedPeriod('2026-12-22', { selectedYear: 2026, selectedMonth: 10, timePeriod: 'monthly' }), false)
assert.equal(isDateInViewedPeriod('2026-12-22', { selectedYear: 2026, selectedMonth: 10, timePeriod: 'yearly' }), true)
assert.equal(isDateInViewedPeriod('2025-12-22', { selectedYear: 2026, selectedMonth: 11, timePeriod: 'yearly' }), false)
assert.deepEqual(describeEntryDate('2026-12-22'), { year: 2026, month: 11, label: 'Dec 22' })

console.log('categoryRules tests passed')
