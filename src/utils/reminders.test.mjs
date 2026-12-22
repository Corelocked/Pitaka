import assert from 'node:assert/strict'
import {
  DEFAULT_REMINDER_PREFS,
  MAX_SCHEDULED_REMINDERS,
  diffReminders,
  getBudgetAlertLevel,
  getDeliveredReminderKeys,
  getReminderId,
  getReminderSignature,
  isUnsentBudgetAlert,
  loadReminderLog,
  loadReminderPrefs,
  loadSentAlertKeys,
  markAlertKeysSent,
  normalizeReminderPrefs,
  parseReminderTime,
  planReminders,
  reminderPrefsKey,
  saveReminderLog,
  saveReminderPrefs,
  unmarkAlertKeysSent,
  updateReminderLog
} from './reminders.js'

const memoryStorage = () => {
  const data = new Map()
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => data.set(key, String(value)),
    removeItem: (key) => data.delete(key),
    data
  }
}

const on = (overrides = {}) => ({ ...DEFAULT_REMINDER_PREFS, enabled: true, ...overrides })
// Plain formatter keeps assertions independent of ICU data.
const formatAmount = (amount, currency) => `${currency} ${Number(amount).toFixed(2)}`
const at = (y, m, d, h = 0, min = 0) => new Date(y, m - 1, d, h, min)
const ymd = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`

// --- prefs -------------------------------------------------------------------------------------
assert.deepEqual(normalizeReminderPrefs(null), { ...DEFAULT_REMINDER_PREFS })
assert.equal(DEFAULT_REMINDER_PREFS.enabled, false, 'reminders are opt-in')
assert.deepEqual(
  normalizeReminderPrefs({ enabled: true, bills: false, billLeadDays: 7, time: '25:00' }),
  { enabled: true, bills: false, paydays: true, budgetAlerts: true, billLeadDays: 1, time: '09:00' }
)
assert.equal(normalizeReminderPrefs({ billLeadDays: '3' }).billLeadDays, 3)
assert.equal(normalizeReminderPrefs({ billLeadDays: 0 }).billLeadDays, 0)
assert.equal(normalizeReminderPrefs({ time: '18:30' }).time, '18:30')
assert.deepEqual(parseReminderTime('07:05'), { hours: 7, minutes: 5 })
assert.deepEqual(parseReminderTime('bad'), { hours: 9, minutes: 0 })

{
  const storage = memoryStorage()
  assert.deepEqual(loadReminderPrefs('u1', storage), { ...DEFAULT_REMINDER_PREFS })
  const saved = saveReminderPrefs('u1', { enabled: true, billLeadDays: 3 }, storage)
  assert.equal(saved.enabled, true)
  assert.ok(storage.data.has(reminderPrefsKey('u1')))
  assert.deepEqual(loadReminderPrefs('u1', storage), saved)
  assert.equal(loadReminderPrefs('u2', storage).enabled, false, 'prefs are per user')
  storage.setItem(reminderPrefsKey('u3'), '{not json')
  assert.deepEqual(loadReminderPrefs('u3', storage), { ...DEFAULT_REMINDER_PREFS })
  assert.equal(loadReminderPrefs('', storage).enabled, false)
}

{
  const storage = memoryStorage()
  assert.deepEqual(loadSentAlertKeys('u1', '2026-12', storage), [])
  markAlertKeysSent('u1', '2026-12', ['2026-12:food:80'], storage)
  markAlertKeysSent('u1', '2026-12', ['2026-12:food:80', '2026-12:food:100'], storage)
  assert.deepEqual(loadSentAlertKeys('u1', '2026-12', storage), ['2026-12:food:80', '2026-12:food:100'])
  // A new month starts clean and drops the old month's keys.
  assert.deepEqual(loadSentAlertKeys('u1', '2027-01', storage), [])
  markAlertKeysSent('u1', '2027-01', ['2027-01:food:80'], storage)
  assert.deepEqual(loadSentAlertKeys('u1', '2026-12', storage), [])
  // A withdrawn alert can fire again later.
  markAlertKeysSent('u1', '2027-01', ['2027-01:rent:80'], storage)
  assert.deepEqual(unmarkAlertKeysSent('u1', '2027-01', ['2027-01:food:80'], storage), ['2027-01:rent:80'])
  assert.deepEqual(loadSentAlertKeys('u1', '2027-01', storage), ['2027-01:rent:80'])
}

// --- delivered log -----------------------------------------------------------------------------
{
  const storage = memoryStorage()
  assert.deepEqual(loadReminderLog('u1', storage), {})
  const now = at(2026, 12, 24, 10)
  const fired = { key: 'bill:a:2026-12-25', at: at(2026, 12, 24, 9), extra: { kind: 'bill' } }
  const upcoming = { key: 'bill:b:2026-12-30', at: at(2026, 12, 29, 9), extra: { kind: 'bill' } }
  const budget = { key: 'budget:2026-12:food:80', at: at(2026, 12, 24, 11), extra: { kind: 'budget' } }
  let log = updateReminderLog({}, { scheduled: [fired, upcoming, budget], now: at(2026, 12, 23, 8) })
  assert.deepEqual(Object.keys(log), ['bill:a:2026-12-25', 'bill:b:2026-12-30'], 'budget alerts are tracked by sent keys instead')
  saveReminderLog('u1', log, storage)
  assert.deepEqual(loadReminderLog('u1', storage), log)
  assert.deepEqual(getDeliveredReminderKeys(log, [], now), ['bill:a:2026-12-25'])
  // Pending entries whose time passed count too (e.g. scheduled before the log existed).
  const pending = [{ id: 1, extra: { kind: 'payday', key: 'payday:s:2026-12-24', at: at(2026, 12, 24, 9).getTime() } }, { id: 2, extra: { kind: 'bill', key: 'bill:c:2026-12-31', at: at(2026, 12, 30, 9).getTime() } }]
  assert.deepEqual(getDeliveredReminderKeys({}, pending, now), ['payday:s:2026-12-24'])
  // Cancelling forgets only reminders that had not gone off.
  log = updateReminderLog(log, { cancelled: Object.keys(log), now })
  assert.deepEqual(Object.keys(log), ['bill:a:2026-12-25'])
  // Old entries are pruned.
  assert.deepEqual(updateReminderLog(log, { now: at(2027, 1, 20) }), {})
}

// --- ids ---------------------------------------------------------------------------------------
{
  const id = getReminderId('bill:sub1:2026-12-24')
  assert.equal(id, getReminderId('bill:sub1:2026-12-24'), 'ids are stable')
  assert.notEqual(id, getReminderId('bill:sub1:2026-12-25'))
  assert.ok(Number.isInteger(id) && id > 0 && id <= 0x7fffffff, 'fits a Java int')
}

// --- disabled ----------------------------------------------------------------------------------
const meralco = { id: 'meralco', name: 'Meralco', amount: 2500, currency: 'PHP', intervalType: 'monthly', startDate: '2026-11-24', nextDueDate: '2026-12-24' }
assert.deepEqual(planReminders({ subscriptions: [meralco], prefs: { ...DEFAULT_REMINDER_PREFS }, now: at(2026, 12, 20, 8) }), [])
assert.deepEqual(planReminders({ subscriptions: [meralco] }), [], 'no prefs = disabled')

// --- bills -------------------------------------------------------------------------------------
{
  const now = at(2026, 12, 20, 8)
  assert.equal(planReminders({ subscriptions: [meralco], prefs: on(), now, formatAmount }).length, 1, 'Jan 24 is past the 30-day horizon')
  const plan = planReminders({ subscriptions: [meralco], prefs: on(), now, formatAmount, horizonDays: 40 })
  assert.equal(plan.length, 2)
  const [first, second] = plan
  assert.equal(first.at.getTime(), at(2026, 12, 23, 9).getTime(), '1 day before at 9:00')
  assert.equal(first.title, 'Meralco is due tomorrow')
  assert.equal(first.body, 'PHP 2500.00 due Thu, Dec 24. Make sure your account has enough to cover it.')
  assert.deepEqual(first.extra, { kind: 'bill', view: 'subscriptions', sourceId: 'meralco', dueDate: '2026-12-24', leadDays: 1 })
  assert.equal(first.id, getReminderId('bill:meralco:2026-12-24'))
  assert.equal(ymd(second.at), '2027-01-23')
}

{
  // Lead time options: same day and 3 days before, custom time.
  const now = at(2026, 12, 20, 8)
  const [sameDay] = planReminders({ subscriptions: [meralco], prefs: on({ billLeadDays: 0, time: '18:30' }), now, formatAmount })
  assert.equal(sameDay.at.getTime(), at(2026, 12, 24, 18, 30).getTime())
  assert.equal(sameDay.title, 'Meralco is due today')
  const [early] = planReminders({ subscriptions: [meralco], prefs: on({ billLeadDays: 3 }), now, formatAmount })
  assert.equal(early.at.getTime(), at(2026, 12, 21, 9).getTime())
  assert.equal(early.title, 'Meralco is due in 3 days')
}

{
  // The lead-time slot already passed: fall back to the morning of the due date.
  const now = at(2026, 12, 23, 10)
  const [reminder] = planReminders({ subscriptions: [meralco], prefs: on({ billLeadDays: 3 }), now, formatAmount })
  assert.equal(reminder.at.getTime(), at(2026, 12, 24, 9).getTime())
  assert.equal(reminder.title, 'Meralco is due today')
  assert.equal(reminder.extra.leadDays, 0)
  // Same id regardless of lead time, so a pref change replaces the notification.
  assert.equal(reminder.id, getReminderId('bill:meralco:2026-12-24'))
}

{
  // The lead-time reminder already went off: no second notification on the due date.
  const sub = { ...meralco, startDate: '2026-11-25', nextDueDate: '2026-12-25' }
  const before = planReminders({ subscriptions: [sub], prefs: on(), now: at(2026, 12, 24, 8), formatAmount })
  assert.equal(before[0].title, 'Meralco is due tomorrow')
  const now = at(2026, 12, 24, 10)
  const log = updateReminderLog({}, { scheduled: before, now: at(2026, 12, 24, 8) })
  const after = planReminders({ subscriptions: [sub], prefs: on(), now, formatAmount, deliveredKeys: getDeliveredReminderKeys(log, [], now) })
  assert.ok(after.every((reminder) => reminder.key !== 'bill:meralco:2026-12-25'))
  // Never scheduled (e.g. bill added late): still falls back to the due date.
  const late = planReminders({ subscriptions: [sub], prefs: on(), now, formatAmount })
  assert.equal(late[0].title, 'Meralco is due today')
  // The pending entry, now delivered, is cancelled (which leaves a shown notification alone).
  const pending = [{ id: before[0].id, extra: { kind: 'bill', key: before[0].key, at: before[0].at.getTime(), sig: getReminderSignature(before[0]) } }]
  const diff = diffReminders(after, pending, { now })
  assert.deepEqual(diff.schedule.map((r) => r.key), after.map((r) => r.key))
  assert.ok(!diff.schedule.some((r) => r.id === before[0].id), 'never rescheduled')
}

{
  // A payday that already went off is not planned again.
  const salary = { id: 'sal', source: 'Salary', amount: 10000, intervalType: 'monthly', startDate: '2026-12-24' }
  const now = at(2026, 12, 24, 8)
  assert.equal(planReminders({ recurringIncomes: [salary], prefs: on(), now }).length, 1)
  assert.deepEqual(planReminders({ recurringIncomes: [salary], prefs: on(), now, deliveredKeys: ['payday:sal:2026-12-24'] }), [])
}

{
  // Due today but the reminder time passed: nothing for today.
  const now = at(2026, 12, 24, 10)
  const plan = planReminders({ subscriptions: [meralco], prefs: on({ billLeadDays: 0 }), now, formatAmount })
  assert.ok(plan.every((reminder) => reminder.extra.dueDate !== '2026-12-24'))
}

{
  // Already-posted occurrences (before nextDueDate) are skipped; inactive bills are ignored.
  const posted = { ...meralco, nextDueDate: '2027-01-24' }
  const plan = planReminders({ subscriptions: [posted, { ...meralco, id: 'off', isActive: false }], prefs: on(), now: at(2026, 12, 20, 8), formatAmount, horizonDays: 40 })
  assert.deepEqual(plan.map((r) => r.extra.dueDate), ['2027-01-24'])
}

{
  // Semi-monthly and bi-weekly bills.
  const now = at(2026, 12, 1, 6)
  const rent = { id: 'rent', name: 'Rent', amount: 5000, intervalType: 'semimonthly', startDate: '2026-11-15' }
  const plan = planReminders({ subscriptions: [rent], prefs: on({ billLeadDays: 0 }), now, formatAmount })
  assert.deepEqual(plan.map((r) => r.extra.dueDate), ['2026-12-15', '2026-12-31'])
  const gym = { id: 'gym', name: 'Gym', amount: 800, intervalType: 'biweekly', startDate: '2026-11-27' }
  const gymPlan = planReminders({ subscriptions: [gym], prefs: on({ billLeadDays: 0 }), now, formatAmount })
  assert.deepEqual(gymPlan.map((r) => r.extra.dueDate), ['2026-12-11', '2026-12-25'])
}

{
  // Bills toggle off.
  const plan = planReminders({ subscriptions: [meralco], prefs: on({ bills: false }), now: at(2026, 12, 20, 8) })
  assert.deepEqual(plan, [])
}

// --- paydays -----------------------------------------------------------------------------------
{
  const salary = { id: 'sal', source: 'Salary', amount: 10000, currency: 'PHP', intervalType: 'semimonthly', startDate: '2026-12-01' }
  const now = at(2026, 12, 15, 7)
  const plan = planReminders({ recurringIncomes: [salary], prefs: on(), now, formatAmount })
  assert.deepEqual(plan.map((r) => r.extra.dueDate), ['2026-12-15', '2026-12-31'], 'Jan 15 is past the 30-day horizon')
  assert.equal(plan[0].at.getTime(), at(2026, 12, 15, 9).getTime(), 'morning of payday')
  assert.equal(plan[0].title, 'Payday today: Salary')
  assert.equal(plan[0].body, 'PHP 10000.00 is expected today. Open Pitaka to see it in your income and plan where it goes.')
  assert.equal(plan[0].extra.view, 'recurring-income')
  assert.equal(plan[0].extra.kind, 'payday')
  assert.deepEqual(planReminders({ recurringIncomes: [salary], prefs: on({ paydays: false }), now }), [])
}

{
  // Default formatter uses peso formatting from utils/currency.
  const salary = { id: 'sal', source: 'Salary', amount: 20000, intervalType: 'monthly', startDate: '2026-12-30' }
  const [reminder] = planReminders({ recurringIncomes: [salary], prefs: on(), now: at(2026, 12, 20, 8) })
  assert.match(reminder.body, /20,000\.00/)
  assert.match(reminder.body, /₱|PHP/)
}

// --- budget alerts -----------------------------------------------------------------------------
const food = { categoryId: 'food', categoryName: 'Food', currency: 'PHP', amount: 5000, carryover: 0, effectiveAmount: 5000, spent: 4250, hasBudget: true }
{
  assert.equal(getBudgetAlertLevel({ ...food, spent: 3999.99 }), null)
  assert.equal(getBudgetAlertLevel(food).threshold, 80)
  assert.equal(getBudgetAlertLevel({ ...food, spent: 5000 }).threshold, 100)
  assert.equal(getBudgetAlertLevel({ amount: 1000, carryover: 250, spent: 1000 }).threshold, 80, 'carryover counts')
  assert.equal(getBudgetAlertLevel({ budget: 100, spent: 120 }).threshold, 100, 'plain { budget, spent } shape')
  assert.equal(getBudgetAlertLevel({ amount: 0, spent: 10 }), null)
}

{
  const now = at(2026, 12, 20, 10)
  const plan = planReminders({ budgets: [food], monthKey: '2026-12', prefs: on(), now, formatAmount })
  assert.equal(plan.length, 1)
  const [alert] = plan
  assert.equal(alert.title, 'Food budget is at 85%')
  assert.equal(alert.body, 'PHP 4250.00 of PHP 5000.00 used for December. PHP 750.00 left.')
  assert.equal(alert.at.getTime(), now.getTime() + 5000, 'fires right away during the day')
  assert.deepEqual(alert.extra, { kind: 'budget', view: 'categories', categoryId: 'food', threshold: 80, monthKey: '2026-12', alertKeys: ['2026-12:food:80'] })

  // Once per category per threshold per month.
  assert.deepEqual(planReminders({ budgets: [food], monthKey: '2026-12', prefs: on(), now, sentAlertKeys: ['2026-12:food:80'] }), [])

  // Crossing 100% after the 80% alert sends the 100% alert.
  const over = planReminders({ budgets: [{ ...food, spent: 5200 }], monthKey: '2026-12', prefs: on(), now, sentAlertKeys: ['2026-12:food:80'], formatAmount })
  assert.equal(over.length, 1)
  assert.equal(over[0].title, 'Food is over budget')
  assert.equal(over[0].body, "You've spent PHP 5200.00 of PHP 5000.00 for December, PHP 200.00 over.")
  assert.deepEqual(over[0].extra.alertKeys, ['2026-12:food:80', '2026-12:food:100'], 'jumping past 100% also covers 80%')

  const exact = planReminders({ budgets: [{ ...food, spent: 5000 }], monthKey: '2026-12', prefs: on(), now, formatAmount })
  assert.equal(exact[0].title, 'Food budget is used up')
}

{
  // Only for the current month, only budgeted categories, and only when enabled.
  const now = at(2026, 12, 20, 10)
  assert.deepEqual(planReminders({ budgets: [food], monthKey: '2026-11', prefs: on(), now }), [])
  assert.deepEqual(planReminders({ budgets: [food], prefs: on(), now }), [])
  assert.deepEqual(planReminders({ budgets: [{ ...food, hasBudget: false }], monthKey: '2026-12', prefs: on(), now }), [])
  assert.deepEqual(planReminders({ budgets: [food], monthKey: '2026-12', prefs: on({ budgetAlerts: false }), now }), [])
}

{
  // Quiet hours: a late-night crossing waits for the reminder time.
  const late = planReminders({ budgets: [food], monthKey: '2026-12', prefs: on({ time: '08:00' }), now: at(2026, 12, 20, 22, 15) })
  assert.equal(late[0].at.getTime(), at(2026, 12, 21, 8).getTime())
  const early = planReminders({ budgets: [food], monthKey: '2026-12', prefs: on({ time: '08:00' }), now: at(2026, 12, 20, 5) })
  assert.equal(early[0].at.getTime(), at(2026, 12, 20, 8).getTime())
}

{
  // Several alerts at once (reminders just turned on mid-month) go out as one summary.
  const now = at(2026, 12, 23, 10)
  const budgets = [
    food,
    { categoryId: 'rent', categoryName: 'Rent', effectiveAmount: 8000, spent: 9000 },
    { categoryId: 'load', categoryName: 'Load', effectiveAmount: 500, spent: 500 },
    { categoryId: 'fun', categoryName: 'Fun', effectiveAmount: 1000, spent: 100 }
  ]
  const plan = planReminders({ budgets, monthKey: '2026-12', prefs: on(), now, formatAmount })
  assert.equal(plan.length, 1)
  const [summary] = plan
  assert.equal(summary.title, '3 budgets need attention')
  assert.equal(summary.body, 'Over budget: Rent and Load. Near the limit: Food. Open Pitaka to review December.')
  assert.deepEqual(summary.extra.alertKeys, ['2026-12:food:80', '2026-12:rent:80', '2026-12:rent:100', '2026-12:load:80', '2026-12:load:100'])
  assert.deepEqual(summary.extra.alerts, [{ categoryId: 'food', threshold: 80 }, { categoryId: 'rent', threshold: 100 }, { categoryId: 'load', threshold: 100 }])
  assert.equal(summary.extra.kind, 'budget')
  assert.equal(summary.extra.view, 'categories')
  // Two at once stay separate; sent ones are left out of the count.
  assert.equal(planReminders({ budgets: budgets.slice(0, 2), monthKey: '2026-12', prefs: on(), now }).length, 2)
  assert.equal(planReminders({ budgets, monthKey: '2026-12', prefs: on(), now, sentAlertKeys: ['2026-12:food:80'] }).length, 2)
  assert.ok(planReminders({ budgets, monthKey: '2026-12', prefs: on(), now }).every((r) => !('name' in r)))
}

{
  // A late-night alert that no longer applies is withdrawn before it fires.
  const night = at(2026, 12, 20, 22, 30)
  const [alert] = planReminders({ budgets: [{ ...food, spent: 6000 }], monthKey: '2026-12', prefs: on(), now: night, formatAmount })
  const pending = [{ id: alert.id, extra: { ...alert.extra, key: alert.key, at: alert.at.getTime(), sig: getReminderSignature(alert) } }]
  const now = at(2026, 12, 20, 22, 31)
  assert.ok(isUnsentBudgetAlert(pending[0], now))
  assert.ok(!isUnsentBudgetAlert(pending[0], at(2026, 12, 21, 10)), 'already fired')
  // Expense corrected to 10%: the hook reopens the alert's keys and re-plans with nothing due.
  const fixed = planReminders({ budgets: [{ ...food, spent: 500 }], monthKey: '2026-12', prefs: on(), now, formatAmount })
  assert.deepEqual(diffReminders(fixed, pending, { now, replaceBudgetAlerts: true }).cancel, [alert.id])
  assert.deepEqual(diffReminders(fixed, pending, { now }).cancel, [], 'kept when the plan cannot judge it (another month on screen)')
  // Unchanged figures: the same alert is planned again and left alone.
  const same = planReminders({ budgets: [{ ...food, spent: 6000 }], monthKey: '2026-12', prefs: on(), now, formatAmount })
  assert.deepEqual(diffReminders(same, pending, { now, replaceBudgetAlerts: true }), { cancel: [], schedule: [] })
  // A delivered alert is never withdrawn.
  assert.deepEqual(diffReminders(fixed, pending, { now: at(2026, 12, 21, 10), replaceBudgetAlerts: true }).cancel, [])
}

// --- combined plan -----------------------------------------------------------------------------
{
  const now = at(2026, 12, 20, 8)
  const salary = { id: 'sal', source: 'Salary', amount: 10000, intervalType: 'semimonthly', startDate: '2026-12-01' }
  const plan = planReminders({ subscriptions: [meralco], recurringIncomes: [salary], budgets: [food], monthKey: '2026-12', prefs: on(), now, formatAmount })
  const times = plan.map((r) => r.at.getTime())
  assert.deepEqual(times, [...times].sort((a, b) => a - b), 'sorted by time')
  assert.equal(new Set(plan.map((r) => r.id)).size, plan.length, 'unique ids')
  assert.ok(plan.every((r) => r.at > now), 'never in the past')
  assert.equal(plan[0].extra.kind, 'budget')
  // Deterministic.
  assert.deepEqual(
    plan.map((r) => r.id),
    planReminders({ subscriptions: [meralco], recurringIncomes: [salary], budgets: [food], monthKey: '2026-12', prefs: on(), now, formatAmount }).map((r) => r.id)
  )
}

{
  // Capped list.
  const daily = Array.from({ length: 5 }, (_, index) => ({ id: `d${index}`, name: `Daily ${index}`, amount: 10, intervalType: 'custom', customIntervalDays: 1, startDate: '2026-12-01' }))
  const plan = planReminders({ subscriptions: daily, prefs: on({ billLeadDays: 0 }), now: at(2026, 12, 20, 8) })
  assert.equal(plan.length, MAX_SCHEDULED_REMINDERS)
  assert.equal(planReminders({ subscriptions: daily, prefs: on(), now: at(2026, 12, 20, 8), maxReminders: 3 }).length, 3)
}

{
  // Horizon.
  const yearly = { id: 'y', name: 'Domain', amount: 900, intervalType: 'yearly', startDate: '2026-02-10' }
  assert.deepEqual(planReminders({ subscriptions: [yearly], prefs: on(), now: at(2026, 12, 20, 8) }), [])
  assert.equal(planReminders({ subscriptions: [yearly], prefs: on(), now: at(2026, 12, 20, 8), horizonDays: 60 }).length, 1)
}

// --- diff --------------------------------------------------------------------------------------
{
  const now = at(2026, 12, 20, 8)
  const plan = planReminders({ subscriptions: [meralco], prefs: on(), now, formatAmount, horizonDays: 40 })
  const [first, second] = plan
  const pending = [
    { id: first.id, extra: { kind: 'bill', sig: getReminderSignature(first) } },
    { id: second.id, extra: { kind: 'bill', sig: 'stale' } },
    { id: 12345, extra: { kind: 'payday', sig: 'x' } },
    { id: 999, extra: { kind: 'budget', sig: 'y' } }
  ]
  const { cancel, schedule } = diffReminders(plan, pending)
  assert.deepEqual(cancel, [12345], 'stale ids are cancelled; sent budget alerts are kept')
  assert.deepEqual(schedule.map((r) => r.id), [second.id], 'changed content is rescheduled')
  assert.deepEqual(diffReminders([], pending).cancel, [first.id, second.id, 12345])
  assert.deepEqual(diffReminders(plan, []).schedule.length, plan.length)
  assert.notEqual(getReminderSignature(first), getReminderSignature({ ...first, body: 'changed' }))
}

console.log('reminders tests passed')
