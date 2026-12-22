const HOME_INTERNET = /\b(internet|fiber|fibr|wifi|broadband)\b|\bat home\b/i

// Keyword rules, first match wins. Each names the categories it fits, in order of preference
// (the PH starter set uses 'Subscriptions', 'Groceries', 'Load/Mobile', 'Bills & Utilities').
// When none of a rule's categories exist, the next matching rule gets a chance, so
// 'Globe load' falls back to a utilities category and groceries to a food category.
const RULES = [
  [['Subscription', 'Subscriptions'], /\b(netflix|spotify|youtube|prime|icloud|disney|chatgpt|subscription|membership)\b/i],
  [['Groceries', 'Grocery'], /\b(grocery|groceries|palengke|supermarket)\b/i],
  [['Food'], /\b(grocery|groceries|restaurant|cafe|coffee|food|meal|dinner|lunch|breakfast|jollibee|mcdo|starbucks|bakery|snack)\b/i],
  [['Transport'], /\b(gas|fuel|grab|uber|angkas|joyride|taxi|bus|train|lrt|mrt|fare|parking|toll)\b/i],
  // Telco names count as mobile load unless the text is about home internet (Globe At Home, PLDT).
  [['Load/Mobile', 'Load', 'Mobile'], (text) => (
    /\b(load|prepaid|eload|tnt|dito|gomo|phone|mobile)\b/i.test(text) ||
    (/\b(globe|smart)\b/i.test(text) && !HOME_INTERNET.test(text))
  )],
  [['Utilities', 'Bills & Utilities'], /\b(electric|meralco|water|maynilad|internet|pldt|converge|globe|smart|wifi|phone|mobile|utility|utilities)\b/i],
  [['Rent'], /\b(rent|lease|mortgage|condo|dues)\b/i],
  [['Health'], /\b(pharmacy|mercury|watsons|doctor|hospital|clinic|medicine|dental|health)\b/i]
]

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// History matching needs at least this many characters before guessing from a prefix.
const MIN_PREFIX_LENGTH = 3

const normalize = (value) => String(value || '').trim().toLowerCase().replace(/\s+/g, ' ')
const firstToken = (value) => normalize(value).split(' ')[0] || ''

const toMillis = (value) => {
  if (!value) return 0
  if (typeof value.toMillis === 'function') return value.toMillis()
  if (value instanceof Date) return value.getTime()
  if (typeof value.seconds === 'number') return value.seconds * 1000
  const parsed = Date.parse(value)
  return Number.isFinite(parsed) ? parsed : 0
}

// Positive when a is newer than b: by entry date (YYYY-MM-DD), then by creation time.
const compareRecency = (a, b) => (
  String(a?.date || '').localeCompare(String(b?.date || '')) || toMillis(a?.createdAt) - toMillis(b?.createdAt)
)

export function sortByRecency(history = []) {
  return [...(Array.isArray(history) ? history : [])].sort((a, b) => compareRecency(b, a))
}

// Returns the category's current name, or '' when it no longer exists (or is Uncategorized).
const findExistingCategory = (name, categories) => {
  const target = normalize(name)
  if (!target || target === 'uncategorized') return ''
  const match = categories.find((category) => normalize(category?.name) === target)
  return match ? match.name : ''
}

// Newest history item matching the predicate whose category still exists.
const newestCategoryWhere = (history, categories, predicate) => {
  let best = null
  let bestCategory = ''
  for (const item of history) {
    if (!item || !predicate(normalize(item.description))) continue
    if (best && compareRecency(item, best) <= 0) continue
    const category = findExistingCategory(item.category, categories)
    if (!category) continue
    best = item
    bestCategory = category
  }
  return bestCategory
}

/**
 * Suggests a category for a description.
 * Order: an exact match in history (most recent wins), then a history entry that starts with
 * the text (3+ characters) or shares its first word, then the built-in keyword rules.
 * Only categories that still exist are returned.
 */
export function suggestCategory(description, categories = [], history = []) {
  const text = String(description || '')
  if (!text.trim()) return ''
  const safeCategories = Array.isArray(categories) ? categories : []
  const safeHistory = Array.isArray(history) ? history : []

  if (safeHistory.length) {
    const input = normalize(text)
    const exact = newestCategoryWhere(safeHistory, safeCategories, (value) => value === input)
    if (exact) return exact
    if (input.length >= MIN_PREFIX_LENGTH) {
      const prefix = newestCategoryWhere(safeHistory, safeCategories, (value) => value.startsWith(input))
      if (prefix) return prefix
    }
    const token = firstToken(input)
    if (token.length >= MIN_PREFIX_LENGTH) {
      const tokenMatch = newestCategoryWhere(safeHistory, safeCategories, (value) => firstToken(value) === token)
      if (tokenMatch) return tokenMatch
    }
  }

  for (const [ruleNames, test] of RULES) {
    if (!(typeof test === 'function' ? test(text) : test.test(text))) continue
    const targets = ruleNames.map(normalize)
    for (const target of targets) {
      const exactMatch = safeCategories.find((category) => normalize(category.name) === target)
      if (exactMatch) return exactMatch.name
    }
    for (const target of targets) {
      const pattern = new RegExp(`\\b${escapeRegExp(target)}\\b`, 'i')
      const partialMatch = safeCategories.find((category) => pattern.test(normalize(category.name)))
      if (partialMatch) return partialMatch.name
    }
  }

  return ''
}

// The newest past entry whose description matches exactly (case and spacing ignored).
export function findHistoryMatch(description, history = []) {
  const input = normalize(description)
  if (!input || !Array.isArray(history)) return null
  let best = null
  for (const item of history) {
    if (!item || normalize(item.description) !== input) continue
    if (!best || compareRecency(item, best) > 0) best = item
  }
  return best
}

// Distinct descriptions, most recent first, for autocomplete.
export function getRecentDescriptions(history = [], limit = 50) {
  const seen = new Set()
  const result = []
  for (const item of sortByRecency(history)) {
    const description = String(item?.description || '').trim()
    const key = normalize(description)
    if (!key || seen.has(key)) continue
    seen.add(key)
    result.push(description)
    if (result.length >= limit) break
  }
  return result
}

const toDateKey = (date) => {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

// Most-used existing categories over the last `days` days, for one-tap chips.
export function getFrequentCategories(history = [], categories = [], { days = 30, limit = 4, now = new Date() } = {}) {
  if (!Array.isArray(history) || !history.length) return []
  const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate() - days)
  const cutoffKey = toDateKey(cutoff)
  const todayKey = toDateKey(now)
  const stats = new Map()
  for (const item of history) {
    const date = String(item?.date || '')
    if (!date || date < cutoffKey || date > todayKey) continue
    const category = findExistingCategory(item.category, categories)
    if (!category) continue
    const current = stats.get(category) || { count: 0, latest: '' }
    current.count += 1
    if (date > current.latest) current.latest = date
    stats.set(category, current)
  }
  return [...stats.entries()]
    .sort((a, b) => b[1].count - a[1].count || b[1].latest.localeCompare(a[1].latest) || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([name]) => name)
}
