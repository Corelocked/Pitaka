import assert from 'node:assert/strict'
import { buildExcelCsv, parseExcelCsv, parseMoneyCsv } from './excelUtils.js'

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


// Transfers round-trip with their type: balance updates are one-sided, savings rows keep the goal
const exported = buildExcelCsv({
  wallets: [{ id: 'gcash', name: 'GCash' }, { id: 'bpi', name: 'BPI' }],
  savings: [{ id: 'goal', goal: 'Emergency fund' }],
  transfers: [
    { date: '2026-12-01', fromWalletId: 'gcash', toWalletId: 'bpi', amount: 100 },
    { date: '2026-12-02', transferKind: 'adjustment', toWalletId: 'gcash', amount: 25.5, notes: 'Counted cash' },
    { date: '2026-12-03', transferKind: 'adjustment', fromWalletId: 'bpi', amount: 10 },
    { date: '2026-12-04', transferKind: 'walletToSavings', fromWalletId: 'bpi', toSavingsId: 'goal', amount: 500 },
    { date: '2026-12-05', transferKind: 'savingsWithdrawal', fromSavingsId: 'goal', toWalletId: 'gcash', amount: 200 }
  ],
  selectedMonth: 11,
  selectedYear: 2026
})
assert.match(exported, /Date,From Wallet,To Wallet,Amount,Notes,Type,Savings Goal/)
assert.match(exported, /2026-12-02,,GCash,25.5,Counted cash,Balance update,/)
assert.match(exported, /2026-12-05,,GCash,200,,Savings withdrawal,Emergency fund/)
const roundTrip = parseExcelCsv(exported)
assert.equal(roundTrip.transfers.length, 5)
assert.equal(roundTrip.transfers[0].transferKind, undefined)
assert.equal(roundTrip.transfers[0].fromWalletName, 'GCash')
assert.equal(roundTrip.transfers[1].transferKind, 'adjustment')
assert.equal(roundTrip.transfers[1].fromWalletName, '')
assert.equal(roundTrip.transfers[1].toWalletName, 'GCash')
assert.equal(roundTrip.transfers[2].transferKind, 'adjustment')
assert.equal(roundTrip.transfers[2].fromWalletName, 'BPI')
assert.equal(roundTrip.transfers[3].transferKind, 'walletToSavings')
assert.equal(roundTrip.transfers[3].savingsGoalName, 'Emergency fund')
assert.equal(roundTrip.transfers[4].transferKind, 'savingsWithdrawal')
assert.equal(roundTrip.transfers[4].toWalletName, 'GCash')
// Older exports without a Type column still import; a destination-only row is a balance update
const legacyTransfers = parseExcelCsv(`=== TRANSFERS ===
Date,From Wallet,To Wallet,Amount,Notes
2026-12-01,Cash,Bank,50,
2026-12-02,,Bank,5,
`)
assert.equal(legacyTransfers.transfers.length, 2)
assert.equal(legacyTransfers.transfers[0].transferKind, undefined)
assert.equal(legacyTransfers.transfers[1].transferKind, 'adjustment')

console.log('excelUtils tests passed')
