import assert from 'node:assert/strict'
import { parseExcelCsv, parseMoneyCsv } from './excelUtils.js'

const parsed = parseExcelCsv(`=== EXPENSES ===
Date,Description,Amount,Category,Wallet,Notes
2026-07-11,"Groceries, snacks","₱1,200.50",Food,Main,"Line one
Line ""two"""

=== CATEGORIES ===
Name,Color
Date Night,#ff0000
First Name Bank,#00ff00
`)

assert.equal(parsed.expenses.length, 1)
assert.equal(parsed.expenses[0].description, 'Groceries, snacks')
assert.equal(parsed.expenses[0].amount, 1200.5)
assert.equal(parsed.expenses[0].notes, 'Line one\nLine "two"')
assert.equal(parsed.categories.length, 2)
assert.equal(parsed.categories[0].name, 'Date Night')
assert.equal(parsed.categories[1].name, 'First Name Bank')

assert.equal(parseMoneyCsv('1,500.00'), 1500)
assert.equal(parseMoneyCsv('$50.25'), 50.25)
assert.equal(parseMoneyCsv('₱0'), 0)

const unmapped = parseExcelCsv(`Date,Merchant,Amount
2026-07-11,Coffee,150
`)

assert.deepEqual(unmapped.unmapped.headers, ['Date', 'Merchant', 'Amount'])
assert.equal(unmapped.unmapped.rows.length, 1)

const zeroValueInvestment = parseExcelCsv(`=== INVESTMENTS ===
Name,Type,Ticker,Quantity,Purchase Price,Current Value,Purchase Date,Notes
Failed Holding,stock,FAIL,2,100,0,2026-07-11,
`)

assert.equal(zeroValueInvestment.investments[0].currentValue, 0)

console.log('excelUtils tests passed')
