import { Suspense, lazy, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { FirebaseContext } from './contexts/FirebaseContext'
import { useConfirm } from './contexts/useConfirm'
import { useBudget } from './hooks/useBudget'
import { useDashboardWidgets } from './hooks/useDashboardWidgets'
import Dashboard from './components/Dashboard'
import AppNavigation from './components/AppNavigation'
import Toast from './components/Toast'
import PlanHub from './components/PlanHub'
import TransactionFeed from './components/TransactionFeed'
import SectionFallback from './components/SectionFallback'
import PublicRouter from './components/PublicRouter'
import AppBottomSheet from './components/AppBottomSheet'
import AccountsScreen from './screens/AccountsScreen'
import SavingsScreen from './screens/SavingsScreen'
import InvestmentsScreen from './screens/InvestmentsScreen'
import CategoriesScreen from './screens/CategoriesScreen'
import SubscriptionsScreen from './screens/SubscriptionsScreen'
import RecurringIncomeScreen from './screens/RecurringIncomeScreen'
import ProScreen from './screens/ProScreen'
import SettingsScreen from './screens/SettingsScreen'
import { AndroidAppScreen, ContactScreen, PrivacyScreen } from './screens/InfoScreens'
import { useDialogFocus } from './hooks/useDialogFocus'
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
import { runJsonRestore } from './utils/importBackup'
import { getPrimaryDestination } from './utils/navigation'
import { PUBLIC_PAGES, PRIVATE_PATHS, pageMetadata, pageSchema, NOINDEX_ROBOTS } from './content/site.mjs'
import { applySeo, setStructuredData, removeStructuredData } from './utils/seo'
import {
  AUTHENTICATED_VIEW_PATHS,
  DASHBOARD_LAYOUTS,
  VIEW_META,
  createDashboardPreset,
  normalizePathname,
  resolveAuthenticatedViewFromPath,
  resolveDashboardLayout
} from './config/appRoutes'

const DeleteAccount = lazy(() => import('./components/DeleteAccount'))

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
    totalIncome,
    totalExpenses,
    totalSavings,
    netIncome,
    expensesByCategory,
    filteredIncomes,
    filteredExpenses,
    recurringIncomes,
    categories,
    categoryBudgets,
    subscriptions,
    netWorthSnapshots,
    loading: budgetLoading,
    syncState,
    error,
    setSelectedMonth,
    setSelectedYear,
    addIncome,
    addRecurringIncome,
    addExpense,
    addSavings,
    addCategory,
    upsertBudget,
    copyPreviousMonthBudgets,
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
    transfers,
    investments,
    savings,
    addInvestment,
    deleteInvestment,
    incomes,
    expenses,
    wallets
  } = budget

  const [showBottomSheet, setShowBottomSheet] = useState(false)
  const [notice, setNotice] = useState('')
  const clearNotice = useCallback(() => setNotice(''), [])
  const [bottomSheetContent, setBottomSheetContent] = useState(null)
  const bottomSheetRef = useRef(null)
  const [lastImportBatch, setLastImportBatch] = useState([])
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
    setNotice('')
    setBottomSheetContent(content)
    setShowBottomSheet(true)
  }, [])

  const closeBottomSheet = useCallback((message) => {
    if (typeof message === 'string') setNotice(message)
    setShowBottomSheet(false)
    setBottomSheetContent(null)
  }, [])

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
      setNotice(`Could not delete ${failed} of ${rows.length} selected items.`)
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

  useDialogFocus(bottomSheetRef, showBottomSheet, closeBottomSheet)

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
      const confirmation = document.querySelector('.modal-backdrop')
      if (confirmation) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return }
      if (sheetOpen) closeBottomSheet()
      else if (view !== 'dashboard') setCurrentView(['categories', 'wealth', 'savings', 'investments', 'subscriptions', 'recurring-income'].includes(view) ? 'plan' : 'dashboard')
      else CapacitorApp.exitApp()
    }).then((handle) => {
      if (disposed) handle.remove()
      else listener = handle
    }).catch((err) => reportAppError('native.back', err))
    return () => { disposed = true; listener?.remove() }
  }, [closeBottomSheet])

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

  const downloadJsonBackup = () => {
    const backup = {
      exportedAt: new Date().toISOString(),
      version: 1,
      data: { wallets, categories, incomes, expenses, transfers, savings, subscriptions, recurringIncomes, investments }
    }
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `pitaka-backup-${new Date().toISOString().slice(0, 10)}.json`
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }

  const restoreJsonBackup = (file) => {
    const reader = new FileReader()
    reader.onload = async (event) => {
      try {
        const parsed = JSON.parse(event.target.result)
        const backupData = parsed?.data || parsed
        const { restored, skipped } = await runJsonRestore({
          backupData,
          existing: { wallets: walletBalances, categories, savings, incomes, expenses, transfers, recurringIncomes, subscriptions, investments },
          actions: { addWallet, addCategory, addSavings, addIncome, addExpense, addTransfer, addRecurringIncome, addSubscription, addInvestment }
        })
        setNotice(`Backup restored: ${restored} imported, ${skipped} duplicates skipped.`)
      } catch (err) {
        reportAppError('backup.restore', err)
        setNotice(`Failed to restore backup: ${err.message}`)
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
            totalIncome={totalIncome}
            totalExpenses={totalExpenses}
            netIncome={netIncome}
            totalSavings={totalSavings}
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
            isPro={isPro}
            expensesByCategory={expensesByCategory}
            selectedMonth={selectedMonth}
            selectedYear={selectedYear}
            timePeriod={timePeriod}
            preset={dashboardPreset}
            presets={DASHBOARD_LAYOUTS}
            onPresetChange={updateDashboardLayout}
            onNavigate={setCurrentView}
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
              categories={categories}
              initialCategoryFilter={activityFilter.category}
              initialWalletFilter={activityFilter.walletId}
              onAdd={() => { editExpense(null); openBottomSheet('addExpense') }}
              onEdit={(entry) => {
                if (entry.type === 'income') { editIncome(entry); openBottomSheet('addIncome') }
                else if (entry.type === 'transfer') { openBottomSheet({ type: 'editTransfer', transfer: entry }) }
                else { editExpense(entry); openBottomSheet('addExpense') }
              }}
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
            onAddWallet={() => openBottomSheet('addWallet')}
            onEditWallet={(wallet) => openBottomSheet({ type: 'editWallet', wallet })}
            onDeleteWallet={deleteWallet}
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
            onDeleteRecurringIncome={deleteRecurringIncome}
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
            categories={categories}
            categoryBudgets={categoryBudgets}
            onSaveBudget={upsertBudget}
            onDeleteBudget={deleteBudget}
            onCopyPreviousMonth={copyPreviousMonthBudgets}
            onOpenCategorySheet={openCategorySheet}
            onDeleteCategory={deleteCategory}
            onBulkDeleteCategories={(rows) => deleteMany(rows, deleteCategory)}
          />
        )

      case 'subscriptions':
        return (
          <SubscriptionsScreen
            isPro={isPro}
            subscriptions={subscriptions}
            walletBalances={walletBalances}
            onOpenSubscriptionSheet={openSubscriptionSheet}
            onDeleteSubscription={deleteSubscription}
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
            exportPayload={{ incomes, expenses, transfers, investments, wallets, categories, selectedMonth, selectedYear }}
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
                  title={timePeriod === 'yearly' ? 'Previous year' : 'Previous month'}
                  aria-label="Show previous month"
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
                  title={timePeriod === 'yearly' ? 'Next year' : 'Next month'}
                  aria-label="Show next month"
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
            <button className="btn btn-secondary" onClick={() => window.location.reload()}>Try again</button>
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

        <Suspense fallback={<SectionFallback label="Loading view..." />}>
          {renderView()}
        </Suspense>

        <AppNavigation view={currentView} onNavigate={setCurrentView} />
      </main>

      <AppBottomSheet
        open={showBottomSheet}
        sheetRef={bottomSheetRef}
        content={bottomSheetContent}
        onChangeContent={setBottomSheetContent}
        onClose={closeBottomSheet}
        onNavigate={setCurrentView}
        onNotice={setNotice}
        isPro={isPro}
        budget={budget}
        lastImportBatch={lastImportBatch}
        setLastImportBatch={setLastImportBatch}
        onUndoImport={undoImportedRows}
      />

      <Toast open={Boolean(notice)} message={notice} onClose={clearNotice} />
    </div>
  )
}

export default ModernApp
