import { useState } from 'react'
import DataTable from './DataTable'
import { useConfirm } from '../contexts/useConfirm'
import { IncomeIcon } from './Icons'
import { DEFAULT_CURRENCY, formatCurrency, getWalletCurrency } from '../utils/currency'
import { getIntervalLabel, getMonthlyEquivalent } from '../utils/recurring'

// 'Twice a month · ₱20,000.00/mo'; monthly schedules show just the label.
function formatInterval(row, currency) {
  const label = getIntervalLabel(row)
  if (!row.intervalType || row.intervalType === 'monthly') return label
  return `${label} · ${formatCurrency(getMonthlyEquivalent(row.amount, row), currency)}/mo`
}

function formatAuditStatus(row) {
  if (row.lastPostedAt || row.lastPostedDate) {
    return {
      label: `Posted ${row.lastPostedAt || row.lastPostedDate}`,
      tone: 'post'
    }
  }

  if (row.lastSkippedAt || row.lastSkippedDate) {
    return {
      label: `Skipped ${row.lastSkippedAt || row.lastSkippedDate}`,
      tone: 'skip'
    }
  }

  return {
    label: 'No runs yet',
    tone: 'pending'
  }
}

export default function RecurringIncomesTable({
  recurringIncomes = [],
  wallets = [],
  onEditRecurringIncome,
  onDeleteRecurringIncome,
  onPostRecurringIncome,
  selectable = false,
  onBulkDelete
}) {
  const confirm = useConfirm()
  const [postingId, setPostingId] = useState(null)
  const walletNameById = (walletId) => wallets.find((wallet) => wallet.id === walletId)?.name || 'No account'
  const currencyFor = (row) => {
    const wallet = wallets.find((entry) => entry.id === row.walletId)
    return row.currency || getWalletCurrency(wallet) || DEFAULT_CURRENCY
  }

  const columns = [
    {
      key: 'source',
      header: 'Source',
      className: 'col-name',
      width: '200px',
      render: (row) => row.source,
      sortable: true,
      sortValue: (row) => row.source
    },
    { key: 'walletId', header: 'Account', className: 'col-wallet', width: '150px', render: (row) => walletNameById(row.walletId), sortable: true, sortValue: (row) => walletNameById(row.walletId) },
    { key: 'amount', header: 'Amount', className: 'amount', width: '120px', render: (row) => formatCurrency(row.amount || 0, currencyFor(row)), sortable: true, sortValue: (row) => Number(row.amount || 0), mobileSummary: true },
    { key: 'interval', header: 'Interval', className: 'col-interval', width: '170px', render: (row) => formatInterval(row, currencyFor(row)), sortable: true, sortValue: (row) => getMonthlyEquivalent(row.amount, row) },
    { key: 'nextDueDate', header: 'Next Run', className: 'col-date', width: '130px', render: (row) => row.nextDueDate || row.startDate || 'Pending', sortable: true },
    ...(recurringIncomes.some((row) => row.lastPostedAt || row.lastPostedDate || row.lastSkippedAt || row.lastSkippedDate) ? [{
      key: 'lastActivity',
      header: 'Last Activity',
      className: 'col-date table-audit-cell',
      width: '150px',
      render: (row) => {
        const audit = formatAuditStatus(row)
        return <span className={`table-audit-chip table-audit-chip--${audit.tone}`}>{audit.label}</span>
      },
      sortable: true,
      sortValue: (row) => row.lastPostedAt || row.lastPostedDate || row.lastSkippedAt || row.lastSkippedDate || ''
    }] : []),
    {
      key: 'actions',
      header: 'Actions',
      className: 'col-actions actions',
      width: '190px',
      render: (row) => (
        <>
          {onPostRecurringIncome && (
            <button
              className="edit-btn"
              disabled={postingId === row.id}
              onClick={async () => {
                setPostingId(row.id)
                try {
                  await onPostRecurringIncome(row)
                } finally {
                  setPostingId(null)
                }
              }}
            >
              {postingId === row.id ? 'Posting…' : 'Post now'}
            </button>
          )}
          <button className="edit-btn" onClick={() => onEditRecurringIncome?.(row)}>Edit</button>
          <button
            className="delete-btn"
            onClick={async () => {
              const ok = await confirm({
                title: 'Delete recurring income',
                description: `Delete recurring income "${row.source}"? Future auto-posting will stop.`,
                confirmText: 'Delete',
                cancelText: 'Cancel'
              })

              if (ok) {
                await onDeleteRecurringIncome?.(row.id)
              }
            }}
          >
            Delete
          </button>
        </>
      )
    }
  ]

  return (
    <DataTable
      tableClassName="table table--recurring-incomes"
      columns={columns}
      data={recurringIncomes}
      rowKey={(row) => row.id}
      emptyState={(
        <div className="table-empty-state table-empty-state--transactions">
          <div className="table-empty-state-icon"><IncomeIcon size={22} /></div>
          <p className="table-empty-state-text">No recurring income schedules yet</p>
        </div>
      )}
      selectable={selectable}
      onBulkDelete={onBulkDelete}
    />
  )
}
