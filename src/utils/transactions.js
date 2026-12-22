import { DEFAULT_CURRENCY, getWalletCurrency } from './currency.js'

// Stored transfer kinds (the `transferKind` field on a transfers doc).
export const TRANSFER_KINDS = {
  // Wallet -> savings goal contribution (fromWalletId + toSavingsId)
  SAVINGS_CONTRIBUTION: 'walletToSavings',
  // Savings goal -> wallet withdrawal (fromSavingsId + toWalletId)
  SAVINGS_WITHDRAWAL: 'savingsWithdrawal',
  // One-sided balance update from "Update balance" (toWalletId OR fromWalletId only)
  ADJUSTMENT: 'adjustment'
}

/**
 * Normalized type of a transfer record:
 * 'adjustment' | 'savingsWithdrawal' | 'savingsContribution' | 'transfer'.
 * Legacy contributions may lack transferKind but have toSavingsId or no toWalletId.
 */
export function getTransferType(transfer) {
  if (!transfer) return 'transfer'
  if (transfer.transferKind === TRANSFER_KINDS.ADJUSTMENT) return 'adjustment'
  if (transfer.transferKind === TRANSFER_KINDS.SAVINGS_WITHDRAWAL || transfer.fromSavingsId) return 'savingsWithdrawal'
  if (transfer.transferKind === TRANSFER_KINDS.SAVINGS_CONTRIBUTION || transfer.toSavingsId || !transfer.toWalletId) return 'savingsContribution'
  return 'transfer'
}

export const isBalanceAdjustment = (transfer) => getTransferType(transfer) === 'adjustment'

export const isSavingsTransfer = (transfer) => {
  const type = getTransferType(transfer)
  return type === 'savingsContribution' || type === 'savingsWithdrawal'
}

// Transfers that belong to a savings goal (contributions into it and withdrawals out of it).
export function getSavingsLinkedTransfers(transfers = [], savingsId) {
  if (!savingsId) return []
  return transfers.filter((transfer) => transfer?.toSavingsId === savingsId || transfer?.fromSavingsId === savingsId)
}

function describeTransfer(entry, walletMap, savingsMap) {
  const walletName = (id, fallback) => walletMap.get(id)?.name || fallback
  const type = getTransferType(entry)
  if (type === 'adjustment') {
    const walletId = entry.toWalletId || entry.fromWalletId
    return {
      title: 'Balance update',
      account: walletName(walletId, 'Account'),
      category: 'Balance update',
      direction: entry.toWalletId ? 'in' : 'out',
      walletId
    }
  }
  if (type === 'savingsWithdrawal') {
    const goalName = savingsMap.get(entry.fromSavingsId)?.goal || entry.savingsGoalName || 'savings goal'
    return {
      title: `Withdrawn from ${goalName}`,
      account: `${goalName} → ${walletName(entry.toWalletId, 'Account')}`,
      category: 'Savings',
      direction: 'in',
      walletId: entry.toWalletId
    }
  }
  if (type === 'savingsContribution') {
    const goalName = savingsMap.get(entry.toSavingsId)?.goal || entry.savingsGoalName || ''
    return {
      title: 'Savings contribution',
      account: `${walletName(entry.fromWalletId, 'Account')} → ${goalName || walletName(entry.toWalletId, 'Savings goal')}`,
      category: 'Transfer',
      direction: 'out',
      walletId: entry.fromWalletId
    }
  }
  return {
    title: 'Account transfer',
    account: `${walletName(entry.fromWalletId, 'Account')} → ${walletName(entry.toWalletId, 'Account')}`,
    category: 'Transfer',
    direction: null,
    walletId: entry.fromWalletId
  }
}

/**
 * Activity feed rows (newest first). Transfer rows also carry:
 * - transferType: see getTransferType
 * - direction: 'in' | 'out' for one-sided movements (adjustments, savings), null for transfers
 * - editable: only plain account-to-account transfers open the transfer form
 */
export function buildTransactionFeed({
  incomes = [],
  expenses = [],
  transfers = [],
  wallets = [],
  savings = []
}) {
  const walletMap = new Map(wallets.map((wallet) => [wallet.id, wallet]))
  const savingsMap = new Map((savings || []).map((goal) => [goal.id, goal]))
  return [
    ...incomes.map((entry) => ({
      ...entry,
      type: 'income',
      title: entry.source || 'Income'
    })),
    ...expenses.map((entry) => ({
      ...entry,
      type: 'expense',
      title: entry.description || 'Expense'
    })),
    ...transfers.map((entry) => {
      const described = describeTransfer(entry, walletMap, savingsMap)
      return {
        ...entry,
        type: 'transfer',
        transferType: getTransferType(entry),
        title: described.title,
        direction: described.direction,
        editable: getTransferType(entry) === 'transfer',
        _account: described.account,
        _category: described.category,
        _walletId: described.walletId
      }
    })
  ]
    .map(({ _account, _category, _walletId, ...entry }) => ({
      ...entry,
      key: `${entry.type}:${entry.id}`,
      currency:
        entry.currency ||
        getWalletCurrency(
          walletMap.get(entry.type === 'transfer' ? _walletId : entry.walletId)
        ) ||
        DEFAULT_CURRENCY,
      account:
        entry.type === 'transfer'
          ? _account
          : walletMap.get(entry.walletId)?.name || 'No account',
      category:
        entry.category ||
        (entry.type === 'income'
          ? 'Income'
          : entry.type === 'transfer'
            ? _category
            : 'Uncategorized')
    }))
    .sort(
      (a, b) =>
        String(b.date || '').localeCompare(String(a.date || '')) ||
        a.key.localeCompare(b.key)
    )
}

export function splitExpenseAmount(amount, splitAmount) {
  const totalCents = Math.round(Number(amount) * 100)
  const splitCents = Math.round(Number(splitAmount) * 100)
  if (
    !Number.isSafeInteger(totalCents) ||
    !Number.isSafeInteger(splitCents) ||
    splitCents <= 0 ||
    splitCents >= totalCents
  ) {
    throw new Error(
      'The split amount must be greater than zero and less than the total.'
    )
  }
  return [(totalCents - splitCents) / 100, splitCents / 100]
}
