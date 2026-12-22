import { lazy } from 'react'
import PageSummary from '../components/PageSummary'
import { ActivityIcon, DownloadIcon, SettingsIcon } from '../components/Icons'
import { ANDROID_APP_URL } from '../config/appRoutes'

const ContactForm = lazy(() => import('../components/ContactForm'))

export function AndroidAppScreen({ isPro, onNavigate }) {
  const openAndroidApp = () => {
    if (typeof window === 'undefined') return
    window.open(ANDROID_APP_URL, '_blank', 'noopener,noreferrer')
  }

  return (
    <div className="mobile-content page-shell">
      <PageSummary
        title="Pitaka Android App"
        description="Install Pitaka on Android, including its home-screen widgets and quick actions."
        stats={[
          { label: 'Android app', value: 'Google Play' },
          { label: 'Plan', value: isPro ? 'Pro' : 'Basic' }
        ]}
      />

      <div className="card page-hero-card">
        <div className="card-header">
          <div>
            <h3 className="card-title"><DownloadIcon size={18} /> Get Pitaka for Android</h3>
            <p className="card-subtitle">
              Download the free app from Google Play. Pro features can be purchased separately inside the app.
            </p>
          </div>
          <div className="sidebar-plan-badge basic">Free download</div>
        </div>

        <div className="plan-comparison-grid android-app-feature-grid" style={{ marginTop: '1rem' }}>
          <div className="plan-tier-card is-active">
            <div className="plan-tier-header">
              <span className="plan-tier-name">What you get</span>
              <span className="plan-tier-badge">Google Play</span>
            </div>
            <div className="plan-checklist">
              <div className="plan-checklist-item is-included">Install Pitaka as a native Android app</div>
              <div className="plan-checklist-item is-included">Use home screen widgets and quick actions</div>
              <div className="plan-checklist-item is-included">Install and update from Google Play</div>
            </div>
          </div>
        </div>

        <div className="form-buttons android-app-actions">
          <button type="button" className="btn btn-primary" onClick={openAndroidApp}>Open Google Play</button>
          <button type="button" className="btn btn-secondary" onClick={() => onNavigate('settings')}>Back to Settings</button>
        </div>
      </div>
    </div>
  )
}

export function ContactScreen() {
  return (
    <div className="mobile-content page-shell">
      <PageSummary
        title="Contact Pitaka"
        description="Send feedback, feature requests, or concerns without leaving the app."
        stats={[]}
      />

      <div className="card page-hero-card">
        <div className="card-header">
          <div>
            <h3 className="card-title"><ActivityIcon size={18} /> Feedback Form</h3>
            <p className="card-subtitle">Use this page for bug reports, product suggestions, or general concerns. A concise subject and a clear reproduction note make follow-up much faster.</p>
          </div>
        </div>
        <ContactForm />
      </div>
    </div>
  )
}

export function PrivacyScreen() {
  return (
    <div className="mobile-content page-shell">
      <PageSummary
        title="Privacy & Security"
        description="How Pitaka handles finance data, account access, and billing."
        stats={[]}
      />

      <div className="card page-hero-card">
        <h3 className="card-title"><SettingsIcon size={18} /> Data Handling</h3>
        <div className="layout-preference-list privacy-points-grid">
          <div className="layout-preference-card active">
            <div className="layout-preference-top">
              <span className="layout-preference-name">Your records stay in your account</span>
            </div>
            <div className="layout-preference-description">Your finance records are stored in your account and synced across your signed-in devices.</div>
          </div>
          <div className="layout-preference-card active">
            <div className="layout-preference-top">
              <span className="layout-preference-name">Money inputs are validated</span>
            </div>
            <div className="layout-preference-description">You can correct or delete entries from Activity. Account balances update with your records.</div>
          </div>
          <div className="layout-preference-card active">
            <div className="layout-preference-top">
              <span className="layout-preference-name">You control your account</span>
            </div>
            <div className="layout-preference-description">You can permanently delete your account and saved records from More → Delete account &amp; data, or visit /delete-account on the Pitaka website.</div>
          </div>
          <div className="layout-preference-card active">
            <div className="layout-preference-top">
              <span className="layout-preference-name">Backups are user controlled</span>
            </div>
            <div className="layout-preference-description">You can download a copy of your records from More. Keep these files private: they contain your financial information.</div>
          </div>
        </div>
        <p className="privacy-policy-link"><a href="https://pitaka-sigma.vercel.app/privacy-policy.html" target="_blank" rel="noreferrer">Read the full Privacy Policy</a></p>
      </div>
    </div>
  )
}
