import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { useFirebase } from './useFirebase'
import {
  incomeService,
  recurringIncomeService,
  expenseService,
  savingsService,
  categoryService,
  budgetService,
  walletService,
  transferService,
  investmentService,
  subscriptionService,
  netWorthSnapshotService,
  userSettingsService,
  loadFirestoreServices
} from '../services/firestoreServices'
import { summarizeByCurrency } from '../utils/currency'
import { computeWalletBalance, computeWalletBalances, fromCents, getBalanceAdjustment, getBudgetAutoCopyAction, goalCanCover, isVisibleManagedExpense, moneyNumber, toCents } from '../utils/budgetMath'
import { getBudgetSpending } from '../utils/budgetSpending'
import { getPreviousMonthKey, parseLocalDate } from '../utils/date'
import { getDueOccurrences, getFirstOccurrence, getManualPostDueDate, getNextOccurrenceAfter, getRescheduledNextDueDate } from '../utils/recurring'
import { TRANSFER_KINDS, getTransferType } from '../utils/transactions'
import { reportAppError } from '../utils/errorReporting'

// User actions report and rethrow their failures so the caller can show them inline or
// as a toast. The global error banner is reserved for load and sync failures.
function runAction(scope, fn) {
  return Promise.resolve().then(fn).catch((err) => {
    reportAppError(scope, err)
    throw err
  })
}

function formatLocalDateKey(date) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return null
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function getSummaryCacheKey(userId, timePeriod, selectedYear, selectedMonth) {
  return `pitaka.summaryCache:${userId}:${timePeriod}:${selectedYear}:${selectedMonth}`
}

function getMonthKey(year, month) {
  return `${year}-${String(month + 1).padStart(2, '0')}`
}

// Starter set seeded once for a brand-new account (no categories, expenses or income).
export const STARTER_CATEGORIES = [
  { key: 'food', name: 'Food', description: 'Meals, snacks and eating out' },
  { key: 'groceries', name: 'Groceries', description: 'Palengke, supermarket and household supplies' },
  { key: 'transport', name: 'Transport', description: 'Jeep, bus, Grab, fuel and parking' },
  { key: 'bills-utilities', name: 'Bills & Utilities', description: 'Electricity, water and internet' },
  { key: 'load-mobile', name: 'Load/Mobile', description: 'Prepaid load and mobile plans' },
  { key: 'rent', name: 'Rent', description: 'Rent, dues and housing' },
  { key: 'health', name: 'Health', description: 'Medicine, checkups and insurance' },
  { key: 'shopping', name: 'Shopping', description: 'Clothes, gadgets and personal items' },
  { key: 'subscriptions', name: 'Subscriptions', description: 'Streaming, apps and memberships' },
  { key: 'family-padala', name: 'Family/Padala', description: 'Support and remittances for family' }
]

const SUBSCRIPTION_CATEGORY_NAMES = new Set(['subscription', 'subscriptions'])

function resolveExpenseCategoryName(expense, categoryMap, subscriptionCategoryName = 'Subscription') {
  if (expense?.categoryId) {
    const categoryName = categoryMap.get(expense.categoryId)
    if (categoryName) return categoryName
  }

  if (expense?.category) return expense.category

  if (expense?.subscriptionId) return subscriptionCategoryName

  return ''
}

// Budgets to copy from one month into another: only categories that still exist, have a
// positive amount and are not budgeted in the target month yet.
function buildBudgetCopies(prevBudgets, { categories, existingCategoryIds = new Set(), getCarryover }) {
  const validCategoryMap = new Map(categories.map((category) => [category.id, category]))
  const copies = []
  let skipped = 0
  for (const prev of prevBudgets) {
    const category = validCategoryMap.get(prev.categoryId)
    const amount = moneyNumber(prev.amount)
    if (!category || existingCategoryIds.has(prev.categoryId) || !(amount > 0)) {
      skipped++
      continue
    }
    const currency = prev.currency || 'PHP'
    copies.push({
      categoryId: category.id,
      categoryName: category.name,
      amount,
      carryover: getCarryover ? getCarryover(prev, category, amount, currency) : 0,
      currency
    })
  }
  return { copies, skipped }
}

export function useBudget(options = {}) {
  const {
    enableInvestments = true,
    enableSubscriptions = true,
    enableRecurringIncomes = true,

  } = options

  const { user, loading: authLoading, authResolved, isPro, accountDeleting, userProfile } = useFirebase()
  const deletionPending = accountDeleting || userProfile?.deletionPending === true
  const [isAppActive, setIsAppActive] = useState(() => {
    if (typeof document === 'undefined') return true
    return document.visibilityState !== 'hidden'
  })
  const [firestoreReady, setFirestoreReady] = useState(false)

  const [incomes, setIncomes] = useState([])
  const [recurringIncomes, setRecurringIncomes] = useState([])
  const [expenses, setExpenses] = useState([])
  const [savings, setSavings] = useState([])
  const [categories, setCategories] = useState([])
  const [budgets, setBudgets] = useState([])
  const [wallets, setWallets] = useState([])
  const [subscriptions, setSubscriptions] = useState([])
  const [netWorthSnapshots, setNetWorthSnapshots] = useState([])

  const [selectedMonth, setSelectedMonth] = useState(new Date().getMonth())
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear())
  const [editingIncome, setEditingIncome] = useState(null)
  const [editingRecurringIncome, setEditingRecurringIncome] = useState(null)
  const [editingExpense, setEditingExpense] = useState(null)
  const [editingSavings, setEditingSavings] = useState(null)
  const [editingCategory, setEditingCategory] = useState(null)
  const [editingWallet, setEditingWallet] = useState(null)
  const [editingSubscription, setEditingSubscription] = useState(null)
  const [timePeriod, setTimePeriod] = useState('monthly')
  const [loading, setLoading] = useState(true)
  const [dataReady, setDataReady] = useState(false)
  // True only while every required listener has server-confirmed (not cache-only) data
  const [serverDataReady, setServerDataReady] = useState(false)
  const [error, setError] = useState(null)
  const [transfers, setTransfers] = useState([])
  const [investments, setInvestments] = useState([])
  const [syncState, setSyncState] = useState({
    hasPendingWrites: false,
    isFromCache: false,
    lastSyncedAt: null
  })
  const [cachedSummary, setCachedSummary] = useState(null)
  // Month key whose budgets listener has emitted at least once (budgets may still be stale before that).
  const [budgetsLoadedFor, setBudgetsLoadedFor] = useState(null)
  const [previousMonthBudgets, setPreviousMonthBudgets] = useState({ monthKey: null, count: 0 })
  // `${uid}:${monthKey}` whose budgets listener has emitted server-confirmed (not cache-only) data.
  const [budgetsSyncedFor, setBudgetsSyncedFor] = useState(null)
  // Synced settings doc (userSettings/{uid}); fromServer once the server confirmed it.
  const [settingsState, setSettingsState] = useState({ uid: null, data: null, loaded: false, fromServer: false })
  const [budgetAutoCopy, setBudgetAutoCopy] = useState(null)
  const autoCopyAttemptsRef = useRef(new Set())
  const starterSeedAttemptedRef = useRef(new Set())
  const previousMonthBudgetCountsRef = useRef(new Map())
  // Listener failures are re-evaluated on every snapshot; remember which set of failed
  // listeners the user dismissed so the banner only returns for a new failure.
  const failedListenersRef = useRef('')
  const dismissedFailuresRef = useRef('')
  const processingSubscriptionsRef = useRef(new Set())
  const processingRecurringIncomesRef = useRef(new Set())

  const selectedMonthKey = useMemo(() => getMonthKey(selectedYear, selectedMonth), [selectedYear, selectedMonth])

  const categoryNameById = useMemo(() => (
    new Map(categories.map((entry) => [entry.id, entry.name]))
  ), [categories])

  // Bills count toward the user's "Subscription" category, or the starter "Subscriptions" one.
  const subscriptionCategoryName = useMemo(() => {
    const existing = categories.find((entry) => String(entry.name || '').trim().toLowerCase() === 'subscription')
      || categories.find((entry) => SUBSCRIPTION_CATEGORY_NAMES.has(String(entry.name || '').trim().toLowerCase()))
    return existing?.name || 'Subscription'
  }, [categories])

  const visibleExpenses = useMemo(() => (
    expenses
      .filter((expense) => isVisibleManagedExpense(expense))
      .map((expense) => ({
        ...expense,
        category: resolveExpenseCategoryName(expense, categoryNameById, subscriptionCategoryName)
      }))
  ), [expenses, categoryNameById, subscriptionCategoryName])

  const normalizeCategoryName = useCallback((value) => (
    String(value || '').trim().toLowerCase()
  ), [])

  const normalizeDateKey = useCallback((dateValue) => {
    if (!dateValue) return null
    const date = new Date(`${dateValue}T00:00:00`)
    return formatLocalDateKey(date)
  }, [])

  const getCategoryIdByName = useCallback((categoryName) => {
    const normalizedName = normalizeCategoryName(categoryName)
    if (!normalizedName) return null

    const category = categories.find((entry) => normalizeCategoryName(entry.name) === normalizedName)
    return category?.id || null
  }, [categories, normalizeCategoryName])

  const compactExpensePayload = useCallback((expenseInput = {}) => {
    const { category, ...rest } = expenseInput
    const categoryName = String(category || '').trim()
    const categoryId = getCategoryIdByName(categoryName)
    const payload = { ...rest }

    if (categoryId) {
      payload.categoryId = categoryId
      payload.category = ''
    } else if (categoryName) {
      payload.categoryId = null
      payload.category = categoryName
    } else {
      payload.categoryId = null
      payload.category = ''
    }

    return payload
  }, [getCategoryIdByName])

  useEffect(() => {
    if (typeof document === 'undefined') return undefined

    const updateActivityState = () => {
      setIsAppActive(document.visibilityState !== 'hidden')
    }

    updateActivityState()
    document.addEventListener('visibilitychange', updateActivityState)

    return () => {
      document.removeEventListener('visibilitychange', updateActivityState)
    }
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined' || !user?.uid) {
      setCachedSummary(null)
      return
    }

    try {
      const cacheKey = getSummaryCacheKey(user.uid, timePeriod, selectedYear, selectedMonth)
      const raw = window.localStorage.getItem(cacheKey)
      setCachedSummary(raw ? JSON.parse(raw) : null)
    } catch {
      setCachedSummary(null)
    }
  }, [user?.uid, timePeriod, selectedYear, selectedMonth])

  useEffect(() => {
    let cancelled = false

    if (!authResolved || !user) {
      setFirestoreReady(false)
      return undefined
    }

    const warmUpFirestoreAuth = async () => {
      try {
        await Promise.all([
          user.getIdToken(),
          loadFirestoreServices().catch((err) => {
            if (!cancelled) setError('Your records could not load. Check your connection and try again.')
            throw err
          })
        ])
        if (!cancelled) setFirestoreReady(true)
      } catch (err) {
        console.error('Failed to prepare Firestore:', err)
        if (!cancelled) setFirestoreReady(false)
      }
    }

    setFirestoreReady(false)
    warmUpFirestoreAuth()

    return () => {
      cancelled = true
    }
  }, [authResolved, user])

  // Dedicated subscription for monthly budgets so switching months never tears down all other listeners
  useEffect(() => {
    if (!authResolved || authLoading || !user || !firestoreReady || deletionPending) {
      return undefined
    }

    let isMounted = true
    const syncedKey = `${user.uid}:${selectedMonthKey}`
    const unsubscribeBudgets = budgetService.subscribeToBudgets(
      user.uid,
      selectedMonthKey,
      (items) => {
        if (isMounted) {
          const sorted = [...(items || [])].sort((a, b) => String(a.categoryName || '').localeCompare(String(b.categoryName || '')))
          setBudgets(sorted)
          setBudgetsLoadedFor(selectedMonthKey)
        }
      },
      (metadata) => {
        if (isMounted && metadata?.error) {
          setError('Some budgets could not load. Check your connection and try again.')
        } else if (isMounted && metadata && !metadata.fromCache) {
          setBudgetsSyncedFor(syncedKey)
        }
      }
    )

    return () => {
      isMounted = false
      unsubscribeBudgets()
    }
  }, [user, authLoading, authResolved, firestoreReady, deletionPending, selectedMonthKey])

  // Synced settings: repeat budgets, auto-copied months and the starter-category marker.
  // Not part of the required listeners, so a settings failure never blocks the app.
  useEffect(() => {
    if (!authResolved || authLoading || !user || !firestoreReady || deletionPending) {
      return undefined
    }

    let isMounted = true
    const uid = user.uid
    setSettingsState({ uid, data: null, loaded: false, fromServer: false })
    let latest = null
    const unsubscribeSettings = userSettingsService.subscribeToSettings(
      uid,
      (data) => { latest = data },
      (metadata) => {
        if (!isMounted) return
        if (metadata?.error) {
          setSettingsState({ uid, data: null, loaded: false, fromServer: false, error: true })
          return
        }
        setSettingsState((current) => ({
          uid,
          data: latest,
          loaded: true,
          fromServer: (current.uid === uid && current.fromServer) || !metadata.fromCache
        }))
      }
    )

    return () => {
      isMounted = false
      unsubscribeSettings()
    }
  }, [user, authLoading, authResolved, firestoreReady, deletionPending])

  useEffect(() => {
    if (!authResolved || authLoading) {
      setLoading(true)
      return undefined
    }

    if (!user || !firestoreReady || deletionPending) {
      setLoading(false)
      setDataReady(false)
      setServerDataReady(false)
      return undefined
    }

    let isMounted = true

    setLoading(true)
    setDataReady(false)
    setServerDataReady(false)
    setError(null)
    failedListenersRef.current = ''
    dismissedFailuresRef.current = ''

    const required = ['incomes', 'expenses', 'savings', 'categories', 'wallets', 'transfers', 'netWorthSnapshots']
    if (isPro && enableInvestments) required.push('investments')
    if (isPro && enableSubscriptions) required.push('subscriptions')
    if (enableRecurringIncomes) required.push('recurringIncomes')
    const metadataState = {}
    const updateSyncState = (key, metadata) => {
      metadataState[key] = metadata

      if (!isMounted) return

      const values = Object.values(metadataState)
      const failed = values.find((entry) => entry?.error)
      const failedKeys = Object.keys(metadataState).filter((name) => metadataState[name]?.error).sort().join(',')
      failedListenersRef.current = failedKeys
      if (!failedKeys) dismissedFailuresRef.current = ''
      if (failed) {
        if (failedKeys !== dismissedFailuresRef.current) setError('Some records could not load. Check your connection and try again.')
        setLoading(false)
        setDataReady(false)
      }
      else if (required.every((name) => metadataState[name])) { setLoading(false); setDataReady(true) }
      setServerDataReady(!failed && required.every((name) => metadataState[name] && !metadataState[name].fromCache))
      const hasPendingWrites = values.some((entry) => entry?.hasPendingWrites)
      const isFromCache = values.length > 0 && values.every((entry) => entry?.fromCache)
      setSyncState((current) => ({
        hasPendingWrites,
        isFromCache,
        lastSyncedAt: !hasPendingWrites && !isFromCache ? Date.now() : current.lastSyncedAt
      }))
    }

    let unsubscribes = []
    try {
      const unsubscribeIncomes = incomeService.subscribeToIncomes(
        user.uid,
        (items) => { if (isMounted) setIncomes(items || []) },
        (metadata) => updateSyncState('incomes', metadata)
      )

      const unsubscribeExpenses = expenseService.subscribeToExpenses(
        user.uid,
        (items) => { if (isMounted) setExpenses(items || []) },
        (metadata) => updateSyncState('expenses', metadata)
      )

      const unsubscribeSavings = savingsService.subscribeToSavings(
        user.uid,
        (items) => { if (isMounted) setSavings(items || []) },
        (metadata) => updateSyncState('savings', metadata)
      )

      const unsubscribeCategories = categoryService.subscribeToCategories(
        user.uid,
        (items) => { if (isMounted) setCategories(items || []) },
        (metadata) => updateSyncState('categories', metadata)
      )

      const unsubscribeWallets = walletService.subscribeToWallets(
        user.uid,
        (items) => { if (isMounted) setWallets(items || []) },
        (metadata) => updateSyncState('wallets', metadata)
      )

      const unsubscribeTransfers = transferService.subscribeToTransfers(
        user.uid,
        (items) => { if (isMounted) setTransfers(items || []) },
        (metadata) => updateSyncState('transfers', metadata)
      )
      const unsubscribeNetWorthSnapshots = netWorthSnapshotService.subscribeToNetWorthSnapshots(
        user.uid,
        (items) => { if (isMounted) setNetWorthSnapshots(items || []) },
        (metadata) => updateSyncState('netWorthSnapshots', metadata)
      )

      let unsubscribeInvestments = () => {}
      let unsubscribeSubscriptions = () => {}
      let unsubscribeRecurringIncomes = () => {}

      if (isPro && enableInvestments) {
        unsubscribeInvestments = investmentService.subscribeToInvestments(
          user.uid,
          (items) => { if (isMounted) setInvestments(items || []) },
          (metadata) => updateSyncState('investments', metadata)
        )
      } else if (isMounted) {
        setInvestments([])
      }

      if (isPro && enableSubscriptions) {
        unsubscribeSubscriptions = subscriptionService.subscribeToSubscriptions(
          user.uid,
          (items) => { if (isMounted) setSubscriptions(items || []) },
          (metadata) => updateSyncState('subscriptions', metadata)
        )
      } else if (isMounted) {
        setSubscriptions([])
      }

      if (enableRecurringIncomes) {
        unsubscribeRecurringIncomes = recurringIncomeService.subscribeToRecurringIncomes(
          user.uid,
          (items) => {
            if (isMounted) {
              const sorted = [...(items || [])].sort((a, b) => String(a.source || '').localeCompare(String(b.source || '')))
              setRecurringIncomes(sorted)
            }
          },
          (metadata) => updateSyncState('recurringIncomes', metadata)
        )
      } else if (isMounted) {
        setRecurringIncomes([])
      }

      unsubscribes = [
        unsubscribeIncomes,
        unsubscribeExpenses,
        unsubscribeSavings,
        unsubscribeCategories,
        unsubscribeWallets,
        unsubscribeTransfers,
        unsubscribeNetWorthSnapshots,
        unsubscribeInvestments,
        unsubscribeSubscriptions,
        unsubscribeRecurringIncomes
      ]
    } catch (err) {
      if (isMounted) {
        setError(err.message)
        setLoading(false)
      }
    }

    return () => {
      isMounted = false
      unsubscribes.forEach((fn) => fn?.())
    }
  }, [user, authLoading, authResolved, firestoreReady, isPro, enableInvestments, enableSubscriptions, enableRecurringIncomes, deletionPending])

  useEffect(() => {
    if (!authResolved) return

    if (!user && !authLoading) {
      setIncomes([])
      setRecurringIncomes([])
      setExpenses([])
      setSavings([])
      setCategories([])
      setBudgets([])
      setWallets([])
      setSubscriptions([])
      setTransfers([])
      setInvestments([])
      setNetWorthSnapshots([])
      setSettingsState({ uid: null, data: null, loaded: false, fromServer: false })
      setBudgetAutoCopy(null)
      setEditingIncome(null)
      setEditingRecurringIncome(null)
      setEditingExpense(null)
      setEditingSavings(null)
      setEditingCategory(null)
      setEditingWallet(null)
      setEditingSubscription(null)
      setError(null)
      setSyncState({
        hasPendingWrites: false,
        isFromCache: false
      })
    }
  }, [user, authLoading, authResolved])

  const addIncome = useCallback(async (income) => {
    if (!user) throw new Error('Please sign in to add income')

    return runAction('budget.addIncome', async () => {
      return await incomeService.addIncome(income, user.uid)
    })
  }, [user])

  const addRecurringIncome = useCallback(async (recurringIncome) => {
    if (!user || !enableRecurringIncomes) return

    return runAction('budget.addRecurringIncome', async () => {
      return await recurringIncomeService.addRecurringIncome({
        ...recurringIncome,
        lastPostedDate: null,
        nextDueDate: getFirstOccurrence(recurringIncome) || normalizeDateKey(recurringIncome.startDate),
        isActive: recurringIncome.isActive !== false
      }, user.uid)
    })
  }, [enableRecurringIncomes, normalizeDateKey, user])

  const addExpense = useCallback(async (expense) => {
    if (!user) throw new Error('Please sign in to add an expense')

    return runAction('budget.addExpense', async () => {
      return Array.isArray(expense)
        ? await expenseService.addExpenses(expense.map(compactExpensePayload), user.uid)
        : await expenseService.addExpense(compactExpensePayload(expense), user.uid)
    })
  }, [compactExpensePayload, user])

  const deleteIncome = useCallback(async (id) => {
    return runAction('budget.deleteIncome', async () => {
      await incomeService.deleteIncome(id)
    })
  }, [])

  const deleteRecurringIncome = useCallback(async (id) => {
    if (!enableRecurringIncomes) return

    return runAction('budget.deleteRecurringIncome', async () => {
      await recurringIncomeService.deleteRecurringIncome(id)
      setEditingRecurringIncome((current) => (current?.id === id ? null : current))
    })
  }, [enableRecurringIncomes])

  const deleteExpense = useCallback(async (id) => {
    return runAction('budget.deleteExpense', async () => {
      await expenseService.deleteExpense(id)
    })
  }, [])

  // Undo delete: re-create the stored record under its original id.
  const restoreIncome = useCallback((record) => (
    runAction('budget.restoreIncome', () => incomeService.restoreIncome(record))
  ), [])

  const restoreExpense = useCallback((record) => (
    runAction('budget.restoreExpense', () => {
      // Visible expenses carry the resolved category name; linked categories store only the id.
      const category = record?.categoryId && categoryNameById.has(record.categoryId) ? '' : (record?.category || '')
      return expenseService.restoreExpense({ ...record, category })
    })
  ), [categoryNameById])

  // Savings contributions/withdrawals re-apply their effect on the goal, so undo keeps the
  // goal and the account consistent. Adjustments and plain transfers are restored as-is.
  const restoreTransfer = useCallback((record) => (
    runAction('budget.restoreTransfer', () => {
      const type = getTransferType(record)
      const savingsId = type === 'savingsWithdrawal' ? record?.fromSavingsId : type === 'savingsContribution' ? record?.toSavingsId : null
      if (!savingsId) return transferService.restoreTransfer(record)

      const goal = savings.find((entry) => entry.id === savingsId)
      if (!goal) throw new Error('This savings goal no longer exists')
      const amount = moneyNumber(record.amount)
      if (type === 'savingsWithdrawal' && toCents(amount) > toCents(goal.currentAmount)) {
        throw new Error('This goal no longer has enough saved to undo the withdrawal')
      }
      return transferService.restoreSavingsLinkedTransfer({
        record,
        savingsId,
        savingsDelta: type === 'savingsWithdrawal' ? -amount : amount,
        currentAmount: moneyNumber(goal.currentAmount)
      })
    })
  ), [savings])

  const clearError = useCallback(() => {
    dismissedFailuresRef.current = failedListenersRef.current
    setError(null)
  }, [])

  // Every month's budgets (the live listener only covers the selected month); used by JSON backup.
  const getAllBudgets = useCallback(async (options) => (
    user?.uid ? budgetService.getAllBudgets(user.uid, options) : []
  ), [user?.uid])

  const editIncome = useCallback((income) => {
    setEditingIncome(income)
  }, [])

  const editRecurringIncome = useCallback((recurringIncome) => {
    setEditingRecurringIncome(recurringIncome)
  }, [])

  const updateIncome = useCallback(async (updatedIncome) => {
    return runAction('budget.updateIncome', async () => {
      const { id, ...updates } = updatedIncome
      await incomeService.updateIncome(id, updates)
      setEditingIncome((current) => (current?.id === id ? null : current))
    })
  }, [])

  const updateRecurringIncome = useCallback(async (updatedRecurringIncome) => {
    if (!enableRecurringIncomes) return

    return runAction('budget.updateRecurringIncome', async () => {
      const { id, ...updates } = updatedRecurringIncome
      const scheduleChanged = (
        editingRecurringIncome?.startDate !== updates.startDate ||
        editingRecurringIncome?.intervalType !== updates.intervalType ||
        Number(editingRecurringIncome?.customIntervalDays || 0) !== Number(updates.customIntervalDays || 0)
      )
      const lastPostedDate = (recurringIncomes.find((entry) => entry.id === id) || editingRecurringIncome)?.lastPostedDate || null

      await recurringIncomeService.updateRecurringIncome(id, {
        ...updates,
        ...(scheduleChanged
          ? {
              lastPostedDate,
              nextDueDate: getRescheduledNextDueDate({ ...updates, lastPostedDate }, formatLocalDateKey(new Date()))
            }
          : {})
      })
      setEditingRecurringIncome((current) => (current?.id === id ? null : current))
    })
  }, [editingRecurringIncome, enableRecurringIncomes, recurringIncomes])

  const editExpense = useCallback((expense) => {
    setEditingExpense(expense)
  }, [])

  const updateExpense = useCallback(async (updatedExpense) => {
    return runAction('budget.updateExpense', async () => {
      const { id, ...updates } = updatedExpense
      await expenseService.updateExpense(id, compactExpensePayload(updates))
      setEditingExpense((current) => (current?.id === id ? null : current))
    })
  }, [compactExpensePayload])

  const addSavings = useCallback(async (savingsGoal) => {
    if (!user) return

    return runAction('budget.addSavings', async () => {
      return await savingsService.addSavings(savingsGoal, user.uid)
    })
  }, [user])

  const deleteSavings = useCallback(async (id) => {
    return runAction('budget.deleteSavings', async () => {
      if (!user?.uid) throw new Error('Please sign in to delete a savings goal')
      // Linked wallet transfers are deleted with the goal so contributions return to their accounts
      await savingsService.deleteSavings(id, user.uid)
    })
  }, [user?.uid])

  const editSavings = useCallback((savingsGoal) => {
    setEditingSavings(savingsGoal)
  }, [])

  const updateSavings = useCallback(async (updatedSavings) => {
    return runAction('budget.updateSavings', async () => {
      const { id, ...updates } = updatedSavings
      await savingsService.updateSavings(id, updates)
      setEditingSavings((current) => (current?.id === id ? null : current))
    })
  }, [])

  const addToSavingsGoal = useCallback(async (savingsId, amount, options = {}) => {
    if (!user) throw new Error('Please sign in to add savings funds')

    const goal = savings.find((entry) => entry.id === savingsId)
    const numericAmount = moneyNumber(amount)
    const sourceWalletId = options?.fromWalletId || ''
    const fundingDate = options?.date || formatLocalDateKey(new Date())
    const notes = options?.notes || ''

    if (!goal) throw new Error('Savings goal not found')
    if (!(numericAmount > 0)) throw new Error('Please enter a valid amount')

    const goalCurrency = goal.currency || 'PHP'

    if (!sourceWalletId) {
      return runAction('budget.addToSavingsGoal', async () => {
        await savingsService.incrementSavings(savingsId, numericAmount)
      })
    }

    const sourceWallet = wallets.find((wallet) => wallet.id === sourceWalletId)
    if (!sourceWallet) throw new Error('Source account not found')
    if ((sourceWallet.currency || 'PHP') !== goalCurrency) {
      throw new Error('Account and savings goal currencies must match')
    }

    const computedSourceBalance = computeWalletBalance(sourceWallet, { incomes, expenses, transfers })

    if (sourceWallet.accountType !== 'credit' && computedSourceBalance < numericAmount) {
      throw new Error('Not enough funds in the selected account')
    }

    return runAction('budget.addToSavingsGoal', async () => {
      await savingsService.fundSavingsFromWallet({
        savingsId,
        amount: numericAmount,
        transfer: {
          fromWalletId: sourceWalletId,
          toSavingsId: savingsId,
          savingsGoalName: goal.goal || 'Savings Goal',
          amount: numericAmount,
          currency: goalCurrency,
          date: fundingDate,
          notes,
          transferKind: TRANSFER_KINDS.SAVINGS_CONTRIBUTION
        }
      }, user.uid)
    })
  }, [savings, user, wallets, incomes, expenses, transfers])

  // Moves money from a savings goal back into an account (transfer + goal decrement in one batch).
  const withdrawFromSavings = useCallback(async ({ savingsId, walletId, amount, date, note } = {}) => {
    if (!user) throw new Error('Please sign in to withdraw savings')

    const goal = savings.find((entry) => entry.id === savingsId)
    if (!goal) throw new Error('Savings goal not found')
    const wallet = wallets.find((entry) => entry.id === walletId)
    if (!wallet || String(walletId).startsWith('temp-')) throw new Error('Choose an account to receive the money')

    const amountCents = Math.round(Number(amount) * 100)
    if (!Number.isSafeInteger(amountCents) || amountCents <= 0) throw new Error('Please enter a valid amount')
    if (amountCents > toCents(goal.currentAmount)) {
      throw new Error('You can only withdraw up to the amount saved in this goal')
    }

    const goalCurrency = goal.currency || 'PHP'
    if ((wallet.currency || 'PHP') !== goalCurrency) {
      throw new Error('Account and savings goal currencies must match')
    }

    const dateKey = date ? normalizeDateKey(date) : formatLocalDateKey(new Date())
    if (!dateKey) throw new Error('Please enter a valid date')
    const numericAmount = fromCents(amountCents)

    return runAction('budget.withdrawFromSavings', () => savingsService.withdrawToWallet({
      savingsId,
      amount: numericAmount,
      currentAmount: moneyNumber(goal.currentAmount),
      transfer: {
        transferKind: TRANSFER_KINDS.SAVINGS_WITHDRAWAL,
        fromSavingsId: savingsId,
        toWalletId: walletId,
        savingsGoalName: goal.goal || 'Savings Goal',
        amount: numericAmount,
        currency: goalCurrency,
        date: dateKey,
        notes: String(note || '').trim()
      }
    }, user.uid))
  }, [normalizeDateKey, savings, user, wallets])

  // "Update balance": records the gap between the computed and the real balance as a
  // one-sided adjustment transfer (never income or expense) and stamps lastReconciledAt.
  const reconcileWallet = useCallback(async (walletId, actualBalance, { date, note } = {}) => {
    if (!user) throw new Error('Please sign in to update a balance')
    // The difference is computed from every record, so partial data would record a wrong adjustment.
    if (!dataReady) throw new Error('Your records are still loading. Try again in a moment.')

    const wallet = wallets.find((entry) => entry.id === walletId)
    if (!wallet || String(walletId).startsWith('temp-')) throw new Error('Account not found')

    const adjustment = getBalanceAdjustment(wallet, actualBalance, { incomes, expenses, transfers })
    if (!adjustment) throw new Error('Please enter a valid balance')

    const dateKey = date ? normalizeDateKey(date) : formatLocalDateKey(new Date())
    if (!dateKey) throw new Error('Please enter a valid date')
    const currency = wallet.currency || 'PHP'

    return runAction('budget.reconcileWallet', async () => {
      const transfer = adjustment.direction
        ? {
            transferKind: TRANSFER_KINDS.ADJUSTMENT,
            [adjustment.direction === 'in' ? 'toWalletId' : 'fromWalletId']: walletId,
            amount: adjustment.amount,
            currency,
            date: dateKey,
            notes: String(note || '').trim(),
            reconciledBalance: adjustment.actualBalance
          }
        : null
      const transferId = await walletService.reconcileWallet({
        walletId,
        transfer,
        walletUpdates: {
          lastReconciledAt: new Date().toISOString(),
          lastReconciledBalance: adjustment.actualBalance
        }
      }, user.uid)
      return {
        adjusted: Boolean(transfer),
        transferId,
        difference: adjustment.difference,
        previousBalance: adjustment.currentBalance,
        newBalance: adjustment.actualBalance,
        currency
      }
    })
  }, [dataReady, expenses, incomes, normalizeDateKey, transfers, user, wallets])

  const addCategory = useCallback(async (category) => {
    if (!user) return

    return runAction('budget.addCategory', async () => {
      const nextName = normalizeCategoryName(category?.name)
      if (!nextName) throw new Error('Category name is required')

      const alreadyExists = categories.some((existingCategory) => normalizeCategoryName(existingCategory.name) === nextName)
      if (alreadyExists) throw new Error('A category with that name already exists')

      return await categoryService.addCategory(category, user.uid)
    })
  }, [categories, normalizeCategoryName, user])

  const upsertBudget = useCallback(async (budgetInput) => {
    if (!user) return

    return runAction('budget.upsertBudget', async () => {
      await budgetService.upsertBudget({
        ...budgetInput,
        amount: Number(budgetInput.amount),
        monthKey: budgetInput.monthKey || selectedMonthKey
      }, user.uid)
    })
  }, [selectedMonthKey, user])

  const deleteBudget = useCallback(async (budgetId) => {
    return runAction('budget.deleteBudget', async () => {
      await budgetService.deleteBudget(budgetId)
    })
  }, [])

  const copyPreviousMonthBudgets = useCallback(async ({ includeCarryover = false } = {}) => {
    if (!user) return { copied: 0, skipped: 0 }

    return runAction('budget.copyPreviousMonthBudgets', async () => {
      const prevMonthKey = getPreviousMonthKey(selectedYear, selectedMonth)
      const prevBudgets = await budgetService.getBudgetsForMonth(user.uid, prevMonthKey)
      if (!prevBudgets.length) return { copied: 0, skipped: 0 }

      const existingCategoryIds = new Set(budgets.map((b) => b.categoryId))
      const [prevYearStr, prevMonthStr] = prevMonthKey.split('-')
      const prevYearNum = Number(prevYearStr)
      const prevMonthIndex = Number(prevMonthStr) - 1

      const prevMonthExpenses = includeCarryover
        ? visibleExpenses
            .filter((expense) => {
              const date = parseLocalDate(expense.date)
              return date && date.getFullYear() === prevYearNum && date.getMonth() === prevMonthIndex
            })
        : []

      const { copies, skipped } = buildBudgetCopies(prevBudgets, {
        categories,
        existingCategoryIds,
        getCarryover: includeCarryover
          ? (prev, category, amount, currency) => {
              const prevEffective = amount + moneyNumber(prev.carryover)
              const prevSpent = getBudgetSpending(category, prevMonthExpenses, wallets, currency)
              return Math.max(Math.round((prevEffective - prevSpent) * 100) / 100, 0)
            }
          : null
      })

      let copied = 0
      for (const copy of copies) {
        await budgetService.upsertBudget({ ...copy, monthKey: selectedMonthKey }, user.uid)
        copied++
      }

      return { copied, skipped }
    })
  }, [budgets, categories, visibleExpenses, selectedMonth, selectedMonthKey, selectedYear, user, wallets])

  const userSettings = settingsState.uid === user?.uid ? settingsState.data : null
  const settingsFailed = settingsState.uid === user?.uid && settingsState.error === true
  // "Repeat budgets monthly" (synced, default on).
  const repeatBudgets = userSettings?.repeatBudgets !== false

  const updateUserSettings = useCallback(async (updates) => {
    if (!user?.uid) throw new Error('Please sign in to change settings')
    return runAction('budget.updateUserSettings', () => userSettingsService.updateSettings(user.uid, updates))
  }, [user?.uid])

  const setRepeatBudgets = useCallback((enabled) => (
    updateUserSettings({ repeatBudgets: Boolean(enabled) })
  ), [updateUserSettings])

  const dismissBudgetAutoCopy = useCallback(() => setBudgetAutoCopy(null), [])

  useEffect(() => {
    autoCopyAttemptsRef.current = new Set()
    starterSeedAttemptedRef.current = new Set()
  }, [user?.uid])

  // Repeat budgets monthly: the first time the current month is opened with no budgets, copy
  // last month's (without carryover) once, and mark the month so deletions stick. Runs only on
  // server-confirmed data so a stale cache on another device cannot copy deleted budgets back.
  const settingsReadyFromServer = settingsState.uid === user?.uid && settingsState.loaded && settingsState.fromServer
  const monthAlreadyAutoCopied = userSettings?.budgetAutoCopiedMonths?.[selectedMonthKey] === true
  useEffect(() => {
    if (!user?.uid || deletionPending || !dataReady || !serverDataReady || !settingsReadyFromServer) return
    if (budgetsSyncedFor !== `${user.uid}:${selectedMonthKey}`) return
    const now = new Date()
    const action = getBudgetAutoCopyAction({
      repeatBudgets,
      isCurrentMonth: selectedYear === now.getFullYear() && selectedMonth === now.getMonth(),
      monthMarked: monthAlreadyAutoCopied,
      budgetCount: budgets.length
    })
    if (!action) return

    // One attempt per month per session, shared by 'mark' and 'copy': once the month has been
    // seen with budgets, deleting them all in this session never triggers a copy either.
    const attemptKey = `${user.uid}:${selectedMonthKey}`
    if (autoCopyAttemptsRef.current.has(attemptKey)) return
    autoCopyAttemptsRef.current.add(attemptKey)

    const uid = user.uid
    const monthKey = selectedMonthKey
    if (action === 'mark') {
      Promise.resolve()
        .then(() => userSettingsService.updateSettings(uid, { budgetAutoCopiedMonths: { [monthKey]: true } }))
        .catch((err) => {
          autoCopyAttemptsRef.current.delete(attemptKey)
          reportAppError('budget.markBudgetMonth', err)
        })
      return
    }
    const fromMonthKey = getPreviousMonthKey(selectedYear, selectedMonth)
    Promise.resolve()
      .then(() => budgetService.getBudgetsForMonth(uid, fromMonthKey))
      .then(async (prevBudgets) => {
        const { copies } = buildBudgetCopies(Array.isArray(prevBudgets) ? prevBudgets : [], { categories })
        // Nothing to copy: leave the month unmarked so budgets added to last month later still count.
        if (copies.length === 0) return
        const { copied = 0 } = (await budgetService.autoCopyBudgets({ monthKey, budgets: copies }, uid)) || {}
        if (copied > 0) setBudgetAutoCopy({ monthKey, fromMonthKey, copied })
      })
      .catch((err) => {
        autoCopyAttemptsRef.current.delete(attemptKey)
        reportAppError('budget.autoCopyBudgets', err)
      })
  }, [budgets.length, budgetsSyncedFor, categories, dataReady, deletionPending, monthAlreadyAutoCopied, repeatBudgets, selectedMonth, selectedMonthKey, selectedYear, serverDataReady, settingsReadyFromServer, user?.uid])

  // Starter categories: seeded once for a brand-new account (no categories, expenses or
  // income, never seeded before). The marker is synced, so deleting them never re-seeds.
  const starterCategoriesSeeded = Boolean(userSettings?.starterCategoriesSeededAt)
  useEffect(() => {
    if (!user?.uid || deletionPending || !dataReady || !serverDataReady || !settingsReadyFromServer) return
    if (starterCategoriesSeeded || categories.length > 0 || expenses.length > 0 || incomes.length > 0) return
    const uid = user.uid
    if (starterSeedAttemptedRef.current.has(uid)) return
    starterSeedAttemptedRef.current.add(uid)

    Promise.resolve()
      .then(() => categoryService.seedStarterCategories(STARTER_CATEGORIES, uid))
      .catch((err) => {
        starterSeedAttemptedRef.current.delete(uid)
        reportAppError('budget.seedStarterCategories', err)
      })
  }, [categories.length, dataReady, deletionPending, expenses.length, incomes.length, serverDataReady, settingsReadyFromServer, starterCategoriesSeeded, user?.uid])

  useEffect(() => {
    previousMonthBudgetCountsRef.current = new Map()
  }, [user?.uid])

  // New month with no budgets yet: look up (once per month) how many budgets last month had,
  // so the app can offer to copy them forward (only when budgets do not repeat automatically).
  const offerBudgetCopy = !repeatBudgets || settingsFailed
  useEffect(() => {
    if (!offerBudgetCopy) return undefined
    if (!user?.uid || deletionPending || !dataReady || budgetsLoadedFor !== selectedMonthKey || budgets.length > 0) return undefined
    const now = new Date()
    if (selectedYear !== now.getFullYear() || selectedMonth !== now.getMonth()) return undefined

    const monthKey = selectedMonthKey
    const cache = previousMonthBudgetCountsRef.current
    if (cache.has(monthKey)) {
      const count = cache.get(monthKey)
      if (typeof count === 'number') setPreviousMonthBudgets({ monthKey, count })
      return undefined
    }

    // The state is keyed by monthKey, so a result that lands after this effect re-ran is still
    // valid; only a result for a previous user (cache was replaced) is dropped. Wrapped in a
    // promise so a synchronous throw can never escape the effect.
    cache.set(monthKey, null)
    const uid = user.uid
    const prevMonthKey = getPreviousMonthKey(selectedYear, selectedMonth)
    Promise.resolve()
      .then(() => budgetService.getBudgetsForMonth(uid, prevMonthKey))
      .then((items) => {
        const count = (Array.isArray(items) ? items : []).filter((item) => moneyNumber(item.amount) > 0).length
        cache.set(monthKey, count)
        if (previousMonthBudgetCountsRef.current === cache) setPreviousMonthBudgets({ monthKey, count })
      })
      .catch((err) => {
        cache.delete(monthKey)
        reportAppError('budget.previousMonthBudgets', err)
      })
    return undefined
  }, [budgets.length, budgetsLoadedFor, dataReady, deletionPending, offerBudgetCopy, selectedMonth, selectedMonthKey, selectedYear, user?.uid])

  // With "Repeat budgets monthly" on, empty months are filled automatically, so the
  // "copy last month" prompt is suppressed (unless settings could not be loaded).
  const previousMonthBudgetCount = !offerBudgetCopy || previousMonthBudgets.monthKey !== selectedMonthKey
    ? 0
    : previousMonthBudgets.count

  const ensureSubscriptionCategory = useCallback(async () => {
    const existingCategory = categories.some((category) => SUBSCRIPTION_CATEGORY_NAMES.has(normalizeCategoryName(category.name)))
    if (!existingCategory && user) {
      await categoryService.addCategory({
        name: 'Subscription',
        description: 'Recurring memberships and services'
      }, user.uid)
    }
  }, [categories, normalizeCategoryName, user])

  const addWallet = useCallback(async (wallet) => {
    if (!user) return

    const tempId = `temp-${Date.now()}`
    const tempWallet = {
      id: tempId,
      name: wallet.name,
      description: wallet.description || '',
      accountType: wallet.accountType || 'cash',
      startingBalance: wallet.startingBalance || 0,
      creditLimit: wallet.creditLimit || null,
      creditAlertPercent: wallet.creditAlertPercent || null,
      creditApr: wallet.creditApr || null,
      creditMinimumPayment: wallet.creditMinimumPayment || null,
      currency: wallet.currency,
      userId: user.uid,
      createdAt: new Date()
    }

    setWallets((prev) => [tempWallet, ...prev])

    return runAction('budget.addWallet', async () => {
      try {
        return await walletService.addWallet(wallet, user.uid)
      } finally {
        setWallets((prev) => prev.filter((entry) => entry.id !== tempId))
      }
    })
  }, [user])

  const deleteWallet = useCallback(async (id) => {
    return runAction('budget.deleteWallet', async () => {
      if ([...incomes, ...expenses, ...subscriptions, ...recurringIncomes].some((entry) => entry.walletId === id)
        || transfers.some((entry) => entry.fromWalletId === id || entry.toWalletId === id)) {
        throw new Error('This account has linked records. Reassign or remove those records before deleting the account.')
      }
      await walletService.deleteWallet(id)
    })
  }, [incomes, expenses, subscriptions, recurringIncomes, transfers])

  const editWallet = useCallback((wallet) => {
    setEditingWallet(wallet)
  }, [])

  const updateWallet = useCallback(async (updatedWallet) => {
    return runAction('budget.updateWallet', async () => {
      const { id, ...updates } = updatedWallet
      await walletService.updateWallet(id, updates)
      setEditingWallet((current) => (current?.id === id ? null : current))
    })
  }, [])

  const deleteCategory = useCallback(async (id) => {
    return runAction('budget.deleteCategory', async () => {
      const categoryToDelete = categories.find((category) => category.id === id)
      const categoryName = categoryToDelete?.name || ''
      const linkedExpenses = expenses.filter((expense) => expense.categoryId === id || expense.category === categoryName)

      if (linkedExpenses.length > 0) {
        await expenseService.updateExpensesBatch(
          linkedExpenses.map((expense) => ({ id: expense.id, updates: { category: '', categoryId: null } }))
        )
      }

      if (user?.uid) {
        await budgetService.deleteBudgetsByCategory(user.uid, id)
      }

      await categoryService.deleteCategory(id)
      setEditingCategory((current) => (current?.id === id ? null : current))
    })
  }, [categories, expenses, user?.uid])

  const editCategory = useCallback((category) => {
    setEditingCategory(category)
  }, [])

  const updateCategory = useCallback(async (updatedCategory) => {
    return runAction('budget.updateCategory', async () => {
      const nextName = normalizeCategoryName(updatedCategory?.name)
      if (!nextName) throw new Error('Category name is required')

      const alreadyExists = categories.some((category) => category.id !== updatedCategory.id && normalizeCategoryName(category.name) === nextName)
      if (alreadyExists) throw new Error('A category with that name already exists')

      const previousCategory = categories.find((category) => category.id === updatedCategory.id)
      const { id, ...updates } = updatedCategory
      await categoryService.updateCategory(id, updates)

      const previousName = previousCategory?.name || ''
      const nextDisplayName = updatedCategory.name

      if (previousName && previousName !== nextDisplayName) {
        const linkedExpenses = expenses.filter((expense) => !expense.categoryId && expense.category === previousName)
        if (linkedExpenses.length > 0) {
          await expenseService.updateExpensesBatch(
            linkedExpenses.map((expense) => ({ id: expense.id, updates: { category: '', categoryId: id } }))
          )
        }
      }

      setEditingCategory((current) => (current?.id === id ? null : current))
    })
  }, [categories, expenses, normalizeCategoryName])

  const addSubscription = useCallback(async (subscription) => {
    if (!user) return

    return runAction('budget.addSubscription', async () => {
      if (!isPro) throw new Error('Subscriptions are part of Pitaka Pro')
      await ensureSubscriptionCategory()
      return await subscriptionService.addSubscription({
        ...subscription,
        category: 'Subscription',
        lastPostedDate: null,
        nextDueDate: getFirstOccurrence(subscription) || normalizeDateKey(subscription.startDate)
      }, user.uid)
    })
  }, [ensureSubscriptionCategory, isPro, normalizeDateKey, user])

  const editSubscription = useCallback((subscription) => {
    setEditingSubscription(subscription)
  }, [])

  const updateSubscription = useCallback(async (updatedSubscription) => {
    return runAction('budget.updateSubscription', async () => {
      if (!isPro) throw new Error('Subscriptions are part of Pitaka Pro')
      await ensureSubscriptionCategory()
      const { id, ...updates } = updatedSubscription
      const scheduleChanged = (
        editingSubscription?.startDate !== updates.startDate ||
        editingSubscription?.intervalType !== updates.intervalType ||
        Number(editingSubscription?.customIntervalDays || 0) !== Number(updates.customIntervalDays || 0)
      )

      const lastPostedDate = (subscriptions.find((entry) => entry.id === id) || editingSubscription)?.lastPostedDate || null

      await subscriptionService.updateSubscription(id, {
        ...updates,
        category: 'Subscription',
        ...(scheduleChanged
          ? {
              lastPostedDate,
              nextDueDate: getRescheduledNextDueDate({ ...updates, lastPostedDate }, formatLocalDateKey(new Date()))
            }
          : {})
      })
      setEditingSubscription((current) => (current?.id === id ? null : current))
    })
  }, [editingSubscription, ensureSubscriptionCategory, isPro, subscriptions])

  const deleteSubscription = useCallback(async (id) => {
    return runAction('budget.deleteSubscription', async () => {
      await subscriptionService.deleteSubscription(id)
      setEditingSubscription((current) => (current?.id === id ? null : current))
    })
  }, [])

  const postSubscriptionBill = useCallback(async (subscriptionOrId) => {
    return runAction('budget.postSubscriptionBill', async () => {
      if (!user) throw new Error('Please sign in to post a bill')

      const subscriptionId = typeof subscriptionOrId === 'object' ? subscriptionOrId?.id : subscriptionOrId
      const subscription = subscriptions.find((entry) => entry.id === subscriptionId)
      if (!subscription) throw new Error('Subscription not found')

      const dueDate = getManualPostDueDate(subscription, formatLocalDateKey(new Date()))
      if (!dueDate) throw new Error('Subscription is missing a valid due date')

      const alreadyPosted = expenses.some((expense) => expense.subscriptionId === subscriptionId && normalizeDateKey(expense.date) === dueDate)
      if (alreadyPosted) throw new Error('This bill has already been posted')

      await ensureSubscriptionCategory()
      await expenseService.addExpense({
        description: subscription.name,
        amount: parseFloat(subscription.amount || 0),
        date: dueDate,
        walletId: subscription.walletId || null,
        currency: subscription.currency || null,
        subscriptionId: subscription.id,
        postingSource: 'manual-post-bill'
      }, user.uid)

      await subscriptionService.updateSubscription(subscription.id, {
        lastPostedDate: dueDate,
        nextDueDate: getNextOccurrenceAfter(subscription, dueDate)
      })
    })
  }, [ensureSubscriptionCategory, expenses, normalizeDateKey, subscriptions, user])

  const postRecurringIncome = useCallback(async (recurringIncomeOrId) => {
    return runAction('budget.postRecurringIncome', async () => {
      if (!user) throw new Error('Please sign in to post recurring income')

      const recurringIncomeId = typeof recurringIncomeOrId === 'object' ? recurringIncomeOrId?.id : recurringIncomeOrId
      const recurringIncome = recurringIncomes.find((entry) => entry.id === recurringIncomeId)
      if (!recurringIncome) throw new Error('Recurring income not found')

      const dueDate = getManualPostDueDate(recurringIncome, formatLocalDateKey(new Date()))
      if (!dueDate) throw new Error('Recurring income is missing a valid due date')

      const alreadyPosted = incomes.some((income) => income.recurringIncomeId === recurringIncomeId && normalizeDateKey(income.date) === dueDate)
      if (alreadyPosted) throw new Error('This recurring income has already been posted')

      await incomeService.addIncome({
        source: recurringIncome.source,
        amount: parseFloat(recurringIncome.amount || 0),
        date: dueDate,
        walletId: recurringIncome.walletId || null,
        currency: recurringIncome.currency || null,
        recurringIncomeId: recurringIncome.id,
        postingSource: 'manual-post-schedule'
      }, user.uid)

      await recurringIncomeService.updateRecurringIncome(recurringIncome.id, {
        lastPostedDate: dueDate,
        nextDueDate: getNextOccurrenceAfter(recurringIncome, dueDate)
      })
    })
  }, [incomes, normalizeDateKey, recurringIncomes, user])

  // Auto-post every missed occurrence (see getDueOccurrences) only on server-confirmed data,
  // writing the posts and the schedule advance in one batch that never overwrites existing records.
  useEffect(() => {
    if (!user || deletionPending || !dataReady || !serverDataReady || !isPro || subscriptions.length === 0) return

    const todayKey = formatLocalDateKey(new Date())

    subscriptions.forEach((subscription) => {
      if (!subscription?.id || subscription.isActive === false) return
      if (processingSubscriptionsRef.current.has(subscription.id)) return

      const dueDates = getDueOccurrences(subscription, todayKey)
      if (dueDates.length === 0) return

      const postedDates = new Set(
        expenses
          .filter((expense) => expense.subscriptionId === subscription.id)
          .map((expense) => normalizeDateKey(expense.date))
      )
      const datesToPost = dueDates.filter((date) => !postedDates.has(date))
      const lastDueDate = dueDates[dueDates.length - 1]

      processingSubscriptionsRef.current.add(subscription.id)

      Promise.resolve()
        .then(async () => {
          if (datesToPost.length > 0) await ensureSubscriptionCategory()
          await expenseService.autoPostSubscriptionBills({
            subscriptionId: subscription.id,
            expenses: datesToPost.map((date) => ({
              description: subscription.name,
              amount: moneyNumber(subscription.amount),
              date,
              walletId: subscription.walletId || null,
              currency: subscription.currency || null
            })),
            scheduleUpdates: {
              lastPostedDate: lastDueDate,
              nextDueDate: getNextOccurrenceAfter(subscription, lastDueDate)
            }
          }, user.uid)
        })
        .catch((err) => {
          console.error('Failed to auto-process subscription:', err)
          setError(err.message)
        })
        .finally(() => {
          processingSubscriptionsRef.current.delete(subscription.id)
        })
    })
  }, [ensureSubscriptionCategory, expenses, isPro, normalizeDateKey, subscriptions, user, deletionPending, dataReady, serverDataReady])

  useEffect(() => {
    if (!user || deletionPending || !dataReady || !serverDataReady || recurringIncomes.length === 0 || !enableRecurringIncomes) return

    const todayKey = formatLocalDateKey(new Date())

    recurringIncomes.forEach((recurringIncome) => {
      if (!recurringIncome?.id || recurringIncome.isActive === false) return
      if (processingRecurringIncomesRef.current.has(recurringIncome.id)) return

      const dueDates = getDueOccurrences(recurringIncome, todayKey)
      if (dueDates.length === 0) return

      const postedDates = new Set(
        incomes
          .filter((income) => income.recurringIncomeId === recurringIncome.id)
          .map((income) => normalizeDateKey(income.date))
      )
      const datesToPost = dueDates.filter((date) => !postedDates.has(date))
      const lastDueDate = dueDates[dueDates.length - 1]

      processingRecurringIncomesRef.current.add(recurringIncome.id)

      Promise.resolve()
        .then(() => incomeService.autoPostRecurringIncomes({
          recurringIncomeId: recurringIncome.id,
          incomes: datesToPost.map((date) => ({
            source: recurringIncome.source,
            amount: moneyNumber(recurringIncome.amount),
            date,
            walletId: recurringIncome.walletId || null,
            currency: recurringIncome.currency || null
          })),
          scheduleUpdates: {
            lastPostedDate: lastDueDate,
            nextDueDate: getNextOccurrenceAfter(recurringIncome, lastDueDate)
          }
        }, user.uid))
        .catch((err) => {
          console.error('Failed to auto-process recurring income:', err)
          setError(err.message)
        })
        .finally(() => {
          processingRecurringIncomesRef.current.delete(recurringIncome.id)
        })
    })
  }, [incomes, normalizeDateKey, recurringIncomes, user, enableRecurringIncomes, deletionPending, dataReady, serverDataReady])

  const addTransfer = useCallback(async (transfer) => {
    if (!user) return

    return runAction('budget.addTransfer', async () => {
      return await transferService.addTransfer(transfer, user.uid)
    })
  }, [user])

  const updateTransfer = useCallback(async (transferId, updates) => {
    return runAction('budget.updateTransfer', async () => {
      await transferService.updateTransfer(transferId, updates)
    })
  }, [])

  const deleteTransfer = useCallback(async (transferId) => {
    return runAction('budget.deleteTransfer', async () => {
      const target = transfers.find((entry) => entry.id === transferId)
      const type = target ? getTransferType(target) : 'transfer'
      const amount = moneyNumber(target?.amount)
      if (type === 'savingsContribution' && target.toSavingsId) {
        const goal = savings.find((entry) => entry.id === target.toSavingsId)
        if (goal && amount > 0) {
          // After withdrawals the goal can hold less than this contribution; removing it would
          // make the goal negative, which the rules reject (and offline would show until rolled back).
          if (!goalCanCover(goal.currentAmount, amount)) {
            throw new Error('This goal has less saved than this contribution. Delete the withdrawal first.')
          }
          await transferService.deleteWalletToSavingsTransfer({
            transferId,
            savingsId: target.toSavingsId,
            amount,
            currentAmount: moneyNumber(goal.currentAmount)
          })
          return
        }
      }
      // Deleting a withdrawal puts the money back into its goal (when the goal still exists).
      if (type === 'savingsWithdrawal' && target.fromSavingsId) {
        const goalExists = savings.some((entry) => entry.id === target.fromSavingsId)
        if (goalExists && amount > 0) {
          await transferService.deleteSavingsWithdrawalTransfer({
            transferId,
            savingsId: target.fromSavingsId,
            amount
          })
          return
        }
      }
      await transferService.deleteTransfer(transferId)
    })
  }, [savings, transfers])

  const addInvestment = useCallback(async (investment) => {
    if (!user) return

    return runAction('budget.addInvestment', async () => {
      return await investmentService.addInvestment(investment, user.uid)
    })
  }, [user])

  const updateInvestment = useCallback(async (investmentId, updates) => {
    return runAction('budget.updateInvestment', async () => {
      await investmentService.updateInvestment(investmentId, updates)
    })
  }, [])

  const deleteInvestment = useCallback(async (investmentId) => {
    return runAction('budget.deleteInvestment', async () => {
      await investmentService.deleteInvestment(investmentId)
    })
  }, [])

  const filteredIncomes = useMemo(() => (
    incomes.filter((income) => {
      const date = parseLocalDate(income.date)
      if (!date) return false
      return timePeriod === 'yearly'
        ? date.getFullYear() === selectedYear
        : (date.getMonth() === selectedMonth && date.getFullYear() === selectedYear)
    })
  ), [incomes, timePeriod, selectedMonth, selectedYear])

  const filteredExpenses = useMemo(() => (
    visibleExpenses.filter((expense) => {
      const date = parseLocalDate(expense.date)
      if (!date) return false
      return timePeriod === 'yearly'
        ? date.getFullYear() === selectedYear
        : (date.getMonth() === selectedMonth && date.getFullYear() === selectedYear)
    })
  ), [visibleExpenses, timePeriod, selectedMonth, selectedYear])

  const totalIncome = useMemo(() => (
    filteredIncomes.reduce((sum, income) => sum + parseFloat(income.amount || 0), 0)
  ), [filteredIncomes])

  const totalExpenses = useMemo(() => (
    filteredExpenses.reduce((sum, expense) => sum + parseFloat(expense.amount || 0), 0)
  ), [filteredExpenses])

  const totalSavings = useMemo(() => (
    savings.reduce((sum, saving) => sum + parseFloat(saving.currentAmount || 0), 0)
  ), [savings])

  const totalInvestments = useMemo(() => (
    investments.reduce((sum, investment) => (
      sum + ((parseFloat(investment.quantity || 0) || 0) * Number(investment.currentValue ?? investment.purchasePrice ?? 0))
    ), 0)
  ), [investments])

  const netIncome = useMemo(() => totalIncome - totalExpenses, [totalIncome, totalExpenses])

  const expenseCategories = useMemo(() => {
    const expenseCategoryNames = [
      ...(categories || []).map((category) => category.name),
      ...visibleExpenses.map((expense) => expense.category).filter(Boolean)
    ]
    return [...new Set(expenseCategoryNames)]
  }, [categories, visibleExpenses])

  const expensesByCategory = useMemo(() => {
    const totalsByCategory = new Map()
    for (const expense of filteredExpenses) {
      const key = expense.category || ''
      totalsByCategory.set(key, (totalsByCategory.get(key) || 0) + parseFloat(expense.amount || 0))
    }
    return expenseCategories.map((categoryName) => {
      const name = categoryName || 'Uncategorized'
      const total = totalsByCategory.get(categoryName || '') || 0
      const percentage = totalExpenses > 0 ? (total / totalExpenses * 100).toFixed(1) : 0
      return { category: name, total, percentage }
    })
  }, [expenseCategories, filteredExpenses, totalExpenses])

  const walletBalances = useMemo(() => (
    computeWalletBalances(wallets, { incomes, expenses: visibleExpenses, transfers })
  ), [wallets, incomes, visibleExpenses, transfers])

  // Budgets are monthly, so spending is always measured for the selected month (even in the yearly view)
  const selectedMonthExpenses = useMemo(() => (
    visibleExpenses.filter((expense) => {
      const date = parseLocalDate(expense.date)
      return !!date && date.getMonth() === selectedMonth && date.getFullYear() === selectedYear
    })
  ), [visibleExpenses, selectedMonth, selectedYear])

  const categoryBudgets = useMemo(() => (
    categories.map((category) => {
      const matchingBudget = budgets.find((budget) => budget.categoryId === category.id)
      const currency = matchingBudget?.currency || 'PHP'
      const spent = getBudgetSpending(category, selectedMonthExpenses, wallets, currency)
      const amount = parseFloat(matchingBudget?.amount || 0)
      const carryover = parseFloat(matchingBudget?.carryover || 0)
      const spentCents = toCents(spent)
      const effectiveCents = toCents(amount) + toCents(carryover)
      const remainingCents = effectiveCents - spentCents
      const effectiveAmount = fromCents(effectiveCents)
      const hasBudget = effectiveCents > 0
      const utilization = hasBudget ? (spentCents / effectiveCents) * 100 : 0
      const now = new Date()
      const daysRemaining = selectedYear === now.getFullYear() && selectedMonth === now.getMonth()
        ? new Date(selectedYear, selectedMonth + 1, 0).getDate() - now.getDate() + 1
        : null
      return {
        categoryId: category.id,
        categoryName: category.name,
        currency,
        budgetId: matchingBudget?.id || null,
        amount,
        carryover,
        effectiveAmount,
        spent,
        hasBudget,
        utilization,
        remaining: hasBudget ? fromCents(remainingCents) : null,
        dailyAllowance: hasBudget && daysRemaining ? fromCents(Math.max(remainingCents, 0)) / daysRemaining : null,
        status: !hasBudget ? 'unset' : utilization >= 100 ? 'over' : utilization >= 80 ? 'warning' : 'healthy'
      }
    })
  ), [budgets, categories, selectedMonthExpenses, wallets, selectedMonth, selectedYear])

  const netWorthSummary = useMemo(() => {
    const walletTotals = summarizeByCurrency(
      walletBalances,
      (wallet) => parseFloat(wallet.balance || 0),
      (wallet) => wallet.currency || 'PHP'
    )
    const savingsTotals = summarizeByCurrency(
      savings,
      (goal) => parseFloat(goal.currentAmount || 0),
      (goal) => goal.currency || 'PHP'
    )
    const investmentTotals = summarizeByCurrency(
      investments,
      (investment) => (parseFloat(investment.quantity || 0) || 0) * Number(investment.currentValue ?? investment.purchasePrice ?? 0),
      (investment) => investment.currency || 'PHP'
    )

    const merged = new Map()
    ;[walletTotals, savingsTotals, investmentTotals].forEach((summary) => {
      summary.forEach(({ currency, total }) => {
        merged.set(currency, (merged.get(currency) || 0) + total)
      })
    })

    return Array.from(merged.entries()).map(([currency, total]) => ({ currency, total }))
  }, [investments, savings, walletBalances])

  const totalNetWorth = useMemo(() => (
    netWorthSummary.reduce((sum, entry) => sum + Number(entry.total || 0), 0)
  ), [netWorthSummary])

  useEffect(() => {
    if (!user || !userProfile || deletionPending || !dataReady || loading || syncState.isFromCache || syncState.hasPendingWrites || !isAppActive || netWorthSummary.length !== 1) return

    const monthKey = getMonthKey(new Date().getFullYear(), new Date().getMonth())
    const currency = netWorthSummary[0].currency
    const total = Math.round(netWorthSummary[0].total * 100) / 100
    const savedSnapshot = netWorthSnapshots.find((snapshot) => snapshot.monthKey === monthKey)
    // Acknowledging this write also updates syncState; do not write the same value again.
    if (savedSnapshot?.currency === currency && Number(savedSnapshot.total) === total) return

    // Balances are current: browsing an older month must never rewrite its history.
    netWorthSnapshotService.upsertSnapshot({
      monthKey,
      currency,
      total
    }, user.uid).catch((err) => {
      console.error('Failed to save net worth snapshot:', err)
    })
  }, [netWorthSummary, netWorthSnapshots, user, userProfile, dataReady, loading, syncState.isFromCache, syncState.hasPendingWrites, isAppActive, deletionPending])

  const creditCardSummaries = useMemo(() => (
    walletBalances
      .filter((wallet) => wallet.accountType === 'credit')
      .map((wallet) => {
        const creditLimit = parseFloat(wallet.creditLimit || 0)
        const spent = Math.max(parseFloat(wallet.balance || 0) * -1, 0)
        const available = creditLimit > 0 ? creditLimit - spent : 0
        const utilization = creditLimit > 0 ? (spent / creditLimit) * 100 : 0
        const alertPercent = parseFloat(wallet.creditAlertPercent || 80)
        const apr = parseFloat(wallet.creditApr || 0)
        const plannedPayment = parseFloat(wallet.creditMinimumPayment || 0)

        let status = 'ok'
        if (creditLimit > 0 && utilization >= 100) status = 'maxed'
        else if (creditLimit > 0 && utilization >= alertPercent) status = 'warning'

        let payoffMonths = null
        let payoffInterest = 0
        if (spent > 0 && plannedPayment > 0) {
          const monthlyRate = Math.max(apr, 0) / 100 / 12
          let balance = spent
          payoffMonths = 0

          while (balance > 0.01 && payoffMonths < 600) {
            const interest = balance * monthlyRate
            payoffInterest += interest
            balance = balance + interest - plannedPayment
            payoffMonths++
            if (plannedPayment <= interest) {
              payoffMonths = null
              payoffInterest = 0
              break
            }
          }
          if (balance > 0.01) {
            payoffMonths = null
            payoffInterest = 0
          }
        }

        return {
          ...wallet,
          creditLimit,
          spent,
          available,
          utilization,
          alertPercent,
          apr,
          plannedPayment,
          payoffMonths,
          payoffInterest,
          status
        }
      })
      .sort((a, b) => b.utilization - a.utilization)
  ), [walletBalances])

  const liveSummary = useMemo(() => ({
    totalIncome,
    totalExpenses,
    totalSavings,
    totalInvestments,
    netIncome,
    expensesByCategory,
    walletBalances,
    creditCardSummaries,
    savedAt: Date.now()
  }), [totalIncome, totalExpenses, totalSavings, totalInvestments, netIncome, expensesByCategory, walletBalances, creditCardSummaries])

  useEffect(() => {
    // Only cache once live data has loaded; otherwise an all-zero summary would overwrite the cache
    if (typeof window === 'undefined' || !user?.uid || loading || !dataReady) return

    try {
      const cacheKey = getSummaryCacheKey(user.uid, timePeriod, selectedYear, selectedMonth)
      window.localStorage.setItem(cacheKey, JSON.stringify(liveSummary))
      setCachedSummary(liveSummary)
    } catch {
      // Ignore cache write failures.
    }
  }, [user?.uid, timePeriod, selectedYear, selectedMonth, loading, dataReady, liveSummary])



  const shouldUseCachedSummary = loading && !!cachedSummary
  const effectiveExpensesByCategory = shouldUseCachedSummary ? (cachedSummary.expensesByCategory || []) : expensesByCategory
  const effectiveWalletBalances = shouldUseCachedSummary ? (cachedSummary.walletBalances || []) : walletBalances
  const effectiveCreditCardSummaries = shouldUseCachedSummary ? (cachedSummary.creditCardSummaries || []) : creditCardSummaries
  const effectiveTotalIncome = shouldUseCachedSummary ? Number(cachedSummary.totalIncome || 0) : totalIncome
  const effectiveTotalExpenses = shouldUseCachedSummary ? Number(cachedSummary.totalExpenses || 0) : totalExpenses
  const effectiveTotalSavings = shouldUseCachedSummary ? Number(cachedSummary.totalSavings || 0) : totalSavings
  const effectiveTotalInvestments = shouldUseCachedSummary ? Number(cachedSummary.totalInvestments || 0) : totalInvestments
  const effectiveNetIncome = shouldUseCachedSummary ? Number(cachedSummary.netIncome || 0) : netIncome

  return {
    incomes,
    recurringIncomes,
    expenses: visibleExpenses,
    savings,
    categories,
    budgets,
    categoryBudgets,
    wallets,
    subscriptions,
    netWorthSnapshots,

    transfers,
    investments,
    walletBalances: effectiveWalletBalances,
    creditCardSummaries: effectiveCreditCardSummaries,
    selectedMonth,
    selectedYear,
    editingIncome,
    editingRecurringIncome,
    editingExpense,
    editingSavings,
    editingCategory,
    editingWallet,
    editingSubscription,
    timePeriod,
    filteredIncomes,
    filteredExpenses,
    totalIncome: effectiveTotalIncome,
    totalExpenses: effectiveTotalExpenses,
    totalSavings: effectiveTotalSavings,
    totalInvestments: effectiveTotalInvestments,
    netWorthSummary,
    totalNetWorth,
    netIncome: effectiveNetIncome,
    expensesByCategory: effectiveExpensesByCategory,
    loading,
    error,
    clearError,
    syncState,
    previousMonthBudgetCount,
    userSettings,
    repeatBudgets,
    budgetAutoCopy,
    starterCategoriesSeeded,

    setSelectedMonth,
    setSelectedYear,
    setTimePeriod,
    setRepeatBudgets,
    updateUserSettings,
    dismissBudgetAutoCopy,
    reconcileWallet,
    withdrawFromSavings,
    addIncome,
    addRecurringIncome,
    addExpense,
    addSavings,
    addCategory,
    upsertBudget,
    copyPreviousMonthBudgets,
    getAllBudgets,
    addWallet,
    addSubscription,
    postSubscriptionBill,
    postRecurringIncome,
    addTransfer,
    addInvestment,
    deleteIncome,
    deleteRecurringIncome,
    deleteExpense,
    deleteSavings,
    deleteCategory,
    deleteBudget,
    deleteWallet,
    deleteSubscription,
    deleteTransfer,
    deleteInvestment,
    restoreIncome,
    restoreExpense,
    restoreTransfer,
    editIncome,
    editRecurringIncome,
    updateIncome,
    updateRecurringIncome,
    editExpense,
    updateExpense,
    editSavings,
    updateSavings,
    addToSavingsGoal,
    editCategory,
    updateCategory,
    editWallet,
    editSubscription,
    updateWallet,
    updateSubscription,
    updateTransfer,
    updateInvestment
  }
}
