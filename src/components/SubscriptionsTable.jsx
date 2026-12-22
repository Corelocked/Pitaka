import { useState } from 'react'
import DataTable from './DataTable'
import { useConfirm } from '../contexts/useConfirm'
import { FolderIcon } from './Icons'
import { formatCurrency, getWalletCurrency } from '../utils/currency'
import { getIntervalLabel, getMonthlyEquivalent } from '../utils/recurring'

// 'Twice a month · ₱2,000.00/mo'; monthly schedules show just the label.
function formatInterval(row, currency) {
  const label = getIntervalLabel(row)
  if (!row.intervalType || row.intervalType === 'monthly') return label
  return `${label} · ${formatCurrency(getMonthlyEquivalent(row.amount, row), currency)}/mo`
}

export default function SubscriptionsTable({
  subscriptions = [],
  wallets = [],
  onEditSubscription,
  onDeleteSubscription,
  onPostSubscription,
  selectable = false,
  onBulkDelete
}) {
  const confirm = useConfirm()
  const [postingId, setPostingId] = useState(null)
  const walletNameById = (walletId) => wallets.find((wallet) => wallet.id === walletId)?.name || 'Unknown account'
  const currencyFor = (row) => row.currency || getWalletCurrency(wallets.find((wallet) => wallet.id === row.walletId))

  const columns = [
    { key: 'name', header: 'Subscription', className: 'col-name', width: '200px', render: (row) => row.name, sortable: true },
    { key: 'walletId', header: 'Account', className: 'col-wallet', width: '150px', render: (row) => walletNameById(row.walletId), sortable: true, sortValue: (row) => walletNameById(row.walletId) },
    { key: 'amount', header: 'Amount', className: 'amount', width: '120px', render: (row) => formatCurrency(row.amount || 0, currencyFor(row)), sortable: true, sortValue: (row) => Number(row.amount || 0), mobileSummary: true },
    { key: 'nextDueDate', header: 'Next Due', className: 'col-date', width: '130px', render: (row) => row.nextDueDate || row.startDate || '—', sortable: true },
    { key: 'interval', header: 'Interval', className: 'col-interval', width: '170px', render: (row) => formatInterval(row, currencyFor(row)), sortable: true, sortValue: (row) => getMonthlyEquivalent(row.amount, row) },
    {
      key: 'actions',
      header: 'Actions',
      className: 'col-actions actions',
      width: '190px',
      render: (row) => (
        <>
          {onPostSubscription && (
            <button
              className="edit-btn"
              disabled={postingId === row.id}
              onClick={async () => {
                setPostingId(row.id)
                try {
                  await onPostSubscription(row)
                } finally {
                  setPostingId(null)
                }
              }}
            >
              {postingId === row.id ? 'Posting…' : 'Post now'}
            </button>
          )}
          <button className="edit-btn" onClick={() => onEditSubscription?.(row)}>Edit</button>
          <button
            className="delete-btn"
            onClick={async () => {
              const ok = await confirm({
                title: 'Delete subscription',
                description: `Delete subscription "${row.name}"? It will no longer appear in Upcoming Bills.`,
                confirmText: 'Delete',
                cancelText: 'Cancel'
              })

              if (ok) {
                await onDeleteSubscription?.(row.id)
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
      tableClassName="table table--subscriptions"
      columns={columns}
      data={subscriptions}
      rowKey={(row) => row.id}
      emptyState={(
        <div className="empty-state">
          <div className="icon"><FolderIcon size={22} /></div>
          <p>No subscriptions yet</p>
        </div>
      )}
      selectable={selectable}
      onBulkDelete={onBulkDelete}
    />
  )
}
