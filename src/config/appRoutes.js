export const DASHBOARD_LAYOUTS = [
  {
    id: 'overview',
    name: 'Overview',
    description: 'Balances, recent activity, budgets, spending, and savings goals.',
    widgets: ['recent-activity', 'budgets', 'spending', 'accounts', 'savings']
  },
  {
    id: 'cashflow',
    name: 'Cash Flow',
    description: 'Income and spending trends, recent activity, budgets, and upcoming bills.',
    widgets: ['cashflow-chart', 'recent-activity', 'spending', 'budgets', 'upcoming-bills']
  },
  {
    id: 'growth',
    name: 'Growth',
    description: 'Savings goals, account balances, and net worth over time.',
    widgets: ['savings', 'accounts', 'net-worth-history', 'plan-ahead']
  }
]

export const DEFAULT_DASHBOARD_LAYOUT = 'overview'

export const LEGACY_DASHBOARD_LAYOUTS = {
  editorial: 'overview',
  compact: 'cashflow',
  planner: 'growth',
  custom: 'overview'
}

export const PUBLIC_AUTH_ROUTE_MODES = {
  '/login': 'login',
  '/signup': 'signup'
}

export const AUTHENTICATED_VIEW_PATHS = {
  dashboard: '/dashboard',
  plan: '/plan',
  transactions: '/transactions',
  accounts: '/accounts',
  wealth: '/wealth',
  savings: '/savings',
  investments: '/investments',
  categories: '/categories',
  subscriptions: '/subscriptions',
  'recurring-income': '/recurring-income',
  'android-app': '/android-app',
  contact: '/contact',
  privacy: '/privacy',
  pro: '/pro',
  settings: '/settings',
  'delete-account': '/delete-account'
}

export const AUTHENTICATED_PATH_VIEW_ALIASES = {
  '/': 'dashboard',
  '/app': 'dashboard',
  '/home': 'dashboard',
  '/dashboard': 'dashboard',
  '/plan': 'plan',
  '/privacy': 'privacy',
  '/transactions': 'transactions',
  '/accounts': 'accounts',
  '/wealth': 'wealth',
  '/savings': 'savings',
  '/investments': 'investments',
  '/categories': 'categories',
  '/subscriptions': 'subscriptions',
  '/recurring-income': 'recurring-income',
  '/android-app': 'android-app',
  '/contact': 'contact',
  '/pro': 'pro',
  '/settings': 'settings',
  '/delete-account': 'delete-account'
}

export const VIEW_META = {
  dashboard: { title: 'Home', eyebrow: 'Your money, in place' },
  plan: { title: 'Plan', eyebrow: 'Today and tomorrow' },
  transactions: { title: 'Activity', eyebrow: 'Money in motion' },
  accounts: { title: 'Accounts', eyebrow: 'Where money lives' },
  wealth: { title: 'Savings goals', eyebrow: 'Make room for tomorrow' },
  savings: { title: 'Savings', eyebrow: 'Goals and reserves' },
  investments: { title: 'Investments', eyebrow: 'Long-term growth' },
  categories: { title: 'Budgets & categories', eyebrow: 'Your spending plan' },
  subscriptions: { title: 'Bills & subscriptions', eyebrow: 'Recurring costs' },
  'recurring-income': { title: 'Recurring income', eyebrow: 'Expected cashflow' },
  'android-app': { title: 'Mobile app', eyebrow: 'Pitaka on the go' },
  contact: { title: 'Contact', eyebrow: 'Help and feedback' },
  privacy: { title: 'Privacy', eyebrow: 'Your data and controls' },
  pro: { title: 'Pitaka Pro', eyebrow: 'Advanced planning' },
  settings: { title: 'More', eyebrow: 'Settings and tools' },
  'delete-account': { title: 'Delete account', eyebrow: 'Your data, your choice' }
}

const BOTTOM_SHEET_TITLES = {
  addIncome: 'Add income',
  addExpense: 'Add expense',
  addTransfer: 'Transfer',
  editTransfer: 'Edit transfer',
  addWallet: 'Add account',
  addSavings: 'Create savings goal',
  addCategory: 'Add category',
  addSubscription: 'Add bill or subscription',
  addInvestment: 'Add investment',
  addRecurringIncome: 'Add recurring income',
  editWallet: 'Edit account',
  editSavings: 'Edit savings goal',
  fundSavings: 'Add to Savings',
  editInvestment: 'Edit investment',
  importMapping: 'Map Import Columns',
  importData: 'Review Import',
  importResult: 'Import Results'
}

export function getBottomSheetTitle(content, editing = {}) {
  const key = typeof content === 'string' ? content : content?.type
  if (key === 'addIncome' && editing.editingIncome) return 'Edit income'
  if (key === 'addExpense' && editing.editingExpense) return 'Edit expense'
  if (key === 'addCategory' && editing.editingCategory) return 'Edit category'
  if (key === 'addSubscription' && editing.editingSubscription) return 'Edit bill or subscription'
  if (key === 'addRecurringIncome' && editing.editingRecurringIncome) return 'Edit recurring income'
  return BOTTOM_SHEET_TITLES[key] || 'Pitaka'
}

export function normalizePathname(path = '/') {
  const normalized = String(path || '/').replace(/\/+$/, '')
  return normalized || '/'
}

export function resolveAuthenticatedViewFromPath(path = '/') {
  const normalizedPath = normalizePathname(path)
  return AUTHENTICATED_PATH_VIEW_ALIASES[normalizedPath] || null
}

export function resolveDashboardLayout(layoutId) {
  const migratedLayoutId = LEGACY_DASHBOARD_LAYOUTS[layoutId] || layoutId
  return DASHBOARD_LAYOUTS.some((layout) => layout.id === migratedLayoutId)
    ? migratedLayoutId
    : DEFAULT_DASHBOARD_LAYOUT
}

export function createDashboardPreset(layoutId) {
  const resolvedLayoutId = resolveDashboardLayout(layoutId)
  const preset = DASHBOARD_LAYOUTS.find((layout) => layout.id === resolvedLayoutId)

  return {
    id: resolvedLayoutId,
    widgetOrder: preset.widgets
  }
}

export const THEME_OPTIONS = [
  { id: 'system', name: 'System' },
  { id: 'light', name: 'Light' },
  { id: 'dark', name: 'Dark' }
]

export const PRO_PAYMENT_METHOD_LABEL = String(import.meta.env.VITE_PITAKA_PRO_PAYMENT_METHOD_LABEL || 'QRPh')
export const ANDROID_APP_URL = String(
  import.meta.env.VITE_PITAKA_ANDROID_APP_LINK || 'https://play.google.com/store/apps/details?id=com.pitaka.budgetbook'
)
