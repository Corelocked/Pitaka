import { Suspense, lazy, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { FirebaseContext } from './contexts/FirebaseContext'
import { useConfirm } from './contexts/useConfirm'
import { STARTER_CATEGORIES, useBudget } from './hooks/useBudget'
import { useDashboardWidgets } from './hooks/useDashboardWidgets'
import { useReminders } from './hooks/useReminders'
import AppNavigation from './components/AppNavigation'
import Toast from './components/Toast'
import SectionFallback from './components/SectionFallback'
import PublicRouter from './components/PublicRouter'
// Imported here although only lazy screens use it: Redesign.css and FinanceWorkspace.css must come after it.
import './components/DashboardInsights.css'
import ErrorBoundary from './components/ErrorBoundary'
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ExpenseIcon,
  IncomeIcon,
  TransferIcon
} from './components/Icons'
import { DEFAULT_CURRENCY, formatCurrencySummary, summarizeByCurrency } from './utils/currency'
import { getLocalDateInputValue, parseLocalDate } from './utils/date'
import { reportAppError } from './utils/errorReporting'
import { loadFirestoreServices } from './services/firestoreServices'
import { getPrimaryDestination } from './utils/navigation'
import { getTransferType } from './utils/transactions'
import { PUBLIC_PAGES, PRIVATE_PATHS, pageMetadata, pageSchema, NOINDEX_ROBOTS } from './content/site.mjs'
import { applySeo, setStructuredData, removeStructuredData } from './utils/seo'
import {
  AUTHENTICATED_VIEW_PATHS,
  VIEW_META,
  createDashboardPreset,
  normalizePathname,
  resolveAuthenticatedViewFromPath,
  resolveDashboardLayout
} from './config/appRoutes'

// Signed-out visitors never download the signed-in screens. The dashboard and entry sheet are
// needed right after sign-in, so they are requested early (see preloadSignedInUi) instead of on render.
const loadDashboard = () => import('./components/Dashboard')
const loadBottomSheet = () => import('./components/AppBottomSheet')
const Dashboard = lazy(loadDashboard)
const AppBottomSheet = lazy(loadBottomSheet)

function preloadSignedInUi() {
  // A failed preload is retried or reported when the component renders.
  loadDashboard().catch(() => {})
  loadBottomSheet().catch(() => {})
  loadFirestoreServices().catch(() => {})
}

// Returning users have a cached summary (cleared on sign-out): fetch their screens while
// Firebase is still restoring the session.
function hasCachedSession() {
  try {
    return Object.keys(window.localStorage).some((key) => key.startsWith('pitaka.summaryCache:'))
  } catch {
    return false
  }
}

if (typeof window !== 'undefined' && hasCachedSession()) preloadSignedInUi()

const DeleteAccount = lazy(() => import('./components/DeleteAccount'))
const PlanHub = lazy(() => import('./components/PlanHub'))
const TransactionFeed = lazy(() => import('./components/TransactionFeed'))
const AccountsScreen = lazy(() => import('./screens/AccountsScreen'))
const SavingsScreen = lazy(() => import('./screens/SavingsScreen'))
const InvestmentsScreen = lazy(() => import('./screens/InvestmentsScreen'))
const CategoriesScreen = lazy(() => import('./screens/CategoriesScreen'))
const SubscriptionsScreen = lazy(() => import('./screens/SubscriptionsScreen'))
const RecurringIncomeScreen = lazy(() => import('./screens/RecurringIncomeScreen'))
const ProScreen = lazy(() => import('./screens/ProScreen'))
const SettingsScreen = lazy(() => import('./screens/SettingsScreen'))
const AndroidAppScreen = lazy(() => import('./screens/InfoScreens').then((m) => ({ default: m.AndroidAppScreen })))
const ContactScreen = lazy(() => import('./screens/InfoScreens').then((m) => ({ default: m.ContactScreen })))
const PrivacyScreen = lazy(() => import('./screens/InfoScreens').then((m) => ({ default: m.PrivacyScreen })))

// Notices are a string or { message, actionText?, onAction? } (an action renders as a toast button).
let noticeSeq = 0
function normalizeNotice(value) {
  if (!value) return null
  if (typeof value === 'string') return { id: ++noticeSeq, message: value }
  if (typeof value === 'object' && value.message) {
    return {
      id: ++noticeSeq,
      message: String(value.message),
      actionText: typeof value.onAction === 'function' ? value.actionText : undefined,
      onAction: typeof value.onAction === 'function' ? value.onAction : undefined
    }
  }
  return null
}

// Starter categories added from an empty state. Offline, each write only resolves once the
// server acknowledges it, but it is queued locally right away, so don't wait longer than this.
const STARTER_CATEGORY_WAIT_MS = 4000

// Stable empty list for free users, so the reminders effect doesn't re-run on every render.
const NO_SUBSCRIPTIONS = []

const normalizeCategoryName = (value) => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase()

function isCurrentPeriod({ selectedMonth, selectedYear, timePeriod }, now = new Date()) {
  if (selectedYear !== now.getFullYear()) return false
  return timePeriod === 'yearly' || selectedMonth === now.getMonth()
}

function safeStorageGet(key, fallback = null) {
  if (typeof window === 'undefined') return fallback
  try {
    return window.localStorage.getItem(key)
  } catch {
    return fallback
  }
}

function safeStorageSet(key, value) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // Ignore storage quota or restricted-mode errors.
  }
}

function ModernApp() {
  const { isAuthenticated, loading: authLoading, logout, user, userProfile, isPro } = useContext(FirebaseContext)
  const confirm = useConfirm()
  const isNativeMobileApp = Capacitor.getPlatform() === 'ios' || Capacitor.getPlatform() === 'android'

  const [publicPath, setPublicPath] = useState(() => (
    typeof window === 'undefined' ? '/' : (window.location.pathname || '/')
  ))
  const [currentView, setCurrentView] = useState(() => (
    typeof window === 'undefined'
      ? 'dashboard'
      : (resolveAuthenticatedViewFromPath(window.location.pathname) || 'dashboard')
  ))
  const [activityFilter, setActivityFilter] = useState({ category: '', walletId: '' })

  useEffect(() => {
    const path = normalizePathname(publicPath)
    if (!isAuthenticated && /^\/blogs?(\/|$)/.test(path)) return
    const metadata = isAuthenticated
      ? { ...pageMetadata(AUTHENTICATED_VIEW_PATHS[currentView] || path), title: `${VIEW_META[currentView]?.title || 'Account'} | Pitaka`, robots: NOINDEX_ROBOTS }
      : PUBLIC_PAGES[path] || PRIVATE_PATHS.includes(path) || ['/app', '/home'].includes(path)
        ? pageMetadata(path)
        : { title: 'Page Not Found | Pitaka', description: 'This Pitaka page could not be found.', path, robots: NOINDEX_ROBOTS }
    applySeo(metadata)
    if (!isAuthenticated && PUBLIC_PAGES[path]) setStructuredData('pitaka-page-schema', pageSchema(metadata))
    else removeStructuredData('pitaka-page-schema')
  }, [publicPath, currentView, isAuthenticated])

  useEffect(() => {
    if (isAuthenticated) preloadSignedInUi()
  }, [isAuthenticated])

  const pageHeadingRef = useRef(null)
  const previousViewRef = useRef(currentView)
  useEffect(() => {
    if (previousViewRef.current === currentView) return
    previousViewRef.current = currentView
    window.scrollTo({ top: 0, behavior: 'instant' })
    pageHeadingRef.current?.focus({ preventScroll: true })
  }, [currentView])

  useEffect(() => {
    if (userProfile?.deletionPending && currentView !== 'delete-account') setCurrentView('delete-account')
  }, [userProfile?.deletionPending, currentView])

  const budget = useBudget({
    enableInvestments: isPro,
    enableSubscriptions: isPro,
    enableRecurringIncomes: isPro
  })

  const {
    selectedMonth,
    selectedYear,
    timePeriod,
    setTimePeriod,
    expensesByCategory,
    filteredIncomes,
    filteredExpenses,
    recurringIncomes,
    categories,
    categoryBudgets,
    budgets,
    previousMonthBudgetCount,
    subscriptions,
    netWorthSnapshots,
    loading: budgetLoading,
    syncState,
    error,
    clearError,
    setSelectedMonth,
    setSelectedYear,
    addIncome,
    addRecurringIncome,
    addExpense,
    addSavings,
    addCategory,
    upsertBudget,
    copyPreviousMonthBudgets,
    getAllBudgets,
    addSubscription,
    postSubscriptionBill,
    postRecurringIncome,
    deleteIncome,
    deleteRecurringIncome,
    deleteExpense,
    deleteSavings,
    deleteCategory,
    deleteBudget,
    deleteSubscription,
    editIncome,
    editRecurringIncome,
    editExpense,
    editSavings,
    editCategory,
    editSubscription,
    walletBalances,
    creditCardSummaries,
    addWallet,
    deleteWallet,
    addTransfer,
    deleteTransfer,
    restoreIncome,
    restoreExpense,
    restoreTransfer,
    transfers,
    investments,
    savings,
    addInvestment,
    deleteInvestment,
    incomes,
    expenses,
    wallets,
    budgetAutoCopy,
    dismissBudgetAutoCopy,
    repeatBudgets,
    setRepeatBudgets,
  } = budget

  const [showBottomSheet, setShowBottomSheet] = useState(false)
  const [notice, setNoticeState] = useState(null)
  const setNotice = useCallback((value) => setNoticeState(normalizeNotice(value)), [])
  const clearNotice = useCallback(() => setNoticeState(null), [])
  const [bottomSheetContent, setBottomSheetContent] = useState(null)
  const bottomSheetRef = useRef(null)
  // AppBottomSheet installs its unsaved-changes guard here; backdrop, Escape and Android back use it.
  const sheetCloseGuardRef = useRef(null)
  const [lastImportBatch, setLastImportBatch] = useState([])
  const [restoringBackup, setRestoringBackup] = useState(false)
  const restoringBackupRef = useRef(false)
  const [deferredInstallPrompt, setDeferredInstallPrompt] = useState(null)
  const [billingStatus, setBillingStatus] = useState(null)
  const [privacyShieldEnabled, setPrivacyShieldEnabled] = useState(() => safeStorageGet('pitaka.privacyShield') !== 'off')
  const [notificationsEnabled, setNotificationsEnabled] = useState(() => safeStorageGet('pitaka.notifications') === 'on')
  const [requestingNotifications, setRequestingNotifications] = useState(false)
  const [notificationMessage, setNotificationMessage] = useState('')
  const [isInstalled, setIsInstalled] = useState(() => (
    typeof window !== 'undefined' &&
    (window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true)
  ))
  const [dashboardLayoutPreferences, setDashboardLayoutPreferences] = useState(() => {
    try {
      const raw = safeStorageGet('pitaka.dashboardLayouts')
      return raw ? JSON.parse(raw) : {}
    } catch {
      return {}
    }
  })
  const [themePreferences, setThemePreferences] = useState(() => {
    try {
      const raw = safeStorageGet('pitaka.themePreferences')
      return raw ? JSON.parse(raw) : {}
    } catch {
      return {}
    }
  })

  const dashboardLayout = resolveDashboardLayout(user?.uid && dashboardLayoutPreferences[user.uid])
  const dashboardPreset = useMemo(() => createDashboardPreset(dashboardLayout), [dashboardLayout])
  const themePreference = user?.uid && themePreferences[user.uid] ? themePreferences[user.uid] : 'system'

  const openBottomSheet = useCallback((content) => {
    setNoticeState(null)
    setBottomSheetContent(content)
    setShowBottomSheet(true)
  }, [])

  const closeBottomSheet = useCallback((message) => {
    const nextNotice = normalizeNotice(message)
    if (nextNotice) setNoticeState(nextNotice)
    setShowBottomSheet(false)
    setBottomSheetContent(null)
  }, [])

  const requestCloseSheet = useCallback(() => (
    sheetCloseGuardRef.current ? sheetCloseGuardRef.current() : closeBottomSheet()
  ), [closeBottomSheet])

  const runNoticeAction = useCallback(() => {
    const action = notice?.onAction
    const label = String(notice?.actionText || 'do that').toLowerCase()
    setNoticeState(null)
    if (!action) return
    Promise.resolve()
      .then(action)
      .catch((err) => {
        reportAppError('notice.action', err)
        setNoticeState(normalizeNotice(`Couldn't ${label}: ${err?.message || 'please try again.'}`))
      })
  }, [notice])

  const openCategorySheet = useCallback((category = null) => {
    editCategory(category)
    openBottomSheet('addCategory')
  }, [editCategory, openBottomSheet])

  const openSubscriptionSheet = useCallback((subscription = null) => {
    editSubscription(subscription)
    openBottomSheet('addSubscription')
  }, [editSubscription, openBottomSheet])

  useEffect(() => {
    const updatePrivacyShield = () => document.body.classList.toggle('privacy-shielded', privacyShieldEnabled && document.hidden)
    updatePrivacyShield()
    document.addEventListener('visibilitychange', updatePrivacyShield)
    return () => {
      document.removeEventListener('visibilitychange', updatePrivacyShield)
      document.body.classList.remove('privacy-shielded')
    }
  }, [privacyShieldEnabled])

  const handleQuickAction = useCallback((action) => {
    if (!action) return
    if (!isAuthenticated) {
      safeStorageSet('pitaka.pendingQuickAction', action)
      return
    }
    setCurrentView('dashboard')
    switch (action) {
      case 'income':
        editIncome(null)
        openBottomSheet('addIncome')
        break
      case 'expense':
        editExpense(null)
        openBottomSheet('addExpense')
        break
      case 'transfer':
        openBottomSheet('addTransfer')
        break
      case 'goal':
        editSavings(null)
        openBottomSheet('addSavings')
        break
      case 'subscription':
        if (isPro) openSubscriptionSheet()
        else setCurrentView('pro')
        break
      default:
        break
    }
  }, [editExpense, editIncome, editSavings, isAuthenticated, isPro, openBottomSheet, openSubscriptionSheet])

  const handleQuickActionRef = useRef(handleQuickAction)
  useEffect(() => {
    handleQuickActionRef.current = handleQuickAction
  }, [handleQuickAction])

  useDashboardWidgets({
    isAuthenticated: isAuthenticated && !userProfile?.deletionPending,
    selectedMonth,
    selectedYear,
    filteredIncomes,
    filteredExpenses,
    transfers,
    walletBalances,
    savings,
    expensesByCategory
  })

  const updateDashboardLayout = useCallback((layoutId) => {
    if (!user?.uid) return
    const resolvedLayoutId = resolveDashboardLayout(layoutId)
    setDashboardLayoutPreferences((current) => {
      const next = { ...current, [user.uid]: resolvedLayoutId }
      safeStorageSet('pitaka.dashboardLayouts', JSON.stringify(next))
      return next
    })
  }, [user?.uid])

  const updateThemePreference = useCallback((themeId) => {
    if (!user?.uid) return
    setThemePreferences((current) => {
      const next = { ...current, [user.uid]: themeId }
      safeStorageSet('pitaka.themePreferences', JSON.stringify(next))
      return next
    })
  }, [user?.uid])

  const deleteMany = useCallback(async (rows, deleteHandler) => {
    if (!Array.isArray(rows) || rows.length === 0 || typeof deleteHandler !== 'function') return
    const results = await Promise.allSettled(rows.map((row) => deleteHandler(row.id)))
    const failed = results.filter((r) => r.status === 'rejected').length
    if (failed > 0) {
      throw new Error(`Could not delete ${failed} of ${rows.length} selected items. Review your selection and try again.`)
    }
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const handleBeforeInstallPrompt = (event) => {
      event.preventDefault()
      setDeferredInstallPrompt(event)
    }
    const handleInstalled = () => {
      setIsInstalled(true)
      setDeferredInstallPrompt(null)
    }
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
    window.addEventListener('appinstalled', handleInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt)
      window.removeEventListener('appinstalled', handleInstalled)
    }
  }, [])

  useEffect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined') return undefined
    const systemAppearance = window.matchMedia('(prefers-color-scheme: dark)')
    const applyTheme = () => {
      const resolvedTheme = themePreference === 'system'
        ? (systemAppearance.matches ? 'dark' : 'light')
        : themePreference
      document.body.dataset.theme = resolvedTheme
      document.body.dataset.themePreference = themePreference
      document.documentElement.style.colorScheme = resolvedTheme
    }
    applyTheme()
    systemAppearance.addEventListener('change', applyTheme)
    return () => systemAppearance.removeEventListener('change', applyTheme)
  }, [themePreference])

  // Consume initial URL query params once and strip them so reloads don't re-trigger
  useEffect(() => {
    if (typeof window === 'undefined') return
    const params = new URLSearchParams(window.location.search)
    const view = params.get('view')
    const billing = params.get('billing')
    const quickAction = params.get('quickAction')

    let dirty = false
    if (view === 'pro') { setCurrentView('pro'); params.delete('view'); dirty = true }
    if (billing === 'success' || billing === 'cancelled') { setBillingStatus(billing); params.delete('billing'); dirty = true }
    if (quickAction) { handleQuickActionRef.current(quickAction); params.delete('quickAction'); dirty = true }

    if (dirty) {
      const nextSearch = params.toString()
      const nextUrl = `${window.location.pathname}${nextSearch ? `?${nextSearch}` : ''}${window.location.hash || ''}`
      window.history.replaceState(null, '', nextUrl)
    }
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const handleLocationChange = () => setPublicPath(window.location.pathname || '/')
    window.addEventListener('popstate', handleLocationChange)
    window.addEventListener('hashchange', handleLocationChange)
    return () => {
      window.removeEventListener('popstate', handleLocationChange)
      window.removeEventListener('hashchange', handleLocationChange)
    }
  }, [])

  const openPublicRoute = useCallback((nextPath) => {
    if (typeof window === 'undefined') return
    window.history.pushState(null, '', nextPath)
    setPublicPath(nextPath)
  }, [])

  // Capacitor deep-link listener registered once with proper disposal guard
  const hasHandledLaunchUrlRef = useRef(false)
  useEffect(() => {
    let disposed = false
    let removeListener = null

    if (!hasHandledLaunchUrlRef.current) {
      hasHandledLaunchUrlRef.current = true
      CapacitorApp.getLaunchUrl()
        .then((result) => {
          if (disposed || !result?.url) return
          try {
            const parsed = new URL(result.url)
            handleQuickActionRef.current(parsed.searchParams.get('quickAction'))
          } catch { /* ignore malformed deep links */ }
        })
        .catch(() => {})
    }

    CapacitorApp.addListener('appUrlOpen', ({ url }) => {
      if (!url) return
      try {
        const parsed = new URL(url)
        handleQuickActionRef.current(parsed.searchParams.get('quickAction'))
      } catch { /* ignore malformed deep links */ }
    }).then((listener) => {
      if (disposed) listener?.remove?.()
      else removeListener = listener
    }).catch(() => {})

    return () => {
      disposed = true
      removeListener?.remove?.()
    }
  }, [])

  useEffect(() => {
    if (!isAuthenticated || authLoading) return
    const pendingAction = safeStorageGet('pitaka.pendingQuickAction')
    if (pendingAction) {
      try { window.localStorage.removeItem('pitaka.pendingQuickAction') } catch { /* ignore */ }
      handleQuickActionRef.current(pendingAction)
    }
  }, [isAuthenticated, authLoading, isPro])

  useEffect(() => {
    if (typeof window === 'undefined' || isNativeMobileApp || !isAuthenticated) return undefined
    const syncViewFromLocation = () => {
      const nextView = resolveAuthenticatedViewFromPath(window.location.pathname || '/')
      if (nextView) setCurrentView(nextView)
    }
    syncViewFromLocation()
    window.addEventListener('popstate', syncViewFromLocation)
    return () => window.removeEventListener('popstate', syncViewFromLocation)
  }, [isAuthenticated, isNativeMobileApp])

  useEffect(() => {
    if (typeof window === 'undefined' || isNativeMobileApp || !isAuthenticated) return
    const nextPath = AUTHENTICATED_VIEW_PATHS[currentView]
    if (!nextPath) return
    const currentPath = normalizePathname(window.location.pathname || '/')
    if (currentPath === nextPath) return
    window.history.pushState(null, '', `${nextPath}${window.location.hash || ''}`)
  }, [currentView, isAuthenticated, isNativeMobileApp])

  const installApp = async () => {
    if (!deferredInstallPrompt) return
    deferredInstallPrompt.prompt()
    const choice = await deferredInstallPrompt.userChoice
    if (choice?.outcome === 'accepted') setDeferredInstallPrompt(null)
  }

  const requestLogout = useCallback(async () => {
    const ok = await confirm({
      title: 'Sign out?',
      description: 'Your Pitaka data stays safely stored for your next visit.',
      confirmText: 'Sign out',
      cancelText: 'Stay signed in'
    })
    if (ok) logout()
  }, [confirm, logout])

  const nativeBackState = useRef(null)
  useEffect(() => {
    nativeBackState.current = { currentView, showBottomSheet }
  }, [currentView, showBottomSheet])

  useEffect(() => {
    if (Capacitor.getPlatform() !== 'android') return undefined
    let disposed = false
    let listener
    CapacitorApp.addListener('backButton', () => {
      const { currentView: view, showBottomSheet: sheetOpen } = nativeBackState.current
      // An open confirmation closes first (it handles Escape itself).
      const confirmation = document.querySelector('.modal-backdrop')
      if (confirmation) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return }
      if (sheetOpen) requestCloseSheet()
      else if (view !== 'dashboard') {
        // Sub-pages return to their section (Plan or More); top-level tabs return to Home.
        const dest = getPrimaryDestination(view)
        setCurrentView(dest !== view ? dest : 'dashboard')
      } else {
        // Background instead of exiting so reopening is instant.
        CapacitorApp.minimizeApp().catch((err) => reportAppError('native.minimize', err))
      }
    }).then((handle) => {
      if (disposed) handle.remove()
      else listener = handle
    }).catch((err) => reportAppError('native.back', err))
    return () => { disposed = true; listener?.remove() }
  }, [requestCloseSheet])

  // Resuming after the calendar month (or year) changed moves the header to the new period,
  // but only if the user was looking at the current period when the app went to the background.
  const periodStateRef = useRef({ selectedMonth, selectedYear, timePeriod })
  useEffect(() => {
    periodStateRef.current = { selectedMonth, selectedYear, timePeriod }
  }, [selectedMonth, selectedYear, timePeriod])

  useEffect(() => {
    let disposed = false
    let listener
    let wasCurrentPeriod = false
    CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      const period = periodStateRef.current
      if (!isActive) {
        wasCurrentPeriod = isCurrentPeriod(period)
        return
      }
      if (!wasCurrentPeriod) return
      wasCurrentPeriod = false
      const now = new Date()
      if (isCurrentPeriod(period, now)) return
      if (period.timePeriod === 'yearly') {
        setSelectedYear(now.getFullYear())
      } else {
        setSelectedMonth(now.getMonth())
        setSelectedYear(now.getFullYear())
      }
    }).then((handle) => {
      if (disposed) handle.remove()
      else listener = handle
    }).catch((err) => reportAppError('native.appState', err))
    return () => { disposed = true; listener?.remove() }
  }, [setSelectedMonth, setSelectedYear])

  const featuredSavings = useMemo(() => (
    [...savings]
      .map((goal) => {
        const currentAmount = parseFloat(goal.currentAmount || 0)
        const targetAmount = parseFloat(goal.targetAmount || 0)
        const progress = targetAmount > 0 ? Math.min((currentAmount / targetAmount) * 100, 100) : 0
        return { ...goal, currentAmount, targetAmount, currency: goal.currency || DEFAULT_CURRENCY, progress }
      })
      .sort((a, b) => (b.progress !== a.progress ? b.progress - a.progress : b.currentAmount - a.currentAmount))
  ), [savings])

  const currentPeriodTransfers = useMemo(() => (
    transfers.filter((transfer) => {
      const date = parseLocalDate(transfer.date)
      if (!date) return false
      return timePeriod === 'yearly'
        ? date.getFullYear() === selectedYear
        : (date.getMonth() === selectedMonth && date.getFullYear() === selectedYear)
    })
  ), [transfers, timePeriod, selectedMonth, selectedYear])

  const walletBalanceSummary = useMemo(() => formatCurrencySummary(
    summarizeByCurrency(walletBalances, (wallet) => wallet.balance || 0, (wallet) => wallet.currency || DEFAULT_CURRENCY)
  ), [walletBalances])

  const totalSavingsSummary = useMemo(() => formatCurrencySummary(
    summarizeByCurrency(savings, (goal) => goal.currentAmount || 0, (goal) => goal.currency || DEFAULT_CURRENCY)
  ), [savings])

  const selectedBudgetMonthKey = `${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}`

  // Bill, payday and budget reminders (native Android only; the hook is a no-op on the web).
  const openReminderView = useCallback((viewId) => {
    // Budget alerts open the budgets screen, which lives at the categories view.
    const nextView = viewId === 'budgets' ? 'categories' : viewId
    if (nextView && VIEW_META[nextView]) setCurrentView(nextView)
  }, [])
  useReminders({
    subscriptions: isPro ? subscriptions : NO_SUBSCRIPTIONS,
    recurringIncomes,
    categoryBudgets,
    selectedMonthKey: selectedBudgetMonthKey,
    onOpenView: openReminderView,
    // Don't re-plan from half-loaded data (that would cancel reminders that are still due).
    // isPro is false until the profile arrives, so wait for it before planning bill reminders.
    ready: !budgetLoading && userProfile != null && !userProfile.deletionPending
  })

  // Budgets repeat monthly: the hook copies last month's once and reports it here.
  useEffect(() => {
    if (!budgetAutoCopy?.copied) return
    const [fromYear, fromMonth] = String(budgetAutoCopy.fromMonthKey || '').split('-').map(Number)
    const fromLabel = Number.isInteger(fromYear) && Number.isInteger(fromMonth)
      ? new Date(fromYear, fromMonth - 1, 1).toLocaleString('en-US', { month: 'long' })
      : 'last month'
    const count = budgetAutoCopy.copied
    setNotice(`Copied ${count} budget${count === 1 ? '' : 's'} from ${fromLabel}`)
    dismissBudgetAutoCopy?.()
  }, [budgetAutoCopy, dismissBudgetAutoCopy, setNotice])

  // Adds the starter categories the user doesn't have yet (by name). Resolves to how many were added.
  const addStarterCategories = useCallback(async () => {
    const existing = new Set(categories.map((category) => normalizeCategoryName(category.name)))
    const missing = STARTER_CATEGORIES.filter((category) => !existing.has(normalizeCategoryName(category.name)))
    if (missing.length === 0) return 0
    const pending = Promise.allSettled(missing.map((category) => addCategory({ name: category.name, description: category.description })))
    const results = await Promise.race([
      pending,
      new Promise((resolve) => setTimeout(() => resolve(null), STARTER_CATEGORY_WAIT_MS))
    ])
    if (!results) return missing.length
    const failed = results.filter((result) => result.status === 'rejected')
    // "Already exists" means another device or a quick double tap got there first.
    const realFailures = failed.filter((result) => !/already exists/i.test(result.reason?.message || ''))
    if (realFailures.length === missing.length) throw realFailures[0].reason
    return missing.length - failed.length
  }, [addCategory, categories])

  useEffect(() => {
    if (!notificationsEnabled || typeof Notification === 'undefined' || Notification.permission !== 'granted') return
    const warnings = categoryBudgets.filter((b) => ['warning', 'over'].includes(b.status)).length
      + creditCardSummaries.filter((c) => ['warning', 'maxed'].includes(c.status)).length
    if (!warnings) return
    const key = `pitaka.notification.${getLocalDateInputValue()}`
    if (safeStorageGet(key)) return
    new Notification('Pitaka needs your attention', { body: `${warnings} budget or credit alert${warnings === 1 ? '' : 's'} need review.` })
    safeStorageSet(key, 'sent')
  }, [categoryBudgets, creditCardSummaries, notificationsEnabled])

  const toggleNotifications = async () => {
    if (typeof Notification === 'undefined' || requestingNotifications) return
    setNotificationMessage('')
    setRequestingNotifications(true)
    try {
      const currentlyOn = notificationsEnabled && Notification.permission === 'granted'
      const permission = currentlyOn || Notification.permission !== 'default' ? Notification.permission : await Notification.requestPermission()
      const enabled = !currentlyOn && permission === 'granted'
      safeStorageSet('pitaka.notifications', enabled ? 'on' : 'off')
      setNotificationsEnabled(enabled)
      if (!currentlyOn && permission !== 'granted') {
        setNotificationMessage(permission === 'denied' ? 'Notifications are blocked. Allow them in your browser or device settings.' : 'Notifications stayed off. You can try again when you’re ready.')
      }
    } catch {
      setNotificationMessage('Could not change notifications. Please try again.')
    } finally {
      setRequestingNotifications(false)
    }
  }

  const togglePrivacyShield = () => {
    const enabled = !privacyShieldEnabled
    setPrivacyShieldEnabled(enabled)
    safeStorageSet('pitaka.privacyShield', enabled ? 'on' : 'off')
  }

  const downloadDiagnostics = () => {
    let errors = []
    try {
      errors = JSON.parse(safeStorageGet('pitaka.errorLog', '[]') || '[]')
    } catch {
      errors = []
    }
    const payload = {
      exportedAt: new Date().toISOString(),
      online: navigator.onLine,
      path: window.location.pathname,
      userAgent: navigator.userAgent,
      errors
    }
    const link = document.createElement('a')
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }))
    link.href = url
    link.download = `pitaka-diagnostics-${getLocalDateInputValue()}.json`
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }

  const undoImportedRows = async (rows) => {
    const deleteByType = {
      wallets: deleteWallet,
      categories: deleteCategory,
      incomes: deleteIncome,
      expenses: deleteExpense,
      transfers: deleteTransfer,
      investments: deleteInvestment
    }
    let undone = 0
    let failed = 0
    for (const row of rows) {
      try {
        if (!row?.id || !deleteByType[row.type]) { failed++; continue }
        await deleteByType[row.type](row.id)
        undone++
      } catch (err) {
        reportAppError('import.undo', err, { type: row?.type })
        failed++
      }
    }
    setLastImportBatch([])
    return { undone, failed }
  }

  const downloadJsonBackup = async () => {
    // Version 2 adds every month's budgets (the category name is resolved now so restores can remap it).
    // Budgets come from the server: the offline cache only holds months viewed on this install.
    let backupBudgets = []
    try {
      const categoryNameById = new Map(categories.map((category) => [category.id, category.name]))
      let allBudgets
      try {
        allBudgets = await getAllBudgets({ fromServer: true })
      } catch (err) {
        reportAppError('backup.budgets', err)
        allBudgets = await getAllBudgets()
        setNotice('Budgets could not be fully included in this backup. Back up again when you are online.')
      }
      backupBudgets = allBudgets.map((entry) => ({
        monthKey: entry.monthKey,
        categoryId: entry.categoryId,
        categoryName: categoryNameById.get(entry.categoryId) || entry.categoryName || '',
        amount: Number(entry.amount) || 0,
        carryover: Number(entry.carryover) || 0,
        ...(entry.currency ? { currency: entry.currency } : {})
      }))
    } catch (err) {
      reportAppError('backup.budgets', err)
      setNotice('Budgets could not be included in this backup. Check your connection and try again.')
    }
    const backup = {
      exportedAt: new Date().toISOString(),
      version: 2,
      data: { wallets, categories, incomes, expenses, transfers, savings, subscriptions, recurringIncomes, investments, budgets: backupBudgets }
    }
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `pitaka-backup-${getLocalDateInputValue()}.json`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }

  const restoreJsonBackup = (file) => {
    if (!file || restoringBackupRef.current) return
    restoringBackupRef.current = true
    setRestoringBackup(true)
    const finishRestore = () => {
      restoringBackupRef.current = false
      setRestoringBackup(false)
    }
    const reader = new FileReader()
    reader.onerror = () => {
      reportAppError('backup.restore', reader.error)
      setNotice('Failed to restore backup: the file could not be read.')
      finishRestore()
    }
    reader.onload = async (event) => {
      try {
        const parsed = JSON.parse(event.target.result)
        const backupData = parsed?.data || parsed
        const existingBudgets = Array.isArray(backupData?.budgets) && backupData.budgets.length ? await getAllBudgets() : []
        const { runJsonRestore } = await import('./utils/importBackup')
        const { restored, skipped } = await runJsonRestore({
          backupData,
          existing: { wallets: walletBalances, categories, savings, incomes, expenses, transfers, recurringIncomes, subscriptions, investments, budgets: existingBudgets },
          actions: { addWallet, addCategory, addSavings, addIncome, addExpense, addTransfer, addRecurringIncome, addSubscription, addInvestment, upsertBudget }
        })
        setNotice(`Backup restored: ${restored} imported, ${skipped} duplicates skipped.`)
      } catch (err) {
        reportAppError('backup.restore', err)
        setNotice(`Failed to restore backup: ${err.message}`)
      } finally {
        finishRestore()
      }
    }
    reader.readAsText(file)
  }

  const navigateToActivityWithFilter = useCallback((filter = {}) => {
    setActivityFilter({
      category: filter.category || '',
      walletId: filter.walletId || ''
    })
    setCurrentView('transactions')
  }, [])

  // Opens the stored record (not a display entry) in its edit sheet. Savings contributions and
  // withdrawals are not editable, so they open the Savings screen; balance updates open Accounts.
  const openEntryEditor = useCallback(({ type, id } = {}) => {
    if (type === 'income') {
      const income = incomes.find((item) => item.id === id)
      if (income) { editIncome(income); openBottomSheet('addIncome') }
    } else if (type === 'transfer') {
      const transfer = transfers.find((item) => item.id === id)
      if (!transfer) return
      const transferType = getTransferType(transfer)
      // Savings movements are managed from the goal; balance updates aren't editable.
      if (transferType === 'savingsContribution' || transferType === 'savingsWithdrawal') setCurrentView('savings')
      else if (transferType === 'adjustment') setCurrentView('accounts')
      else openBottomSheet({ type: 'editTransfer', transfer })
    } else if (type === 'expense') {
      const expense = expenses.find((item) => item.id === id)
      if (expense) { editExpense(expense); openBottomSheet('addExpense') }
    }
  }, [editExpense, editIncome, expenses, incomes, openBottomSheet, transfers])

  // Opens the add form prefilled from a stored income/expense (date defaults to today).
  const duplicateEntry = useCallback((entry) => {
    if (entry?.type === 'income') {
      const income = incomes.find((item) => item.id === entry.id)
      if (!income) return
      editIncome(null)
      openBottomSheet({
        type: 'addIncome',
        prefill: {
          description: income.source || '',
          source: income.source || '',
          category: income.category || '',
          amount: income.amount,
          walletId: income.walletId || '',
          notes: income.notes || '',
          tags: Array.isArray(income.tags) ? income.tags : []
        }
      })
    } else if (entry?.type === 'expense') {
      const expense = expenses.find((item) => item.id === entry.id)
      if (!expense) return
      editExpense(null)
      openBottomSheet({
        type: 'addExpense',
        prefill: {
          description: expense.description || '',
          category: expense.category || '',
          amount: expense.amount,
          walletId: expense.walletId || '',
          notes: expense.notes || '',
          tags: Array.isArray(expense.tags) ? expense.tags : []
        }
      })
    }
  }, [editExpense, editIncome, expenses, incomes, openBottomSheet])

  // For delete buttons that don't show their own error (action failures no longer use the banner).
  const deleteWithNotice = useCallback((deleteHandler, label) => async (id) => {
    try {
      await deleteHandler(id)
    } catch (err) {
      setNotice(`Couldn't delete this ${label}: ${err?.message || 'please try again.'}`)
    }
  }, [setNotice])

  const restoreDeletedEntry = useCallback((type, record) => {
    if (type === 'income') return restoreIncome(record)
    if (type === 'expense') return restoreExpense(record)
    return restoreTransfer(record)
  }, [restoreExpense, restoreIncome, restoreTransfer])

  // Records that keep an account from being deleted (mirrors the deleteWallet check).
  const walletLinkedCounts = useMemo(() => {
    const counts = {}
    const bump = (walletId, field) => {
      if (!walletId) return
      counts[walletId] = counts[walletId] || { transactions: 0, schedules: 0 }
      counts[walletId][field]++
    }
    incomes.forEach((entry) => bump(entry.walletId, 'transactions'))
    expenses.forEach((entry) => bump(entry.walletId, 'transactions'))
    transfers.forEach((entry) => {
      bump(entry.fromWalletId, 'transactions')
      if (entry.toWalletId !== entry.fromWalletId) bump(entry.toWalletId, 'transactions')
    })
    subscriptions.forEach((entry) => bump(entry.walletId, 'schedules'))
    recurringIncomes.forEach((entry) => bump(entry.walletId, 'schedules'))
    return counts
  }, [expenses, incomes, recurringIncomes, subscriptions, transfers])

  // New month with no budgets: offer to copy last month's (K4 budgetCarryForward).
  const budgetPromptKey = user?.uid ? `pitaka.budgetPromptDismissed:${user.uid}:${selectedYear}-${String(selectedMonth + 1).padStart(2, '0')}` : ''
  const [dismissedBudgetPrompts, setDismissedBudgetPrompts] = useState(() => new Set())
  const budgetPromptDismissed = !budgetPromptKey || dismissedBudgetPrompts.has(budgetPromptKey) || safeStorageGet(budgetPromptKey) === '1'
  const budgetCarryForward = useMemo(() => {
    if (budgetPromptDismissed || !(previousMonthBudgetCount > 0) || budgets.length > 0) return null
    const fromLabel = new Date(selectedYear, selectedMonth - 1, 1).toLocaleString('en-US', { month: 'long' })
    const dismiss = () => {
      safeStorageSet(budgetPromptKey, '1')
      setDismissedBudgetPrompts((current) => new Set(current).add(budgetPromptKey))
    }
    return {
      fromLabel,
      count: previousMonthBudgetCount,
      // Rejections propagate so the prompt can show its own inline error.
      onCopy: async ({ includeCarryover = false } = {}) => {
        const { copied = 0 } = (await copyPreviousMonthBudgets({ includeCarryover })) || {}
        if (copied > 0) {
          setNotice(`Copied ${copied} budget${copied === 1 ? '' : 's'} from ${fromLabel}`)
        } else {
          // Nothing copyable (e.g. those categories were deleted): stop offering it this month.
          dismiss()
          setNotice(`No budgets from ${fromLabel} could be copied.`)
        }
      },
      onDismiss: dismiss
    }
  }, [budgetPromptDismissed, budgetPromptKey, budgets.length, copyPreviousMonthBudgets, previousMonthBudgetCount, selectedMonth, selectedYear, setNotice])

  const isPublicInfoRoute = !isNativeMobileApp && (PUBLIC_PAGES[normalizePathname(publicPath)] || /^\/blogs?(\/|$)/.test(publicPath))
  if ((authLoading || budgetLoading) && (isAuthenticated || !isPublicInfoRoute)) {
    return (
      <div style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'var(--gradient-primary)',
        color: 'white',
        flexDirection: 'column',
        gap: '20px'
      }}>
        <div className="spinner" style={{ borderColor: 'rgba(255,255,255,0.3)', borderTopColor: 'white' }}></div>
        <div style={{ fontSize: '18px', fontWeight: 600 }}>Loading Pitaka...</div>
      </div>
    )
  }

  if (!isAuthenticated) {
    return (
      <PublicRouter
        publicPath={publicPath}
        isNativeMobileApp={isNativeMobileApp}
        onOpenPublicRoute={openPublicRoute}
      />
    )
  }

  const renderView = () => {
    switch (currentView) {
      case 'dashboard':
        return (
          <Dashboard
            walletBalances={walletBalances}
            savings={savings}
            allIncomes={incomes}
            allExpenses={expenses}
            filteredIncomes={filteredIncomes}
            filteredExpenses={filteredExpenses}
            transfers={transfers}
            subscriptions={subscriptions}
            recurringIncomes={recurringIncomes}
            netWorthSnapshots={netWorthSnapshots}
            categoryBudgets={categoryBudgets}
            budgetCarryForward={budgetCarryForward}
            selectedMonth={selectedMonth}
            selectedYear={selectedYear}
            timePeriod={timePeriod}
            preset={dashboardPreset}
            onNavigate={setCurrentView}
            onOpenEntry={openEntryEditor}
            onFilterActivity={navigateToActivityWithFilter}
            onAddAccount={() => openBottomSheet('addWallet')}
          />
        )

      case 'plan':
        return (
          <PlanHub
            onNavigate={setCurrentView}
            onNewGoal={() => { editSavings(null); openBottomSheet('addSavings') }}
            categoryBudgets={categoryBudgets}
            budgetCarryForward={budgetCarryForward}
            savings={savings}
            isPro={isPro}
          />
        )

      case 'transactions':
        return (
          <div className="mobile-content page-shell">
            <TransactionFeed
              incomes={filteredIncomes}
              expenses={filteredExpenses}
              transfers={currentPeriodTransfers}
              allIncomes={incomes}
              allExpenses={expenses}
              allTransfers={transfers}
              wallets={walletBalances}
              savings={savings}
              categories={categories}
              initialCategoryFilter={activityFilter.category}
              initialWalletFilter={activityFilter.walletId}
              onAdd={() => { editExpense(null); openBottomSheet('addExpense') }}
              // Feed entries carry display-only fields; the editor loads the stored record by id.
              onEdit={openEntryEditor}
              onDuplicate={duplicateEntry}
              onRestore={restoreDeletedEntry}
              onNotice={setNotice}
              onDelete={(entry) => (
                entry.type === 'income'
                  ? deleteIncome(entry.id)
                  : entry.type === 'expense'
                    ? deleteExpense(entry.id)
                    : deleteTransfer(entry.id)
              )}
            />
          </div>
        )

      case 'accounts':
        return (
          <AccountsScreen
            walletBalances={walletBalances}
            walletBalanceSummary={walletBalanceSummary}
            creditCardSummaries={creditCardSummaries}
            walletLinkedCounts={walletLinkedCounts}
            onAddWallet={() => openBottomSheet('addWallet')}
            onEditWallet={(wallet) => openBottomSheet({ type: 'editWallet', wallet })}
            onDeleteWallet={deleteWallet}
            onReconcileWallet={(wallet) => openBottomSheet({ type: 'reconcileWallet', walletId: wallet.id })}
            onBulkDelete={(rows) => deleteMany(rows, deleteWallet)}
          />
        )

      case 'savings':
      case 'wealth':
        return (
          <SavingsScreen
            savings={savings}
            featuredSavings={featuredSavings}
            totalSavingsSummary={totalSavingsSummary}
            confirm={confirm}
            onNewGoal={() => { editSavings(null); openBottomSheet('addSavings') }}
            onFundGoal={(savingsId) => openBottomSheet({ type: 'fundSavings', savingsId })}
            onWithdrawGoal={(savingsId) => openBottomSheet({ type: 'withdrawSavings', savingsId })}
            onEditGoal={(goal) => openBottomSheet({ type: 'editSavings', savings: goal })}
            onDeleteGoal={deleteSavings}
            onNotice={setNotice}
          />
        )

      case 'investments':
        return (
          <InvestmentsScreen
            isPro={isPro}
            investments={investments}
            onAddInvestment={() => openBottomSheet('addInvestment')}
            onEditInvestment={(investment) => openBottomSheet({ type: 'editInvestment', investment })}
            onDeleteInvestment={deleteInvestment}
            onNavigatePro={() => setCurrentView('pro')}
          />
        )

      case 'recurring-income':
        return (
          <RecurringIncomeScreen
            isPro={isPro}
            recurringIncomes={recurringIncomes}
            filteredIncomes={filteredIncomes}
            walletBalances={walletBalances}
            onAddRecurringIncome={() => { editRecurringIncome(null); openBottomSheet('addRecurringIncome') }}
            onEditRecurringIncome={(recurringIncome) => {
              editRecurringIncome(recurringIncome)
              openBottomSheet('addRecurringIncome')
            }}
            onDeleteRecurringIncome={deleteWithNotice(deleteRecurringIncome, 'schedule')}
            onPostRecurringIncome={postRecurringIncome}
            onBulkDelete={(rows) => deleteMany(rows, deleteRecurringIncome)}
            onNavigatePro={() => setCurrentView('pro')}
            onNotice={setNotice}
          />
        )

      case 'categories':
        return (
          <CategoriesScreen
            selectedBudgetMonthKey={selectedBudgetMonthKey}
            repeatBudgets={repeatBudgets}
            onRepeatBudgetsChange={setRepeatBudgets}
            categories={categories}
            categoryBudgets={categoryBudgets}
            onSaveBudget={upsertBudget}
            onDeleteBudget={deleteBudget}
            onCopyPreviousMonth={copyPreviousMonthBudgets}
            onOpenCategorySheet={openCategorySheet}
            onDeleteCategory={deleteCategory}
            onBulkDeleteCategories={(rows) => deleteMany(rows, deleteCategory)}
            onAddStarterCategories={addStarterCategories}
            onNotice={setNotice}
          />
        )

      case 'subscriptions':
        return (
          <SubscriptionsScreen
            isPro={isPro}
            subscriptions={subscriptions}
            walletBalances={walletBalances}
            onOpenSubscriptionSheet={openSubscriptionSheet}
            onDeleteSubscription={deleteWithNotice(deleteSubscription, 'bill')}
            onPostSubscriptionBill={postSubscriptionBill}
            onBulkDelete={(rows) => deleteMany(rows, deleteSubscription)}
            onNavigate={setCurrentView}
            onNotice={setNotice}
          />
        )

      case 'pro':
        return (
          <ProScreen
            user={user}
            userProfile={userProfile}
            isPro={isPro}
            isNativeMobileApp={isNativeMobileApp}
            billingStatus={billingStatus}
            onNavigate={setCurrentView}
            onNotice={setNotice}
          />
        )

      case 'android-app':
        return <AndroidAppScreen isPro={isPro} onNavigate={setCurrentView} />

      case 'contact':
        return <ContactScreen />

      case 'privacy':
        return <PrivacyScreen />

      case 'delete-account':
        return <div className="mobile-content page-shell"><DeleteAccount /></div>

      case 'settings':
        return (
          <SettingsScreen
            user={user}
            repeatBudgets={repeatBudgets}
            onRepeatBudgetsChange={setRepeatBudgets}
            isPro={isPro}
            isNativeMobileApp={isNativeMobileApp}
            dashboardLayout={dashboardLayout}
            onLayoutChange={updateDashboardLayout}
            themePreference={themePreference}
            onThemeChange={updateThemePreference}
            privacyShieldEnabled={privacyShieldEnabled}
            onTogglePrivacy={togglePrivacyShield}
            notificationsEnabled={notificationsEnabled}
            onToggleNotifications={toggleNotifications}
            requestingNotifications={requestingNotifications}
            notificationMessage={notificationMessage}
            onDownloadDiagnostics={downloadDiagnostics}
            onLogout={requestLogout}
            onNavigate={setCurrentView}
            onOpenImportMapping={(data) => openBottomSheet({ type: 'importMapping', data })}
            onOpenImportData={(data) => openBottomSheet({ type: 'importData', data })}
            onDownloadJsonBackup={downloadJsonBackup}
            onRestoreJsonBackup={restoreJsonBackup}
            restoringBackup={restoringBackup}
            exportPayload={{ incomes, expenses, transfers, investments, wallets, categories, savings, selectedMonth, selectedYear }}
            isInstalled={isInstalled}
            deferredInstallPrompt={deferredInstallPrompt}
            onInstallApp={installApp}
            onNotice={setNotice}
          />
        )

      default:
        return null
    }
  }

  // Yearly stepping only applies on views that support the yearly period toggle.
  const periodStepUnit = timePeriod === 'yearly' && ['dashboard', 'transactions'].includes(currentView) ? 'year' : 'month'

  return (
    <div className="mobile-app">
      <AppNavigation desktop view={currentView} onNavigate={setCurrentView} user={user} isPro={isPro} onLogout={requestLogout} inert={showBottomSheet} />

      <main className="desktop-main-wrapper" inert={showBottomSheet}>
        <div className="mobile-header">
          <div className="mobile-header-content">
            <div className="header-title-block">
              {getPrimaryDestination(currentView) !== currentView ? (
                <button className="header-back" onClick={() => setCurrentView(getPrimaryDestination(currentView))}>
                  <ChevronLeftIcon size={14} /> Back to {getPrimaryDestination(currentView) === 'plan' ? 'Plan' : 'More'}
                </button>
              ) : <span className="eyebrow">{VIEW_META[currentView]?.eyebrow || 'Personal ledger'}</span>}
              <h1 ref={pageHeadingRef} tabIndex={-1}>{VIEW_META[currentView]?.title || 'Pitaka'}</h1>
            </div>
            {['dashboard', 'transactions', 'categories'].includes(currentView) && (
              <div className="header-actions" role="group" aria-label="Reporting period">
                {['dashboard', 'transactions'].includes(currentView) && (
                  <button
                    type="button"
                    className={`period-mode-btn ${timePeriod === 'yearly' ? 'is-yearly' : ''}`}
                    onClick={() => setTimePeriod((p) => (p === 'monthly' ? 'yearly' : 'monthly'))}
                    aria-label={timePeriod === 'yearly' ? 'Switch to monthly view' : 'Switch to yearly view'}
                    title={timePeriod === 'yearly' ? 'Showing full year' : 'Showing single month'}
                  >
                    {timePeriod === 'yearly' ? String(selectedYear) : 'Month'}
                  </button>
                )}
                <button
                  className="icon-btn"
                  onClick={() => {
                    if (timePeriod === 'yearly' && ['dashboard', 'transactions'].includes(currentView)) {
                      setSelectedYear((y) => y - 1)
                    } else {
                      const d = new Date(selectedYear, selectedMonth - 1)
                      setSelectedMonth(d.getMonth())
                      setSelectedYear(d.getFullYear())
                    }
                  }}
                  title={`Previous ${periodStepUnit}`}
                  aria-label={`Show previous ${periodStepUnit}`}
                >
                  <ChevronLeftIcon size={18} />
                </button>
                <input
                  type="month"
                  className="period-select"
                  aria-label="Reporting month"
                  min="1900-01"
                  max="9999-12"
                  value={selectedBudgetMonthKey}
                  onChange={(event) => {
                    if (!event.target.value || !event.target.validity.valid) return
                    const [year, month] = event.target.value.split('-').map(Number)
                    setSelectedYear(year)
                    setSelectedMonth(month - 1)
                  }}
                />
                <button
                  className="icon-btn"
                  onClick={() => {
                    if (timePeriod === 'yearly' && ['dashboard', 'transactions'].includes(currentView)) {
                      setSelectedYear((y) => y + 1)
                    } else {
                      const d = new Date(selectedYear, selectedMonth + 1)
                      setSelectedMonth(d.getMonth())
                      setSelectedYear(d.getFullYear())
                    }
                  }}
                  title={`Next ${periodStepUnit}`}
                  aria-label={`Show next ${periodStepUnit}`}
                >
                  <ChevronRightIcon size={18} />
                </button>
                <button
                  type="button"
                  className="period-current"
                  aria-label="Return to current month"
                  onClick={() => {
                    const today = new Date()
                    setSelectedMonth(today.getMonth())
                    setSelectedYear(today.getFullYear())
                    setTimePeriod('monthly')
                  }}
                >
                  Now
                </button>
              </div>
            )}
          </div>
        </div>

        {(syncState.hasPendingWrites || syncState.isFromCache) && (
          <div className="sync-status" role="status">
            {syncState.hasPendingWrites ? 'Syncing changes…' : 'Showing saved data. Reconnecting…'}
          </div>
        )}

        {userProfile?.deletionPending && (
          <div className="sync-notice" role="status">
            Your account is locked while deletion finishes. If deletion was interrupted, confirm your identity below to retry.
          </div>
        )}
        {error && (
          <div className="app-error-banner" role="alert">
            <strong>Needs attention</strong>
            <span>{error}</span>
            <div className="app-error-actions">
              <button className="btn btn-secondary" onClick={() => window.location.reload()}>Try again</button>
              <button type="button" className="app-error-dismiss" aria-label="Dismiss" onClick={clearError}>✕</button>
            </div>
          </div>
        )}

        {['dashboard', 'transactions', 'accounts'].includes(currentView) && (
          <section className="quick-actions-wrap" aria-label="Quick actions">
            <div className="quick-actions">
              <button className="quick-action-btn" onClick={() => { editExpense(null); openBottomSheet('addExpense') }}>
                <ExpenseIcon className="quick-action-icon" size={16} />
                <span className="quick-action-label-long">Add expense</span>
                <span className="quick-action-label-short">Expense</span>
              </button>
              <button className="quick-action-btn" onClick={() => { editIncome(null); openBottomSheet('addIncome') }}>
                <IncomeIcon className="quick-action-icon" size={16} />
                <span className="quick-action-label-long">Add income</span>
                <span className="quick-action-label-short">Income</span>
              </button>
              <button className="quick-action-btn" onClick={() => openBottomSheet('addTransfer')}>
                <TransferIcon className="quick-action-icon" size={16} />
                <span className="quick-action-label-long">Transfer</span>
                <span className="quick-action-label-short">Transfer</span>
              </button>
            </div>
          </section>
        )}

        <ErrorBoundary scope={`view.${currentView}`} resetKey={currentView} onGoHome={() => setCurrentView('dashboard')}>
          <Suspense fallback={<SectionFallback label="Loading view..." />}>
            {renderView()}
          </Suspense>
        </ErrorBoundary>

        <AppNavigation view={currentView} onNavigate={setCurrentView} />
      </main>

      <ErrorBoundary
        scope="sheet"
        resetKey={showBottomSheet}
        fallback={({ reset }) => (showBottomSheet ? (
          <div className="sheet-error-backdrop" role="presentation">
            <div className="card error-boundary-card sheet-error-card" role="alertdialog" aria-modal="true" aria-labelledby="sheet-error-title">
              <h2 id="sheet-error-title">This form failed to load</h2>
              <p>Check your connection, then try again.</p>
              <div className="error-boundary-actions">
                <button type="button" className="btn btn-primary" autoFocus onClick={() => { reset(); closeBottomSheet() }}>Close</button>
              </div>
            </div>
          </div>
        ) : null)}
      >
        <Suspense fallback={showBottomSheet ? <div className="bottom-sheet-backdrop open" onClick={() => closeBottomSheet()} /> : null}>
          <AppBottomSheet
            open={showBottomSheet}
            sheetRef={bottomSheetRef}
            content={bottomSheetContent}
            onChangeContent={setBottomSheetContent}
            onClose={closeBottomSheet}
            closeGuardRef={sheetCloseGuardRef}
            onNavigate={setCurrentView}
            onNotice={setNotice}
            isPro={isPro}
            budget={budget}
            lastImportBatch={lastImportBatch}
            setLastImportBatch={setLastImportBatch}
            onUndoImport={undoImportedRows}
            onAddStarterCategories={addStarterCategories}
          />
        </Suspense>
      </ErrorBoundary>

      <Toast
        key={notice?.id || 'none'}
        open={Boolean(notice)}
        message={notice?.message || ''}
        actionText={notice?.actionText}
        onAction={runNoticeAction}
        onClose={clearNotice}
      />
    </div>
  )
}

export default ModernApp
