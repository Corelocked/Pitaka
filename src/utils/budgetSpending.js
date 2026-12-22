import { fromCents, toCents } from './budgetMath.js'

export function getBudgetSpending(
  category,
  expenses,
  wallets,
  currency = 'PHP'
) {
  const walletMap = new Map(wallets.map((wallet) => [wallet.id, wallet]))
  const cents = expenses
    .filter(
      (expense) =>
        expense.categoryId === category.id || expense.category === category.name
    )
    .filter(
      (expense) =>
        (expense.currency ||
          walletMap.get(expense.walletId)?.currency ||
          'PHP') === currency
    )
    .reduce((sum, expense) => sum + toCents(expense.amount), 0)
  return fromCents(cents)
}
