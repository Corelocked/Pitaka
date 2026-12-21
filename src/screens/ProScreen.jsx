import { useState } from 'react'
import { Capacitor } from '@capacitor/core'
import GooglePlayProPurchase from '../components/GooglePlayProPurchase'
import PageSummary from '../components/PageSummary'
import { ChartIcon, TrendUpIcon } from '../components/Icons'
import { createProCheckoutSession } from '../services/billingService'
import { formatCurrency } from '../utils/currency'
import { reportAppError } from '../utils/errorReporting'
import { WEB_PRO_PRICE_AMOUNT, WEB_PRO_PRICE_CURRENCY } from '../content/site.mjs'
import { PRO_PAYMENT_METHOD_LABEL } from '../config/appRoutes'

export default function ProScreen({
  user,
  userProfile,
  isPro,
  isNativeMobileApp,
  billingStatus,
  onNavigate,
  onNotice
}) {
  const [isStartingCheckout, setIsStartingCheckout] = useState(false)

  if (Capacitor.getPlatform() === 'android') {
    return <GooglePlayProPurchase user={user} isPro={isPro} />
  }

  if (isNativeMobileApp) {
    return (
      <div className="mobile-content page-shell">
        <section className="card finance-empty">
          <TrendUpIcon size={36} />
          <h2>Pitaka Pro</h2>
          <p>Pro purchases are available in the Android app and on the Pitaka website.</p>
          <button className="btn btn-primary" onClick={() => onNavigate('plan')}>Back to Plan</button>
        </section>
      </div>
    )
  }

  const proPriceLabel = formatCurrency(WEB_PRO_PRICE_AMOUNT / 100, WEB_PRO_PRICE_CURRENCY)

  const startProCheckout = async () => {
    if (!user?.uid || !user?.email) {
      throw new Error('Please sign in with an email-backed account first')
    }

    setIsStartingCheckout(true)
    try {
      const idToken = await user.getIdToken()
      const session = await createProCheckoutSession({
        idToken,
        email: user.email,
        name: user.displayName || user.email
      })

      if (!session.checkoutUrl) {
        throw new Error('Missing PayMongo checkout URL')
      }

      window.location.href = session.checkoutUrl
    } finally {
      setIsStartingCheckout(false)
    }
  }

  return (
    <div className="mobile-content page-shell">
      <PageSummary
        title="Pitaka Pro"
        description="Unlock recurring income automation, automatic subscription tracking, full currency support, and investment tracking with a one-time upgrade."
        stats={[
          { label: 'Current Plan', value: isPro ? 'Pro' : 'Basic' },
          { label: 'Premium features', value: isPro ? 'Unlocked' : 'Available' }
        ]}
      />

      <div className="card page-hero-card">
        <div className="card-header">
          <div>
            <h3 className="card-title"><TrendUpIcon size={18} /> Pitaka Pro</h3>
            <p className="card-subtitle">
              {isPro
                ? 'Your account already has Pro access, including Android app distribution access, recurring income automation, automatic subscription logging, investment tracking, and every supported currency.'
                : 'Upgrade with PayMongo to unlock recurring income automation, automatic subscription logging, full currency access, investment tracking, and future premium features.'}
            </p>
          </div>
          <div className={`sidebar-plan-badge ${isPro ? 'pro' : 'basic'}`}>
            {isPro ? 'Pro Active' : 'Basic'}
          </div>
        </div>

        {billingStatus === 'success' && !isPro && (
          <div className="status-pill accent" style={{ marginTop: '1rem' }}>
            Payment was submitted. We&apos;re waiting for PayMongo webhook confirmation before Pro is applied to your account.
          </div>
        )}

        {billingStatus === 'cancelled' && !isPro && (
          <div className="status-pill warning" style={{ marginTop: '1rem' }}>
            Checkout was cancelled before payment completed.
          </div>
        )}

        <section className="plan-comparison-card">
          <div className="card-header">
            <div>
              <h4 className="card-title"><ChartIcon size={18} /> Basic vs Pro</h4>
            </div>
          </div>

          <div className="plan-comparison-grid">
            <div className={`plan-tier-card ${!isPro ? 'is-active' : ''}`}>
              <div className="plan-tier-header">
                <span className="plan-tier-name">Basic</span>
                <span className="plan-tier-badge">Current for free users</span>
              </div>
              <div className="plan-checklist">
                <div className="plan-checklist-item is-included">Manual income, expense, savings, and transfer tracking</div>
                <div className="plan-checklist-item is-included">Category and account management</div>
                <div className="plan-checklist-item is-included">PHP and USD currency support</div>
                <div className="plan-checklist-item is-locked">Recurring income automation with next-due tracking</div>
                <div className="plan-checklist-item is-locked">Automatic subscription logging with upcoming-bill visibility</div>
                <div className="plan-checklist-item is-locked">Investment tracking</div>
              </div>
            </div>

            <div className={`plan-tier-card plan-tier-card--pro ${isPro ? 'is-active' : ''}`}>
              <div className="plan-tier-header">
                <span className="plan-tier-name">Pro</span>
                <span className="plan-tier-badge">One-time upgrade</span>
              </div>
              <div className="plan-checklist">
                <div className="plan-checklist-item is-included">Everything in Basic</div>
                <div className="plan-checklist-item is-included">Recurring income automation with next-due tracking</div>
                <div className="plan-checklist-item is-included">Automatic subscription logging with upcoming-bill visibility</div>
                <div className="plan-checklist-item is-included">Investment tracking alongside your budget</div>
                <div className="plan-checklist-item is-included">All supported currencies across accounts, goals, and investments</div>
                <div className="plan-checklist-item is-included">Future Pro-only features included</div>
              </div>
            </div>
          </div>
        </section>

        {!isPro && (
          <section className="pro-purchase-card">
            <div className="pro-purchase-copy">
              <span className="eyebrow">One-Time Upgrade</span>
              <h4 className="pro-purchase-title">Buy Pitaka Pro</h4>
              <p className="pro-purchase-text">
                Get recurring income automation, automatic subscription logging, full currency support, investment tracking, and future Pro-only features through a one-time PayMongo checkout.
              </p>
              <div className="pro-purchase-price-row">
                <div className="pro-purchase-price-block">
                  <div className="pro-purchase-price">{proPriceLabel}</div>
                  <div className="pro-purchase-price-note">One-time upgrade via {PRO_PAYMENT_METHOD_LABEL}</div>
                </div>
                <div className="pro-purchase-chip">Secure Checkout</div>
              </div>
              <div className="pro-purchase-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={async () => {
                    try {
                      await startProCheckout()
                    } catch (checkoutError) {
                      reportAppError('billing.checkout', checkoutError)
                      onNotice?.(checkoutError.message || 'Failed to start PayMongo checkout.')
                    }
                  }}
                  disabled={isStartingCheckout}
                >
                  {isStartingCheckout ? 'Opening PayMongo...' : 'Buy Pro with PayMongo'}
                </button>
              </div>
            </div>

            <div className="pro-purchase-meta">
              <div className="pro-purchase-meta-card">
                <span className="pro-purchase-meta-label">Payment Method</span>
                <strong>{PRO_PAYMENT_METHOD_LABEL}</strong>
              </div>
              <div className="pro-purchase-meta-card">
                <span className="pro-purchase-meta-label">Upgrade Applies</span>
                <strong>After payment confirmation</strong>
              </div>
              <div className="pro-purchase-meta-card">
                <span className="pro-purchase-meta-label">Account</span>
                <strong>{user?.email || 'Signed-in user'}</strong>
              </div>
            </div>
          </section>
        )}

        {isPro && userProfile && (
          <div style={{ marginTop: '1rem' }} className="card-subtitle">
            Pro access is active on your account{userProfile.email ? ` for ${userProfile.email}` : ''}.
          </div>
        )}
      </div>
    </div>
  )
}
