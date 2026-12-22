import React, { useState } from 'react'
import DataTable from './DataTable'
import { useConfirm } from '../contexts/useConfirm'
import { formatCurrency, getWalletCurrency } from '../utils/currency'

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`

const DAY_MS = 24 * 60 * 60 * 1000

// "Today", "Yesterday", "3 days ago", then "Dec 23" (with the year when it differs).
function formatReconciledAt(iso, now = new Date()) {
  const date = iso ? new Date(iso) : null
  if (!date || Number.isNaN(date.getTime())) return ''
  const startOf = (value) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime()
  const days = Math.round((startOf(now) - startOf(date)) / DAY_MS)
  if (days <= 0) return 'Today'
  if (days === 1) return 'Yesterday'
  if (days < 7) return `${days} days ago`
  return date.toLocaleDateString('en-PH', {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {})
  })
}

// linkedCounts: { [walletId]: { transactions, schedules } } of records that keep an account from being deleted.
export default function WalletsTable({ wallets = [], balances = [], linkedCounts = {}, onEditWallet, onDeleteWallet, onReconcileWallet, selectable = false, onBulkDelete }) {
  const confirm = useConfirm()
  const [error, setError] = useState('')
  const typeLabel = (wallet) => {
    switch (wallet.accountType) {
      case 'credit': return 'Credit Card'
      case 'ewallet': return 'E-Wallet'
      case 'bank': return 'Bank'
      case 'savings': return 'Savings'
      case 'investment': return 'Investment'
      case 'cash': return 'Cash'
      default: return 'Other'
    }
  }

  const creditMetrics = (wallet) => {
    const balance = parseFloat(wallet.balance || 0)
    const limit = parseFloat(wallet.creditLimit || 0)
    const spent = Math.max(balance * -1, 0)
    const utilization = limit > 0 ? (spent / limit) * 100 : 0
    return { limit, spent, utilization }
  }

  const data = wallets.map(w => ({ ...w, balance: (balances.find(b => b.id === w.id)?.balance) ?? w.balance ?? 0 }))
  const hasCreditAccounts = data.some(wallet => wallet.accountType === 'credit')
  const hasMultipleCurrencies = new Set(data.map(getWalletCurrency)).size > 1
  const hasReconciled = data.some((wallet) => Boolean(wallet.lastReconciledAt))

  const columns = [
    { key: 'name', header: 'Name', className: 'col-name', render: r => r.name, sortable: true },
    { key: 'accountType', header: 'Type', className: 'col-type', width: '130px', render: r => typeLabel(r), sortable: true, sortValue: r => typeLabel(r) },
    { key: 'description', header: 'Description', className: 'col-desc', render: r => r.description || '—', exportValue: r => r.description || '' },
    ...(hasMultipleCurrencies ? [{ key: 'currency', header: 'Currency', className: 'col-currency', width: '100px', render: r => getWalletCurrency(r) }] : []),
    { key: 'startingBalance', header: 'Starting', className: 'col-start', width: '140px', render: r => formatCurrency(r.startingBalance || 0, getWalletCurrency(r)) },
    ...(hasCreditAccounts ? [{
      key: 'creditLimit',
      header: 'Limit',
      className: 'col-limit',
      width: '140px',
      render: r => r.accountType === 'credit' && r.creditLimit ? formatCurrency(r.creditLimit || 0, getWalletCurrency(r)) : '—'
    },
    {
      key: 'creditSpent',
      header: 'Used',
      className: 'col-used',
      width: '140px',
      render: r => r.accountType === 'credit' ? formatCurrency(creditMetrics(r).spent, getWalletCurrency(r)) : '—',
      sortValue: r => creditMetrics(r).spent
    },
    {
      key: 'creditUtilization',
      header: 'Utilization',
      className: 'col-utilization',
      width: '140px',
      render: r => r.accountType === 'credit' && creditMetrics(r).limit > 0 ? `${creditMetrics(r).utilization.toFixed(0)}%` : '—',
      sortValue: r => creditMetrics(r).utilization
    }] : []),
    { key: 'balance', header: 'Balance', className: 'col-balance', width: '140px', render: r => formatCurrency(r.balance || 0, getWalletCurrency(r)), sortable: true, mobileSummary: true },
    ...(hasReconciled ? [{
      key: 'lastReconciledAt',
      header: 'Last updated',
      className: 'col-reconciled',
      width: '130px',
      render: r => (r.lastReconciledAt ? formatReconciledAt(r.lastReconciledAt) : '—'),
      sortable: true,
      sortValue: r => r.lastReconciledAt || ''
    }] : []),
    { key: 'actions', header: 'Actions', className: 'col-actions actions', width: onReconcileWallet ? '260px' : '128px', render: r => (
      <>
        {/* Optimistic "temp-" rows can't be reconciled until the server confirms them. */}
        {onReconcileWallet && !String(r.id).startsWith('temp-') && (
          <button
            type="button"
            className="edit-btn wallet-reconcile-btn"
            title="Update balance"
            aria-label={`Update balance of ${r.name}`}
            onClick={() => onReconcileWallet(r)}
          >
            Update balance
          </button>
        )}
        <button className="edit-btn" title="Edit" aria-label={`Edit ${r.name}`} onClick={() => { onEditWallet && onEditWallet(r) }}>Edit</button>
        <button className="delete-btn" title="Delete" aria-label={`Delete ${r.name}`} onClick={async () => {
          setError('')
          const { transactions = 0, schedules = 0 } = linkedCounts[r.id] || {}
          if (transactions > 0 || schedules > 0) {
            // Linked accounts can't be deleted: say so up front instead of failing after "Delete?".
            const linked = [
              transactions > 0 ? plural(transactions, 'transaction') : '',
              schedules > 0 ? (schedules === 1 ? '1 bill or schedule' : `${schedules} bills or schedules`) : ''
            ].filter(Boolean).join(' and ')
            if (await confirm({
              title: `Can't delete ${r.name}`,
              description: `${r.name} has ${linked} and can't be deleted. Edit it instead?`,
              confirmText: 'Edit',
              cancelText: 'Cancel'
            })) onEditWallet?.(r)
            return
          }
          if (!await confirm({ title: 'Delete account?', description: `Remove "${r.name}"? This cannot be undone.`, confirmText: 'Delete account' })) return
          try { await onDeleteWallet?.(r.id) } catch (err) { setError(err.message || 'Could not delete this account.') }
        }}>Delete</button>
      </>
    ) }
  ]

  return (
    <>{error && <p className="form-error" role="alert">{error}</p>}<DataTable
      tableClassName="table table--wallets"
      columns={columns}
      data={data}
      searchPlaceholder="Search accounts…"
      rowKey={r => r.id}
      emptyState={(
        <div className="empty-state">
          <div className="icon empty-icon" aria-hidden></div>
          <p>No accounts yet. Add your cash, bank account, or e-wallet to get started.</p>
        </div>
      )}
      selectable={selectable}
      onBulkDelete={onBulkDelete}
    /></>
  )
}
