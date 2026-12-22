// Small per-user preferences for the add-entry forms (kept on this device only).

const lastWalletKey = (uid, kind) => `pitaka.lastWallet:${uid}:${kind}`

const getStorage = () => {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null
  } catch {
    return null
  }
}

export function getLastWalletId(uid, kind) {
  const storage = getStorage()
  if (!storage || !uid || !kind) return ''
  try {
    return storage.getItem(lastWalletKey(uid, kind)) || ''
  } catch {
    return ''
  }
}

// A falsy id forgets the remembered account (e.g. the entry was saved without one).
export function setLastWalletId(uid, kind, id) {
  const storage = getStorage()
  if (!storage || !uid || !kind) return
  try {
    if (id) storage.setItem(lastWalletKey(uid, kind), String(id))
    else storage.removeItem(lastWalletKey(uid, kind))
  } catch {
    // Storage can be full or blocked; remembering the account is only a convenience.
  }
}

// The remembered account if it still exists, otherwise the only account, otherwise none.
export function resolveDefaultWalletId(wallets = [], rememberedId = '') {
  const list = Array.isArray(wallets) ? wallets : []
  if (rememberedId && list.some((wallet) => wallet?.id === rememberedId)) return rememberedId
  if (list.length === 1 && list[0]?.id) return list[0].id
  return ''
}

const pad = (value) => String(value).padStart(2, '0')
const toDateKey = (year, monthIndex, day) => `${year}-${pad(monthIndex + 1)}-${pad(day)}`

export function getMonthLabel(year, monthIndex, now = new Date()) {
  const label = new Date(year, monthIndex, 1).toLocaleString('en-US', { month: 'long' })
  return year === now.getFullYear() ? label : `${label} ${year}`
}

/**
 * Default date for a new entry. Today, unless the user is looking at an earlier period:
 * - monthly view of a past month: today's day number clamped to that month;
 * - yearly view of a past year: today's month and day clamped into that year.
 * Future periods keep today, since a future-dated expense would still hit balances now.
 * Returns { date, shifted, hint }, where hint explains a shifted date.
 */
export function getDefaultEntryDate({ selectedYear, selectedMonth, timePeriod } = {}, now = new Date()) {
  const currentYear = now.getFullYear()
  const currentMonth = now.getMonth()
  const today = { date: toDateKey(currentYear, currentMonth, now.getDate()), shifted: false, hint: '' }
  const year = Number(selectedYear)
  if (!Number.isInteger(year)) return today

  if (timePeriod === 'yearly') {
    if (year >= currentYear) return today
    const daysInMonth = new Date(year, currentMonth + 1, 0).getDate()
    return {
      date: toDateKey(year, currentMonth, Math.min(now.getDate(), daysInMonth)),
      shifted: true,
      hint: `Date set to ${year} because you're viewing ${year}.`
    }
  }

  const month = Number(selectedMonth)
  if (!Number.isInteger(month) || month < 0 || month > 11) return today
  if (year > currentYear || (year === currentYear && month >= currentMonth)) return today
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const label = getMonthLabel(year, month, now)
  return {
    date: toDateKey(year, month, Math.min(now.getDate(), daysInMonth)),
    shifted: true,
    hint: `Date set to ${label} because you're viewing ${label}.`
  }
}

const parseDateKey = (value) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''))
  if (!match) return null
  return { year: Number(match[1]), month: Number(match[2]) - 1, day: Number(match[3]) }
}

// Whether a YYYY-MM-DD date falls inside the period the user is viewing.
export function isDateInViewedPeriod(date, { selectedYear, selectedMonth, timePeriod } = {}) {
  const parsed = parseDateKey(date)
  if (!parsed) return true
  if (parsed.year !== Number(selectedYear)) return false
  if (timePeriod === 'yearly') return true
  return parsed.month === Number(selectedMonth)
}

// The month and year a YYYY-MM-DD date belongs to, plus a short label like "Dec 22".
export function describeEntryDate(date) {
  const parsed = parseDateKey(date)
  if (!parsed) return null
  return {
    year: parsed.year,
    month: parsed.month,
    label: new Date(parsed.year, parsed.month, parsed.day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
  }
}
