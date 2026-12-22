import { useEffect, useRef, useState } from 'react'
import './Form.css'
import FormError from './FormError'
import { DEFAULT_CURRENCY, formatCurrency, getWalletCurrency } from '../utils/currency'
import { getLocalDateInputValue } from '../utils/date'

const toCents = (value) => Math.round(Number(value) * 100)

/**
 * Moves money from a savings goal back into an account in the goal's currency.
 * The amount can't exceed what the goal holds.
 */
function WithdrawFromSavingsForm({ goal, wallets = [], onWithdraw, onCancel, onDirtyChange }) {
  const currency = goal?.currency || DEFAULT_CURRENCY
  const available = Math.max(Number(goal?.currentAmount) || 0, 0)
  const eligibleWallets = wallets.filter((wallet) => getWalletCurrency(wallet) === currency && !String(wallet.id).startsWith('temp-'))
  const [today] = useState(() => getLocalDateInputValue())
  const [initialWalletId] = useState(() => (eligibleWallets.length === 1 ? eligibleWallets[0].id : ''))
  const [walletId, setWalletId] = useState(initialWalletId)
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(today)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [errorField, setErrorField] = useState(null)
  const [saving, setSaving] = useState(false)
  const amountRef = useRef(null)
  const walletRef = useRef(null)

  const isDirty = amount !== '' || walletId !== initialWalletId || date !== today || note !== ''
  useEffect(() => {
    onDirtyChange?.(isDirty)
  }, [isDirty, onDirtyChange])

  useEffect(() => {
    const frame = requestAnimationFrame(() => amountRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [])

  if (!goal) {
    return (
      <div className="form-container">
        <p className="form-hint">This savings goal is no longer available.</p>
        <div className="form-buttons">
          <button type="button" onClick={onCancel}>Close</button>
        </div>
      </div>
    )
  }

  const showFieldError = (field, message, ref) => {
    setError(message)
    setErrorField(field)
    ref?.current?.focus()
  }

  const clearFieldError = (field) => {
    if (errorField !== field) return
    setError('')
    setErrorField(null)
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (saving) return
    setError('')
    setErrorField(null)
    const cents = toCents(amount)
    if (amount === '' || !Number.isSafeInteger(cents) || cents <= 0) {
      showFieldError('amount', 'Enter an amount greater than zero.', amountRef)
      return
    }
    if (cents > toCents(available)) {
      showFieldError('amount', `You can withdraw up to ${formatCurrency(available, currency)} from this goal.`, amountRef)
      return
    }
    if (!walletId) {
      showFieldError('wallet', 'Choose the account that receives the money.', walletRef)
      return
    }
    if (!date) {
      setError('Choose a date.')
      return
    }
    setSaving(true)
    try {
      await onWithdraw({ savingsId: goal.id, walletId, amount: cents / 100, date, note: note.trim() })
    } catch (err) {
      setError(err?.message || 'Could not withdraw from this goal. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="form withdraw-savings-form" noValidate>
      <FormError id="withdraw-form-error" message={errorField ? '' : error} />
      <div className="reconcile-current">
        <span>{goal.goal || 'Savings goal'}</span>
        <strong>{formatCurrency(available, currency)}</strong>
        <small>Available to withdraw</small>
      </div>

      <div className="form-group">
        <label htmlFor="withdraw-amount">Amount ({currency})</label>
        <input
          id="withdraw-amount"
          ref={amountRef}
          type="number"
          step="0.01"
          min="0.01"
          max={available || undefined}
          inputMode="decimal"
          enterKeyHint="next"
          placeholder="0.00"
          value={amount}
          onChange={(event) => {
            setAmount(event.target.value)
            clearFieldError('amount')
          }}
          required
          aria-invalid={errorField === 'amount' || undefined}
          aria-describedby={errorField === 'amount' ? 'withdraw-amount-error' : undefined}
        />
        {available > 0 && (
          <div className="entry-chip-row" role="group" aria-label="Quick amounts">
            <button
              type="button"
              className={`entry-chip${toCents(amount) === toCents(available) ? ' active' : ''}`}
              aria-pressed={toCents(amount) === toCents(available)}
              onClick={() => {
                setAmount(String(available))
                clearFieldError('amount')
              }}
            >
              Withdraw all ({formatCurrency(available, currency)})
            </button>
          </div>
        )}
        <FormError id="withdraw-amount-error" message={errorField === 'amount' ? error : ''} focusOnShow={false} />
      </div>

      <div className="form-group">
        <label htmlFor="withdraw-wallet">To account</label>
        <select
          id="withdraw-wallet"
          ref={walletRef}
          value={walletId}
          onChange={(event) => {
            setWalletId(event.target.value)
            clearFieldError('wallet')
          }}
          disabled={eligibleWallets.length === 0}
          aria-invalid={errorField === 'wallet' || undefined}
          aria-describedby={errorField === 'wallet' ? 'withdraw-wallet-error' : (eligibleWallets.length === 0 ? 'withdraw-wallet-help' : undefined)}
        >
          {eligibleWallets.length > 0 ? (
            <>
              <option value="">Choose an account</option>
              {eligibleWallets.map((wallet) => (
                <option key={wallet.id} value={wallet.id}>
                  {wallet.name} ({formatCurrency(wallet.balance || 0, getWalletCurrency(wallet))})
                </option>
              ))}
            </>
          ) : (
            <option value="">No {currency} accounts</option>
          )}
        </select>
        {eligibleWallets.length === 0 && (
          <small className="form-hint" id="withdraw-wallet-help">Add an account in {currency} to withdraw this goal&apos;s money.</small>
        )}
        <FormError id="withdraw-wallet-error" message={errorField === 'wallet' ? error : ''} focusOnShow={false} />
      </div>

      <div className="form-group">
        <label htmlFor="withdraw-date">Date</label>
        <input id="withdraw-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
      </div>

      <div className="form-group">
        <label htmlFor="withdraw-note">Note <span className="field-optional">optional</span></label>
        <input
          id="withdraw-note"
          type="text"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="e.g., Emergency, tuition"
        />
      </div>

      <div className="form-buttons">
        <button type="submit" disabled={saving || eligibleWallets.length === 0 || available <= 0}>
          {saving ? 'Saving…' : 'Withdraw'}
        </button>
        {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  )
}

export default WithdrawFromSavingsForm
