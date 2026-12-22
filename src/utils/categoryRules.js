const RULES = [
  ['Subscription', /\b(netflix|spotify|youtube|prime|icloud|disney|chatgpt|subscription|membership)\b/i],
  ['Food', /\b(grocery|groceries|restaurant|cafe|coffee|food|meal|dinner|lunch|breakfast|jollibee|mcdo|starbucks|bakery|snack)\b/i],
  ['Transport', /\b(gas|fuel|grab|uber|angkas|joyride|taxi|bus|train|lrt|mrt|fare|parking|toll)\b/i],
  ['Utilities', /\b(electric|meralco|water|maynilad|internet|pldt|converge|globe|smart|wifi|phone|mobile|utility|utilities)\b/i],
  ['Rent', /\b(rent|lease|mortgage|condo|dues)\b/i],
  ['Health', /\b(pharmacy|mercury|watsons|doctor|hospital|clinic|medicine|dental|health)\b/i]
]

const normalize = (value) => String(value || '').trim().toLowerCase()

export function suggestCategory(description, categories = []) {
  const text = String(description || '')
  if (!text.trim()) return ''

  for (const [ruleName, pattern] of RULES) {
    if (!pattern.test(text)) continue
    const target = normalize(ruleName)
    const exactMatch = categories.find((category) => normalize(category.name) === target)
    if (exactMatch) return exactMatch.name
    const partialMatch = categories.find((category) => new RegExp(`\\b${target}\\b`, 'i').test(normalize(category.name)))
    if (partialMatch) return partialMatch.name
  }

  return ''
}
