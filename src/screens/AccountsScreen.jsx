import { lazy } from 'react'
import PageSummary from '../components/PageSummary'
import DebtPayoffPanel from '../components/DebtPayoffPanel'
import { WalletIcon } from '../components/Icons'

const WalletsTable = lazy(() => import('../components/WalletsTable'))

export default function AccountsScreen({
  walletBalances = [],
  walletBalanceSummary,
  creditCardSummaries = [],
  onAddWallet,
  onEditWallet,
  onDeleteWallet,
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
            <p className="card-subtitle">Your balances at a glance. Open an account for details.</p>
          </div>
          <button onClick={onAddWallet} className="btn btn-primary">
            + Add account
          </button>
        </div>
        <WalletsTable
          wallets={walletBalances}
          onEditWallet={onEditWallet}
          onDeleteWallet={onDeleteWallet}
          selectable
          onBulkDelete={onBulkDelete}
        />
      </div>

      <DebtPayoffPanel creditCardSummaries={creditCardSummaries} />
    </div>
  )
}
