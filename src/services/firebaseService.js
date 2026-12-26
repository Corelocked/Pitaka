import {
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  query,
  where,
  orderBy,
  onSnapshot,
  getDoc,
  getDocs,
  getDocsFromServer,
  documentId,
  increment,
  setDoc,
  writeBatch
} from 'firebase/firestore'
import { db } from '../firestore'

const BATCH_LIMIT = 450

async function commitChunkedOperations(operations) {
  for (let i = 0; i < operations.length; i += BATCH_LIMIT) {
    const batch = writeBatch(db)
    const slice = operations.slice(i, i + BATCH_LIMIT)
    slice.forEach((op) => op(batch))
    await batch.commit()
  }
}

function getManagedDocId(prefix, userId, parentId, date) {
  return `${prefix}_${userId}_${parentId}_${String(date).replace(/[^a-zA-Z0-9_-]/g, '_')}`
}

// Ids (from the given list) that already exist on the server for this user.
// Rules deny get() on missing docs, so existence is checked with an owner-scoped query.
async function getExistingDocIds(collectionName, userId, docIds) {
  const existing = new Set()
  for (let i = 0; i < docIds.length; i += 10) {
    const snapshot = await getDocsFromServer(query(
      collection(db, collectionName),
      where('userId', '==', userId),
      where(documentId(), 'in', docIds.slice(i, i + 10))
    ))
    snapshot.docs.forEach((snapshotDoc) => existing.add(snapshotDoc.id))
  }
  return existing
}

// Creates each record only if its deterministic doc does not exist yet (never overwrites
// a posted record edited elsewhere) and advances the schedule in the same batch.
async function createManagedRecordsIfAbsent({ collectionName, records, scheduleCollectionName, scheduleId, scheduleUpdates }, userId) {
  if (records.length >= BATCH_LIMIT) throw new Error('Too many records to post at once')

  const existing = records.length
    ? await getExistingDocIds(collectionName, userId, records.map((record) => record.id))
    : new Set()
  const now = new Date()
  const batch = writeBatch(db)
  let created = 0

  records.forEach(({ id, data }) => {
    if (existing.has(id)) return
    batch.set(doc(db, collectionName, id), {
      ...data,
      userId,
      createdAt: now
    })
    created++
  })

  if (scheduleId && scheduleUpdates) {
    batch.update(doc(db, scheduleCollectionName, scheduleId), {
      ...scheduleUpdates,
      updatedAt: now
    })
  }

  await batch.commit()
  return { created, skipped: records.length - created }
}

const COLLECTION_NAMES = {
  INCOMES: 'incomes',
  RECURRING_INCOMES: 'recurringIncomes',
  EXPENSES: 'expenses',
  SAVINGS: 'savings',
  CATEGORIES: 'categories',
  BUDGETS: 'budgets',
  WALLETS: 'wallets',
  TRANSFERS: 'transfers',
  INVESTMENTS: 'investments',
  SUBSCRIPTIONS: 'subscriptions',
  NET_WORTH_SNAPSHOTS: 'netWorthSnapshots',
  USER_SETTINGS: 'userSettings',
  USERS: 'users'
}

// Synced per-user settings live in userSettings/{uid} (the users/{uid} profile only accepts
// email/displayName from clients).
function userSettingsRef(userId) {
  return doc(db, COLLECTION_NAMES.USER_SETTINGS, userId)
}

function getBudgetDocId(userId, monthKey, categoryId) {
  const safeMonthKey = String(monthKey || '').replace(/[^a-zA-Z0-9_-]/g, '_')
  const safeCategoryId = String(categoryId || '').replace(/[^a-zA-Z0-9_-]/g, '_')
  return `budget_${userId}_${safeMonthKey}_${safeCategoryId}`
}

// currentAmount change for a savings goal. A change that empties the goal writes an exact 0
// (floating-point increments could leave -0.0000001, which the rules reject).
function savingsAmountChange(delta, currentAmount) {
  if (Number.isFinite(Number(currentAmount))) {
    const nextCents = Math.round(Number(currentAmount) * 100) + Math.round(delta * 100)
    if (nextCents === 0) return 0
  }
  return increment(delta)
}

// Re-creates a deleted record under its original id (undo delete). Keeps every
// stored field, including createdAt and recurring/subscription markers.
async function restoreRecord(collectionName, record) {
  if (!record?.id) throw new Error('Nothing to restore')
  const { id, ...rest } = record
  await setDoc(doc(db, collectionName, id), rest)
  return id
}

// Metadata-only re-emits (pending write acknowledged, cache -> server) carry no
// document changes, so only the sync metadata is forwarded for them.
function subscribeWithMetadata(q, callback, metadataCallback, errorCallback) {
  let first = true
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (querySnapshot) => {
      if (first || querySnapshot.docChanges().length > 0) {
        first = false
        callback(querySnapshot.docs.map((snapshotDoc) => ({
          id: snapshotDoc.id,
          ...snapshotDoc.data()
        })))
      }
      metadataCallback?.({
        hasPendingWrites: querySnapshot.metadata.hasPendingWrites,
        fromCache: querySnapshot.metadata.fromCache
      })
    },
    (error) => {
      errorCallback?.(error)
      metadataCallback?.({ error: error.message || 'Could not load your records.' })
    }
  )
}

// Income operations
export const incomeService = {
  // Get all incomes for a user
  subscribeToIncomes: (userId, callback, metadataCallback) => {
    const q = query(
      collection(db, COLLECTION_NAMES.INCOMES),
      where('userId', '==', userId),
      orderBy('date', 'desc')
    )

    return subscribeWithMetadata(q, callback, metadataCallback)
  },

  // Add new income
  addIncome: async (income, userId) => {
    const isManagedRecurringIncome = (
      !!income?.recurringIncomeId &&
      (
        income?.postingSource === 'manual-post-schedule' ||
        income?.postingSource === 'auto-next-due'
      )
    )

    if (
      income?.recurringIncomeId &&
      income?.postingSource &&
      !isManagedRecurringIncome
    ) {
      throw new Error('Automatic recurring income creation is disabled')
    }

    if (isManagedRecurringIncome && income?.date) {
      const docId = getManagedDocId('recurring_income', userId, income.recurringIncomeId, income.date)
      const docRef = doc(db, COLLECTION_NAMES.INCOMES, docId)
      await setDoc(docRef, {
        ...income,
        userId,
        createdAt: new Date()
      })
      return docRef.id
    }

    const docRef = await addDoc(collection(db, COLLECTION_NAMES.INCOMES), {
      ...income,
      userId,
      createdAt: new Date()
    })
    return docRef.id
  },

  // Auto-post recurring income occurrences without overwriting existing ones
  autoPostRecurringIncomes: async ({ recurringIncomeId, incomes, scheduleUpdates }, userId) => (
    createManagedRecordsIfAbsent({
      collectionName: COLLECTION_NAMES.INCOMES,
      records: incomes.map((income) => ({
        id: getManagedDocId('recurring_income', userId, recurringIncomeId, income.date),
        data: { ...income, recurringIncomeId, postingSource: 'auto-next-due' }
      })),
      scheduleCollectionName: COLLECTION_NAMES.RECURRING_INCOMES,
      scheduleId: recurringIncomeId,
      scheduleUpdates
    }, userId)
  ),

  // Update income
  updateIncome: async (incomeId, updates) => {
    const docRef = doc(db, COLLECTION_NAMES.INCOMES, incomeId)
    await updateDoc(docRef, {
      ...updates,
      updatedAt: new Date()
    })
  },

  // Delete income
  deleteIncome: async (incomeId) => {
    await deleteDoc(doc(db, COLLECTION_NAMES.INCOMES, incomeId))
  },

  // Undo delete
  restoreIncome: (record) => restoreRecord(COLLECTION_NAMES.INCOMES, record)
}

export const recurringIncomeService = {
  subscribeToRecurringIncomes: (userId, callback, metadataCallback) => {
    const q = query(
      collection(db, COLLECTION_NAMES.RECURRING_INCOMES),
      where('userId', '==', userId)
    )

    return subscribeWithMetadata(q, callback, metadataCallback, (err) => {
      console.error('Recurring incomes snapshot error:', err)
      try { callback([]) } catch { /* swallow */ }
    })
  },

  addRecurringIncome: async (recurringIncome, userId) => {
    const docRef = await addDoc(collection(db, COLLECTION_NAMES.RECURRING_INCOMES), {
      ...recurringIncome,
      userId,
      createdAt: new Date()
    })
    return docRef.id
  },

  updateRecurringIncome: async (recurringIncomeId, updates) => {
    const docRef = doc(db, COLLECTION_NAMES.RECURRING_INCOMES, recurringIncomeId)
    await updateDoc(docRef, {
      ...updates,
      updatedAt: new Date()
    })
  },

  deleteRecurringIncome: async (recurringIncomeId) => {
    await deleteDoc(doc(db, COLLECTION_NAMES.RECURRING_INCOMES, recurringIncomeId))
  }
}

// Expense operations
export const expenseService = {
  addExpenses: async (expenses, userId) => {
    const now = new Date()
    await commitChunkedOperations(
      expenses.map((expense) => (batch) => {
        const ref = doc(collection(db, COLLECTION_NAMES.EXPENSES))
        batch.set(ref, { ...expense, userId, createdAt: now, updatedAt: now })
      })
    )
  },
  updateExpensesBatch: async (updatesList) => {
    const now = new Date()
    await commitChunkedOperations(
      updatesList.map(({ id, updates }) => (batch) => {
        const ref = doc(db, COLLECTION_NAMES.EXPENSES, id)
        batch.update(ref, { ...updates, updatedAt: now })
      })
    )
  },
  // Get all expenses for a user
  subscribeToExpenses: (userId, callback, metadataCallback) => {
    const q = query(
      collection(db, COLLECTION_NAMES.EXPENSES),
      where('userId', '==', userId),
      orderBy('date', 'desc')
    )

    return subscribeWithMetadata(q, callback, metadataCallback)
  },

  // Add new expense
  addExpense: async (expense, userId) => {
    const isSubscriptionExpense = !!expense?.subscriptionId
    const isManagedSubscriptionExpense = (
      isSubscriptionExpense &&
      (
        expense?.postingSource === 'manual-post-bill' ||
        expense?.postingSource === 'auto-next-due'
      )
    )

    if (
      isSubscriptionExpense &&
      expense?.postingSource &&
      !isManagedSubscriptionExpense
    ) {
      throw new Error('Automatic subscription expense creation is disabled')
    }

    if (isManagedSubscriptionExpense && expense?.date) {
      const docId = getManagedDocId('subscription', userId, expense.subscriptionId, expense.date)
      const docRef = doc(db, COLLECTION_NAMES.EXPENSES, docId)
      await setDoc(docRef, {
        ...expense,
        userId,
        createdAt: new Date()
      })
      return docRef.id
    }

    const docRef = await addDoc(collection(db, COLLECTION_NAMES.EXPENSES), {
      ...expense,
      userId,
      createdAt: new Date()
    })
    return docRef.id
  },

  // Auto-post subscription bills without overwriting existing ones
  autoPostSubscriptionBills: async ({ subscriptionId, expenses, scheduleUpdates }, userId) => (
    createManagedRecordsIfAbsent({
      collectionName: COLLECTION_NAMES.EXPENSES,
      records: expenses.map((expense) => ({
        id: getManagedDocId('subscription', userId, subscriptionId, expense.date),
        data: { ...expense, subscriptionId, postingSource: 'auto-next-due' }
      })),
      scheduleCollectionName: COLLECTION_NAMES.SUBSCRIPTIONS,
      scheduleId: subscriptionId,
      scheduleUpdates
    }, userId)
  ),

  // Update expense
  updateExpense: async (expenseId, updates) => {
    const docRef = doc(db, COLLECTION_NAMES.EXPENSES, expenseId)
    await updateDoc(docRef, {
      ...updates,
      updatedAt: new Date()
    })
  },

  // Delete expense
  deleteExpense: async (expenseId) => {
    await deleteDoc(doc(db, COLLECTION_NAMES.EXPENSES, expenseId))
  },

  // Undo delete
  restoreExpense: (record) => restoreRecord(COLLECTION_NAMES.EXPENSES, record)
}

// Savings operations
export const savingsService = {
  // Get all savings for a user
  subscribeToSavings: (userId, callback, metadataCallback) => {
    const q = query(
      collection(db, COLLECTION_NAMES.SAVINGS),
      where('userId', '==', userId),
      orderBy('createdAt', 'desc')
    )

    return subscribeWithMetadata(q, callback, metadataCallback)
  },

  // Add new savings goal
  addSavings: async (savings, userId) => {
    const docRef = await addDoc(collection(db, COLLECTION_NAMES.SAVINGS), {
      ...savings,
      userId,
      createdAt: new Date()
    })
    return docRef.id
  },

  // Update savings goal
  updateSavings: async (savingsId, updates) => {
    const docRef = doc(db, COLLECTION_NAMES.SAVINGS, savingsId)
    await updateDoc(docRef, {
      ...updates,
      updatedAt: new Date()
    })
  },

  incrementSavings: async (savingsId, amount) => {
    const docRef = doc(db, COLLECTION_NAMES.SAVINGS, savingsId)
    await updateDoc(docRef, {
      currentAmount: increment(amount),
      updatedAt: new Date()
    })
  },

  // Delete savings goal together with its linked wallet transfers (contributions and
  // withdrawals), so the net contributions return to their source accounts
  deleteSavings: async (savingsId, userId) => {
    if (!userId) {
      await deleteDoc(doc(db, COLLECTION_NAMES.SAVINGS, savingsId))
      return
    }

    // Contributions (toSavingsId) and withdrawals (fromSavingsId) are both removed, so the
    // accounts get back what was contributed minus what was already withdrawn.
    const [contributions, withdrawals] = await Promise.all(['toSavingsId', 'fromSavingsId'].map((field) => getDocs(query(
      collection(db, COLLECTION_NAMES.TRANSFERS),
      where('userId', '==', userId),
      where(field, '==', savingsId)
    ))))
    const linkedDocs = [...contributions.docs, ...withdrawals.docs]
    if (linkedDocs.length >= BATCH_LIMIT) {
      throw new Error('This goal has too many contributions to delete at once')
    }

    const batch = writeBatch(db)
    linkedDocs.forEach((transferDoc) => batch.delete(transferDoc.ref))
    batch.delete(doc(db, COLLECTION_NAMES.SAVINGS, savingsId))
    await batch.commit()
  },

  fundSavingsFromWallet: async ({ savingsId, transfer, amount }, userId) => {
    const batch = writeBatch(db)
    const transferRef = doc(collection(db, COLLECTION_NAMES.TRANSFERS))
    const savingsRef = doc(db, COLLECTION_NAMES.SAVINGS, savingsId)

    batch.set(transferRef, {
      ...transfer,
      userId,
      createdAt: new Date()
    })
    batch.update(savingsRef, {
      currentAmount: increment(amount),
      updatedAt: new Date()
    })

    await batch.commit()
    return transferRef.id
  },

  // Savings goal -> account withdrawal: the transfer and the goal decrement commit together.
  // currentAmount is the goal's amount the caller validated against (used to write an exact 0).
  withdrawToWallet: async ({ savingsId, transfer, amount, currentAmount }, userId) => {
    const batch = writeBatch(db)
    const transferRef = doc(collection(db, COLLECTION_NAMES.TRANSFERS))
    const now = new Date()

    batch.set(transferRef, {
      ...transfer,
      fromSavingsId: savingsId,
      userId,
      createdAt: now
    })
    batch.update(doc(db, COLLECTION_NAMES.SAVINGS, savingsId), {
      currentAmount: savingsAmountChange(-amount, currentAmount),
      updatedAt: now
    })

    await batch.commit()
    return transferRef.id
  }
}

// Category operations
export const categoryService = {
  // Get all categories for a user
  subscribeToCategories: (userId, callback, metadataCallback) => {
    const q = query(
      collection(db, COLLECTION_NAMES.CATEGORIES),
      where('userId', '==', userId),
      orderBy('name', 'asc')
    )

    return subscribeWithMetadata(q, callback, metadataCallback)
  },

  // Add new category
  addCategory: async (category, userId) => {
    const docRef = await addDoc(collection(db, COLLECTION_NAMES.CATEGORIES), {
      ...category,
      userId,
      createdAt: new Date()
    })
    return docRef.id
  },

  // Update category
  updateCategory: async (categoryId, updates) => {
    const docRef = doc(db, COLLECTION_NAMES.CATEGORIES, categoryId)
    await updateDoc(docRef, {
      ...updates,
      updatedAt: new Date()
    })
  },

  // Delete category
  deleteCategory: async (categoryId) => {
    await deleteDoc(doc(db, COLLECTION_NAMES.CATEGORIES, categoryId))
  },

  // One-time starter set for a new user. Deterministic ids make a second device's attempt a
  // no-op; categories that already exist on the server are never overwritten. The seeded
  // marker is written in the same batch so deleting categories later never re-seeds.
  seedStarterCategories: async (categories, userId) => {
    const records = categories.map((category) => ({
      id: `starter_${userId}_${String(category.key || category.name).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      data: { name: category.name, description: category.description || '' }
    }))
    const existing = await getExistingDocIds(COLLECTION_NAMES.CATEGORIES, userId, records.map((record) => record.id))
    const now = new Date()
    const batch = writeBatch(db)
    let created = 0
    records.forEach(({ id, data }) => {
      if (existing.has(id)) return
      batch.set(doc(db, COLLECTION_NAMES.CATEGORIES, id), { ...data, isStarter: true, userId, createdAt: now })
      created++
    })
    batch.set(userSettingsRef(userId), { userId, starterCategoriesSeededAt: now, updatedAt: now }, { merge: true })
    await batch.commit()
    return { created }
  }
}

export const budgetService = {
  subscribeToBudgets: (userId, monthKey, callback, metadataCallback) => {
    const q = query(
      collection(db, COLLECTION_NAMES.BUDGETS),
      where('userId', '==', userId),
      where('monthKey', '==', monthKey)
    )

    return subscribeWithMetadata(q, callback, metadataCallback, (err) => {
      console.error('Budgets snapshot error:', err)
      try { callback([]) } catch { /* swallow */ }
    })
  },

  upsertBudget: async (budget, userId) => {
    const budgetId = getBudgetDocId(userId, budget.monthKey, budget.categoryId)
    const docRef = doc(db, COLLECTION_NAMES.BUDGETS, budgetId)

    await setDoc(docRef, {
      ...budget,
      userId,
      updatedAt: new Date(),
      createdAt: budget.createdAt || new Date()
    }, { merge: true })

    return budgetId
  },

  deleteBudget: async (budgetId) => {
    await deleteDoc(doc(db, COLLECTION_NAMES.BUDGETS, budgetId))
  },

  // fromServer: skip the offline cache (which only holds months whose listener has run);
  // rejects when the server can't be reached.
  getAllBudgets: async (userId, { fromServer = false } = {}) => {
    const snap = await (fromServer ? getDocsFromServer : getDocs)(query(
      collection(db, COLLECTION_NAMES.BUDGETS),
      where('userId', '==', userId)
    ))
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
  },

  getBudgetsForMonth: async (userId, monthKey) => {
    const q = query(
      collection(db, COLLECTION_NAMES.BUDGETS),
      where('userId', '==', userId),
      where('monthKey', '==', monthKey)
    )
    const snap = await getDocs(q)
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
  },

  // "Repeat budgets monthly": creates each budget only if its (month, category) doc does not
  // exist yet and marks the month as auto-copied in the same batch, so two devices copying at
  // once write the same docs and a budget the user later deletes is never copied back.
  autoCopyBudgets: async ({ monthKey, budgets }, userId) => {
    if (budgets.length >= BATCH_LIMIT) throw new Error('Too many budgets to copy at once')
    const records = budgets.map((budget) => ({ id: getBudgetDocId(userId, monthKey, budget.categoryId), budget }))
    const existing = records.length
      ? await getExistingDocIds(COLLECTION_NAMES.BUDGETS, userId, records.map((record) => record.id))
      : new Set()
    const now = new Date()
    const batch = writeBatch(db)
    let copied = 0
    records.forEach(({ id, budget }) => {
      if (existing.has(id)) return
      batch.set(doc(db, COLLECTION_NAMES.BUDGETS, id), { ...budget, monthKey, userId, createdAt: now, updatedAt: now })
      copied++
    })
    batch.set(userSettingsRef(userId), {
      userId,
      budgetAutoCopiedMonths: { [monthKey]: true },
      updatedAt: now
    }, { merge: true })
    await batch.commit()
    return { copied, skipped: records.length - copied }
  },

  deleteBudgetsByCategory: async (userId, categoryId) => {
    const q = query(
      collection(db, COLLECTION_NAMES.BUDGETS),
      where('userId', '==', userId),
      where('categoryId', '==', categoryId)
    )
    const snap = await getDocs(q)
    if (snap.empty) return
    await commitChunkedOperations(
      snap.docs.map((d) => (batch) => batch.delete(d.ref))
    )
  }
}

// Wallet operations
export const walletService = {
  // Get all wallets for a user
  subscribeToWallets: (userId, callback, metadataCallback) => {
    const q = query(
      collection(db, COLLECTION_NAMES.WALLETS),
      where('userId', '==', userId),
      orderBy('name', 'asc')
    )

    // Provide an error handler to avoid uncaught errors when Firestore
    // requires a composite index or permissions block the query.
    let first = true
    const unsubscribe = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (querySnapshot) => {
        try {
          if (first || querySnapshot.docChanges().length > 0) {
            first = false
            callback(querySnapshot.docs.map(d => ({ id: d.id, ...d.data() })))
          }
          metadataCallback?.({
            hasPendingWrites: querySnapshot.metadata.hasPendingWrites,
            fromCache: querySnapshot.metadata.fromCache
          })
        } catch (err) {
          console.error('Error processing wallets snapshot:', err)
          metadataCallback?.({ error: err.message })
        }
      },
      (err) => {
        console.error('Wallets snapshot listener error:', err)
        metadataCallback?.({ error: err.message })
      }
    )

    return unsubscribe
  },

  // Add new wallet
  addWallet: async (wallet, userId) => {
    const docRef = await addDoc(collection(db, COLLECTION_NAMES.WALLETS), {
      ...wallet,
      userId,
      createdAt: new Date()
    })
    return docRef.id
  },

  // Update wallet
  updateWallet: async (walletId, updates) => {
    const docRef = doc(db, COLLECTION_NAMES.WALLETS, walletId)
    await updateDoc(docRef, {
      ...updates,
      updatedAt: new Date()
    })
  },

  // Delete wallet
  deleteWallet: async (walletId) => {
    await deleteDoc(doc(db, COLLECTION_NAMES.WALLETS, walletId))
  }

  ,
  // Get single wallet by id
  getWallet: async (walletId) => {
    const docRef = doc(db, COLLECTION_NAMES.WALLETS, walletId)
    const snap = await getDoc(docRef)
    if (!snap.exists()) return null
    return { id: snap.id, ...snap.data() }
  },

  // "Update balance": writes the one-sided adjustment transfer (when there is a difference)
  // and the wallet's lastReconciled* fields in one batch. Returns the transfer id or null.
  reconcileWallet: async ({ walletId, transfer, walletUpdates }, userId) => {
    const batch = writeBatch(db)
    const now = new Date()
    let transferId = null
    if (transfer) {
      const transferRef = doc(collection(db, COLLECTION_NAMES.TRANSFERS))
      transferId = transferRef.id
      batch.set(transferRef, { ...transfer, userId, createdAt: now })
    }
    batch.update(doc(db, COLLECTION_NAMES.WALLETS, walletId), { ...walletUpdates, updatedAt: now })
    await batch.commit()
    return transferId
  }
}

// Transfer operations (money moved between wallets)
export const transferService = {
  // Get all transfers for a user
  subscribeToTransfers: (userId, callback, metadataCallback) => {
    const q = query(
      collection(db, COLLECTION_NAMES.TRANSFERS),
      where('userId', '==', userId),
      orderBy('date', 'desc')
    )

    return subscribeWithMetadata(q, callback, metadataCallback, (err) => {
      console.error('Transfers snapshot error:', err)
      try { callback([]) } catch { /* swallow */ }
    })
  },

  addTransfer: async (transfer, userId) => {
    const docRef = await addDoc(collection(db, COLLECTION_NAMES.TRANSFERS), {
      ...transfer,
      userId,
      createdAt: new Date()
    })
    return docRef.id
  },

  updateTransfer: async (transferId, updates) => {
    const docRef = doc(db, COLLECTION_NAMES.TRANSFERS, transferId)
    await updateDoc(docRef, {
      ...updates,
      updatedAt: new Date()
    })
  },

  deleteTransfer: async (transferId) => {
    await deleteDoc(doc(db, COLLECTION_NAMES.TRANSFERS, transferId))
  },

  // Undo delete
  restoreTransfer: (record) => restoreRecord(COLLECTION_NAMES.TRANSFERS, record),

  deleteWalletToSavingsTransfer: async ({ transferId, savingsId, amount, currentAmount }) => {
    const batch = writeBatch(db)
    batch.delete(doc(db, COLLECTION_NAMES.TRANSFERS, transferId))
    if (savingsId && amount > 0) {
      batch.update(doc(db, COLLECTION_NAMES.SAVINGS, savingsId), {
        currentAmount: savingsAmountChange(-amount, currentAmount),
        updatedAt: new Date()
      })
    }
    await batch.commit()
  },

  // Deleting a savings withdrawal puts the money back into its goal.
  deleteSavingsWithdrawalTransfer: async ({ transferId, savingsId, amount }) => {
    const batch = writeBatch(db)
    batch.delete(doc(db, COLLECTION_NAMES.TRANSFERS, transferId))
    if (savingsId && amount > 0) {
      batch.update(doc(db, COLLECTION_NAMES.SAVINGS, savingsId), {
        currentAmount: increment(amount),
        updatedAt: new Date()
      })
    }
    await batch.commit()
  },

  // Undo delete of a contribution (savingsDelta > 0) or withdrawal (savingsDelta < 0):
  // re-creates the transfer under its id and re-applies its effect on the goal.
  restoreSavingsLinkedTransfer: async ({ record, savingsId, savingsDelta, currentAmount }) => {
    if (!record?.id) throw new Error('Nothing to restore')
    const { id, ...rest } = record
    const batch = writeBatch(db)
    batch.set(doc(db, COLLECTION_NAMES.TRANSFERS, id), rest)
    if (savingsId && savingsDelta) {
      batch.update(doc(db, COLLECTION_NAMES.SAVINGS, savingsId), {
        currentAmount: savingsAmountChange(savingsDelta, currentAmount),
        updatedAt: new Date()
      })
    }
    await batch.commit()
    return id
  }
}

// Investment operations (stocks, bonds, mutual funds, etc.)
export const investmentService = {
  // Get all investments for a user
  subscribeToInvestments: (userId, callback, metadataCallback) => {
    const q = query(
      collection(db, COLLECTION_NAMES.INVESTMENTS),
      where('userId', '==', userId),
      orderBy('purchaseDate', 'desc')
    )

    return subscribeWithMetadata(q, callback, metadataCallback, (err) => {
      console.error('Investments snapshot error:', err)
      try { callback([]) } catch { /* swallow */ }
    })
  },

  addInvestment: async (investment, userId) => {
    const docRef = await addDoc(collection(db, COLLECTION_NAMES.INVESTMENTS), {
      ...investment,
      userId,
      createdAt: new Date()
    })
    return docRef.id
  },

  updateInvestment: async (investmentId, updates) => {
    const docRef = doc(db, COLLECTION_NAMES.INVESTMENTS, investmentId)
    await updateDoc(docRef, {
      ...updates,
      updatedAt: new Date()
    })
  },

  deleteInvestment: async (investmentId) => {
    await deleteDoc(doc(db, COLLECTION_NAMES.INVESTMENTS, investmentId))
  }
}

export const subscriptionService = {
  subscribeToSubscriptions: (userId, callback, metadataCallback) => {
    const q = query(
      collection(db, COLLECTION_NAMES.SUBSCRIPTIONS),
      where('userId', '==', userId),
      orderBy('name', 'asc')
    )

    return subscribeWithMetadata(q, callback, metadataCallback, (err) => {
      console.error('Subscriptions snapshot error:', err)
      try { callback([]) } catch { /* swallow */ }
    })
  },

  addSubscription: async (subscription, userId) => {
    const docRef = await addDoc(collection(db, COLLECTION_NAMES.SUBSCRIPTIONS), {
      ...subscription,
      userId,
      createdAt: new Date()
    })
    return docRef.id
  },

  updateSubscription: async (subscriptionId, updates) => {
    const docRef = doc(db, COLLECTION_NAMES.SUBSCRIPTIONS, subscriptionId)
    await updateDoc(docRef, {
      ...updates,
      updatedAt: new Date()
    })
  },

  deleteSubscription: async (subscriptionId) => {
    await deleteDoc(doc(db, COLLECTION_NAMES.SUBSCRIPTIONS, subscriptionId))
  }
}

export const netWorthSnapshotService = {
  subscribeToNetWorthSnapshots: (userId, callback, metadataCallback) => {
    const q = query(
      collection(db, COLLECTION_NAMES.NET_WORTH_SNAPSHOTS),
      where('userId', '==', userId)
    )

    return subscribeWithMetadata(q, callback, metadataCallback, (err) => {
      console.error('Net worth snapshots error:', err)
      try { callback([]) } catch { /* swallow */ }
    })
  },

  upsertSnapshot: async (snapshot, userId) => {
    const safeMonthKey = String(snapshot.monthKey || '').replace(/[^a-zA-Z0-9_-]/g, '_')
    const snapshotId = `networth_${userId}_${safeMonthKey}`
    const docRef = doc(db, COLLECTION_NAMES.NET_WORTH_SNAPSHOTS, snapshotId)

    await setDoc(docRef, {
      ...snapshot,
      userId,
      updatedAt: new Date(),
      createdAt: snapshot.createdAt || new Date()
    }, { merge: true })

    return snapshotId
  }
}

export const userSettingsService = {
  // callback(settings | null): null until the settings doc is first written.
  subscribeToSettings: (userId, callback, metadataCallback) => (
    onSnapshot(
      userSettingsRef(userId),
      { includeMetadataChanges: true },
      (snapshotDoc) => {
        callback(snapshotDoc.exists() ? { id: snapshotDoc.id, ...snapshotDoc.data() } : null)
        metadataCallback?.({
          hasPendingWrites: snapshotDoc.metadata.hasPendingWrites,
          fromCache: snapshotDoc.metadata.fromCache
        })
      },
      (err) => {
        console.error('User settings snapshot error:', err)
        metadataCallback?.({ error: err.message || 'Could not load your settings.' })
      }
    )
  ),

  updateSettings: async (userId, updates) => {
    await setDoc(userSettingsRef(userId), {
      ...updates,
      userId,
      updatedAt: new Date()
    }, { merge: true })
  }
}

export const userProfileService = {
  subscribeToUserProfile: (userId, callback) => (
    onSnapshot(
      doc(db, COLLECTION_NAMES.USERS, userId),
      (snapshotDoc) => {
        if (!snapshotDoc.exists()) {
          callback(null)
          return
        }

        callback({
          id: snapshotDoc.id,
          ...snapshotDoc.data()
        })
      },
      (err) => {
        console.error('User profile snapshot error:', err)
        callback(null)
      }
    )
  ),

  ensureUserProfile: async (user) => {
    const docRef = doc(db, COLLECTION_NAMES.USERS, user.uid)
    const snapshotDoc = await getDoc(docRef)

    if (!snapshotDoc.exists()) {
      await setDoc(docRef, {
        email: user.email || '',
        displayName: user.displayName || '',
        plan: 'basic',
        tags: [],
        createdAt: new Date(),
        updatedAt: new Date()
      })
    }
  },

  updateUserProfile: async (userId, updates) => {
    const docRef = doc(db, COLLECTION_NAMES.USERS, userId)
    await setDoc(docRef, {
      ...updates,
      updatedAt: new Date()
    }, { merge: true })
  }
}
