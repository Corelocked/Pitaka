import { useMemo, useState } from 'react'
import {
  ActivityIcon,
  CategoryIcon,
  ChartIcon,
  ExpenseIcon,
  IncomeIcon,
  TrendUpIcon,
  WalletIcon,
  ChevronRightIcon
} from './Icons'
import {
  CashFlowTrendChart,
  NetWorthSparkline,
  SpendingDonutChart
} from './FinanceCharts'
import { SPENDING_PALETTE } from '../config/chartPalette'
import {
  DEFAULT_CURRENCY,
  formatCurrency,
  formatCurrencySummary,
  getWalletCurrency,
  summarizeByCurrency
} from '../utils/currency'
import { buildTransactionFeed } from '../utils/transactions'
import { buildSavingsPlan } from '../utils/savingsPlan'
import {
  addDays,
  buildFinanceInsights,
  compareToPrevious,
  daysBetween,
  getNextScheduledDate,
  safeToSpendPerDay,
  sumScheduledAmounts
} from '../utils/financeInsights'
import { getLocalDateInputValue, parseLocalDate } from '../utils/date'
import './DashboardInsights.css'

// Payday further out than this falls back to "until month end" for safe-to-spend.
const SAFE_TO_SPEND_MAX_DAYS = 45

const formatShortDate = (key) =>
  parseLocalDate(key)?.toLocaleDateString('en-PH', { month: 'short', day: 'numeric' }) || ''

// "▲ 12% vs Nov (+₱1,840)". `upIsGood` flips the tone for income vs expenses.
function ChangeNote({ change, label, currency, upIsGood = false, compact = false }) {
  if (!change || !label) return null
  if (change.isNew) {
    return <span className="overview-delta overview-delta--neutral">New vs {label}</span>
  }
  if (change.direction === 'flat') {
    return <span className="overview-delta overview-delta--neutral">Same as {label}</span>
  }
  const up = change.direction === 'up'
  const tone = up === upIsGood ? 'good' : 'bad'
  const signedDelta = `${up ? '+' : '−'}${formatCurrency(Math.abs(change.delta), currency)}`
  return (
    <span className={`overview-delta overview-delta--${tone}`}>
      <span aria-hidden="true">{up ? '▲' : '▼'} </span>
      <span className="sr-only">{up ? 'Up' : 'Down'} </span>
      {compact
        ? `${signedDelta} vs ${label}`
        : `${Math.abs(change.percent).toFixed(0)}% vs ${label} (${signedDelta})`}
    </span>
  )
}

// "New month: reuse last month's budgets?" prompt shared by Home and Plan (K4 budgetCarryForward).
// Lives here, not in the lazy-loaded PlanHub, so Dashboard doesn't pull PlanHub into the main bundle.
export function BudgetCarryForwardBanner({ carryForward, className = '' }) {
  const [busy, setBusy] = useState(null)
  const [failed, setFailed] = useState(false)
  if (!carryForward) return null
  const { fromLabel, count = 0, onCopy, onDismiss } = carryForward
  const copy = async (includeCarryover) => {
    if (busy || typeof onCopy !== 'function') return
    setBusy(includeCarryover ? 'rollover' : 'copy')
    setFailed(false)
    try {
      await onCopy({ includeCarryover })
    } catch {
      setFailed(true)
    } finally {
      setBusy(null)
    }
  }
  const source = fromLabel ? `${fromLabel}’s` : 'last month’s'
  return (
    <section
      className={`budget-carry-banner ${className}`.trim()}
      aria-label="Copy last month’s budgets"
      aria-busy={busy ? 'true' : undefined}
    >
      <div className="budget-carry-copy">
        <strong>New month: reuse {source} {count} budget{count === 1 ? '' : 's'}?</strong>
        {failed ? (
          <span role="alert">Couldn’t copy your budgets. Try again.</span>
        ) : (
          <span>Start this month with the same limits, or roll unspent amounts forward.</span>
        )}
      </div>
      <div className="budget-carry-actions">
        <button type="button" className="btn btn-primary" disabled={Boolean(busy)} onClick={() => copy(false)}>
          {busy === 'copy' ? 'Copying…' : 'Copy'}
        </button>
        <button type="button" className="btn btn-secondary" disabled={Boolean(busy)} onClick={() => copy(true)}>
          {busy === 'rollover' ? 'Copying…' : 'Copy + roll over unspent'}
        </button>
      </div>
      {typeof onDismiss === 'function' && (
        <button
          type="button"
          className="budget-carry-dismiss"
          aria-label="Dismiss budget copy prompt"
          disabled={Boolean(busy)}
          onClick={onDismiss}
        >
          <span aria-hidden="true">×</span>
        </button>
      )}
    </section>
  )
}

// Screen-reader verb for a recent-activity row; savings contributions open the Savings screen.
// Feed rows: only plain account transfers open an editor; savings movements and balance
// updates open Savings or Accounts instead.
function getEntryActionVerb(entry) {
  return entry.type === 'transfer' && !entry.editable ? 'View' : 'Edit'
}

function Empty({ children, action, onAction }) {
  return (
    <div className="overview-empty">
      <p>{children}</p>
      {action && (
        <button className="text-action" onClick={onAction}>
          {action}
          <ChevronRightIcon size={16} />
        </button>
      )}
    </div>
  )
}

function Panel({ title, icon, action, onAction, children }) {
  const Icon = icon
  return (
    <section className="card overview-panel">
      <div className="overview-panel-heading">
        <h2>
          <Icon size={19} />
          {title}
        </h2>
        {action && (
          <button className="text-action" onClick={onAction}>
            {action}
            <ChevronRightIcon size={16} />
          </button>
        )}
      </div>
      {children}
    </section>
  )
}

export default function Dashboard({
  walletBalances = [],
  savings = [],
  allIncomes = [],
  allExpenses = [],
  filteredIncomes = [],
  filteredExpenses = [],
  transfers = [],
  subscriptions = [],
  recurringIncomes = [],
  netWorthSnapshots = [],
  categoryBudgets = [],
  selectedMonth,
  selectedYear,
  timePeriod = 'monthly',
  preset,
  onNavigate,
  onFilterActivity,
  onAddAccount,
  onOpenEntry,
  budgetCarryForward = null
}) {
  const [chartRange, setChartRange] = useState('6m')

  const period = timePeriod === 'yearly'
    ? String(selectedYear)
    : new Date(selectedYear, selectedMonth).toLocaleDateString('en-PH', { month: 'long', year: 'numeric' })

  const walletMap = useMemo(
    () => new Map(walletBalances.map((wallet) => [wallet.id, wallet])),
    [walletBalances]
  )
  const currencyOf = (entry) =>
    entry.currency || getWalletCurrency(walletMap.get(entry.walletId))

  const balances = summarizeByCurrency(
    walletBalances,
    (wallet) => wallet.balance,
    getWalletCurrency
  )
  const incomeTotals = summarizeByCurrency(
    filteredIncomes,
    (entry) => entry.amount,
    currencyOf
  )
  const expenseTotals = summarizeByCurrency(
    filteredExpenses,
    (entry) => entry.amount,
    currencyOf
  )
  const netTotals = summarizeByCurrency(
    [
      ...filteredIncomes.map((entry) => ({
        ...entry,
        signed: Number(entry.amount)
      })),
      ...filteredExpenses.map((entry) => ({
        ...entry,
        signed: -Number(entry.amount)
      }))
    ],
    (entry) => entry.signed,
    currencyOf
  )
  const savedTotals = summarizeByCurrency(
    savings,
    (goal) => goal.currentAmount,
    (goal) => goal.currency
  )

  const periodTransfers = useMemo(() => (
    transfers.filter((entry) => {
      const date = parseLocalDate(entry.date)
      if (!date) return false
      return timePeriod === 'yearly'
        ? date.getFullYear() === selectedYear
        : (date.getMonth() === selectedMonth && date.getFullYear() === selectedYear)
    })
  ), [transfers, timePeriod, selectedMonth, selectedYear])

  const recent = buildTransactionFeed({
    incomes: filteredIncomes,
    expenses: filteredExpenses,
    wallets: walletBalances,
    transfers: periodTransfers,
    savings
  }).slice(0, 5)

  const categories = new Map()
  filteredExpenses.forEach((entry) => {
    const currency = currencyOf(entry)
    const name = entry.category || 'Uncategorized'
    const key = `${currency}:${name}`
    const previous = categories.get(key)
    categories.set(key, {
      key,
      currency,
      name,
      amount: (previous?.amount || 0) + Number(entry.amount || 0)
    })
  })
  const spending = [...categories.values()]
    .sort((a, b) => a.currency.localeCompare(b.currency) || b.amount - a.amount)
    .slice(0, 6)

  const monthCurrencies = [
    ...new Set(
      [...incomeTotals, ...expenseTotals].map((entry) => entry.currency)
    )
  ]
  const chartCurrency = monthCurrencies[0] || balances[0]?.currency || DEFAULT_CURRENCY

  // Spending pace & cash-flow insights (current calendar month, single currency)
  const now = new Date()
  const isCurrentCalendarMonth = timePeriod === 'monthly' && selectedYear === now.getFullYear() && selectedMonth === now.getMonth()
  const singleCurrencyActive = balances.length <= 1 && expenseTotals.length <= 1 && incomeTotals.length <= 1 && monthCurrencies.length <= 1
  const insights = useMemo(() => {
    if (!isCurrentCalendarMonth || !singleCurrencyActive) return null
    const cash = balances[0]?.total || 0
    const income = incomeTotals[0]?.total || 0
    const expenses = expenseTotals[0]?.total || 0
    const saved = savedTotals.find((s) => s.currency === chartCurrency)?.total || 0
    if (cash === 0 && income === 0 && expenses === 0) return null
    const todayKey = getLocalDateInputValue(now)
    const monthEndKey = getLocalDateInputValue(new Date(now.getFullYear(), now.getMonth() + 1, 0))
    const inChartCurrency = (entry) =>
      (entry.currency || getWalletCurrency(walletMap.get(entry.walletId))) === chartCurrency
    const activeBills = subscriptions.filter((b) => b.isActive !== false && inChartCurrency(b))
    const activeIncomes = recurringIncomes.filter((r) => r.isActive !== false && inChartCurrency(r))
    // Every unposted occurrence from today to month end (weekly bills count once per week),
    // plus overdue ones not posted yet (offline, or auto-post not run), which are still in cash
    const upcomingBills = sumScheduledAmounts(activeBills, todayKey, monthEndKey, { includeOverdue: true })
    const expectedIncome = sumScheduledAmounts(activeIncomes, todayKey, monthEndKey)
    // Day-to-day pace leaves out posted bills so a rent payment on the 1st doesn't inflate it
    const paceExpenses = filteredExpenses
      .filter((entry) => !entry.subscriptionId && inChartCurrency(entry))
      .reduce((sum, entry) => sum + Number(entry.amount || 0), 0)
    const rawInsights = buildFinanceInsights({
      cash,
      income,
      expenses,
      paceExpenses,
      savings: saved,
      upcomingBills,
      expectedIncome,
      date: now
    })

    // Safe to spend until the next payday after today, or until month end without one
    const nextPayday = activeIncomes.length ? getNextScheduledDate(activeIncomes, addDays(todayKey, 1)) : null
    const daysToPayday = nextPayday ? daysBetween(todayKey, nextPayday) : null
    let safeToSpend = null
    if (daysToPayday != null && daysToPayday <= SAFE_TO_SPEND_MAX_DAYS) {
      safeToSpend = {
        perDay: safeToSpendPerDay({
          cash,
          billsBeforePayday: sumScheduledAmounts(activeBills, todayKey, addDays(nextPayday, -1), { includeOverdue: true }),
          daysUntilPayday: daysToPayday
        }),
        until: `until ${formatShortDate(nextPayday)}`
      }
    } else if (activeIncomes.length) {
      safeToSpend = {
        perDay: safeToSpendPerDay({
          cash,
          billsBeforePayday: upcomingBills,
          daysUntilPayday: daysBetween(todayKey, monthEndKey) + 1
        }),
        until: 'until month end'
      }
    }
    return { ...rawInsights, expectedIncome, safeToSpend }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isCurrentCalendarMonth, singleCurrencyActive, balances, incomeTotals, expenseTotals, filteredExpenses, savedTotals, subscriptions, recurringIncomes, chartCurrency, walletMap])

  // Previous period (month, or year in yearly view) for "vs last month" notes. While the
  // selected period is still running, compare against the same elapsed span of the previous one.
  const previousPeriod = useMemo(() => {
    if (!singleCurrencyActive) return null
    const today = new Date()
    const isYearly = timePeriod === 'yearly'
    const start = isYearly ? new Date(selectedYear - 1, 0, 1) : new Date(selectedYear, selectedMonth - 1, 1)
    const fullEnd = isYearly
      ? new Date(start.getFullYear(), 11, 31)
      : new Date(start.getFullYear(), start.getMonth() + 1, 0)
    const isCurrentPeriod = selectedYear === today.getFullYear() &&
      (isYearly || selectedMonth === today.getMonth())
    let end = fullEnd
    if (isCurrentPeriod) {
      const month = isYearly ? today.getMonth() : start.getMonth()
      const lastDay = new Date(start.getFullYear(), month + 1, 0).getDate()
      const sameSpanEnd = new Date(start.getFullYear(), month, Math.min(today.getDate(), lastDay))
      if (sameSpanEnd < fullEnd) end = sameSpanEnd
    }
    const endKey = getLocalDateInputValue(end)
    const isPartial = end < fullEnd
    const monthName = start.toLocaleDateString('en-US', { month: 'short' })
    let label
    if (isYearly) label = isPartial ? `${start.getFullYear()} to ${formatShortDate(endKey)}` : String(start.getFullYear())
    else label = isPartial ? `${monthName} 1–${end.getDate()}` : monthName
    const inPeriod = (entry) => {
      if (currencyOf(entry) !== chartCurrency) return false
      const date = parseLocalDate(entry.date)
      if (!date || date.getFullYear() !== start.getFullYear()) return false
      if (!isYearly && date.getMonth() !== start.getMonth()) return false
      return date <= end
    }
    let income = 0
    let expense = 0
    const categoryTotals = new Map()
    for (const entry of allIncomes) {
      if (inPeriod(entry)) income += Number(entry.amount || 0)
    }
    for (const entry of allExpenses) {
      if (!inPeriod(entry)) continue
      const amount = Number(entry.amount || 0)
      const name = entry.category || 'Uncategorized'
      expense += amount
      categoryTotals.set(name, (categoryTotals.get(name) || 0) + amount)
    }
    return { label, income, expense, categoryTotals }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [singleCurrencyActive, timePeriod, selectedYear, selectedMonth, allIncomes, allExpenses, chartCurrency, walletMap])
  const currentIncome = incomeTotals.find((entry) => entry.currency === chartCurrency)?.total || 0
  const currentExpense = expenseTotals.find((entry) => entry.currency === chartCurrency)?.total || 0
  const metricChanges = previousPeriod
    ? {
      income: compareToPrevious(currentIncome, previousPeriod.income),
      expense: compareToPrevious(currentExpense, previousPeriod.expense)
    }
    : {}

  // 6-month cash-flow trend
  const sixMonthSeries = useMemo(() => {
    const buckets = []
    for (let offset = 5; offset >= 0; offset--) {
      const d = new Date(selectedYear, selectedMonth - offset, 1)
      const monthKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
      buckets.push({
        monthKey,
        label: d.toLocaleDateString('en-US', { month: 'short' }),
        income: 0,
        expense: 0
      })
    }
    const bucketMap = new Map(buckets.map((b) => [b.monthKey, b]))
    for (const inc of allIncomes) {
      if (currencyOf(inc) !== chartCurrency) continue
      const dt = parseLocalDate(inc.date)
      if (!dt) continue
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`
      const bucket = bucketMap.get(key)
      if (bucket) bucket.income += Number(inc.amount || 0)
    }
    for (const exp of allExpenses) {
      if (currencyOf(exp) !== chartCurrency) continue
      const dt = parseLocalDate(exp.date)
      if (!dt) continue
      const key = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}`
      const bucket = bucketMap.get(key)
      if (bucket) bucket.expense += Number(exp.amount || 0)
    }
    return buckets
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allIncomes, allExpenses, selectedYear, selectedMonth, chartCurrency, walletMap])

  // In yearly mode the breakdown chart buckets by month (Jan–Dec) instead of by week
  const isYearlyView = timePeriod === 'yearly'
  const weeks = isYearlyView
    ? Array.from({ length: 12 }, (_, index) => ({
      label: new Date(selectedYear, index, 1).toLocaleDateString('en-US', { month: 'short' }),
      income: 0,
      expense: 0
    }))
    : Array.from({ length: 5 }, (_, index) => ({
      label: `${index * 7 + 1}–${Math.min((index + 1) * 7, new Date(selectedYear, selectedMonth + 1, 0).getDate())}`,
      income: 0,
      expense: 0
    })).filter(
      (week) =>
        Number(week.label.split('–')[0]) <=
        new Date(selectedYear, selectedMonth + 1, 0).getDate()
    )
  for (const [entries, type] of [
    [filteredIncomes, 'income'],
    [filteredExpenses, 'expense']
  ]) {
    entries.forEach((entry) => {
      let week
      if (isYearlyView) {
        const date = parseLocalDate(entry.date)
        week = date ? weeks[date.getMonth()] : undefined
      } else {
        const day = Number(String(entry.date).slice(8, 10))
        week = weeks[Math.floor((day - 1) / 7)]
      }
      if (week && currencyOf(entry) === chartCurrency)
        week[type] += Number(entry.amount || 0)
    })
  }
  const maxWeek = Math.max(
    1,
    ...weeks.flatMap((week) => [week.income, week.expense])
  )
  const alerts = categoryBudgets.filter(
    (budget) => budget.hasBudget && ['warning', 'over'].includes(budget.status)
  )
  const goals = [...savings]
    .map((goal) => ({ ...goal, plan: buildSavingsPlan(goal) }))
    .slice(0, 3)
  const history = [...netWorthSnapshots]
    .sort((a, b) => String(a.monthKey).localeCompare(String(b.monthKey)))
    .slice(-6)
  const bills = subscriptions
    .filter(
      (bill) => bill.isActive !== false && (bill.nextDueDate || bill.startDate)
    )
    .sort((a, b) =>
      String(a.nextDueDate || a.startDate).localeCompare(
        String(b.nextDueDate || b.startDate)
      )
    )
    .slice(0, 4)
  const budgetRows = categoryBudgets
    .filter((budget) => budget.hasBudget)
    .sort((a, b) => (b.utilization || 0) - (a.utilization || 0))
    .slice(0, 4)
  const budgetMonthLabel = new Date(selectedYear, selectedMonth, 1).toLocaleDateString('en-US', { month: 'long' })

  const sections = {
    'recent-activity': (
      <Panel
        title="Recent activity"
        icon={ActivityIcon}
        action="View all"
        onAction={() => onNavigate('transactions')}
      >
        {recent.length ? (
          <div className="overview-activity">
            {recent.map((entry) => (
              <button
                type="button"
                key={entry.key}
                className="overview-transaction"
                onClick={() => (onOpenEntry
                  ? onOpenEntry({ type: entry.type, id: entry.id })
                  : onNavigate('transactions'))}
              >
                <span className={`activity-type activity-type--${entry.type}`}>
                  {entry.type === 'income' ? (
                    <IncomeIcon size={19} />
                  ) : entry.type === 'expense' ? (
                    <ExpenseIcon size={19} />
                  ) : (
                    <ActivityIcon size={19} />
                  )}
                </span>
                <span className="overview-row-copy">
                  <strong>
                    {onOpenEntry && <span className="sr-only">{getEntryActionVerb(entry)} </span>}
                    {entry.title}
                  </strong>
                  <small>
                    {new Date(`${entry.date}T00:00:00`).toLocaleDateString(
                      'en-PH',
                      { month: 'short', day: 'numeric' }
                    )}{' '}
                    · {entry.account}
                  </small>
                </span>
                <strong className={`overview-row-amount amount-${entry.type}`}>
                  {entry.type === 'income'
                    ? '+'
                    : entry.type === 'expense'
                      ? '−'
                      : ''}
                  {formatCurrency(entry.amount, entry.currency)}
                </strong>
              </button>
            ))}
          </div>
        ) : (
          <Empty
            action="Add your first transaction"
            onAction={() => onNavigate('transactions')}
          >
            Every expense and payday, together in one place.
          </Empty>
        )}
      </Panel>
    ),
    spending: (
      <Panel
        title="Where it went"
        icon={ChartIcon}
        action="Budgets"
        onAction={() => onNavigate('categories')}
      >
        {spending.length ? (
          <div className="overview-spending">
            {expenseTotals.length === 1 && (
              <SpendingDonutChart
                items={spending}
                total={expenseTotals[0].total}
                currency={expenseTotals[0].currency}
                onSelectCategory={onFilterActivity ? (cat) => onFilterActivity({ category: cat }) : undefined}
              />
            )}
            {spending.map((category, index) => {
              const total =
                expenseTotals.find(
                  (entry) => entry.currency === category.currency
                )?.total || 1
              const share = (category.amount / total) * 100
              const color = SPENDING_PALETTE[index % SPENDING_PALETTE.length]
              const categoryChange = previousPeriod && category.currency === chartCurrency
                ? compareToPrevious(category.amount, previousPeriod.categoryTotals.get(category.name) || 0)
                : null
              return (
                <button
                  type="button"
                  className="overview-spending-row overview-spending-btn"
                  key={category.key}
                  onClick={() => onFilterActivity ? onFilterActivity({ category: category.name }) : onNavigate('transactions')}
                >
                  <div>
                    <span>
                      <i
                        className="overview-dot"
                        style={{ backgroundColor: color }}
                      />
                      {category.name}
                    </span>
                    <span className="overview-spending-amount">
                      <strong>
                        {formatCurrency(category.amount, category.currency)}
                      </strong>
                      <ChangeNote
                        change={categoryChange}
                        label={previousPeriod?.label}
                        currency={category.currency}
                        compact
                      />
                    </span>
                  </div>
                  <div
                    className="overview-track"
                    role="img"
                    aria-label={`${category.name}: ${share.toFixed(0)}% of ${category.currency} spending`}
                  >
                    <span style={{ width: `${Math.min(share, 100)}%`, backgroundColor: color }} />
                  </div>
                </button>
              )
            })}
            {expenseTotals.length > 1 && (
              <p className="overview-note">
                Each currency is shown separately.
              </p>
            )}
          </div>
        ) : (
          <Empty
            action="Review activity"
            onAction={() => onNavigate('transactions')}
          >
            Log an expense to understand your spending.
          </Empty>
        )}
      </Panel>
    ),
    accounts: (
      <Panel
        title="Your accounts"
        icon={WalletIcon}
        action="Manage"
        onAction={() => onNavigate('accounts')}
      >
        {walletBalances.length ? (
          <div className="overview-accounts">
            {walletBalances.slice(0, 4).map((wallet) => (
              <button
                className="overview-account"
                key={wallet.id}
                onClick={() => onFilterActivity ? onFilterActivity({ walletId: wallet.id }) : onNavigate('accounts')}
              >
                <span
                  className={`overview-account-mark overview-account-mark--${wallet.accountType || 'cash'}`}
                >
                  <WalletIcon size={20} />
                </span>
                <span className="overview-row-copy">
                  <strong>{wallet.name}</strong>
                  <small>
                    {{
                      bank: 'Bank account',
                      credit: 'Credit card',
                      ewallet: 'E-wallet',
                      savings: 'Savings account',
                      investment: 'Investment account',
                      other: 'Other account'
                    }[wallet.accountType] || 'Cash account'}
                  </small>
                </span>
                <strong className="overview-row-amount">
                  {formatCurrency(wallet.balance, getWalletCurrency(wallet))}
                </strong>
              </button>
            ))}
          </div>
        ) : (
          <Empty action="Add an account" onAction={onAddAccount}>
            Start with your cash, bank account, or e-wallet.
          </Empty>
        )}
      </Panel>
    ),
    savings: (
      <Panel
        title="Things you’re saving for"
        icon={TrendUpIcon}
        action="Goals"
        onAction={() => onNavigate('wealth')}
      >
        {goals.length ? (
          <div className="overview-goals">
            {goals.map((goal) => (
              <button
                className="overview-goal"
                key={goal.id}
                onClick={() => onNavigate('wealth')}
              >
                <div>
                  <strong>{goal.goal}</strong>
                  <span>{goal.plan.progress.toFixed(0)}%</span>
                </div>
                <div className="overview-track">
                  <span style={{ width: `${goal.plan.progress}%` }} />
                </div>
                <small>
                  {formatCurrency(goal.currentAmount || 0, goal.currency)} of{' '}
                  {formatCurrency(goal.targetAmount, goal.currency)}
                  {goal.plan.monthlyNeeded != null && goal.plan.remaining > 0 && (
                    <> · Save {formatCurrency(goal.plan.monthlyNeeded, goal.currency)}/mo</>
                  )}
                </small>
              </button>
            ))}
          </div>
        ) : (
          <Empty
            action="Create a savings goal"
            onAction={() => onNavigate('wealth')}
          >
            Give your next big thing a place in your plan.
          </Empty>
        )}
      </Panel>
    ),
    'cashflow-chart': (
      <Panel title="Income & spending" icon={ChartIcon}>
        {monthCurrencies.length > 1 ? (
          <Empty>
            Charts compare one currency at a time. Review your separate currency
            totals in Activity.
          </Empty>
        ) : (
          <>
            <div className="overview-chart-toolbar">
              <p className="overview-note">
                {chartRange === '6m' ? `6-month trend · ${chartCurrency}` : `${isYearlyView ? 'Monthly' : 'Weekly'} totals · ${chartCurrency} · ${period}`}
              </p>
              <div className="overview-chart-tabs" role="group" aria-label="Chart range">
                <button type="button" className={chartRange === '6m' ? 'active' : ''} aria-pressed={chartRange === '6m'} onClick={() => setChartRange('6m')}>6 mo</button>
                <button type="button" className={chartRange === 'weekly' ? 'active' : ''} aria-pressed={chartRange === 'weekly'} onClick={() => setChartRange('weekly')}>{isYearlyView ? 'Monthly' : 'Weekly'}</button>
              </div>
            </div>
            {chartRange === '6m' ? (
              <CashFlowTrendChart months={sixMonthSeries} currency={chartCurrency} />
            ) : (
              <div
                className="overview-chart"
                role="list"
                aria-label={isYearlyView ? 'Monthly income and spending' : 'Weekly income and spending'}
                style={{ gridAutoColumns: 'minmax(0, 1fr)', ...(isYearlyView ? { gap: '4px' } : {}) }}
              >
                {weeks.map((week) => (
                  <div
                    key={week.label}
                    role="listitem"
                    aria-label={`${isYearlyView ? '' : 'Days '}${week.label}: income ${formatCurrency(week.income, chartCurrency)}, expenses ${formatCurrency(week.expense, chartCurrency)}`}
                  >
                    <div className="overview-bars" aria-hidden="true">
                      <span
                        style={{ height: `${(week.income / maxWeek) * 100}%` }}
                      />
                      <span
                        style={{ height: `${(week.expense / maxWeek) * 100}%` }}
                      />
                    </div>
                    <small>{week.label}</small>
                  </div>
                ))}
              </div>
            )}
            <div className={`overview-legend ${chartRange === '6m' ? 'overview-legend--cashflow' : ''}`}>
              <span>
                <i />
                Income
              </span>
              <span>
                <i />
                Expenses
              </span>
            </div>
          </>
        )}
      </Panel>
    ),
    'plan-ahead': (
      <Panel
        title="Your spending plan"
        icon={ChartIcon}
        action="Review plan"
        onAction={() => onNavigate('plan')}
      >
        <Empty>
          {alerts.length
            ? `${alerts.length} budget${alerts.length === 1 ? '' : 's'} approaching or over the limit.`
            : 'Check your budgets, savings, and recurring payments in Plan.'}
        </Empty>
      </Panel>
    ),
    budgets: (
      <Panel
        title="Budgets"
        icon={CategoryIcon}
        action="All budgets"
        onAction={() => onNavigate('categories')}
      >
        <BudgetCarryForwardBanner carryForward={budgetCarryForward} className="budget-carry-banner--compact" />
        {budgetRows.length ? (
          <div className="overview-budgets">
            {budgetRows.map((budget) => {
              const name = budget.categoryName || 'Uncategorized'
              const used = Math.max(budget.utilization || 0, 0)
              const over = (budget.remaining || 0) < 0
              return (
                <div
                  className={`overview-budget overview-budget--${budget.status}`}
                  key={budget.categoryId || name}
                >
                  <button
                    type="button"
                    className="overview-budget-link"
                    onClick={() => (onFilterActivity
                      ? onFilterActivity({ category: name })
                      : onNavigate('categories'))}
                  >
                    <span>{name}</span>
                    <strong>
                      {formatCurrency(budget.spent || 0, budget.currency)}
                      <small> of {formatCurrency(budget.effectiveAmount || 0, budget.currency)}</small>
                    </strong>
                  </button>
                  <div
                    className="overview-track overview-budget-track"
                    role="progressbar"
                    aria-label={`${name} budget used`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(Math.min(used, 100))}
                    aria-valuetext={`${used.toFixed(0)}% used`}
                  >
                    <span style={{ width: `${Math.min(used, 100)}%` }} />
                  </div>
                  <small className="overview-budget-note">
                    {over
                      ? `${formatCurrency(Math.abs(budget.remaining), budget.currency)} over`
                      : `Remaining ${formatCurrency(Math.max(budget.remaining || 0, 0), budget.currency)}${
                        budget.dailyAllowance != null
                          ? ` · ${formatCurrency(budget.dailyAllowance, budget.currency)}/day`
                          : ''
                      }`}
                  </small>
                </div>
              )
            })}
          </div>
        ) : budgetCarryForward ? null : (
          <Empty action="Set a budget" onAction={() => onNavigate('categories')}>
            No budgets for {budgetMonthLabel} yet.
          </Empty>
        )}
      </Panel>
    ),
    'upcoming-bills': (
      <Panel
        title="Bills & subscriptions"
        icon={ExpenseIcon}
        action="Manage"
        onAction={() => onNavigate('subscriptions')}
      >
        {bills.length ? (
          bills.map((bill) => (
            <div className="overview-bill" key={bill.id}>
              <span>
                <strong>{bill.name}</strong>
                <small>Next due {bill.nextDueDate || bill.startDate}</small>
              </span>
              <strong>
                {formatCurrency(
                  bill.amount,
                  bill.currency ||
                    getWalletCurrency(walletMap.get(bill.walletId))
                )}
              </strong>
            </div>
          ))
        ) : (
          <Empty>Manage recurring payments in Plan.</Empty>
        )}
      </Panel>
    ),
    'net-worth-history': (
      <Panel title="Net worth history" icon={TrendUpIcon}>
        {history.length ? (
          <div className="overview-history">
            <NetWorthSparkline snapshots={history} />
            {history.map((snapshot) => (
              <div key={snapshot.id || snapshot.monthKey}>
                <span>{snapshot.monthKey}</span>
                <strong>
                  {formatCurrency(snapshot.total, snapshot.currency)}
                </strong>
              </div>
            ))}
            <p className="overview-note">
              Recorded balances, savings, and holdings. Separate currencies are
              not converted.
            </p>
          </div>
        ) : (
          <Empty>Your history will appear as you track your accounts.</Empty>
        )}
      </Panel>
    )
  }

  const order = (
    preset?.widgetOrder || [
      'recent-activity',
      'budgets',
      'spending',
      'accounts',
      'savings'
    ]
  ).filter((id) => sections[id])

  return (
    <div className="mobile-content finance-home">
      <section className="overview-balance" aria-label="Account balance">
        <div>
          <span className="overview-balance-label">
            <WalletIcon size={18} />
            Total account balance
          </span>
          <div className="overview-balance-value">
            {formatCurrencySummary(balances)}
          </div>
          <p>
            Across {walletBalances.length} account
            {walletBalances.length === 1 ? '' : 's'} · Current balance
          </p>
        </div>
        <button
          className="overview-balance-link"
          onClick={() => onNavigate('accounts')}
          aria-label="View accounts"
        >
          <ChevronRightIcon size={24} />
        </button>
        <span className="overview-weave" aria-hidden="true" />
      </section>
      {!walletBalances.length && (
        <section className="overview-setup">
          <span className="plan-tool-icon">
            <WalletIcon size={24} />
          </span>
          <div>
            <h2>Let’s set up your first account.</h2>
            <p>Add your cash, bank, or e-wallet balance to get started.</p>
          </div>
          <button className="btn btn-primary" onClick={onAddAccount}>
            Add account
          </button>
        </section>
      )}
      <div className="overview-period">
        <h2>{period}</h2>
        <span>{timePeriod === 'yearly' ? 'Your yearly snapshot' : 'Your monthly snapshot'}</span>
      </div>
      <section className="workspace-summary-stats overview-metrics" aria-label="Monthly summary">
        {[
          {
            label: 'Income',
            value: incomeTotals,
            icon: IncomeIcon,
            detail: timePeriod === 'yearly' ? 'Received this year' : 'Received this month',
            tone: 'income',
            change: metricChanges.income,
            upIsGood: true
          },
          {
            label: 'Expenses',
            value: expenseTotals,
            icon: ExpenseIcon,
            detail: timePeriod === 'yearly' ? 'Spent this year' : 'Spent this month',
            tone: 'expense',
            change: metricChanges.expense,
            upIsGood: false
          },
          {
            label: 'Net cash flow',
            value: netTotals,
            icon: ChartIcon,
            detail: 'Income minus expenses',
            tone: 'net'
          },
          {
            label: 'Savings',
            value: savedTotals,
            icon: TrendUpIcon,
            detail: 'Total reserved for goals',
            tone: 'savings'
          }
        ].map((metric) => {
          const MetricIcon = metric.icon
          return (
            <article
              className={`workspace-stat overview-metric overview-metric--${metric.tone}`}
              key={metric.label}
            >
              <span>
                <MetricIcon size={17} />
                {metric.label}
              </span>
              <strong>{formatCurrencySummary(metric.value)}</strong>
              {metric.change && (
                <ChangeNote
                  change={metric.change}
                  label={previousPeriod?.label}
                  currency={chartCurrency}
                  upIsGood={metric.upIsGood}
                />
              )}
              <small>{metric.detail}</small>
            </article>
          )
        })}
      </section>
      {insights && (
        <div className="overview-insights-strip" aria-label="Monthly cash flow forecast">
          <span className={`insight-pill insight-pill--${insights.status.toLowerCase()}`}>
            Pace: {insights.status}
          </span>
          <span>
            Projected month-end: <strong>{formatCurrency(insights.projectedMonthEnd, chartCurrency)}</strong>
          </span>
          {insights.safeToSpend && (
            <span className="overview-safe-to-spend">
              Safe to spend: <strong>{formatCurrency(insights.safeToSpend.perDay, chartCurrency)}/day</strong>{' '}
              {insights.safeToSpend.until}
            </span>
          )}
          {insights.runwayDays != null && (
            <span>
              Cash runway: <strong>{insights.runwayDays} day{insights.runwayDays === 1 ? '' : 's'}</strong>
            </span>
          )}
        </div>
      )}
      <div className="overview-grid">
        {order.map((id) => (
          <div className={`overview-widget overview-widget--${id}`} key={id}>
            {sections[id]}
          </div>
        ))}
      </div>
    </div>
  )
}
