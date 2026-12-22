import { useMemo, useState } from 'react'
import { WalletIcon } from './Icons'
import { DEFAULT_CURRENCY, formatCurrency, getWalletCurrency } from '../utils/currency'

function simulatePayoff(cards, extraMonthly, strategy) {
  const ordered = [...cards]
    .filter((c) => c.spent > 0)
    .map((c) => ({
      id: c.id,
      name: c.name,
      balance: c.spent,
      apr: Math.max(Number(c.apr || 0), 0),
      minPayment: Math.max(Number(c.plannedPayment || 0), 0)
    }))
    .sort((a, b) => (
      strategy === 'avalanche'
        ? (b.apr - a.apr || a.balance - b.balance)
        : (a.balance - b.balance || b.apr - a.apr)
    ))

  if (!ordered.length) return { months: 0, totalInterest: 0, order: [] }

  const totalMin = ordered.reduce((sum, c) => sum + c.minPayment, 0)
  const monthlyBudget = totalMin + Math.max(Number(extraMonthly || 0), 0)
  if (monthlyBudget <= 0) {
    return { months: null, totalInterest: null, order: ordered.map((c) => c.name), reason: 'no-payment' }
  }

  let months = 0
  let totalInterest = 0
  const balances = ordered.map((c) => c.balance)

  while (months < 600 && balances.some((b) => b > 0.01)) {
    months++
    let interestThisMonth = 0
    for (let i = 0; i < ordered.length; i++) {
      if (balances[i] <= 0.01) continue
      const interest = balances[i] * (ordered[i].apr / 100 / 12)
      balances[i] += interest
      interestThisMonth += interest
    }
    totalInterest += interestThisMonth

    if (monthlyBudget <= interestThisMonth) {
      return { months: null, totalInterest: null, order: ordered.map((c) => c.name), reason: 'insufficient' }
    }

    let remainingBudget = monthlyBudget
    // Pay minimums first
    for (let i = 0; i < ordered.length; i++) {
      if (balances[i] <= 0.01) continue
      const pay = Math.min(balances[i], ordered[i].minPayment, remainingBudget)
      balances[i] -= pay
      remainingBudget -= pay
    }
    // Roll remaining budget into priority card(s)
    for (let i = 0; i < ordered.length && remainingBudget > 0.01; i++) {
      if (balances[i] <= 0.01) continue
      const pay = Math.min(balances[i], remainingBudget)
      balances[i] -= pay
      remainingBudget -= pay
    }
  }

  if (balances.some((b) => b > 0.01)) {
    return { months: null, totalInterest: null, order: ordered.map((c) => c.name), reason: 'too-long' }
  }

  return {
    months,
    totalInterest: Math.round(totalInterest * 100) / 100,
    order: ordered.map((c) => c.name)
  }
}

export default function DebtPayoffPanel({ creditCardSummaries = [] }) {
  const [extraPayment, setExtraPayment] = useState(0)

  const cardsWithBalance = useMemo(
    () => creditCardSummaries.filter((card) => card.spent > 0),
    [creditCardSummaries]
  )

  const primaryCurrency = cardsWithBalance[0]
    ? getWalletCurrency(cardsWithBalance[0])
    : (creditCardSummaries[0] ? getWalletCurrency(creditCardSummaries[0]) : DEFAULT_CURRENCY)

  const singleCurrencyDebt = useMemo(
    () => new Set(cardsWithBalance.map((c) => getWalletCurrency(c))).size <= 1,
    [cardsWithBalance]
  )

  const snowball = useMemo(
    () => simulatePayoff(cardsWithBalance, extraPayment, 'snowball'),
    [cardsWithBalance, extraPayment]
  )

  const avalanche = useMemo(
    () => simulatePayoff(cardsWithBalance, extraPayment, 'avalanche'),
    [cardsWithBalance, extraPayment]
  )

  if (!creditCardSummaries.length) return null

  const formatDuration = (months, reason) => {
    if (months == null && reason === 'insufficient') return 'This payment doesn’t cover the monthly interest — increase it to pay the balance off.'
    if (months == null && reason === 'too-long') return 'At this payment it would take over 50 years — increase it to pay the balance off.'
    if (months == null) return 'Add a monthly payment to estimate'
    if (months <= 0) return 'Paid off'
    const years = Math.floor(months / 12)
    const rem = months % 12
    if (years === 0) return `${rem} mo`
    if (rem === 0) return `${years} yr`
    return `${years} yr ${rem} mo`
  }

  const interestSaved = (
    singleCurrencyDebt &&
    snowball.totalInterest != null &&
    avalanche.totalInterest != null &&
    snowball.totalInterest > avalanche.totalInterest
  ) ? Math.round((snowball.totalInterest - avalanche.totalInterest) * 100) / 100 : 0

  return (
    <section className="card debt-payoff-panel" aria-label="Credit utilization and debt payoff">
      <div className="card-header">
        <div>
          <h3 className="card-title"><WalletIcon size={18} /> Credit &amp; Debt Payoff</h3>
          <p className="card-subtitle">Track card utilization and compare Snowball vs. Avalanche payoff timelines.</p>
        </div>
      </div>

      <div className="credit-utilization-list">
        {creditCardSummaries.map((card) => {
          const currency = getWalletCurrency(card)
          const pct = Math.min(Math.max(card.utilization || 0, 0), 100)
          return (
            <div key={card.id} className="credit-utilization-row">
              <div className="credit-utilization-top">
                <strong>{card.name}</strong>
                <span className={`credit-status-badge is-${card.status}`}>
                  {card.creditLimit > 0 ? `${card.utilization.toFixed(0)}% used` : 'No limit set'}
                </span>
              </div>
              {card.creditLimit > 0 && (
                <div
                  className="savings-goal-track"
                  role="progressbar"
                  aria-label={`${card.name} credit utilization`}
                  aria-valuenow={Math.round(pct)}
                  aria-valuemin={0}
                  aria-valuemax={100}
                >
                  <div className={`savings-goal-fill credit-fill-${card.status}`} style={{ width: `${pct}%` }} />
                </div>
              )}
              <div className="credit-utilization-meta">
                <span>Used: {formatCurrency(card.spent, currency)}</span>
                {card.creditLimit > 0 && <span>Available: {formatCurrency(Math.max(card.available, 0), currency)}</span>}
                {card.apr > 0 && <span>{card.apr}% APR</span>}
              </div>
            </div>
          )
        })}
      </div>

      {cardsWithBalance.length > 0 && (
        <div className="debt-simulator">
          {singleCurrencyDebt && (
            <div className="debt-slider-row">
              <label htmlFor="debt-extra-payment">
                Extra monthly payment: <strong>{formatCurrency(extraPayment, primaryCurrency)}</strong>
              </label>
              <input
                id="debt-extra-payment"
                type="range"
                min="0"
                max="20000"
                step="500"
                value={extraPayment}
                onChange={(e) => setExtraPayment(Number(e.target.value))}
              />
            </div>
          )}

          <div className="layout-preference-list layout-preference-list--two-up">
            <div className="layout-preference-card">
              <strong>Snowball (smallest balance first)</strong>
              <div className="layout-preference-description">{snowball.order.join(' → ')}</div>
              {singleCurrencyDebt && (
                <div className="debt-sim-stats">
                  <span>{formatDuration(snowball.months, snowball.reason)}</span>
                  {snowball.totalInterest != null && (
                    <span>{formatCurrency(snowball.totalInterest, primaryCurrency)} interest</span>
                  )}
                </div>
              )}
            </div>
            <div className="layout-preference-card">
              <strong>Avalanche (highest APR first)</strong>
              <div className="layout-preference-description">
                {cardsWithBalance
                  .slice()
                  .sort((a, b) => (b.apr || 0) - (a.apr || 0) || a.spent - b.spent)
                  .map((card) => `${card.name} (${card.apr || 0}% APR)`)
                  .join(' → ')}
              </div>
              {singleCurrencyDebt && (
                <div className="debt-sim-stats">
                  <span>{formatDuration(avalanche.months, avalanche.reason)}</span>
                  {avalanche.totalInterest != null && (
                    <span>{formatCurrency(avalanche.totalInterest, primaryCurrency)} interest</span>
                  )}
                </div>
              )}
            </div>
          </div>

          {interestSaved > 0 && (
            <p className="debt-sim-highlight">
              Avalanche saves {formatCurrency(interestSaved, primaryCurrency)} in interest compared to Snowball.
            </p>
          )}
        </div>
      )}
    </section>
  )
}
