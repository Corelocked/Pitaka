import assert from 'node:assert/strict'
import { computeWalletBalance, computeWalletBalances, getBalanceAdjustment, getBudgetAutoCopyAction, goalCanCover, isVisibleManagedExpense, moneyNumber } from './budgetMath.js'
import { getSavingsLinkedTransfers } from './transactions.js'

const wallet = { id: 'cash', startingBalance: 100 }
const entries = {
  incomes: [{ walletId: 'cash', amount: 25 }],
  expenses: [
    { walletId: 'cash', amount: 10 },
    { walletId: 'cash', amount: 99, subscriptionId: 'hidden' }
  ],
  transfers: [
    { fromWalletId: 'cash', amount: 5 },
    { toWalletId: 'cash', amount: 15 }
  ]
}

assert.equal(moneyNumber('bad'), 0)
assert.equal(isVisibleManagedExpense({ subscriptionId: 'sub' }), false)
assert.equal(computeWalletBalance(wallet, entries), 125)
assert.deepEqual(computeWalletBalances([wallet], entries), [{ ...wallet, balance: 125 }])

// Integer-cent precision avoids classic 0.1 + 0.2 floating-point drift
const floatWallet = { id: 'f', startingBalance: 0.1 }
assert.equal(
  computeWalletBalance(floatWallet, { incomes: [{ walletId: 'f', amount: 0.2 }] }),
  0.3
)
assert.equal(
  computeWalletBalances([floatWallet], {
    incomes: [{ walletId: 'f', amount: 0.2 }],
    expenses: [{ walletId: 'f', amount: 0.3 }]
  })[0].balance,
  0
)

// "Update balance": one-sided adjustment transfers move a wallet to the reported balance
const gcash = { id: 'gcash', startingBalance: 1000 }
const ledger = {
  incomes: [{ walletId: 'gcash', amount: 0.1 }],
  expenses: [{ walletId: 'gcash', amount: 0.2 }],
  transfers: []
}
const up = getBalanceAdjustment(gcash, '1250.55', ledger)
assert.deepEqual(up, { currentBalance: 999.9, actualBalance: 1250.55, difference: 250.65, amount: 250.65, direction: 'in' })
const down = getBalanceAdjustment(gcash, 0, ledger)
assert.deepEqual(down, { currentBalance: 999.9, actualBalance: 0, difference: -999.9, amount: 999.9, direction: 'out' })
assert.equal(getBalanceAdjustment(gcash, 999.9, ledger).direction, null)
assert.equal(getBalanceAdjustment(gcash, 999.9, ledger).amount, 0)
assert.equal(getBalanceAdjustment(gcash, '', ledger), null)
assert.equal(getBalanceAdjustment(gcash, 'abc', ledger), null)
// Credit card balances can be negative
assert.equal(getBalanceAdjustment({ id: 'card', startingBalance: 0 }, -1500.5, {}).direction, 'out')
// Applying the adjustment lands exactly on the reported balance
const adjusted = {
  ...ledger,
  transfers: [{ transferKind: 'adjustment', toWalletId: 'gcash', amount: up.amount }]
}
assert.equal(computeWalletBalance(gcash, adjusted), 1250.55)
assert.equal(computeWalletBalance(gcash, { ...ledger, transfers: [{ transferKind: 'adjustment', fromWalletId: 'gcash', amount: down.amount }] }), 0)

// Savings: contributions leave wallets, withdrawals return to wallets. Deleting a goal deletes
// both kinds of linked transfer, so wallets get back contributions minus withdrawals.
const bank = { id: 'bank', startingBalance: 5000 }
const cash = { id: 'cash', startingBalance: 200 }
const savingsTransfers = [
  { id: 'c1', transferKind: 'walletToSavings', fromWalletId: 'bank', toSavingsId: 'goal', amount: 1000 },
  { id: 'c2', transferKind: 'walletToSavings', fromWalletId: 'bank', toSavingsId: 'goal', amount: 500 },
  { id: 'w1', transferKind: 'savingsWithdrawal', fromSavingsId: 'goal', toWalletId: 'cash', amount: 300 },
  { id: 'other', transferKind: 'walletToSavings', fromWalletId: 'bank', toSavingsId: 'trip', amount: 50 }
]
const withGoal = computeWalletBalances([bank, cash], { transfers: savingsTransfers })
assert.deepEqual(withGoal.map((entry) => entry.balance), [3450, 500])
const goalCurrentAmount = 1000 + 500 - 300
const linked = getSavingsLinkedTransfers(savingsTransfers, 'goal')
assert.deepEqual(linked.map((entry) => entry.id), ['c1', 'c2', 'w1'])
const afterDelete = computeWalletBalances([bank, cash], {
  transfers: savingsTransfers.filter((entry) => !linked.includes(entry))
})
assert.deepEqual(afterDelete.map((entry) => entry.balance), [4950, 200])
const walletTotal = (list) => list.reduce((sum, entry) => sum + entry.balance, 0)
assert.equal(walletTotal(afterDelete) - walletTotal(withGoal), goalCurrentAmount)

// Deleting a contribution larger than what the goal still holds would make it negative.
// (Contribute 1,000, withdraw 600 → goal 400; the 1,000 contribution cannot be deleted.)
assert.equal(goalCanCover(400, 1000), false)
assert.equal(goalCanCover(1000, 1000), true)
assert.equal(goalCanCover(0.3, 0.1 + 0.2), true)
assert.equal(goalCanCover(undefined, 0.01), false)

// Repeat budgets monthly.
const autoCopy = (overrides) => getBudgetAutoCopyAction({ repeatBudgets: true, isCurrentMonth: true, monthMarked: false, budgetCount: 0, ...overrides })
assert.equal(autoCopy({}), 'copy')
assert.equal(autoCopy({ repeatBudgets: false }), null)
assert.equal(autoCopy({ isCurrentMonth: false }), null)
assert.equal(autoCopy({ monthMarked: true }), null)
// An unmarked month that already has budgets (made by hand, restored, copied manually) gets
// marked; once marked, deleting every budget in it does not copy last month's back.
assert.equal(autoCopy({ budgetCount: 3 }), 'mark')
assert.equal(autoCopy({ budgetCount: 0, monthMarked: true }), null)

console.log('budgetMath checks passed')
