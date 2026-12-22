import { useEffect, useMemo, useRef, useState } from 'react'
import './Form.css'
import FormError from './FormError'
import { formatCurrency, getWalletCurrency } from '../utils/currency'
import { getLocalDateInputValue } from '../utils/date'
import { getBalanceAdjustment } from '../utils/budgetMath'

const formatSigned = (amount, currency) => {
  const value = Number(amount) || 0
  if (value === 0) return formatCurrency(0, currency)
  return `${value > 0 ? '+' : '−'}${formatCurrency(Math.abs(value), currency)}`
}

const formatReconciledDate = (iso) => {
  const date = iso ? new Date(iso) : null
  if (!date || Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString('en-PH', { month: 'short', day: 'numeric', year: 'numeric' })
}

/**
 * "Update balance": the user types the real balance; Pitaka records the gap as a
 * one-sided balance update (never income or expense).
 * Credit cards ask for the amount owed (a positive number) and store it as a negative balance.
 */
function ReconcileForm({ wallet, ledger, onReconcile, onCancel, onDirtyChange }) {
  const currency = getWalletCurrency(wallet)
  const isCredit = wallet?.accountType === 'credit'
  const [today] = useState(() => getLocalDateInputValue())
  const [value, setValue] = useState('')
  const [date, setDate] = useState(today)
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const inputRef = useRef(null)

  const isDirty = value !== '' || date !== today || note !== ''
  useEffect(() => {
    onDirtyChange?.(isDirty)
  }, [isDirty, onDirtyChange])

  useEffect(() => {
    const frame = requestAnimationFrame(() => inputRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [])

  // What the user typed, as the balance Pitaka should show (credit cards: owed -> negative).
  const actualBalance = useMemo(() => {
    if (value.trim() === '') return null
    const parsed = Number(value)
    if (!Number.isFinite(parsed)) return null
    return isCredit ? -parsed : parsed
  }, [isCredit, value])

  const current = useMemo(() => {
    if (!wallet) return 0
    return getBalanceAdjustment(wallet, 0, ledger)?.currentBalance ?? (Number(wallet.balance) || 0)
  }, [ledger, wallet])
  const preview = useMemo(
    () => (!wallet || actualBalance === null ? null : getBalanceAdjustment(wallet, actualBalance, ledger)),
    [actualBalance, ledger, wallet]
  )

  if (!wallet) {
    return (
      <div className="form-container">
        <p className="form-hint">This account is no longer available.</p>
        <div className="form-buttons">
          <button type="button" onClick={onCancel}>Close</button>
        </div>
      </div>
    )
  }

  const shownCurrent = isCredit ? Math.abs(current) : current
  const currentLabel = isCredit
    ? (current > 0 ? `${formatCurrency(current, currency)} credit` : `${formatCurrency(shownCurrent, currency)} owed`)
    : formatCurrency(current, currency)
  const lastUpdated = formatReconciledDate(wallet.lastReconciledAt)

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (saving) return
    setError('')
    if (actualBalance === null || !preview) {
      setError(isCredit ? 'Enter the amount you owe on this card now.' : 'Enter the balance this account has now.')
      inputRef.current?.focus()
      return
    }
    if (!date) {
      setError('Choose a date.')
      return
    }
    setSaving(true)
    try {
      await onReconcile({ actualBalance, date, note: note.trim(), preview, currency })
    } catch (err) {
      setError(err?.message || 'Could not update this balance. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={handleSubmit} className="form reconcile-form" noValidate>
      <FormError id="reconcile-form-error" message={error} />
      <div className="reconcile-current" aria-live="polite">
        <span>{wallet.name} in Pitaka</span>
        <strong>{currentLabel}</strong>
        {lastUpdated && <small>Last updated {lastUpdated}</small>}
      </div>

      <div className="form-group">
        <label htmlFor="reconcile-balance">
          {isCredit ? `Amount owed now (${currency})` : `Actual balance now (${currency})`}
        </label>
        <input
          id="reconcile-balance"
          ref={inputRef}
          type="number"
          step="0.01"
          inputMode="decimal"
          enterKeyHint="done"
          placeholder={String(shownCurrent.toFixed(2))}
          value={value}
          onChange={(event) => {
            setValue(event.target.value)
            setError('')
          }}
          aria-describedby="reconcile-balance-help reconcile-difference"
          required
        />
        <small className="form-hint" id="reconcile-balance-help">
          {isCredit
            ? 'Check your card app or statement and type what you owe today.'
            : 'Check your bank, e-wallet or cash on hand and type what it shows today.'}
        </small>
      </div>

      <div className="reconcile-difference" id="reconcile-difference" aria-live="polite">
        {!preview ? (
          <span>Pitaka will record the difference as a balance update. It won&apos;t count as income or spending.</span>
        ) : preview.direction ? (
          <>
            <span>Balance update to record</span>
            <strong className={preview.direction === 'in' ? 'amount-income' : 'amount-expense'}>
              {formatSigned(preview.difference, currency)}
            </strong>
            <small>Not counted as income or spending, so your budgets stay the same.</small>
          </>
        ) : (
          <span>This matches Pitaka. Nothing to adjust; the account will be marked as checked.</span>
        )}
      </div>

      <div className="form-group">
        <label htmlFor="reconcile-date">Date</label>
        <input id="reconcile-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} required />
      </div>

      <div className="form-group">
        <label htmlFor="reconcile-note">Note <span className="field-optional">optional</span></label>
        <input
          id="reconcile-note"
          type="text"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="e.g., Bank fees, cash I forgot to log"
        />
      </div>

      <div className="form-buttons">
        <button type="submit" disabled={saving}>
          {saving ? 'Saving…' : preview && !preview.direction ? 'Mark as checked' : 'Update balance'}
        </button>
        {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}
      </div>
    </form>
  )
}

export default ReconcileForm
