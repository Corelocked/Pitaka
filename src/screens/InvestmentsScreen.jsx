import { lazy } from 'react'
import PageSummary from '../components/PageSummary'
import { ChartIcon } from '../components/Icons'

const InvestmentsTable = lazy(() => import('../components/InvestmentsTable'))

export default function InvestmentsScreen({
  isPro,
  investments = [],
  onAddInvestment,
  onEditInvestment,
  onDeleteInvestment,
  onNavigatePro
}) {
  return (
    <div className="mobile-content page-shell">
      <PageSummary
        title="Investments"
        description="Keep track of your holdings, cost, and current value."
        stats={[]}
      />

      <div className="card page-hero-card">
        <div className="card-header">
          <div>
            <h3 className="card-title"><ChartIcon size={18} /> Investments</h3>
            <p className="card-subtitle">
              {isPro
                ? 'Record positions, refresh values, and keep your portfolio organized beside your goals.'
                : 'Investment tracking is available on Pro. Upgrade to unlock portfolio monitoring and position management.'}
            </p>
          </div>
          {isPro ? (
            <button onClick={onAddInvestment} className="btn btn-primary">
              + Add investment
            </button>
          ) : (
            <button onClick={onNavigatePro} className="btn btn-primary">
              Unlock Pro
            </button>
          )}
        </div>
        {isPro ? (
          <InvestmentsTable
            investments={investments}
            onEdit={onEditInvestment}
            onDelete={onDeleteInvestment}
          />
        ) : (
          <div className="empty-state">
            <div className="empty-state-icon"><ChartIcon size={56} /></div>
            <div className="empty-state-title">Investment Tracking Is Pro Only</div>
            <div className="empty-state-description">
              Upgrade to Pro to record positions, monitor portfolio value, and manage investment performance.
            </div>
            <button className="btn btn-primary" onClick={onNavigatePro}>
              See Pro Features
            </button>
          </div>
        )}
      </div>
    </div>
  )
}
