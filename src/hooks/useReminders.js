import { useCallback, useEffect, useRef, useState } from 'react'
import { App as CapacitorApp } from '@capacitor/app'
import { Capacitor } from '@capacitor/core'
import { useFirebase } from './useFirebase'
import { formatCurrency } from '../utils/currency'
import { getLocalDateInputValue } from '../utils/date'
import { reportAppError } from '../utils/errorReporting'
import {
  REMINDER_PREFS_EVENT,
  diffReminders,
  getDeliveredReminderKeys,
  getReminderSignature,
  isUnsentBudgetAlert,
  loadReminderLog,
  loadReminderPrefs,
  loadSentAlertKeys,
  markAlertKeysSent,
  planReminders,
  reminderPrefsKey,
  saveReminderLog,
  saveReminderPrefs,
  unmarkAlertKeysSent,
  updateReminderLog
} from '../utils/reminders'

const CHANNEL_ID = 'pitaka-reminders'
const SMALL_ICON = 'ic_stat_pitaka'
const ICON_COLOR = '#0b6673'
const RECONCILE_DELAY_MS = 1500

// Reminders run on the Android/iOS app only; the web build never loads the plugin.
export function isRemindersSupported() {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('LocalNotifications')
  } catch {
    return false
  }
}

let pluginPromise = null
function loadPlugin() {
  if (!isRemindersSupported()) return Promise.resolve(null)
  if (!pluginPromise) {
    pluginPromise = import('@capacitor/local-notifications')
      .then((module) => module.LocalNotifications)
      .catch((err) => {
        pluginPromise = null
        throw err
      })
  }
  return pluginPromise
}

// 'granted' | 'denied' | 'prompt' | 'unsupported'
function toPermissionState(status) {
  const display = status?.display
  if (display === 'granted' || display === 'denied') return display
  return 'prompt'
}

export async function getReminderPermission() {
  const plugin = await loadPlugin()
  if (!plugin) return 'unsupported'
  return toPermissionState(await plugin.checkPermissions())
}

// Shows the OS prompt (Android 13+) only when the user has not answered it yet.
export async function requestReminderPermission() {
  const plugin = await loadPlugin()
  if (!plugin) return 'unsupported'
  const current = toPermissionState(await plugin.checkPermissions())
  if (current !== 'prompt') return current
  return toPermissionState(await plugin.requestPermissions())
}

// Removes every scheduled reminder on this device (e.g. on sign-out).
export async function cancelAllReminders() {
  const plugin = await loadPlugin()
  if (!plugin) return
  const { notifications = [] } = await plugin.getPending()
  if (notifications.length) await plugin.cancel({ notifications: notifications.map(({ id }) => ({ id })) })
}

// Forgets the not-yet-fired entries of `uid`'s reminder log (they were cancelled).
function forgetUnfiredReminders(uid) {
  if (!uid) return
  const log = loadReminderLog(uid)
  saveReminderLog(uid, updateReminderLog(log, { cancelled: Object.keys(log), now: new Date() }))
}

// Signed out or deleting the account: nothing of that account's finances may stay on the
// device, so cancel what is scheduled and clear what is already showing in the shade.
async function clearAccountReminders(uid) {
  const plugin = await loadPlugin()
  if (!plugin) return
  const { notifications = [] } = await plugin.getPending()
  if (notifications.length) {
    await plugin.cancel({ notifications: notifications.map(({ id }) => ({ id })) })
    await plugin.removeDeliveredNotificationsById({ ids: notifications.map(({ id }) => id) })
  }
  forgetUnfiredReminders(uid)
}

let channelReady = false
async function ensureChannel(plugin) {
  if (channelReady || Capacitor.getPlatform() !== 'android') return
  await plugin.createChannel({
    id: CHANNEL_ID,
    name: 'Reminders',
    description: 'Bill due dates, paydays and budget alerts',
    importance: 3,
    visibility: 0
  })
  channelReady = true
}

function toNotification(reminder) {
  return {
    id: reminder.id,
    title: reminder.title,
    body: reminder.body,
    largeBody: reminder.body,
    schedule: { at: reminder.at, allowWhileIdle: true },
    // Inexact on purpose: reminders do not need to-the-minute delivery, and exact alarms
    // need the SCHEDULE_EXACT_ALARM permission (removed in AndroidManifest.xml).
    isExactNotification: false,
    channelId: CHANNEL_ID,
    smallIcon: SMALL_ICON,
    iconColor: ICON_COLOR,
    autoCancel: true,
    // key/at let later runs tell which reminders already went off (see getDeliveredReminderKeys).
    extra: { ...reminder.extra, key: reminder.key, at: reminder.at.getTime(), sig: getReminderSignature(reminder) }
  }
}

/**
 * Per-device reminder prefs for `uid`, kept in sync across components.
 * Returns [prefs, updatePrefs(partial)].
 */
export function useReminderPrefs(uid) {
  const [state, setState] = useState(() => ({ uid, prefs: loadReminderPrefs(uid) }))
  const prefs = state.uid === uid ? state.prefs : loadReminderPrefs(uid)
  if (state.uid !== uid) setState({ uid, prefs })

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const reload = (event) => {
      if (event?.type === 'storage' && event.key && event.key !== reminderPrefsKey(uid)) return
      setState({ uid, prefs: loadReminderPrefs(uid) })
    }
    window.addEventListener(REMINDER_PREFS_EVENT, reload)
    window.addEventListener('storage', reload)
    return () => {
      window.removeEventListener(REMINDER_PREFS_EVENT, reload)
      window.removeEventListener('storage', reload)
    }
  }, [uid])

  const updatePrefs = useCallback((updates) => {
    const next = saveReminderPrefs(uid, { ...loadReminderPrefs(uid), ...updates })
    setState({ uid, prefs: next })
    return next
  }, [uid])

  return [prefs, updatePrefs]
}

/**
 * Keeps this device's scheduled reminders in line with the user's data. Mount once (ModernApp).
 * No-op on web. See the "Reminders" section of the feature contracts for the arguments.
 */
export function useReminders({
  subscriptions = [],
  recurringIncomes = [],
  categoryBudgets = [],
  selectedMonthKey,
  currencyFormatter,
  onOpenView,
  ready = true
} = {}) {
  const { user, userProfile } = useFirebase()
  const uid = user?.uid || null
  const deletionPending = userProfile?.deletionPending === true
  const [prefs] = useReminderPrefs(uid)
  const [resumeTick, setResumeTick] = useState(0)
  const supported = isRemindersSupported()

  const onOpenViewRef = useRef(onOpenView)
  const queuedViewRef = useRef(null)
  useEffect(() => {
    onOpenViewRef.current = onOpenView
    if (onOpenView && queuedViewRef.current) {
      const view = queuedViewRef.current
      queuedViewRef.current = null
      onOpenView(view)
    }
  }, [onOpenView])

  // Tapping a reminder opens the related screen. The plugin retains a tap that launched the app
  // until this listener attaches.
  useEffect(() => {
    if (!supported) return undefined
    let handle = null
    let disposed = false
    loadPlugin()
      .then((plugin) => plugin?.addListener('localNotificationActionPerformed', ({ notification }) => {
        const view = notification?.extra?.view
        if (!view) return
        if (onOpenViewRef.current) onOpenViewRef.current(view)
        else queuedViewRef.current = view
      }))
      .then((listener) => {
        if (disposed) listener?.remove()
        else handle = listener
      })
      .catch((err) => reportAppError('reminders.listener', err))
    return () => {
      disposed = true
      handle?.remove()
    }
  }, [supported])

  // Coming back to the app re-plans: the day may have changed, or notifications were allowed
  // in Android settings.
  useEffect(() => {
    if (!supported) return undefined
    let handle = null
    let disposed = false
    CapacitorApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) setResumeTick((tick) => tick + 1)
    })
      .then((listener) => {
        if (disposed) listener.remove()
        else handle = listener
      })
      .catch((err) => reportAppError('reminders.resume', err))
    return () => {
      disposed = true
      handle?.remove()
    }
  }, [supported])

  // Serializes device work so two runs never interleave cancel/schedule calls.
  const runningRef = useRef(Promise.resolve())
  const enqueue = useCallback((task, scope) => {
    runningRef.current = runningRef.current
      .then(task)
      .catch((err) => reportAppError(scope, err))
  }, [])

  // Sign-out (or switching accounts) and account deletion clear the previous account's reminders.
  const lastUidRef = useRef(uid)
  useEffect(() => {
    const previous = lastUidRef.current
    lastUidRef.current = uid
    if (!supported || !previous || previous === uid) return
    enqueue(() => clearAccountReminders(previous), 'reminders.signOut')
  }, [supported, uid, enqueue])

  useEffect(() => {
    if (!supported || !uid || !deletionPending) return
    enqueue(() => clearAccountReminders(uid), 'reminders.deleteAccount')
  }, [supported, uid, deletionPending, enqueue])

  useEffect(() => {
    if (!supported || !uid || !ready || deletionPending) return undefined

    const timer = setTimeout(() => {
      const reconcile = async () => {
        const plugin = await loadPlugin()
        if (!plugin) return
        const { notifications: pending = [] } = await plugin.getPending()

        if (!prefs.enabled) {
          if (pending.length) await plugin.cancel({ notifications: pending.map(({ id }) => ({ id })) })
          forgetUnfiredReminders(uid)
          return
        }
        if (toPermissionState(await plugin.checkPermissions()) !== 'granted') return
        await ensureChannel(plugin)

        const now = new Date()
        const currentMonthKey = getLocalDateInputValue(now).slice(0, 7)
        // Budget figures are only known for the month on screen. When that is this month,
        // alerts that have not fired yet are re-planned from the current figures, so one that
        // no longer applies (expense fixed, budget raised or removed) is withdrawn.
        const replaceBudgetAlerts = prefs.budgetAlerts && selectedMonthKey === currentMonthKey
        const reopenedKeys = replaceBudgetAlerts
          ? pending.filter((entry) => isUnsentBudgetAlert(entry, now) && entry.extra.monthKey === currentMonthKey)
            .flatMap((entry) => (Array.isArray(entry.extra.alertKeys) ? entry.extra.alertKeys.map(String) : []))
          : []
        const reopened = new Set(reopenedKeys)
        const log = loadReminderLog(uid)
        const plan = planReminders({
          subscriptions,
          recurringIncomes,
          budgets: categoryBudgets,
          monthKey: selectedMonthKey,
          prefs,
          now,
          sentAlertKeys: loadSentAlertKeys(uid, currentMonthKey).filter((key) => !reopened.has(key)),
          deliveredKeys: getDeliveredReminderKeys(log, pending, now),
          formatAmount: currencyFormatter || formatCurrency
        })
        const { cancel, schedule } = diffReminders(plan, pending, { now, replaceBudgetAlerts })
        if (!prefs.budgetAlerts) {
          pending.forEach((entry) => { if (entry.extra?.kind === 'budget') cancel.push(entry.id) })
        }

        if (cancel.length) await plugin.cancel({ notifications: cancel.map((id) => ({ id })) })
        if (schedule.length) await plugin.schedule({ notifications: schedule.map(toNotification) })

        const cancelledIds = new Set(cancel)
        saveReminderLog(uid, updateReminderLog(log, {
          scheduled: schedule,
          cancelled: pending.filter((entry) => cancelledIds.has(entry.id) && entry.extra?.key).map((entry) => String(entry.extra.key)),
          now
        }))
        const plannedAlertKeys = plan.flatMap((reminder) => (reminder.extra?.kind === 'budget' ? reminder.extra.alertKeys || [] : []))
        if (plannedAlertKeys.length) markAlertKeysSent(uid, currentMonthKey, plannedAlertKeys)
        const planned = new Set(plannedAlertKeys)
        const withdrawn = reopenedKeys.filter((key) => !planned.has(key))
        if (withdrawn.length) unmarkAlertKeysSent(uid, currentMonthKey, withdrawn)
      }

      enqueue(reconcile, 'reminders.reconcile')
    }, RECONCILE_DELAY_MS)

    return () => clearTimeout(timer)
  }, [supported, uid, ready, deletionPending, prefs, subscriptions, recurringIncomes, categoryBudgets, selectedMonthKey, currencyFormatter, resumeTick, enqueue])
}
