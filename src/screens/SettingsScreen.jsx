import PageSummary from '../components/PageSummary'
import SettingsPreferences from '../components/SettingsPreferences'
import {
  ActivityIcon,
  ChevronRightIcon,
  DownloadIcon,
  LogoutIcon,
  SettingsIcon,
  TemplateIcon,
  TrendUpIcon,
  UploadIcon
} from '../components/Icons'
import { exportToExcel, importFromExcel, downloadImportTemplate } from '../utils/excelUtils'
import { reportAppError } from '../utils/errorReporting'
import { DASHBOARD_LAYOUTS, THEME_OPTIONS } from '../config/appRoutes'

export default function SettingsScreen({
  user,
  isPro,
  isNativeMobileApp,
  dashboardLayout,
  onLayoutChange,
  themePreference,
  onThemeChange,
  privacyShieldEnabled,
  onTogglePrivacy,
  notificationsEnabled,
  onToggleNotifications,
  requestingNotifications,
  notificationMessage,
  onDownloadDiagnostics,
  onLogout,
  onNavigate,
  onOpenImportMapping,
  onOpenImportData,
  onDownloadJsonBackup,
  onRestoreJsonBackup,
  restoringBackup = false,
  exportPayload,
  isInstalled,
  deferredInstallPrompt,
  onInstallApp,
  onNotice,
  repeatBudgets = true,
  onRepeatBudgetsChange
}) {
  return (
    <div className="mobile-content page-shell settings-workspace">
      <PageSummary
        title="More"
        description="Manage your account, keep a backup, and make Pitaka feel like yours."
        stats={[]}
      />

      <div className="card settings-profile">
        <span className="settings-avatar" aria-hidden="true">{(user?.displayName || user?.email || 'P')[0].toUpperCase()}</span>
        <div className="settings-profile-copy">
          <h3 className="card-title">{user?.displayName || 'Your account'}</h3>
          <p className="card-subtitle">{user?.email}</p>
          <span className="settings-plan">Pitaka {isPro ? 'Pro' : 'Basic'}</span>
        </div>
        <button type="button" onClick={onLogout} className="btn btn-secondary account-signout-btn">
          <LogoutIcon size={16} /> Sign out
        </button>
      </div>

      <SettingsPreferences
        layouts={DASHBOARD_LAYOUTS}
        layout={dashboardLayout}
        onLayoutChange={onLayoutChange}
        themes={THEME_OPTIONS}
        theme={themePreference}
        onThemeChange={onThemeChange}
        privacyShieldEnabled={privacyShieldEnabled}
        onTogglePrivacy={onTogglePrivacy}
        notificationsEnabled={notificationsEnabled}
        onToggleNotifications={onToggleNotifications}
        notificationPermission={typeof Notification === 'undefined' ? 'unsupported' : Notification.permission}
        requestingNotifications={requestingNotifications}
        notificationMessage={notificationMessage}
        onDownloadDiagnostics={onDownloadDiagnostics}
        uid={user?.uid}
        isNativeMobileApp={isNativeMobileApp}
        repeatBudgets={repeatBudgets}
        onRepeatBudgetsChange={onRepeatBudgetsChange}
      />

      <div className="card page-hero-card">
        <h3 className="card-title">Support &amp; account</h3>

        <div className="settings-links">
          <button onClick={() => onNavigate('pro')} className="settings-link">
            <TrendUpIcon size={20} />
            <span>{isPro ? 'Pitaka Pro plan' : 'Upgrade to Pitaka Pro'}<small>{isPro ? 'View your included Pro features' : 'Unlock recurring schedules, investments, and all currencies'}</small></span>
            <ChevronRightIcon size={18} />
          </button>
          <button onClick={() => onNavigate('contact')} className="settings-link">
            <ActivityIcon size={20} />
            <span>Help &amp; feedback<small>Report an issue or share an idea</small></span>
            <ChevronRightIcon size={18} />
          </button>
          <button onClick={() => onNavigate('privacy')} className="settings-link">
            <SettingsIcon size={20} />
            <span>Privacy &amp; security<small>How your data is stored and protected</small></span>
            <ChevronRightIcon size={18} />
          </button>
          {!isNativeMobileApp && (
            <button onClick={() => onNavigate('android-app')} className="settings-link">
              <DownloadIcon size={20} />
              <span>Get the Android app<small>Take Pitaka with you</small></span>
              <ChevronRightIcon size={18} />
            </button>
          )}
          <button onClick={() => onNavigate('delete-account')} className="settings-link is-danger">
            <LogoutIcon size={20} />
            <span>Delete account &amp; data<small>Permanently remove your account</small></span>
            <ChevronRightIcon size={18} />
          </button>
        </div>
      </div>

      <details className="settings-preferences settings-data">
        <summary>
          <span className="summary-copy">
            <strong>Backups &amp; transfers</strong>
            <span>Export records, import a file, or restore a backup</span>
          </span>
          <ChevronRightIcon size={18} className="summary-chevron" />
        </summary>
        <div className="card">
          <p className="card-subtitle">Downloaded files contain your financial records. Keep them somewhere private.</p>
          <div className="settings-action-list">
            <button onClick={() => exportToExcel(exportPayload)} className="btn btn-secondary">
              <DownloadIcon size={16} /> Export to Excel
            </button>

            <button
              onClick={() => {
                const input = document.createElement('input')
                input.type = 'file'
                input.accept = '.csv,.xlsx'
                input.onchange = async (e) => {
                  const file = e.target.files[0]
                  if (file) {
                    try {
                      const data = await importFromExcel(file)
                      if (data.unmapped) {
                        onOpenImportMapping(data)
                      } else {
                        onOpenImportData(data)
                      }
                    } catch (err) {
                      reportAppError('import.file', err)
                      onNotice?.(`Failed to import file: ${err.message}`)
                    }
                  }
                }
                input.click()
              }}
              className="btn btn-secondary"
            >
              <UploadIcon size={16} /> Import from Excel
            </button>

            <button onClick={downloadImportTemplate} className="btn btn-secondary">
              <TemplateIcon size={16} /> Download import template
            </button>

            <button onClick={onDownloadJsonBackup} className="btn btn-secondary">
              <DownloadIcon size={16} /> Download JSON backup
            </button>

            <button
              onClick={() => {
                if (restoringBackup) return
                const input = document.createElement('input')
                input.type = 'file'
                input.accept = '.json'
                input.onchange = (e) => {
                  const file = e.target.files[0]
                  if (file) onRestoreJsonBackup(file)
                }
                input.click()
              }}
              className="btn btn-secondary"
              disabled={restoringBackup}
              aria-busy={restoringBackup}
            >
              <UploadIcon size={16} /> {restoringBackup ? 'Restoring…' : 'Restore JSON backup'}
            </button>
          </div>
        </div>
      </details>

      {!isInstalled && deferredInstallPrompt && (
        <div className="card page-hero-card">
          <div className="card-header">
            <div>
              <h3 className="card-title"><DownloadIcon size={18} /> Install App</h3>
              <p className="card-subtitle">Add Pitaka to your home screen for faster launch and easier mobile access.</p>
            </div>
            <button type="button" onClick={onInstallApp} className="btn btn-primary">
              Install
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
