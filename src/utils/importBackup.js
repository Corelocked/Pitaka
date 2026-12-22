import { suggestCategory } from './categoryRules.js'

const norm = (value) => String(value ?? '').trim().toLowerCase()
const normAmount = (value) => Number(parseFloat(value || 0).toFixed(2))

function cleanBackupItem(item) {
  const payload = { ...(item || {}) }
  delete payload.id
  delete payload.userId
  delete payload.createdAt
  delete payload.updatedAt
  return payload
}

// Firestore rejects undefined field values; remapping an absent id must not add one.
function dropUndefined(payload) {
  Object.keys(payload).forEach((key) => {
    if (payload[key] === undefined) delete payload[key]
  })
  return payload
}

function walletKey(w) {
  return [
    norm(w.name),
    norm(w.accountType || 'cash'),
    normAmount(w.startingBalance ?? w.balance ?? 0),
    norm(w.description)
  ].join('|')
}

function categoryKey(c) {
  return norm(c.name)
}

function incomeKey(inc, getWalletName) {
  return [
    norm(inc.date),
    norm(inc.source),
    normAmount(inc.amount),
    norm(inc.walletName || getWalletName(inc.walletId)),
    norm(inc.notes)
  ].join('|')
}

function expenseKey(exp, getWalletName) {
  return [
    norm(exp.date),
    norm(exp.description),
    normAmount(exp.amount),
    norm(exp.category),
    norm(exp.walletName || getWalletName(exp.walletId)),
    norm(exp.notes)
  ].join('|')
}

function transferKey(tr, getWalletName) {
  return [
    norm(tr.date),
    normAmount(tr.amount),
    norm(tr.fromWalletName || getWalletName(tr.fromWalletId)),
    norm(tr.toWalletName || getWalletName(tr.toWalletId)),
    norm(tr.notes)
  ].join('|')
}

function investmentKey(inv) {
  return [
    norm(inv.name),
    norm(inv.investmentType),
    norm(inv.ticker),
    normAmount(inv.quantity),
    normAmount(inv.purchasePrice),
    norm(inv.purchaseDate)
  ].join('|')
}

function savingsKey(goal) {
  return [
    norm(goal.goal),
    normAmount(goal.targetAmount),
    normAmount(goal.currentAmount),
    norm(goal.targetDate)
  ].join('|')
}

function recurringIncomeKey(inc) {
  return [norm(inc.source), normAmount(inc.amount), norm(inc.startDate)].join('|')
}

function subscriptionKey(sub) {
  return [norm(sub.name), normAmount(sub.amount), norm(sub.startDate)].join('|')
}

/**
 * Runs a CSV import with walletName -> walletId resolution and in-file deduplication.
 */
export async function runCsvImport({ parsedData, existing, actions, isPro = false, onError }) {
  const walletNameById = new Map((existing.wallets || []).map((w) => [w.id, w.name || '']))
  const walletIdByName = new Map((existing.wallets || []).map((w) => [norm(w.name), w.id]))
  const getWalletName = (id) => walletNameById.get(id) || ''

  const seenWallets = new Set((existing.wallets || []).map(walletKey))
  const seenCategories = new Set((existing.categories || []).map(categoryKey))
  const seenIncomes = new Set((existing.incomes || []).map((i) => incomeKey(i, getWalletName)))
  const seenExpenses = new Set((existing.expenses || []).map((e) => expenseKey(e, getWalletName)))
  const seenTransfers = new Set((existing.transfers || []).map((t) => transferKey(t, getWalletName)))
  const seenInvestments = new Set((existing.investments || []).map(investmentKey))

  const knownCategories = [...(existing.categories || [])]

  let importedCount = 0
  let duplicateCount = 0
  const createdRows = []
  const errors = []

  // 1. Wallets first so transactions can link walletId by name
  for (const wallet of parsedData.wallets || []) {
    try {
      const key = walletKey(wallet)
      if (seenWallets.has(key)) {
        duplicateCount++
        continue
      }
      const id = await actions.addWallet(wallet)
      seenWallets.add(key)
      if (id) {
        createdRows.push({ type: 'wallets', id })
        walletNameById.set(id, wallet.name || '')
        walletIdByName.set(norm(wallet.name), id)
      }
      importedCount++
    } catch (err) {
      onError?.('import.wallet', err, { name: wallet.name })
      errors.push(`Account "${wallet.name}": ${err.message}`)
    }
  }

  // 2. Categories
  for (const category of parsedData.categories || []) {
    try {
      const key = categoryKey(category)
      if (seenCategories.has(key)) {
        duplicateCount++
        continue
      }
      const id = await actions.addCategory(category)
      seenCategories.add(key)
      if (id) {
        createdRows.push({ type: 'categories', id })
        knownCategories.push({ id, ...category })
      }
      importedCount++
    } catch (err) {
      onError?.('import.category', err, { name: category.name })
      errors.push(`Category "${category.name}": ${err.message}`)
    }
  }

  // 3. Incomes (resolve walletName -> walletId)
  for (const income of parsedData.incomes || []) {
    try {
      const key = incomeKey(income, getWalletName)
      if (seenIncomes.has(key)) {
        duplicateCount++
        continue
      }
      const resolvedWalletId = income.walletId || (income.walletName ? walletIdByName.get(norm(income.walletName)) || null : null)
      const { walletName: _wn, ...cleanIncome } = income
      const id = await actions.addIncome({
        ...cleanIncome,
        walletId: resolvedWalletId
      })
      seenIncomes.add(key)
      if (id) createdRows.push({ type: 'incomes', id })
      importedCount++
    } catch (err) {
      onError?.('import.income', err, { source: income.source })
      errors.push(`Income "${income.source}": ${err.message}`)
    }
  }

  // 4. Expenses (resolve walletName -> walletId and suggest category if blank)
  for (const expense of parsedData.expenses || []) {
    try {
      const normalizedExpense = {
        ...expense,
        category: expense.category || suggestCategory(expense.description, knownCategories, existing.expenses || [])
      }
      const key = expenseKey(normalizedExpense, getWalletName)
      if (seenExpenses.has(key)) {
        duplicateCount++
        continue
      }
      const resolvedWalletId = normalizedExpense.walletId || (normalizedExpense.walletName ? walletIdByName.get(norm(normalizedExpense.walletName)) || null : null)
      const { walletName: _wn, ...cleanExpense } = normalizedExpense
      const id = await actions.addExpense({
        ...cleanExpense,
        walletId: resolvedWalletId
      })
      seenExpenses.add(key)
      if (id) createdRows.push({ type: 'expenses', id })
      importedCount++
    } catch (err) {
      onError?.('import.expense', err, { description: expense.description })
      errors.push(`Expense "${expense.description}": ${err.message}`)
    }
  }

  // 5. Transfers (resolve fromWalletName/toWalletName -> fromWalletId/toWalletId)
  for (const transfer of parsedData.transfers || []) {
    try {
      const key = transferKey(transfer, getWalletName)
      if (seenTransfers.has(key)) {
        duplicateCount++
        continue
      }
      const fromWalletId = transfer.fromWalletId || (transfer.fromWalletName ? walletIdByName.get(norm(transfer.fromWalletName)) || null : null)
      const toWalletId = transfer.toWalletId || (transfer.toWalletName ? walletIdByName.get(norm(transfer.toWalletName)) || null : null)
      const { fromWalletName: _fn, toWalletName: _tn, ...cleanTransfer } = transfer
      const id = await actions.addTransfer({
        ...cleanTransfer,
        fromWalletId,
        toWalletId
      })
      seenTransfers.add(key)
      if (id) createdRows.push({ type: 'transfers', id })
      importedCount++
    } catch (err) {
      onError?.('import.transfer', err)
      errors.push(`Transfer: ${err.message}`)
    }
  }

  // 6. Investments (Pro)
  if (isPro) {
    for (const investment of parsedData.investments || []) {
      try {
        const key = investmentKey(investment)
        if (seenInvestments.has(key)) {
          duplicateCount++
          continue
        }
        const id = await actions.addInvestment(investment)
        seenInvestments.add(key)
        if (id) createdRows.push({ type: 'investments', id })
        importedCount++
      } catch (err) {
        onError?.('import.investment', err, { name: investment.name })
        errors.push(`Investment "${investment.name}": ${err.message}`)
      }
    }
  }

  return { importedCount, duplicateCount, createdRows, errors }
}

// CSV imports resolve accounts by name. JSON backups have IDs that have
// already been remapped, so prefer those to avoid conflating distinct accounts.
function jsonWalletKey(wallet) {
  return JSON.stringify([walletKey(wallet), norm(wallet.currency) || 'php'])
}

function jsonWalletRef(id, name) {
  return id ? ['id', String(id)] : ['name', norm(name)]
}

function jsonIncomeKey(inc) {
  return JSON.stringify([
    norm(inc.date), norm(inc.source), normAmount(inc.amount),
    jsonWalletRef(inc.walletId, inc.walletName), norm(inc.notes)
  ])
}

function jsonExpenseKey(exp) {
  return JSON.stringify([
    norm(exp.date), norm(exp.description), normAmount(exp.amount), norm(exp.category),
    jsonWalletRef(exp.walletId, exp.walletName), norm(exp.notes)
  ])
}

// Kinds that change how a transfer moves money (contributions keep '' for older backups).
const KEYED_TRANSFER_KINDS = new Set(['adjustment', 'savingsWithdrawal'])

function jsonTransferKey(tr) {
  const key = [
    norm(tr.date), normAmount(tr.amount),
    jsonWalletRef(tr.fromWalletId, tr.fromWalletName),
    jsonWalletRef(tr.toWalletId, tr.toWalletName),
    tr.toSavingsId ? String(tr.toSavingsId) : '',
    norm(tr.notes)
  ]
  // Only extended for withdrawals/adjustments so keys of existing records stay unchanged.
  if (tr.fromSavingsId || KEYED_TRANSFER_KINDS.has(tr.transferKind)) {
    key.push(tr.fromSavingsId ? String(tr.fromSavingsId) : '', KEYED_TRANSFER_KINDS.has(tr.transferKind) ? tr.transferKind : '')
  }
  return JSON.stringify(key)
}

function budgetKey(monthKey, categoryName) {
  return `${norm(monthKey)}:${norm(categoryName)}`
}

const MONTH_KEY_PATTERN = /^\d{4}-(0[1-9]|1[0-2])$/

/**
 * Restores a JSON backup while remapping old wallet/category/savings IDs to their newly created IDs.
 */
export async function runJsonRestore({ backupData, existing, actions }) {
  const walletIdMap = new Map()
  const categoryIdMap = new Map()
  const savingsIdMap = new Map()

  const existingWalletByKey = new Map((existing.wallets || []).map((w) => [jsonWalletKey(w), w.id]))
  const existingCategoryByKey = new Map((existing.categories || []).map((c) => [categoryKey(c), c.id]))
  const existingSavingsByKey = new Map((existing.savings || []).map((s) => [savingsKey(s), s.id]))

  const seenIncomes = new Set((existing.incomes || []).map((i) => jsonIncomeKey(i)))
  const seenExpenses = new Set((existing.expenses || []).map((e) => jsonExpenseKey(e)))
  const seenTransfers = new Set((existing.transfers || []).map((t) => jsonTransferKey(t)))
  const seenRecurring = new Set((existing.recurringIncomes || []).map(recurringIncomeKey))
  const seenSubscriptions = new Set((existing.subscriptions || []).map(subscriptionKey))
  const seenInvestments = new Set((existing.investments || []).map(investmentKey))
  const existingCategoryNameById = new Map((existing.categories || []).map((c) => [c.id, c.name]))
  const seenBudgets = new Set((existing.budgets || []).map((b) => (
    budgetKey(b.monthKey, existingCategoryNameById.get(b.categoryId) || b.categoryName)
  )))

  let restored = 0
  let skipped = 0

  for (const item of backupData.wallets || []) {
    const payload = cleanBackupItem(item)
    const key = jsonWalletKey(payload)
    if (existingWalletByKey.has(key)) {
      if (item.id) walletIdMap.set(item.id, existingWalletByKey.get(key))
      skipped++
      continue
    }
    const newId = await actions.addWallet(payload)
    if (newId) {
      existingWalletByKey.set(key, newId)
      if (item.id) walletIdMap.set(item.id, newId)
    }
    restored++
  }

  for (const item of backupData.categories || []) {
    const payload = cleanBackupItem(item)
    const key = categoryKey(payload)
    if (existingCategoryByKey.has(key)) {
      if (item.id) categoryIdMap.set(item.id, existingCategoryByKey.get(key))
      skipped++
      continue
    }
    const newId = await actions.addCategory(payload)
    if (newId) {
      existingCategoryByKey.set(key, newId)
      if (item.id) categoryIdMap.set(item.id, newId)
    }
    restored++
  }

  // Budgets (version 2+) follow categories: categoryId is resolved by name, falling back to the
  // remapped id. Budgets whose category cannot be resolved are skipped.
  const backupCategoryNameById = new Map((backupData.categories || []).map((c) => [c.id, c.name]))
  for (const item of backupData.budgets || []) {
    const categoryName = item?.categoryName || backupCategoryNameById.get(item?.categoryId) || ''
    const categoryId = existingCategoryByKey.get(norm(categoryName)) || categoryIdMap.get(item?.categoryId) || null
    const amount = Number(item?.amount)
    if (!categoryId || !MONTH_KEY_PATTERN.test(String(item?.monthKey || '')) || !Number.isFinite(amount) || amount < 0) {
      skipped++
      continue
    }
    const resolvedName = categoryName || existingCategoryNameById.get(categoryId) || ''
    const key = budgetKey(item.monthKey, resolvedName)
    if (seenBudgets.has(key)) { skipped++; continue }
    const carryover = Number(item.carryover)
    await actions.upsertBudget({
      monthKey: item.monthKey,
      categoryId,
      categoryName: resolvedName,
      amount,
      carryover: Number.isFinite(carryover) && carryover > 0 ? carryover : 0,
      ...(item.currency ? { currency: item.currency } : {})
    })
    seenBudgets.add(key)
    restored++
  }

  for (const item of backupData.savings || []) {
    const payload = cleanBackupItem(item)
    const key = savingsKey(payload)
    if (existingSavingsByKey.has(key)) {
      if (item.id) savingsIdMap.set(item.id, existingSavingsByKey.get(key))
      skipped++
      continue
    }
    const newId = await actions.addSavings(payload)
    if (newId) {
      existingSavingsByKey.set(key, newId)
      if (item.id) savingsIdMap.set(item.id, newId)
    }
    restored++
  }

  const remapWallet = (id) => (id ? (walletIdMap.get(id) ?? id) : id)
  const remapCategory = (id) => (id ? (categoryIdMap.get(id) ?? id) : id)
  const remapSavings = (id) => (id ? (savingsIdMap.get(id) ?? id) : id)

  for (const item of backupData.incomes || []) {
    const payload = cleanBackupItem(item)
    payload.walletId = remapWallet(payload.walletId)
    dropUndefined(payload)
    const key = jsonIncomeKey(payload)
    if (seenIncomes.has(key)) { skipped++; continue }
    await actions.addIncome(payload)
    seenIncomes.add(key)
    restored++
  }

  for (const item of backupData.expenses || []) {
    const payload = cleanBackupItem(item)
    payload.walletId = remapWallet(payload.walletId)
    payload.categoryId = remapCategory(payload.categoryId)
    dropUndefined(payload)
    const key = jsonExpenseKey(payload)
    if (seenExpenses.has(key)) { skipped++; continue }
    await actions.addExpense(payload)
    seenExpenses.add(key)
    restored++
  }

  for (const item of backupData.transfers || []) {
    const payload = cleanBackupItem(item)
    payload.fromWalletId = remapWallet(payload.fromWalletId)
    payload.toWalletId = remapWallet(payload.toWalletId)
    payload.toSavingsId = remapSavings(payload.toSavingsId)
    payload.fromSavingsId = remapSavings(payload.fromSavingsId)
    dropUndefined(payload)
    const key = jsonTransferKey(payload)
    if (seenTransfers.has(key)) { skipped++; continue }
    await actions.addTransfer(payload)
    seenTransfers.add(key)
    restored++
  }

  for (const item of backupData.recurringIncomes || []) {
    const payload = cleanBackupItem(item)
    payload.walletId = remapWallet(payload.walletId)
    dropUndefined(payload)
    const key = recurringIncomeKey(payload)
    if (seenRecurring.has(key)) { skipped++; continue }
    await actions.addRecurringIncome(payload)
    seenRecurring.add(key)
    restored++
  }

  for (const item of backupData.subscriptions || []) {
    const payload = cleanBackupItem(item)
    payload.walletId = remapWallet(payload.walletId)
    dropUndefined(payload)
    const key = subscriptionKey(payload)
    if (seenSubscriptions.has(key)) { skipped++; continue }
    await actions.addSubscription(payload)
    seenSubscriptions.add(key)
    restored++
  }

  for (const item of backupData.investments || []) {
    const payload = cleanBackupItem(item)
    const key = investmentKey(payload)
    if (seenInvestments.has(key)) { skipped++; continue }
    await actions.addInvestment(payload)
    seenInvestments.add(key)
    restored++
  }

  return { restored, skipped }
}
