import assert from 'node:assert/strict'
import { runCsvImport, runJsonRestore } from './importBackup.js'

// Test CSV import links walletName -> walletId and deduplicates within the same batch
{
  const created = { wallets: [], categories: [], incomes: [], expenses: [], transfers: [], investments: [] }
  let seq = 1
  const actions = {
    addWallet: async (w) => { const id = `w-${seq++}`; created.wallets.push({ id, ...w }); return id },
    addCategory: async (c) => { const id = `c-${seq++}`; created.categories.push({ id, ...c }); return id },
    addIncome: async (i) => { const id = `i-${seq++}`; created.incomes.push({ id, ...i }); return id },
    addExpense: async (e) => { const id = `e-${seq++}`; created.expenses.push({ id, ...e }); return id },
    addTransfer: async (t) => { const id = `t-${seq++}`; created.transfers.push({ id, ...t }); return id },
    addInvestment: async (v) => { const id = `v-${seq++}`; created.investments.push({ id, ...v }); return id }
  }

  const result = await runCsvImport({
    parsedData: {
      wallets: [
        { name: 'Cash', accountType: 'cash', startingBalance: 500 },
        { name: 'Bank', accountType: 'bank', startingBalance: 2000 }
      ],
      categories: [{ name: 'Food' }],
      incomes: [
        { date: '2026-03-01', source: 'Salary', amount: 10000, walletName: 'Bank', notes: '' },
        { date: '2026-03-01', source: 'Salary', amount: 10000, walletName: 'Bank', notes: '' } // in-file duplicate
      ],
      expenses: [
        { date: '2026-03-02', description: 'Lunch', amount: 250, category: 'Food', walletName: 'Cash', notes: '' }
      ],
      transfers: [
        { date: '2026-03-03', fromWalletName: 'Bank', toWalletName: 'Cash', amount: 1000, notes: '' }
      ],
      investments: []
    },
    existing: { wallets: [], categories: [], incomes: [], expenses: [], transfers: [], investments: [] },
    actions,
    isPro: true
  })

  assert.equal(result.duplicateCount, 1)
  assert.equal(created.incomes.length, 1)
  assert.equal(created.incomes[0].walletId, created.wallets[1].id)
  assert.equal(created.expenses[0].walletId, created.wallets[0].id)
  assert.equal(created.transfers[0].fromWalletId, created.wallets[1].id)
  assert.equal(created.transfers[0].toWalletId, created.wallets[0].id)
}

// Test JSON restore remaps old wallet/category/savings IDs to newly created IDs
{
  const created = { wallets: [], categories: [], savings: [], incomes: [], expenses: [], transfers: [] }
  let seq = 100
  const actions = {
    addWallet: async (w) => { const id = `new-w-${seq++}`; created.wallets.push({ id, ...w }); return id },
    addCategory: async (c) => { const id = `new-c-${seq++}`; created.categories.push({ id, ...c }); return id },
    addSavings: async (s) => { const id = `new-s-${seq++}`; created.savings.push({ id, ...s }); return id },
    addIncome: async (i) => { created.incomes.push(i); return 'inc-1' },
    addExpense: async (e) => { created.expenses.push(e); return 'exp-1' },
    addTransfer: async (t) => { created.transfers.push(t); return 'tr-1' },
    addRecurringIncome: async () => 'r-1',
    addSubscription: async () => 'sub-1',
    addInvestment: async () => 'inv-1'
  }

  const res = await runJsonRestore({
    backupData: {
      wallets: [{ id: 'old-w-1', name: 'Main', accountType: 'bank', startingBalance: 100 }],
      categories: [{ id: 'old-c-1', name: 'Groceries' }],
      savings: [{ id: 'old-s-1', goal: 'Emergency', targetAmount: 5000, currentAmount: 1000 }],
      incomes: [{ id: 'old-i-1', date: '2026-03-01', source: 'Pay', amount: 500, walletId: 'old-w-1' }],
      expenses: [{ id: 'old-e-1', date: '2026-03-02', description: 'Market', amount: 50, walletId: 'old-w-1', categoryId: 'old-c-1' }],
      transfers: [{ id: 'old-t-1', date: '2026-03-03', fromWalletId: 'old-w-1', toSavingsId: 'old-s-1', amount: 100 }]
    },
    existing: { wallets: [], categories: [], savings: [], incomes: [], expenses: [], transfers: [], recurringIncomes: [], subscriptions: [], investments: [] },
    actions
  })

  assert.equal(res.restored, 6)
  assert.equal(created.incomes[0].walletId, created.wallets[0].id)
  assert.equal(created.expenses[0].walletId, created.wallets[0].id)
  assert.equal(created.expenses[0].categoryId, created.categories[0].id)
  assert.equal(created.transfers[0].fromWalletId, created.wallets[0].id)
  assert.equal(created.transfers[0].toSavingsId, created.savings[0].id)
}

// JSON restore must distinguish same-name wallets and savings destinations.
// The simulated actions store only synthetic rows; no Firebase calls are made.
{
  const existing = {
    wallets: [{ id: 'php', name: 'Travel', accountType: 'bank', startingBalance: 100, description: '' }],
    expenses: [{ id: 'php-expense', date: '2026-12-01', description: 'Coffee', amount: 7.25, walletId: 'php' }],
    savings: [], transfers: [], incomes: []
  }
  const backupData = {
    wallets: [
      { id: 'old-php', name: 'Travel', accountType: 'bank', startingBalance: 100, description: '', currency: 'PHP' },
      { id: 'old-usd', name: 'Travel', accountType: 'bank', startingBalance: 100, description: '', currency: 'USD' }
    ],
    expenses: [
      { date: '2026-12-01', description: 'Coffee', amount: 7.25, walletId: 'old-usd' },
      { date: '2026-12-01', description: 'Coffee', amount: 7.25, walletId: 'old-php' }
    ],
    incomes: [
      { date: '2026-12-01', source: 'Pay', amount: 10, walletId: 'old-php' },
      { date: '2026-12-01', source: 'Pay', amount: 10, walletId: 'old-usd' }
    ],
    savings: [
      { id: 'old-s1', goal: 'Emergency', targetAmount: 1000, currentAmount: 0 },
      { id: 'old-s2', goal: 'Trip', targetAmount: 1000, currentAmount: 0 }
    ],
    transfers: [
      { date: '2026-12-02', amount: 100, fromWalletId: 'old-php', toSavingsId: 'old-s1', notes: '' },
      { date: '2026-12-02', amount: 100, fromWalletId: 'old-php', toSavingsId: 'old-s2', notes: '' }
    ]
  }
  let next = 0
  const add = (collection) => async (item) => {
    const id = `restored-${++next}`
    existing[collection].push({ ...item, id })
    return id
  }
  const actions = {
    addWallet: add('wallets'), addExpense: add('expenses'), addIncome: add('incomes'),
    addSavings: add('savings'), addTransfer: add('transfers')
  }
  const first = await runJsonRestore({ backupData, existing, actions })
  assert.deepEqual(first, { restored: 8, skipped: 2 })
  assert.equal(existing.wallets.length, 2, 'Legacy PHP wallet matches explicit PHP, not USD')
  const usd = existing.wallets.find((wallet) => wallet.currency === 'USD')
  assert.ok(usd, 'USD wallet should be created')
  assert.equal(existing.expenses.length, 2)
  assert.equal(existing.expenses[1].walletId, usd.id)
  assert.deepEqual(existing.incomes.map((income) => income.walletId), ['php', usd.id])
  assert.deepEqual(existing.transfers.map((transfer) => transfer.toSavingsId), existing.savings.map((goal) => goal.id))
  assert.ok(existing.transfers.every((transfer) => transfer.fromWalletId === 'php'))

  const second = await runJsonRestore({ backupData, existing, actions })
  assert.deepEqual(second, { restored: 0, skipped: 10 })
  assert.equal(existing.wallets.length, 2)
  assert.equal(existing.expenses.length, 2)
  assert.equal(existing.transfers.length, 2)
}

// Savings withdrawals and balance updates restore with remapped ids and no undefined fields
{
  const existing = { wallets: [], savings: [], transfers: [], incomes: [], expenses: [], categories: [] }
  let next = 0
  const add = (collection) => async (item) => {
    const id = `new-${++next}`
    existing[collection].push({ ...item, id })
    return id
  }
  const actions = { addWallet: add('wallets'), addSavings: add('savings'), addTransfer: add('transfers') }
  const backupData = {
    wallets: [{ id: 'old-gcash', name: 'GCash', accountType: 'ewallet', startingBalance: 0, currency: 'PHP', lastReconciledAt: '2026-12-01T10:00:00.000Z', lastReconciledBalance: 520 }],
    savings: [{ id: 'old-goal', goal: 'Emergency', targetAmount: 5000, currentAmount: 300, currency: 'PHP' }],
    transfers: [
      { id: 't1', date: '2026-12-01', amount: 500, fromWalletId: 'old-gcash', toSavingsId: 'old-goal', transferKind: 'walletToSavings', notes: '' },
      { id: 't2', date: '2026-12-01', amount: 200, fromSavingsId: 'old-goal', toWalletId: 'old-gcash', transferKind: 'savingsWithdrawal', notes: '' },
      { id: 't3', date: '2026-12-01', amount: 200, toWalletId: 'old-gcash', transferKind: 'adjustment', notes: '' },
      { id: 't4', date: '2026-12-01', amount: 200, fromWalletId: 'old-gcash', transferKind: 'adjustment', notes: '' }
    ]
  }
  const res = await runJsonRestore({ backupData, existing, actions })
  assert.deepEqual(res, { restored: 6, skipped: 0 }, 'A withdrawal and an adjustment with the same date/amount are distinct')
  const [gcash] = existing.wallets
  const [goal] = existing.savings
  assert.equal(gcash.lastReconciledBalance, 520)
  const [contribution, withdrawal, increase, decrease] = existing.transfers
  assert.equal(contribution.toSavingsId, goal.id)
  assert.equal(withdrawal.fromSavingsId, goal.id)
  assert.equal(withdrawal.toWalletId, gcash.id)
  assert.equal(withdrawal.transferKind, 'savingsWithdrawal')
  assert.equal(increase.toWalletId, gcash.id)
  assert.equal(decrease.fromWalletId, gcash.id)
  for (const transfer of existing.transfers) {
    assert.ok(Object.values(transfer).every((value) => value !== undefined), 'no undefined fields reach Firestore')
  }
  const again = await runJsonRestore({ backupData, existing, actions })
  assert.deepEqual(again, { restored: 0, skipped: 6 })
}

// Version-1 backups have no budgets: restore works without an upsertBudget action.
{
  const actions = {
    addCategory: async () => 'c-1',
    addExpense: async () => 'e-1'
  }
  const res = await runJsonRestore({
    backupData: { categories: [{ id: 'old-c', name: 'Food' }], expenses: [{ date: '2026-01-02', description: 'Rice', amount: 40, categoryId: 'old-c' }] },
    existing: { categories: [], expenses: [] },
    actions
  })
  assert.deepEqual(res, { restored: 2, skipped: 0 })
}

// Version-2 backups restore budgets after categories, remapping categoryId by name,
// skipping duplicates (monthKey + category name) and budgets whose category is unknown.
{
  const budgets = []
  let seq = 0
  const actions = {
    addCategory: async () => `new-c-${++seq}`,
    upsertBudget: async (budget) => { budgets.push(budget) }
  }
  const existing = {
    categories: [{ id: 'cur-food', name: 'Food' }],
    budgets: [{ id: 'b-existing', monthKey: '2026-11', categoryId: 'cur-food', categoryName: 'Old food name', amount: 3000 }]
  }
  const res = await runJsonRestore({
    backupData: {
      categories: [{ id: 'old-food', name: 'food' }, { id: 'old-transport', name: 'Transport' }],
      budgets: [
        { monthKey: '2026-11', categoryId: 'old-food', categoryName: 'Food', amount: 3000 }, // already exists
        { monthKey: '2026-12', categoryId: 'old-food', categoryName: 'Food', amount: 3500, carryover: 200, currency: 'PHP' },
        { monthKey: '2026-12', categoryId: 'old-transport', categoryName: 'Transport', amount: 1500 },
        { monthKey: '2026-12', categoryId: 'old-transport', categoryName: 'transport ', amount: 1500 }, // duplicate in file
        { monthKey: '2026-12', categoryId: 'old-gone', categoryName: 'Gone', amount: 900 }, // unknown category
        { monthKey: 'bad', categoryId: 'old-food', categoryName: 'Food', amount: 100 } // invalid month
      ]
    },
    existing,
    actions
  })
  // food category matched existing (skipped), Transport created, 2 budgets restored, 4 budgets skipped
  assert.deepEqual(res, { restored: 3, skipped: 5 })
  assert.deepEqual(budgets, [
    { monthKey: '2026-12', categoryId: 'cur-food', categoryName: 'Food', amount: 3500, carryover: 200, currency: 'PHP' },
    { monthKey: '2026-12', categoryId: 'new-c-1', categoryName: 'Transport', amount: 1500, carryover: 0 }
  ])
}

console.log('importBackup checks passed')
