import { lazy } from 'react'
import PageSummary from '../components/PageSummary'
import { ExpenseIcon } from '../components/Icons'

const SubscriptionsTable = lazy(() => import('../components/SubscriptionsTable'))

export default function SubscriptionsScreen({
  isPro,
  subscriptions = [],
  walletBalances = [],
  onOpenSubscriptionSheet,
  onDeleteSubscription,
  onPostSubscriptionBill,
  onBulkDelete,
  onNavigate,
  onNotice
}) {
  if (!isPro) {
    return (
      <div className="mobile-content page-shell">
        <PageSummary
          title="Bills & subscriptions"
          description="Track recurring charges with upcoming-bill visibility and automatic deductions on their due dates."
          stats={[
            { label: 'Current Plan', value: 'Basic' },
            { label: 'Feature Access', value: 'Pro only' }
          ]}
        />

        <div className="card page-hero-card">
          <div className="card-header">
            <div>
              <h3 className="card-title"><ExpenseIcon size={18} /> Pro Required</h3>
              <p className="card-subtitle">Subscriptions, upcoming bill tracking, and automatic recurring deductions are available on Pitaka Pro.</p>
            </div>
          </div>
          <div className="form-buttons" style={{ display: 'flex', gap: '8px', marginTop: '1rem' }}>
            <button type="button" className="btn-secondary" style={{ flex: 1 }} onClick={() => onNavigate('settings')}>
              Back
            </button>
            <button type="button" className="btn-primary" style={{ flex: 1 }} onClick={() => onNavigate('pro')}>
              View Pro Access
            </button>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="mobile-content page-shell">
      <PageSummary
        title="Bills & subscriptions"
        description="Track recurring charges, monitor what is due next, and let each bill deduct automatically on schedule."
        stats={[
          { label: 'Active Plans', value: subscriptions.length },
          { label: 'Category', value: 'Subscription' }
        ]}
      />

      <div className="card page-hero-card">
        <div className="card-header">
          <div>
            <h3 className="card-title"><ExpenseIcon size={18} /> Bills &amp; subscriptions</h3>
            <p className="card-subtitle">Manage recurring bills and let each due date log itself automatically into your expenses.</p>
          </div>
          <button onClick={() => onOpenSubscriptionSheet()} className="btn btn-primary">
            + Add subscription
          </button>
        </div>
        <SubscriptionsTable
          subscriptions={subscriptions}
          wallets={walletBalances}
          onEditSubscription={onOpenSubscriptionSheet}
          onDeleteSubscription={onDeleteSubscription}
          onPostSubscription={async (sub) => {
            await onPostSubscriptionBill(sub)
            onNotice?.(`Posted "${sub.name}" to expenses`)
          }}
          selectable
          onBulkDelete={onBulkDelete}
        />
      </div>
    </div>
  )
}
