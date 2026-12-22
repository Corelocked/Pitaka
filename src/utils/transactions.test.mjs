import assert from 'node:assert/strict'
import { buildTransactionFeed, getSavingsLinkedTransfers, getTransferType, isBalanceAdjustment, isSavingsTransfer, splitExpenseAmount } from './transactions.js'

const feed = buildTransactionFeed({
  incomes: [{ id: 'same', source: 'Salary', date: '2026-10-01', amount: 300 }],
  expenses: [{ id: 'same', description: 'Lunch', walletId: 'usd', date: '2026-10-03', amount: 5 }],
  transfers: [{ id: 'fund', fromWalletId: 'usd', date: '2026-10-02', amount: 50 }],
  wallets: [{ id: 'usd', name: 'Travel', currency: 'USD' }]
})
assert.deepEqual(feed.map((entry) => entry.type), ['expense', 'transfer', 'income'])
assert.equal(new Set(feed.map((entry) => entry.key)).size, 3)
assert.equal(feed[0].currency, 'USD')
assert.equal(feed[1].account, 'Travel → Savings goal')
assert.equal(feed[1].title, 'Savings contribution')
assert.deepEqual(splitExpenseAmount('0.30', '0.10'), [0.2, 0.1])
for (const split of [0, -1, 10, 11, NaN, Infinity]) assert.throws(() => splitExpenseAmount(10, split))

// Transfer types and labels
assert.equal(getTransferType({ fromWalletId: 'a', toWalletId: 'b' }), 'transfer')
assert.equal(getTransferType({ fromWalletId: 'a' }), 'savingsContribution')
assert.equal(getTransferType({ fromWalletId: 'a', toSavingsId: 'g', transferKind: 'walletToSavings' }), 'savingsContribution')
assert.equal(getTransferType({ fromSavingsId: 'g', toWalletId: 'a', transferKind: 'savingsWithdrawal' }), 'savingsWithdrawal')
assert.equal(getTransferType({ toWalletId: 'a', transferKind: 'adjustment' }), 'adjustment')
assert.equal(getTransferType({ fromWalletId: 'a', transferKind: 'adjustment' }), 'adjustment')
assert.equal(isBalanceAdjustment({ fromWalletId: 'a', transferKind: 'adjustment' }), true)
assert.equal(isSavingsTransfer({ fromSavingsId: 'g', toWalletId: 'a' }), true)
assert.equal(isSavingsTransfer({ fromWalletId: 'a', toWalletId: 'b' }), false)
assert.deepEqual(getSavingsLinkedTransfers([{ id: 1, toSavingsId: 'g' }, { id: 2, fromSavingsId: 'g' }, { id: 3, toSavingsId: 'x' }], 'g').map((t) => t.id), [1, 2])
assert.deepEqual(getSavingsLinkedTransfers([{ id: 1 }], ''), [])

const kinds = buildTransactionFeed({
  wallets: [{ id: 'gcash', name: 'GCash', currency: 'PHP' }, { id: 'usd', name: 'Dollar acct', currency: 'USD' }, { id: 'bank', name: 'BPI', currency: 'PHP' }],
  savings: [{ id: 'goal', goal: 'Emergency fund' }],
  transfers: [
    { id: 'up', transferKind: 'adjustment', toWalletId: 'usd', amount: 20, date: '2026-12-05' },
    { id: 'down', transferKind: 'adjustment', fromWalletId: 'gcash', amount: 15, date: '2026-12-04' },
    { id: 'wd', transferKind: 'savingsWithdrawal', fromSavingsId: 'goal', toWalletId: 'gcash', amount: 500, date: '2026-12-03' },
    { id: 'wd-gone', transferKind: 'savingsWithdrawal', fromSavingsId: 'deleted', savingsGoalName: 'Trip', toWalletId: 'gcash', amount: 5, date: '2026-12-02' },
    { id: 'move', fromWalletId: 'gcash', toWalletId: 'bank', amount: 1, date: '2026-12-01' },
    { id: 'fund', transferKind: 'walletToSavings', fromWalletId: 'bank', toSavingsId: 'goal', savingsGoalName: 'Old name', amount: 9, date: '2026-11-30' }
  ]
})
const byId = Object.fromEntries(kinds.map((entry) => [entry.id, entry]))
assert.equal(byId.up.title, 'Balance update')
assert.equal(byId.up.account, 'Dollar acct')
assert.equal(byId.up.category, 'Balance update')
assert.equal(byId.up.direction, 'in')
assert.equal(byId.up.currency, 'USD')
assert.equal(byId.up.editable, false)
assert.equal(byId.down.direction, 'out')
assert.equal(byId.down.account, 'GCash')
assert.equal(byId.wd.title, 'Withdrawn from Emergency fund')
assert.equal(byId.wd.account, 'Emergency fund → GCash')
assert.equal(byId.wd.transferType, 'savingsWithdrawal')
assert.equal(byId.wd.direction, 'in')
assert.equal(byId['wd-gone'].title, 'Withdrawn from Trip')
assert.equal(byId.move.title, 'Account transfer')
assert.equal(byId.move.account, 'GCash → BPI')
assert.equal(byId.move.editable, true)
assert.equal(byId.move.direction, null)
assert.equal(byId.fund.title, 'Savings contribution')
assert.equal(byId.fund.account, 'BPI → Emergency fund')
assert.equal(byId.fund.editable, false)

console.log('transaction feed and split checks passed')
