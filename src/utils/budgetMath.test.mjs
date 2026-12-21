import assert from 'node:assert/strict'
import { computeWalletBalance, computeWalletBalances, isVisibleManagedExpense, moneyNumber } from './budgetMath.js'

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

console.log('budgetMath checks passed')
