import assert from 'node:assert/strict'
import { getBudgetSpending } from './budgetSpending.js'

const expenses = [
  { categoryId: 'food', amount: 500, currency: 'PHP' },
  { category: 'Food', amount: 10, currency: 'USD' },
  { categoryId: 'food', amount: 20, walletId: 'travel' },
  { categoryId: 'rent', amount: 900, currency: 'PHP' }
]
const category = { id: 'food', name: 'Food' }
const wallets = [{ id: 'travel', currency: 'USD' }]
assert.equal(getBudgetSpending(category, expenses, wallets), 500)
assert.equal(getBudgetSpending(category, expenses, wallets, 'USD'), 30)
assert.equal(getBudgetSpending(category, expenses, wallets, 'EUR'), 0)

// Sums are cent-accurate: 0.12 + 1.06 must not exceed a 1.18 budget
const centExpenses = [
  { categoryId: 'food', amount: 0.12 },
  { categoryId: 'food', amount: '1.06' }
]
assert.equal(getBudgetSpending(category, centExpenses, []), 1.18)
assert.equal(getBudgetSpending(category, [{ categoryId: 'food', amount: 0.1 }, { categoryId: 'food', amount: 0.2 }], []), 0.3)
console.log('budget currency isolation checks passed')
