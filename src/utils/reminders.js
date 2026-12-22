// Reminders (bills, paydays, budget alerts) planned as plain data. The native side
// (hooks/useReminders.js) turns the plan into Android local notifications.
import { formatCurrency } from './currency.js'
import { getLocalDateInputValue, parseLocalDate } from './date.js'
import { getOccurrencesBetween, toDateKey } from './recurring.js'

export const REMINDER_PREFS_EVENT = 'pitaka:reminder-prefs'
export const REMINDER_HORIZON_DAYS = 30
// Android caps alarms per app (~500); stay far below it and keep the list cheap to reconcile.
export const MAX_SCHEDULED_REMINDERS = 64
export const BUDGET_ALERT_THRESHOLDS = [80, 100]
// Budget alerts that trigger late at night wait for the reminder time instead.
const QUIET_START_HOUR = 21
const QUIET_END_HOUR = 7
const ALERT_DELAY_MS = 5000
// This many budget alerts due at once go out as one summary instead of a burst.
export const BUDGET_SUMMARY_MIN = 3
// Fired bill/payday reminders are remembered past their due date (lead time is at most 3 days).
const REMINDER_LOG_KEEP_MS = 14 * 86400000

export const REMINDER_LEAD_OPTIONS = [
  { value: 0, label: 'On the due date' },
  { value: 1, label: '1 day before' },
  { value: 3, label: '3 days before' }
]

export const REMINDER_TIME_OPTIONS = [
  { value: '07:00', label: '7:00 AM' },
  { value: '08:00', label: '8:00 AM' },
  { value: '09:00', label: '9:00 AM' },
  { value: '12:00', label: '12:00 PM' },
  { value: '18:00', label: '6:00 PM' },
  { value: '20:00', label: '8:00 PM' }
]

export const DEFAULT_REMINDER_PREFS = Object.freeze({
  enabled: false,
  bills: true,
  paydays: true,
  budgetAlerts: true,
  billLeadDays: 1,
  time: '09:00'
})

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/

export function normalizeReminderPrefs(value) {
  const source = value && typeof value === 'object' ? value : {}
  const lead = Number(source.billLeadDays)
  return {
    enabled: source.enabled === true,
    bills: source.bills !== false,
    paydays: source.paydays !== false,
    budgetAlerts: source.budgetAlerts !== false,
    billLeadDays: REMINDER_LEAD_OPTIONS.some((option) => option.value === lead) ? lead : DEFAULT_REMINDER_PREFS.billLeadDays,
    time: TIME_RE.test(String(source.time || '')) ? source.time : DEFAULT_REMINDER_PREFS.time
  }
}

// ---------------------------------------------------------------------------------------------
// Per-device storage (local notifications and OS permission are per device, so prefs are too).

const getStorage = () => {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null
  } catch {
    return null
  }
}

export const reminderPrefsKey = (uid) => `pitaka.reminders:${uid}`
export const sentAlertsKey = (uid) => `pitaka.reminders.sentAlerts:${uid}`
export const reminderLogKey = (uid) => `pitaka.reminders.log:${uid}`

export function loadReminderPrefs(uid, storage = getStorage()) {
  if (!storage || !uid) return { ...DEFAULT_REMINDER_PREFS }
  try {
    return normalizeReminderPrefs(JSON.parse(storage.getItem(reminderPrefsKey(uid)) || 'null'))
  } catch {
    return { ...DEFAULT_REMINDER_PREFS }
  }
}

export function saveReminderPrefs(uid, prefs, storage = getStorage()) {
  const next = normalizeReminderPrefs(prefs)
  if (!storage || !uid) return next
  try {
    storage.setItem(reminderPrefsKey(uid), JSON.stringify(next))
  } catch {
    // Storage can be full or blocked; the in-memory prefs still apply for this session.
  }
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent(REMINDER_PREFS_EVENT, { detail: { uid, prefs: next } }))
    }
  } catch {
    // Listeners re-read prefs on their next run anyway.
  }
  return next
}

// Budget alert keys already notified, kept for the current month only.
export function loadSentAlertKeys(uid, monthKey, storage = getStorage()) {
  if (!storage || !uid || !monthKey) return []
  try {
    const stored = JSON.parse(storage.getItem(sentAlertsKey(uid)) || 'null')
    return stored?.monthKey === monthKey && Array.isArray(stored.keys) ? stored.keys.map(String) : []
  } catch {
    return []
  }
}

export function markAlertKeysSent(uid, monthKey, keys = [], storage = getStorage()) {
  if (!storage || !uid || !monthKey || !keys.length) return loadSentAlertKeys(uid, monthKey, storage)
  const merged = [...new Set([...loadSentAlertKeys(uid, monthKey, storage), ...keys.map(String)])]
  try {
    storage.setItem(sentAlertsKey(uid), JSON.stringify({ monthKey, keys: merged }))
  } catch {
    // Worst case an alert repeats once; never block scheduling on storage.
  }
  return merged
}

// Lets a withdrawn (never delivered) budget alert fire again if spending crosses the line later.
export function unmarkAlertKeysSent(uid, monthKey, keys = [], storage = getStorage()) {
  const current = loadSentAlertKeys(uid, monthKey, storage)
  if (!storage || !uid || !monthKey || !keys.length) return current
  const drop = new Set(keys.map(String))
  const remaining = current.filter((key) => !drop.has(key))
  if (remaining.length === current.length) return current
  try {
    storage.setItem(sentAlertsKey(uid), JSON.stringify({ monthKey, keys: remaining }))
  } catch {
    // Worst case the alert stays suppressed for the rest of the month.
  }
  return remaining
}

// Bill/payday reminders this device scheduled: { [key]: atMs }. Survives the user swiping a
// delivered notification away, so a reminder that already went off is never sent again.
export function loadReminderLog(uid, storage = getStorage()) {
  if (!storage || !uid) return {}
  try {
    const stored = JSON.parse(storage.getItem(reminderLogKey(uid)) || 'null')
    return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {}
  } catch {
    return {}
  }
}

export function saveReminderLog(uid, log, storage = getStorage()) {
  if (!storage || !uid) return
  try {
    storage.setItem(reminderLogKey(uid), JSON.stringify(log || {}))
  } catch {
    // Worst case a bill reminder repeats once on its due date.
  }
}

/**
 * PURE. Records bill/payday reminders just scheduled ([{ key, at }]), forgets cancelled keys
 * that had not gone off yet (pass every key to forget all unfired ones), and drops old entries.
 */
export function updateReminderLog(log = {}, { scheduled = [], cancelled = [], now = new Date() } = {}) {
  const nowMs = now.getTime()
  const next = {}
  for (const [key, value] of Object.entries(log || {})) {
    const atMs = Number(value)
    if (Number.isFinite(atMs) && atMs > nowMs - REMINDER_LOG_KEEP_MS) next[key] = atMs
  }
  for (const key of cancelled) {
    if (next[key] > nowMs) delete next[key]
  }
  for (const reminder of scheduled) {
    if (!reminder?.key || reminder.extra?.kind === 'budget') continue
    const atMs = reminder.at instanceof Date ? reminder.at.getTime() : Number(reminder.at)
    if (Number.isFinite(atMs)) next[reminder.key] = atMs
  }
  return next
}

// Keys of bill/payday reminders that already went off: from the log, or a pending entry
// (the plugin keeps delivered ones until they are dismissed) whose time has passed.
export function getDeliveredReminderKeys(log = {}, pending = [], now = new Date()) {
  const nowMs = now.getTime()
  const keys = new Set()
  for (const [key, value] of Object.entries(log || {})) {
    if (Number(value) <= nowMs) keys.add(key)
  }
  for (const entry of pending) {
    const key = entry?.extra?.key
    const atMs = Number(entry?.extra?.at)
    if (key && entry.extra.kind !== 'budget' && Number.isFinite(atMs) && atMs <= nowMs) keys.add(String(key))
  }
  return [...keys]
}

// A pending budget alert whose time has not come yet: it can still be updated or withdrawn.
export function isUnsentBudgetAlert(entry, now = new Date()) {
  const atMs = Number(entry?.extra?.at)
  return entry?.extra?.kind === 'budget' && Number.isFinite(atMs) && atMs > now.getTime()
}

// ---------------------------------------------------------------------------------------------
// Pure helpers

// Stable positive 31-bit id (Android notification ids are Java ints). FNV-1a.
export function getReminderId(key) {
  let hash = 0x811c9dc5
  const text = String(key)
  for (let index = 0; index < text.length; index++) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash & 0x7fffffff) || 1
}

export function parseReminderTime(value) {
  const match = TIME_RE.exec(String(value || ''))
  if (!match) return { hours: 9, minutes: 0 }
  return { hours: Number(match[1]), minutes: Number(match[2]) }
}

export function formatReminderTime(value) {
  const { hours, minutes } = parseReminderTime(value)
  return new Date(2000, 0, 1, hours, minutes).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
}

function atTime(dateKey, time) {
  const date = parseLocalDate(dateKey)
  if (!date) return null
  const { hours, minutes } = parseReminderTime(time)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), hours, minutes, 0, 0)
}

function addDays(dateKey, days) {
  const date = parseLocalDate(dateKey)
  if (!date) return null
  return getLocalDateInputValue(new Date(date.getFullYear(), date.getMonth(), date.getDate() + days))
}

function daysBetween(fromKey, toKey) {
  const from = parseLocalDate(fromKey)
  const to = parseLocalDate(toKey)
  if (!from || !to) return 0
  return Math.round((Date.UTC(to.getFullYear(), to.getMonth(), to.getDate()) - Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())) / 86400000)
}

function dayPhrase(days) {
  if (days <= 0) return 'today'
  if (days === 1) return 'tomorrow'
  return `in ${days} days`
}

function shortDate(dateKey) {
  const date = parseLocalDate(dateKey)
  return date ? date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : ''
}

function monthName(monthKey) {
  const [year, month] = String(monthKey || '').split('-').map(Number)
  if (!year || !month) return 'this month'
  return new Date(year, month - 1, 1).toLocaleDateString('en-US', { month: 'long' })
}

const toCents = (value) => Math.round(Number(value || 0) * 100)

const isActive = (schedule) => schedule && schedule.isActive !== false && !!schedule.id

// Due dates still ahead: occurrences already posted (before nextDueDate) are skipped.
function getUpcomingDates(schedule, todayKey, horizonKey) {
  const nextDueKey = toDateKey(schedule.nextDueDate || schedule.nextRunDate)
  const fromKey = nextDueKey && nextDueKey > todayKey ? nextDueKey : todayKey
  if (fromKey > horizonKey) return []
  return getOccurrencesBetween(schedule, fromKey, horizonKey, { max: 40 })
}

function nextAlertTime(now, time) {
  const hour = now.getHours()
  if (hour >= QUIET_END_HOUR && hour < QUIET_START_HOUR) return new Date(now.getTime() + ALERT_DELAY_MS)
  const todayKey = getLocalDateInputValue(now)
  const candidate = atTime(todayKey, time)
  if (candidate && candidate > now) return candidate
  return atTime(addDays(todayKey, 1), time)
}

function planBills({ subscriptions, prefs, todayKey, horizonKey, now, formatAmount, delivered }) {
  const reminders = []
  for (const sub of subscriptions) {
    if (!isActive(sub)) continue
    const name = String(sub.name || 'A bill').trim() || 'A bill'
    for (const dueKey of getUpcomingDates(sub, todayKey, horizonKey)) {
      const key = `bill:${sub.id}:${dueKey}`
      // The lead-time reminder already went off: no second one on the due date.
      if (delivered.has(key)) continue
      let lead = prefs.billLeadDays
      let at = atTime(addDays(dueKey, -lead), prefs.time)
      if (!at || at <= now) {
        // Too late for the lead-time reminder: fall back to the morning of the due date.
        lead = 0
        at = atTime(dueKey, prefs.time)
      }
      if (!at || at <= now) continue
      const amount = formatAmount(Number(sub.amount || 0), sub.currency || 'PHP')
      const when = dayPhrase(daysBetween(getLocalDateInputValue(at), dueKey))
      reminders.push({
        key,
        title: `${name} is due ${when}`,
        body: `${amount} due ${shortDate(dueKey)}. Make sure your account has enough to cover it.`,
        at,
        extra: { kind: 'bill', view: 'subscriptions', sourceId: sub.id, dueDate: dueKey, leadDays: lead }
      })
    }
  }
  return reminders
}

function planPaydays({ recurringIncomes, prefs, todayKey, horizonKey, now, formatAmount, delivered }) {
  const reminders = []
  for (const income of recurringIncomes) {
    if (!isActive(income)) continue
    const source = String(income.source || income.name || 'Income').trim() || 'Income'
    for (const dateKey of getUpcomingDates(income, todayKey, horizonKey)) {
      const key = `payday:${income.id}:${dateKey}`
      if (delivered.has(key)) continue
      const at = atTime(dateKey, prefs.time)
      if (!at || at <= now) continue
      const amount = formatAmount(Number(income.amount || 0), income.currency || 'PHP')
      reminders.push({
        key,
        title: `Payday today: ${source}`,
        body: `${amount} is expected today. Open Pitaka to see it in your income and plan where it goes.`,
        at,
        extra: { kind: 'payday', view: 'recurring-income', sourceId: income.id, dueDate: dateKey }
      })
    }
  }
  return reminders
}

/**
 * Budget threshold status for one category entry, accepting the categoryBudgets shape from
 * useBudget ({ categoryId, categoryName, effectiveAmount | amount + carryover, spent, currency }).
 */
export function getBudgetAlertLevel(entry) {
  const budgetCents = entry?.effectiveAmount != null
    ? toCents(entry.effectiveAmount)
    : toCents(entry?.amount ?? entry?.budget) + toCents(entry?.carryover)
  if (budgetCents <= 0) return null
  const spentCents = toCents(entry?.spent)
  const utilization = (spentCents / budgetCents) * 100
  const threshold = [...BUDGET_ALERT_THRESHOLDS].reverse().find((value) => utilization >= value)
  if (!threshold) return null
  return { threshold, utilization, budgetCents, spentCents }
}

function listNames(names) {
  const shown = names.slice(0, 4)
  const rest = names.length - shown.length
  if (rest > 0) return `${shown.join(', ')} and ${rest} more`
  if (shown.length <= 1) return shown.join('')
  return `${shown.slice(0, -1).join(', ')} and ${shown[shown.length - 1]}`
}

// Several alerts due at once (e.g. reminders just turned on mid-month) become one notification.
function summarizeBudgetAlerts(reminders, names, monthKey, at) {
  const over = reminders.filter((reminder) => reminder.extra.threshold >= 100).map((reminder) => names.get(reminder.key))
  const near = reminders.filter((reminder) => reminder.extra.threshold < 100).map((reminder) => names.get(reminder.key))
  const alertKeys = reminders.flatMap((reminder) => reminder.extra.alertKeys)
  const parts = []
  if (over.length) parts.push(`Over budget: ${listNames(over)}.`)
  if (near.length) parts.push(`Near the limit: ${listNames(near)}.`)
  parts.push(`Open Pitaka to review ${monthName(monthKey)}.`)
  return {
    key: `budget:${monthKey}:summary:${alertKeys.join(',')}`,
    title: `${reminders.length} budgets need attention`,
    body: parts.join(' '),
    at,
    extra: {
      kind: 'budget',
      view: 'categories',
      monthKey,
      alertKeys,
      alerts: reminders.map((reminder) => ({ categoryId: reminder.extra.categoryId, threshold: reminder.extra.threshold }))
    }
  }
}

function planBudgetAlerts({ budgets, monthKey, todayKey, prefs, now, sentAlertKeys, formatAmount }) {
  if (!monthKey || monthKey !== todayKey.slice(0, 7)) return []
  const sent = new Set(sentAlertKeys)
  const at = nextAlertTime(now, prefs.time)
  const reminders = []
  const names = new Map()
  for (const entry of budgets) {
    const categoryId = entry?.categoryId || entry?.id
    if (!categoryId || entry?.hasBudget === false) continue
    const level = getBudgetAlertLevel(entry)
    if (!level) continue
    const alertKey = `${monthKey}:${categoryId}:${level.threshold}`
    if (sent.has(alertKey)) continue
    // Crossing 100% directly also covers the 80% alert, so it never fires afterwards.
    const alertKeys = BUDGET_ALERT_THRESHOLDS
      .filter((value) => value <= level.threshold)
      .map((value) => `${monthKey}:${categoryId}:${value}`)
    const name = String(entry.categoryName || entry.name || 'A category').trim() || 'A category'
    const currency = entry.currency || 'PHP'
    const spent = formatAmount(level.spentCents / 100, currency)
    const budget = formatAmount(level.budgetCents / 100, currency)
    const diff = formatAmount(Math.abs(level.budgetCents - level.spentCents) / 100, currency)
    const month = monthName(monthKey)
    let title
    let body
    if (level.threshold >= 100) {
      title = level.spentCents === level.budgetCents ? `${name} budget is used up` : `${name} is over budget`
      body = level.spentCents === level.budgetCents
        ? `You've spent the full ${budget} for ${month}.`
        : `You've spent ${spent} of ${budget} for ${month}, ${diff} over.`
    } else {
      title = `${name} budget is at ${Math.floor(level.utilization)}%`
      body = `${spent} of ${budget} used for ${month}. ${diff} left.`
    }
    names.set(`budget:${alertKey}`, name)
    reminders.push({
      key: `budget:${alertKey}`,
      title,
      body,
      at,
      extra: { kind: 'budget', view: 'categories', categoryId, threshold: level.threshold, monthKey, alertKeys }
    })
  }
  if (reminders.length >= BUDGET_SUMMARY_MIN) return [summarizeBudgetAlerts(reminders, names, monthKey, at)]
  return reminders
}

/**
 * Plan the reminders for the next `horizonDays` days. PURE: same input, same output.
 * - subscriptions / recurringIncomes: schedules (inactive ones skipped)
 * - budgets: per-category budget status for `monthKey` (alerts only when it is the current month)
 * - prefs: reminder prefs (see DEFAULT_REMINDER_PREFS); nothing is planned when disabled
 * - today: 'YYYY-MM-DD' (defaults to now's local date); now: Date
 * - sentAlertKeys: budget alert keys already notified this month
 * - deliveredKeys: bill/payday reminder keys that already went off (see getDeliveredReminderKeys)
 * Returns [{ id, key, title, body, at: Date, extra: { kind, view, ... } }] sorted by time.
 */
export function planReminders({
  subscriptions = [],
  recurringIncomes = [],
  budgets = [],
  monthKey,
  prefs,
  today,
  now = new Date(),
  sentAlertKeys = [],
  deliveredKeys = [],
  formatAmount = formatCurrency,
  horizonDays = REMINDER_HORIZON_DAYS,
  maxReminders = MAX_SCHEDULED_REMINDERS
} = {}) {
  const settings = normalizeReminderPrefs(prefs)
  if (!settings.enabled) return []
  const nowDate = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date()
  const todayKey = toDateKey(today) || getLocalDateInputValue(nowDate)
  const horizonKey = addDays(todayKey, Math.max(Number(horizonDays) || 0, 0))
  const delivered = new Set(Array.isArray(deliveredKeys) ? deliveredKeys.map(String) : [])
  const context = { prefs: settings, todayKey, horizonKey, now: nowDate, formatAmount, delivered }

  const planned = [
    ...(settings.bills ? planBills({ ...context, subscriptions: Array.isArray(subscriptions) ? subscriptions : [] }) : []),
    ...(settings.paydays ? planPaydays({ ...context, recurringIncomes: Array.isArray(recurringIncomes) ? recurringIncomes : [] }) : []),
    ...(settings.budgetAlerts ? planBudgetAlerts({ ...context, budgets: Array.isArray(budgets) ? budgets : [], monthKey, sentAlertKeys }) : [])
  ]

  planned.sort((a, b) => a.at - b.at || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))

  const usedIds = new Set()
  return planned.slice(0, Math.max(Number(maxReminders) || 0, 0)).map((reminder) => {
    let id = getReminderId(reminder.key)
    while (usedIds.has(id)) id = (id % 0x7fffffff) + 1
    usedIds.add(id)
    return { id, ...reminder }
  })
}

// Signature of what a scheduled notification shows; a change means it must be rescheduled.
export function getReminderSignature(reminder) {
  return String(getReminderId(`${reminder?.title}|${reminder?.body}|${reminder?.at instanceof Date ? reminder.at.getTime() : reminder?.at}`))
}

/**
 * Diff the plan against pending notifications ([{ id, extra }]).
 * Pending budget alerts are kept (they are one-shot and already marked as sent), except that with
 * `replaceBudgetAlerts` (the plan was built from the current month's budgets, with the keys of
 * not-yet-fired alerts reopened) a not-yet-fired alert missing from the plan no longer applies.
 * Returns { cancel: [id], schedule: [reminder] }.
 */
export function diffReminders(planned = [], pending = [], { now = new Date(), replaceBudgetAlerts = false } = {}) {
  const plannedById = new Map(planned.map((reminder) => [reminder.id, reminder]))
  const pendingById = new Map(pending.map((entry) => [entry.id, entry]))
  const cancel = []
  for (const entry of pending) {
    if (plannedById.has(entry.id)) continue
    if (entry.extra?.kind === 'budget' && !(replaceBudgetAlerts && isUnsentBudgetAlert(entry, now))) continue
    cancel.push(entry.id)
  }
  const schedule = planned.filter((reminder) => {
    const existing = pendingById.get(reminder.id)
    return !existing || existing.extra?.sig !== getReminderSignature(reminder)
  })
  return { cancel, schedule }
}
