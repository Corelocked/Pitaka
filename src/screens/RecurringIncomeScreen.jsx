import { lazy, useMemo } from 'react'
import PageSummary from '../components/PageSummary'
import { IncomeIcon } from '../components/Icons'
import { formatCurrencySummary, getWalletCurrency, summarizeByCurrency } from '../utils/currency'
import { getMonthlyEquivalent } from '../utils/recurring'

const RecurringIncomesTable = lazy(() => import('../components/RecurringIncomesTable'))

export default function RecurringIncomeScreen({
  isPro,
  recurringIncomes = [],
  filteredIncomes = [],
  walletBalances = [],
  onAddRecurringIncome,
  onEditRecurringIncome,
  onDeleteRecurringIncome,
  onPostRecurringIncome,
  onBulkDelete,
  onNavigatePro,
  onNotice
}) {
  // Semi-monthly ₱10,000 counts as ₱20,000 a month; weekly/bi-weekly use 52 and 26 paydays a year.
  const monthlyEstimate = useMemo(() => {
    const walletMap = new Map(walletBalances.map((wallet) => [wallet.id, wallet]))
    return formatCurrencySummary(
      summarizeByCurrency(
        recurringIncomes.filter((schedule) => schedule.isActive !== false),
        (schedule) => getMonthlyEquivalent(schedule.amount, schedule),
        (schedule) => schedule.currency || getWalletCurrency(walletMap.get(schedule.walletId))
      )
    )
  }, [recurringIncomes, walletBalances])

  if (!isPro) {
    return (
      <div className="mobile-content page-shell">
        <div className="card" style={{ textAlign: 'center', padding: '40px 20px' }}>
          <h2 style={{ marginBottom: '16px' }}>Recurring Income</h2>
          <p style={{ marginBottom: '24px', opacity: 0.7 }}>This feature is exclusively available to Pro subscribers.</p>
          <button onClick={onNavigatePro} className="btn btn-primary">
            Upgrade to Pro
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="mobile-content page-shell">
      <PageSummary
        title="Recurring Income"
        description="Manage repeating income schedules and keep the next payout dates accurate."
        stats={[
          { label: 'Schedules', value: recurringIncomes.length },
          { label: 'Est. monthly', value: monthlyEstimate },
          { label: 'This Month Entries', value: filteredIncomes.length }
        ]}
      />

      <div className="card page-hero-card">
        <div className="card-header">
          <div>
            <h3 className="card-title"><IncomeIcon size={18} /> Income schedules</h3>
            <p className="card-subtitle">Create and maintain salary, allowance, or retainer schedules.</p>
          </div>
          <button onClick={onAddRecurringIncome} className="btn btn-primary">
            + Add recurring income
          </button>
        </div>
        <RecurringIncomesTable
          recurringIncomes={recurringIncomes}
          wallets={walletBalances}
          onEditRecurringIncome={onEditRecurringIncome}
          onDeleteRecurringIncome={onDeleteRecurringIncome}
          onPostRecurringIncome={async (schedule) => {
            try {
              await onPostRecurringIncome(schedule.id)
              onNotice?.(`Posted "${schedule.source}" to income`)
            } catch (err) {
              onNotice?.(err?.message || `Could not post "${schedule.source}"`)
            }
          }}
          selectable
          onBulkDelete={onBulkDelete}
        />
      </div>
    </div>
  )
}
