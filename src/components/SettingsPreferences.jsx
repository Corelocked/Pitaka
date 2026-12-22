import { useEffect, useState } from 'react'
import { ChevronRightIcon, DownloadIcon } from './Icons'
import {
  cancelAllReminders,
  getReminderPermission,
  isRemindersSupported,
  requestReminderPermission,
  useReminderPrefs
} from '../hooks/useReminders'
import { REMINDER_LEAD_OPTIONS, REMINDER_TIME_OPTIONS } from '../utils/reminders'
import { reportAppError } from '../utils/errorReporting'

const BLOCKED_REMINDERS_MESSAGE = 'Notifications are off for Pitaka. To get reminders, open your phone’s Settings > Apps > Pitaka > Notifications, allow notifications, then turn this on again.'

function SettingsSwitch({ id, label, hint, checked, onChange, disabled = false, stateLabel }) {
  return (
    <label className="settings-row settings-toggle-row" htmlFor={id}>
      <span className="settings-row-copy">
        <span className="settings-row-title" id={`${id}-label`}>{label}</span>
        {hint ? <span className="settings-row-hint" id={`${id}-hint`} aria-live="polite">{hint}</span> : null}
      </span>
      <span className="settings-toggle-control">
        <span className="settings-toggle-state" aria-hidden="true">{stateLabel || (checked ? 'On' : 'Off')}</span>
        <span className="settings-switch">
          <input id={id} type="checkbox" role="switch" checked={checked} onChange={onChange} disabled={disabled} aria-labelledby={`${id}-label`} aria-describedby={hint ? `${id}-hint` : undefined} />
          <span className="settings-switch-track" aria-hidden="true"><span /></span>
        </span>
      </span>
    </label>
  )
}

function ReminderSettings({ uid, isNativeMobileApp }) {
  const supported = isNativeMobileApp && isRemindersSupported()
  const [prefs, updatePrefs] = useReminderPrefs(uid)
  const [permission, setPermission] = useState('unknown')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')

  // Re-check when Pitaka comes back to the foreground: the user may have just allowed
  // notifications in Android settings.
  useEffect(() => {
    if (!supported) return undefined
    let active = true
    const check = () => {
      getReminderPermission()
        .then((state) => { if (active) setPermission(state) })
        .catch(() => { if (active) setPermission('unknown') })
    }
    check()
    const onVisible = () => { if (document.visibilityState === 'visible') check() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      active = false
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [supported])

  if (!supported) {
    return (
      <section className="settings-group" aria-labelledby="settings-reminders-title">
        <h3 id="settings-reminders-title">Reminders</h3>
        <div className="settings-row">
          <div className="settings-row-copy">
            <span className="settings-row-title">Bill, payday and budget reminders</span>
            <p>Reminders work in the Pitaka Android app. Turn them on in the app’s Settings to get a heads-up before bills are due, on paydays, and when a budget reaches 80% or 100%. They’re free for everyone.</p>
          </div>
        </div>
      </section>
    )
  }

  const blocked = permission === 'denied'
  const remindersOn = prefs.enabled && permission === 'granted'

  const toggleReminders = async () => {
    if (busy) return
    setMessage('')
    if (remindersOn) {
      updatePrefs({ enabled: false })
      cancelAllReminders().catch((err) => reportAppError('reminders.cancel', err))
      return
    }
    setBusy(true)
    try {
      const state = await requestReminderPermission()
      setPermission(state)
      if (state === 'granted') {
        updatePrefs({ enabled: true })
        setMessage('Reminders are on. Pitaka schedules them for the next 30 days on this phone.')
      } else {
        updatePrefs({ enabled: false })
        setMessage(state === 'denied' ? BLOCKED_REMINDERS_MESSAGE : 'Reminders stayed off. You can turn them on any time.')
      }
    } catch (err) {
      reportAppError('reminders.permission', err)
      setMessage('Could not turn on reminders. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  const masterHint = message
    || (blocked
      ? BLOCKED_REMINDERS_MESSAGE
      : 'Get a heads-up on this phone before bills are due, on paydays, and when a budget reaches 80% or 100%.')

  return (
    <section className="settings-group" aria-labelledby="settings-reminders-title">
      <h3 id="settings-reminders-title">Reminders</h3>
      <SettingsSwitch
        id="settings-reminders-switch"
        label="Reminders"
        hint={masterHint}
        checked={remindersOn}
        onChange={toggleReminders}
        disabled={busy}
        stateLabel={busy ? 'Waiting…' : remindersOn ? 'On' : blocked && prefs.enabled ? 'Blocked' : 'Off'}
      />
      {remindersOn && (
        <>
          <SettingsSwitch
            id="settings-reminders-bills"
            label="Bills & subscriptions"
            hint="A reminder before each bill’s due date."
            checked={prefs.bills}
            onChange={() => updatePrefs({ bills: !prefs.bills })}
          />
          {prefs.bills && (
            <div className="settings-row">
              <div className="settings-row-copy">
                <label className="settings-row-title" htmlFor="settings-reminders-lead">Remind me</label>
                <p id="settings-reminders-lead-hint">When to remind you about an upcoming bill.</p>
              </div>
              <select
                className="settings-select"
                id="settings-reminders-lead"
                value={prefs.billLeadDays}
                onChange={(event) => updatePrefs({ billLeadDays: Number(event.target.value) })}
                aria-describedby="settings-reminders-lead-hint"
              >
                {REMINDER_LEAD_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </div>
          )}
          <SettingsSwitch
            id="settings-reminders-paydays"
            label="Paydays"
            hint="A note on the morning your recurring income is due, like sweldo on the 15th and 30th."
            checked={prefs.paydays}
            onChange={() => updatePrefs({ paydays: !prefs.paydays })}
          />
          <SettingsSwitch
            id="settings-reminders-budgets"
            label="Budget alerts"
            hint="Once per category when this month’s spending reaches 80% and again at 100%."
            checked={prefs.budgetAlerts}
            onChange={() => updatePrefs({ budgetAlerts: !prefs.budgetAlerts })}
          />
          <div className="settings-row">
            <div className="settings-row-copy">
              <label className="settings-row-title" htmlFor="settings-reminders-time">Reminder time</label>
              <p id="settings-reminders-time-hint">Bill and payday reminders arrive around this time. Android may deliver them a few minutes late to save battery.</p>
            </div>
            <select
              className="settings-select"
              id="settings-reminders-time"
              value={prefs.time}
              onChange={(event) => updatePrefs({ time: event.target.value })}
              aria-describedby="settings-reminders-time-hint"
            >
              {REMINDER_TIME_OPTIONS.some((option) => option.value === prefs.time)
                ? null
                : <option value={prefs.time}>{prefs.time}</option>}
              {REMINDER_TIME_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </div>
        </>
      )}
    </section>
  )
}

function BudgetSettings({ repeatBudgets, onRepeatBudgetsChange }) {
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const checked = repeatBudgets !== false

  const toggle = async () => {
    if (saving) return
    setSaving(true)
    setError('')
    try {
      await onRepeatBudgetsChange(!checked)
    } catch (err) {
      setError(err?.message ? `Couldn’t save this setting: ${err.message}` : 'Couldn’t save this setting. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="settings-group" aria-labelledby="settings-budgets-title">
      <h3 id="settings-budgets-title">Budgets</h3>
      <SettingsSwitch
        id="settings-repeat-budgets"
        label="Repeat budgets every month"
        hint={error || 'When a new month starts with no budgets, Pitaka copies last month’s once. Budgets you remove stay removed. Synced to all your devices.'}
        checked={checked}
        onChange={toggle}
        disabled={saving}
        stateLabel={saving ? 'Saving…' : undefined}
      />
    </section>
  )
}

export default function SettingsPreferences({
  layouts,
  layout,
  onLayoutChange,
  themes,
  theme,
  onThemeChange,
  privacyShieldEnabled,
  onTogglePrivacy,
  notificationsEnabled,
  onToggleNotifications,
  notificationPermission,
  requestingNotifications,
  notificationMessage,
  onDownloadDiagnostics,
  uid,
  isNativeMobileApp = false,
  repeatBudgets = true,
  onRepeatBudgetsChange
}) {
  // On the app, Reminders replace the in-app (web Notification) budget alert switch.
  const showWebAlerts = !(isNativeMobileApp && isRemindersSupported())
  const notificationsUnavailable = notificationPermission === 'unsupported'
  const notificationsBlocked = notificationPermission === 'denied'
  const alertsOn = notificationsEnabled && notificationPermission === 'granted'

  return (
    <details className="settings-preferences">
      <summary>
        <span className="summary-copy">
          <strong>Appearance &amp; preferences</strong>
          <span>Theme, Home layout, privacy, reminders, and budgets</span>
        </span>
        <ChevronRightIcon size={18} className="summary-chevron" />
      </summary>
      <div className="settings-preferences-body">
        <section className="settings-group" aria-labelledby="settings-display-title">
          <h3 id="settings-display-title">Display</h3>
          <div className="settings-row">
            <div className="settings-row-copy">
              <span className="settings-row-title" id="settings-theme-label">Theme</span>
              <p id="settings-theme-hint">System follows your device’s light or dark appearance.</p>
            </div>
            <div className="settings-theme-options" role="radiogroup" aria-labelledby="settings-theme-label" aria-describedby="settings-theme-hint">
              {themes.map((option) => (
                <label className="settings-theme-option" key={option.id}>
                  <input type="radio" name="appearance-theme" value={option.id} checked={theme === option.id} onChange={() => onThemeChange(option.id)} />
                  <span>{option.name}</span>
                </label>
              ))}
            </div>
          </div>
          <div className="settings-row">
            <div className="settings-row-copy">
              <label className="settings-row-title" htmlFor="settings-home-layout">Home layout</label>
              <p id="settings-layout-hint">{layouts.find((option) => option.id === layout)?.description}</p>
            </div>
            <select className="settings-select" id="settings-home-layout" value={layout} onChange={(event) => onLayoutChange(event.target.value)} aria-describedby="settings-layout-hint">
              {layouts.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
            </select>
          </div>
        </section>

        <section className="settings-group" aria-labelledby="settings-privacy-title">
          <h3 id="settings-privacy-title">{showWebAlerts ? 'Privacy & alerts' : 'Privacy'}</h3>
          <label className="settings-row settings-toggle-row" htmlFor="settings-privacy-switch">
            <span className="settings-row-copy">
              <span className="settings-row-title" id="settings-privacy-label">Privacy shield</span>
              <span className="settings-row-hint" id="settings-privacy-hint">Blur your finances when Pitaka is in the background. App switcher previews may vary by device.</span>
            </span>
            <span className="settings-toggle-control">
              <span className="settings-toggle-state" aria-hidden="true">{privacyShieldEnabled ? 'On' : 'Off'}</span>
              <span className="settings-switch">
                <input id="settings-privacy-switch" type="checkbox" role="switch" checked={privacyShieldEnabled} onChange={onTogglePrivacy} aria-labelledby="settings-privacy-label" aria-describedby="settings-privacy-hint" />
                <span className="settings-switch-track" aria-hidden="true"><span /></span>
              </span>
            </span>
          </label>
          {showWebAlerts && (
            <label className="settings-row settings-toggle-row" htmlFor="settings-alert-switch">
              <span className="settings-row-copy">
                <span className="settings-row-title" id="settings-alert-label">Budget & debt alerts</span>
                <span className="settings-row-hint" id="settings-alert-hint" aria-live="polite">{notificationMessage || (notificationsUnavailable ? 'Notifications are unavailable on this device. Alerts stay visible inside Pitaka.' : notificationsBlocked ? 'Notifications are blocked. Allow them in your browser or device settings.' : 'Get notifications while Pitaka is open when a budget or credit limit needs attention.')}</span>
              </span>
              <span className="settings-toggle-control">
                <span className="settings-toggle-state" aria-hidden="true">{requestingNotifications ? 'Waiting…' : notificationsUnavailable ? 'Unavailable' : notificationsBlocked ? 'Blocked' : alertsOn ? 'On' : 'Off'}</span>
                <span className="settings-switch">
                  <input id="settings-alert-switch" type="checkbox" role="switch" checked={alertsOn} onChange={onToggleNotifications} disabled={notificationsUnavailable || notificationsBlocked || requestingNotifications} aria-labelledby="settings-alert-label" aria-describedby="settings-alert-hint" />
                  <span className="settings-switch-track" aria-hidden="true"><span /></span>
                </span>
              </span>
            </label>
          )}
        </section>

        <ReminderSettings uid={uid} isNativeMobileApp={isNativeMobileApp} />

        {onRepeatBudgetsChange && (
          <BudgetSettings repeatBudgets={repeatBudgets} onRepeatBudgetsChange={onRepeatBudgetsChange} />
        )}

        <section className="settings-group" aria-labelledby="settings-diagnostics-title">
          <h3 id="settings-diagnostics-title">Troubleshooting</h3>
          <div className="settings-row">
            <div className="settings-row-copy">
              <span className="settings-row-title">Diagnostics</span>
              <p>Download device details and recent app errors to share with support.</p>
            </div>
            <button type="button" className="btn btn-secondary settings-diagnostics" onClick={onDownloadDiagnostics}><DownloadIcon size={16} /> Export diagnostics</button>
          </div>
        </section>
        <p className="settings-device-note">These preferences are saved on this device{onRepeatBudgetsChange ? ', except Repeat budgets, which follows your account' : ''}.</p>
      </div>
    </details>
  )
}
