import { useEffect, useMemo, useRef, useState } from 'react'
import { ActivityIcon, ChevronDownIcon, IncomeIcon, ExpenseIcon, SearchIcon, TransferIcon, TrendUpIcon, WalletIcon } from './Icons'
import {
  formatCurrency,
  formatCurrencySummary,
  summarizeByCurrency
} from '../utils/currency'
import { buildTransactionFeed } from '../utils/transactions'
import { useConfirm } from '../contexts/useConfirm'

const TYPES = [
  { id: 'all', label: 'All' },
  { id: 'expense', label: 'Expenses' },
  { id: 'income', label: 'Income' },
  { id: 'transfer', label: 'Transfers' }
]
const TYPE_ICONS = {
  income: IncomeIcon,
  expense: ExpenseIcon,
  transfer: TransferIcon
}
// Transfer rows by transferType (see utils/transactions getTransferType).
const TRANSFER_ICONS = {
  transfer: TransferIcon,
  adjustment: WalletIcon,
  savingsContribution: TrendUpIcon,
  savingsWithdrawal: TrendUpIcon
}
const TYPE_LABELS = { income: 'Income', expense: 'Expense', transfer: 'Transfer' }
const TRANSFER_LABELS = {
  transfer: 'Transfer',
  adjustment: 'Balance update',
  savingsContribution: 'Savings contribution',
  savingsWithdrawal: 'Savings withdrawal'
}

const getEntryLabel = (entry) => (
  entry.type === 'transfer' ? (TRANSFER_LABELS[entry.transferType] || 'Transfer') : (TYPE_LABELS[entry.type] || 'Transaction')
)

// Savings contributions and withdrawals also move the goal balance, so they keep a confirmation step.
const isSavingsEntry = (entry) => entry.type === 'transfer' && ['savingsContribution', 'savingsWithdrawal'].includes(entry.transferType)

const getDeleteDescription = (entry) => {
  const amount = formatCurrency(entry.amount, entry.currency)
  if (entry.transferType === 'savingsContribution') {
    return `${entry.title} · ${amount}. The money goes back to the account and out of the goal. This cannot be undone.`
  }
  if (entry.transferType === 'savingsWithdrawal') {
    return `${entry.title} · ${amount}. The money goes back into the goal and out of the account. This cannot be undone.`
  }
  return `${entry.title} · ${amount}. This will update your account balance and cannot be undone.`
}

const getAmountSign = (entry) => {
  if (entry.type === 'income') return '+'
  if (entry.type === 'expense') return '−'
  if (entry.direction === 'in') return '+'
  if (entry.direction === 'out') return '−'
  return ''
}

export default function TransactionFeed({
  incomes,
  expenses,
  transfers,
  allIncomes,
  allExpenses,
  allTransfers,
  wallets = [],
  savings = [],
  categories = [],
  initialCategoryFilter = '',
  initialWalletFilter = '',
  onEdit,
  onDelete,
  onRestore,
  onDuplicate,
  onNotice,
  onAdd
}) {
  const [type, setType] = useState('all')
  const [query, setQuery] = useState('')
  const [accountId, setAccountId] = useState(initialWalletFilter)
  const [categoryFilter, setCategoryFilter] = useState(initialCategoryFilter)
  const [searchAllMonths, setSearchAllMonths] = useState(false)
  const [limit, setLimit] = useState(30)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(null)
  // After a delete, focus moves to the neighbouring row (or the list status when it empties).
  const [focusAfterDelete, setFocusAfterDelete] = useState(null)
  const summaryRefs = useRef(new Map())
  const listStatusRef = useRef(null)
  const confirm = useConfirm()

  useEffect(() => {
    setCategoryFilter(initialCategoryFilter || '')
  }, [initialCategoryFilter])

  useEffect(() => {
    setAccountId(initialWalletFilter || '')
  }, [initialWalletFilter])

  const activeIncomes = searchAllMonths && allIncomes ? allIncomes : incomes
  const activeExpenses = searchAllMonths && allExpenses ? allExpenses : expenses
  const activeTransfers = searchAllMonths && allTransfers ? allTransfers : transfers

  const entries = useMemo(
    () => buildTransactionFeed({ incomes: activeIncomes, expenses: activeExpenses, transfers: activeTransfers, wallets, savings }),
    [activeIncomes, activeExpenses, activeTransfers, wallets, savings]
  )

  const categoryOptions = useMemo(() => {
    const names = new Set((categories || []).map((c) => c.name).filter(Boolean))
    entries.forEach((entry) => {
      if (entry.type === 'expense' && entry.category) names.add(entry.category)
    })
    return [...names].sort((a, b) => a.localeCompare(b))
  }, [categories, entries])

  const filtered = entries.filter(
    (entry) =>
      (type === 'all' || entry.type === type) &&
      (!accountId ||
        [entry.walletId, entry.fromWalletId, entry.toWalletId].includes(
          accountId
        )) &&
      (!categoryFilter || entry.category === categoryFilter) &&
      `${entry.title} ${entry.account} ${entry.category} ${entry.notes || ''} ${(entry.tags || []).join(' ')} ${entry.amount}`
        .toLowerCase()
        .includes(query.trim().toLowerCase())
  )

  const incomeTotal = formatCurrencySummary(
    summarizeByCurrency(
      filtered.filter((entry) => entry.type === 'income'),
      (entry) => entry.amount,
      (entry) => entry.currency
    )
  )
  const expenseTotal = formatCurrencySummary(
    summarizeByCurrency(
      filtered.filter((entry) => entry.type === 'expense'),
      (entry) => entry.amount,
      (entry) => entry.currency
    )
  )
  const hasFilters = Boolean(query.trim() || accountId || categoryFilter || type !== 'all' || searchAllMonths)
  const clearFilters = () => {
    setQuery('')
    setType('all')
    setAccountId('')
    setCategoryFilter('')
    setSearchAllMonths(false)
    setLimit(30)
  }

  // Feed entries carry display-only fields; undo and duplicate use the stored record.
  const findStoredRecord = (entry) => {
    const source = entry.type === 'income'
      ? (allIncomes || incomes)
      : entry.type === 'expense'
        ? (allExpenses || expenses)
        : (allTransfers || transfers)
    return (source || []).find((item) => item.id === entry.id) || null
  }

  useEffect(() => {
    if (!focusAfterDelete) return
    // Wait until the deleted row has left the list.
    if (filtered.some((entry) => entry.key === focusAfterDelete.deletedKey)) return
    const target = focusAfterDelete.targetKey ? summaryRefs.current.get(focusAfterDelete.targetKey) : null
    if (target?.isConnected) target.focus()
    else listStatusRef.current?.focus()
    setFocusAfterDelete(null)
  }, [filtered, focusAfterDelete])

  const remove = async (entry) => {
    const record = findStoredRecord(entry)
    const undoable = !isSavingsEntry(entry) && record && typeof onRestore === 'function' && typeof onNotice === 'function'
    if (
      !undoable &&
      !(await confirm({
        title: `Delete ${getEntryLabel(entry).toLowerCase()}?`,
        description: getDeleteDescription(entry),
        confirmText: 'Delete',
        cancelText: 'Keep transaction'
      }))
    )
      return
    const visible = filtered.slice(0, limit)
    const index = visible.findIndex((item) => item.key === entry.key)
    const neighbour = index >= 0 ? (visible[index + 1] || visible[index - 1]) : null
    setDeleting(entry.key)
    setError('')
    try {
      // Offline deletes resolve only once the server acknowledges them, but the row is gone
      // locally right away, so offer Undo immediately.
      const pending = Promise.resolve(onDelete(entry))
      setFocusAfterDelete({ deletedKey: entry.key, targetKey: neighbour?.key || null })
      if (undoable) {
        onNotice({
          message: `${getEntryLabel(entry)} deleted`,
          actionText: 'Undo',
          onAction: () => onRestore(entry.type, record)
        })
      }
      await pending
    } catch (err) {
      setFocusAfterDelete(null)
      // The record was not deleted, so withdraw the Undo offer.
      if (undoable) onNotice(null)
      setError(err.message || 'Could not delete. Please try again.')
    } finally {
      setDeleting(null)
    }
  }

  return (
    <div className="activity-workspace">
      <div className="workspace-summary-stats activity-summary">
        <div className="workspace-stat">
          <span>Money in</span>
          <strong className="amount-income">{incomeTotal}</strong>
        </div>
        <div className="workspace-stat">
          <span>Money out</span>
          <strong>{expenseTotal}</strong>
        </div>
        <div className="workspace-stat">
          <span>Transactions</span>
          <strong>{filtered.length}</strong>
        </div>
      </div>
      <section className="card activity-card" aria-label="Transaction history">
        <div className="activity-tools">
          <label className="activity-search">
            <span className="sr-only">Search transactions</span>
            <SearchIcon size={18} />
            <input
              type="search"
              value={query}
              placeholder={searchAllMonths ? 'Search all months…' : 'Search this period…'}
              onChange={(event) => {
                setQuery(event.target.value)
                setLimit(30)
              }}
            />
          </label>
          <label>
            <span className="sr-only">Filter by account</span>
            <select
              value={accountId}
              onChange={(event) => {
                setAccountId(event.target.value)
                setLimit(30)
              }}
            >
              <option value="">All accounts</option>
              {wallets.map((wallet) => (
                <option key={wallet.id} value={wallet.id}>
                  {wallet.name}
                </option>
              ))}
            </select>
          </label>
          {categoryOptions.length > 0 && (
            <label>
              <span className="sr-only">Filter by category</span>
              <select
                value={categoryFilter}
                onChange={(event) => {
                  setCategoryFilter(event.target.value)
                  setLimit(30)
                }}
              >
                <option value="">All categories</option>
                {categoryOptions.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <div
          className="activity-filters"
          role="group"
          aria-label="Transaction type"
        >
          {TYPES.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={type === option.id}
              className={type === option.id ? 'active' : ''}
              onClick={() => {
                setType(option.id)
                setLimit(30)
              }}
            >
              {option.label}
            </button>
          ))}
          {allIncomes && allExpenses && (
            <button
              type="button"
              aria-pressed={searchAllMonths}
              className={searchAllMonths ? 'active' : ''}
              onClick={() => {
                setSearchAllMonths((v) => !v)
                setLimit(30)
              }}
            >
              All months
            </button>
          )}
        </div>
        {hasFilters && filtered.length > 0 && (
          <div className="activity-filter-status">
            <span aria-live="polite" tabIndex={-1} ref={listStatusRef}>{filtered.length} matching transaction{filtered.length === 1 ? '' : 's'}</span>
            <button type="button" className="text-action" onClick={clearFilters}>Clear filters</button>
          </div>
        )}
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        {filtered.length === 0 ? (
          <div className="finance-empty">
            <ActivityIcon size={36} />
            <h3 tabIndex={-1} ref={listStatusRef}>
              {entries.length
                ? 'No matching transactions'
                : 'Your money story starts here'}
            </h3>
            <p>
              {entries.length
                ? (searchAllMonths ? 'Try another search, category, or account.' : 'Try another search, account, or tap "All months".')
                : 'Record your first expense or income to see it here.'}
            </p>
            <button
              className="btn btn-primary"
              onClick={() => (entries.length ? clearFilters() : onAdd())}
            >
              {entries.length ? 'Clear filters' : 'Add a transaction'}
            </button>
          </div>
        ) : (
          <div className="activity-list">
            {filtered.slice(0, limit).map((entry, index, visible) => {
              const Icon = (entry.type === 'transfer' && TRANSFER_ICONS[entry.transferType]) || TYPE_ICONS[entry.type] || TransferIcon
              const dateLabel = new Date(
                `${entry.date}T00:00:00`
              ).toLocaleDateString('en-PH', {
                weekday: 'short',
                month: 'short',
                day: 'numeric'
              })
              // Only plain account-to-account transfers open the transfer form.
              const canEdit = entry.type !== 'transfer' || entry.editable === true
              const isSavingsRow = isSavingsEntry(entry)
              return (
                <div key={entry.key}>
                  {(index === 0 || visible[index - 1].date !== entry.date) && (
                    <h3 className="activity-date">{dateLabel}</h3>
                  )}
                  <details className="activity-entry">
                    <summary
                      ref={(node) => {
                        if (node) summaryRefs.current.set(entry.key, node)
                        else summaryRefs.current.delete(entry.key)
                      }}
                    >
                      <span
                        className={`activity-type activity-type--${entry.type}`}
                      >
                        <Icon size={20} />
                      </span>
                      <span className="activity-entry-copy">
                        <strong>{entry.title}</strong>
                        <span>
                          {entry.category} · {entry.account}
                        </span>
                      </span>
                      <span className={`activity-amount amount-${entry.type}`}>
                        {getAmountSign(entry)}
                        {formatCurrency(entry.amount, entry.currency)}
                      </span>
                      <span className="activity-expand" aria-hidden="true">
                        <ChevronDownIcon size={16} />
                      </span>
                    </summary>
                    <div className="activity-entry-details">
                      <p>
                        {entry.notes || 'No notes'}
                        {entry.tags?.length > 0 &&
                          ` · ${entry.tags.join(', ')}`}
                      </p>
                      <div>
                        {canEdit && (
                          <button
                            className="btn btn-secondary"
                            onClick={() => onEdit(entry)}
                          >
                            Edit {entry.type}
                          </button>
                        )}
                        {isSavingsRow && (
                          <button
                            className="btn btn-secondary"
                            onClick={() => onEdit(entry)}
                          >
                            View savings goal
                          </button>
                        )}
                        {onDuplicate && entry.type !== 'transfer' && (
                          <button
                            className="btn btn-secondary"
                            onClick={() => onDuplicate(entry)}
                          >
                            Duplicate
                          </button>
                        )}
                        <button
                          className="btn danger"
                          disabled={deleting === entry.key}
                          onClick={() => remove(entry)}
                        >
                          {deleting === entry.key ? 'Deleting…' : 'Delete'}
                        </button>
                      </div>
                    </div>
                  </details>
                </div>
              )
            })}
          </div>
        )}
        {filtered.length > 0 && (
          <div className="activity-footer">
            <span>
              {Math.min(limit, filtered.length)} of {filtered.length}{' '}
              transactions
            </span>
            {limit < filtered.length && (
              <button
                className="btn btn-secondary"
                onClick={() => setLimit(limit + 30)}
              >
                Show more
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  )
}
