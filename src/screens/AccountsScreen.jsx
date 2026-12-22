import { lazy } from 'react'
import PageSummary from '../components/PageSummary'
import DebtPayoffPanel from '../components/DebtPayoffPanel'
import { WalletIcon } from '../components/Icons'

const WalletsTable = lazy(() => import('../components/WalletsTable'))

export default function AccountsScreen({
  walletBalances = [],
  walletBalanceSummary,
  creditCardSummaries = [],
  walletLinkedCounts,
  onAddWallet,
  onEditWallet,
  onDeleteWallet,
  onReconcileWallet,
  onBulkDelete
}) {
  return (
    <div className="mobile-content page-shell">
      <PageSummary
        title="Accounts"
        description="Keep your cash, bank accounts, e-wallets, and cards together."
        stats={[
          { label: 'Accounts', value: walletBalances.length },
          { label: 'Current balance', value: walletBalanceSummary }
        ]}
      />

      <div className="card page-hero-card">
        <div className="card-header">
          <div>
            <h3 className="card-title"><WalletIcon size={18} /> Your accounts</h3>
            <p className="card-subtitle">Your balances at a glance. If one is off, use Update balance to match your bank or wallet.</p>
          </div>
          <button onClick={onAddWallet} className="btn btn-primary">
            + Add account
          </button>
        </div>
        <WalletsTable
          wallets={walletBalances}
          linkedCounts={walletLinkedCounts}
          onEditWallet={onEditWallet}
          onDeleteWallet={onDeleteWallet}
          onReconcileWallet={onReconcileWallet}
          selectable
          onBulkDelete={onBulkDelete}
        />
      </div>

      <DebtPayoffPanel creditCardSummaries={creditCardSummaries} />
    </div>
  )
}
