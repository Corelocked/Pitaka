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
  increment,
  setDoc,
  writeBatch
} from 'firebase/firestore'
import { db } from '../firebase'

const BATCH_LIMIT = 450

async function commitChunkedOperations(operations) {
  for (let i = 0; i < operations.length; i += BATCH_LIMIT) {
    const batch = writeBatch(db)
    const slice = operations.slice(i, i + BATCH_LIMIT)
    slice.forEach((op) => op(batch))
    await batch.commit()
  }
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
  USERS: 'users'
}

function subscribeWithMetadata(q, callback, metadataCallback, errorCallback) {
  return onSnapshot(
    q,
    { includeMetadataChanges: true },
    (querySnapshot) => {
      const items = querySnapshot.docs.map((snapshotDoc) => ({
        id: snapshotDoc.id,
        ...snapshotDoc.data()
      }))

      callback(items)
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
      const docId = `recurring_income_${userId}_${income.recurringIncomeId}_${String(income.date).replace(/[^a-zA-Z0-9_-]/g, '_')}`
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
  }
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
      const docId = `subscription_${userId}_${expense.subscriptionId}_${String(expense.date).replace(/[^a-zA-Z0-9_-]/g, '_')}`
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
  }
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

  // Delete savings goal
  deleteSavings: async (savingsId) => {
    await deleteDoc(doc(db, COLLECTION_NAMES.SAVINGS, savingsId))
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
    const safeMonthKey = String(budget.monthKey || '').replace(/[^a-zA-Z0-9_-]/g, '_')
    const safeCategoryId = String(budget.categoryId || '').replace(/[^a-zA-Z0-9_-]/g, '_')
    const budgetId = `budget_${userId}_${safeMonthKey}_${safeCategoryId}`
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

  getBudgetsForMonth: async (userId, monthKey) => {
    const q = query(
      collection(db, COLLECTION_NAMES.BUDGETS),
      where('userId', '==', userId),
      where('monthKey', '==', monthKey)
    )
    const snap = await getDocs(q)
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }))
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
    const unsubscribe = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (querySnapshot) => {
        try {
          const wallets = querySnapshot.docs.map(d => ({ id: d.id, ...d.data() }))
          callback(wallets || [])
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

  deleteWalletToSavingsTransfer: async ({ transferId, savingsId, amount }) => {
    const batch = writeBatch(db)
    batch.delete(doc(db, COLLECTION_NAMES.TRANSFERS, transferId))
    if (savingsId && amount > 0) {
      batch.update(doc(db, COLLECTION_NAMES.SAVINGS, savingsId), {
        currentAmount: increment(-amount),
        updatedAt: new Date()
      })
    }
    await batch.commit()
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
