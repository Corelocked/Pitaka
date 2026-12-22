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

console.log('importBackup checks passed')
