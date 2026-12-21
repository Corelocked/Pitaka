import assert from 'node:assert/strict'
import { parseLocalDate, getLocalYearMonth, formatLocalDate, getPreviousMonthKey } from './date.js'

const marchFirst = parseLocalDate('2026-03-01')
assert.equal(marchFirst.getFullYear(), 2026)
assert.equal(marchFirst.getMonth(), 2)
assert.equal(marchFirst.getDate(), 1)

const janFirst = parseLocalDate('2026-01-01')
assert.equal(janFirst.getFullYear(), 2026)
assert.equal(janFirst.getMonth(), 0)
assert.equal(janFirst.getDate(), 1)

assert.equal(parseLocalDate('2026-02-31'), null)
assert.equal(parseLocalDate(''), null)
assert.equal(parseLocalDate(null), null)

assert.deepEqual(getLocalYearMonth('2026-03-01'), {
  year: 2026,
  month: 2,
  monthKey: '2026-03'
})

assert.equal(getPreviousMonthKey(2026, 0), '2025-12')
assert.equal(getPreviousMonthKey(2026, 3), '2026-03')
assert.ok(formatLocalDate('2026-03-01', { month: 'short', day: 'numeric' }, 'en-US').includes('Mar'))

console.log('date checks passed')
