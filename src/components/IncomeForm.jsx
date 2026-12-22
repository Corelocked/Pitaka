import { useState, useEffect, useMemo, useRef } from 'react'
import './Form.css'
import FormError from './FormError'
import { DEFAULT_CURRENCY, formatCurrency, getWalletCurrency } from '../utils/currency'
import { getLocalDateInputValue } from '../utils/date'
import { findHistoryMatch, getRecentDescriptions } from '../utils/categoryRules'
import { getDefaultEntryDate } from '../utils/entryPrefs'

const SAVED_STATUS_MS = 2000
const DIRTY_FIELDS = ['source', 'amount', 'date', 'walletId']

function buildInitialValues({ editingIncome, prefill, wallets, defaultWalletId, defaultDate }) {
  if (editingIncome) {
    return {
      source: editingIncome.source || '',
      amount: editingIncome.amount != null ? String(editingIncome.amount) : '',
      date: editingIncome.date || getLocalDateInputValue(),
      walletId: editingIncome.walletId || ''
    }
  }
  const prefillWalletId = prefill?.walletId && wallets.some((wallet) => wallet.id === prefill.walletId) ? prefill.walletId : ''
  return {
    // Prefill uses the shared { description } shape; income stores it as source.
    source: prefill?.source || prefill?.description || '',
    amount: prefill?.amount != null && prefill.amount !== '' ? String(prefill.amount) : '',
    date: defaultDate,
    walletId: prefillWalletId || defaultWalletId || ''
  }
}

function IncomeForm({
  onAddIncome,
  editingIncome: initialEditingIncome,
  onUpdateIncome,
  onCancelEdit,
  wallets = [],
  history = [],
  prefill = null,
  defaultWalletId = '',
  viewedPeriod = null,
  onDirtyChange
}) {
  // The entry being edited is fixed for the life of the form: the hook clears its own copy
  // as soon as the update resolves, which must not flip this form into add mode before it closes.
  const [editingIncome] = useState(initialEditingIncome || null)
  const [dateDefault] = useState(() => getDefaultEntryDate(viewedPeriod || {}))
  const [baseline, setBaseline] = useState(() => buildInitialValues({
    editingIncome,
    prefill,
    wallets,
    defaultWalletId,
    defaultDate: dateDefault.date
  }))
  const [source, setSource] = useState(baseline.source)
  const [amount, setAmount] = useState(baseline.amount)
  const [date, setDate] = useState(baseline.date)
  const [walletId, setWalletId] = useState(baseline.walletId)
  const [error, setError] = useState('')
  const [errorField, setErrorField] = useState(null)
  const [savedStatus, setSavedStatus] = useState('')
  const [saving, setSaving] = useState(false)
  const amountRef = useRef(null)
  const savedTimerRef = useRef(null)

  const isEditing = Boolean(editingIncome)
  const selectedWallet = wallets.find((wallet) => wallet.id === walletId)
  const activeCurrency = selectedWallet ? getWalletCurrency(selectedWallet) : (editingIncome?.currency || DEFAULT_CURRENCY)
  const numericAmount = Number(amount)
  const hasValidAmount = amount !== '' && Number.isFinite(numericAmount) && numericAmount > 0

  // Income history stores the description as `source`.
  const sourceHistory = useMemo(() => (
    (Array.isArray(history) ? history : []).map((item) => ({ ...item, description: item?.source }))
  ), [history])
  const recentSources = useMemo(() => getRecentDescriptions(sourceHistory, 50), [sourceHistory])

  const values = { source, amount, date, walletId }
  const isDirty = DIRTY_FIELDS.some((field) => values[field] !== baseline[field])

  useEffect(() => {
    onDirtyChange?.(isDirty)
  }, [isDirty, onDirtyChange])

  useEffect(() => {
    if (isEditing) return undefined
    const frame = requestAnimationFrame(() => amountRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [isEditing])

  useEffect(() => () => clearTimeout(savedTimerRef.current), [])

  const applySource = (nextSource) => {
    setSource(nextSource)
    const match = findHistoryMatch(nextSource, sourceHistory)
    if (match?.walletId && !walletId && wallets.some((wallet) => wallet.id === match.walletId)) {
      setWalletId(match.walletId)
    }
  }

  const submit = async ({ keepOpen = false } = {}) => {
    if (saving) return
    setError('')
    setErrorField(null)
    if (!hasValidAmount) {
      setError('Enter an amount greater than zero.')
      setErrorField('amount')
      amountRef.current?.focus()
      return
    }
    if (!date) {
      setError('Choose a date.')
      return
    }
    const payload = { source: source.trim() || 'Income', amount: parseFloat(amount), date, walletId: walletId || null, currency: activeCurrency }
    setSaving(true)
    try {
      if (isEditing) {
        await onUpdateIncome({ ...editingIncome, ...payload })
        return
      }
      const result = await onAddIncome(payload, { keepOpen })
      if (keepOpen) {
        setSource('')
        setAmount('')
        setBaseline({ ...values, source: '', amount: '' })
        clearTimeout(savedTimerRef.current)
        setSavedStatus(result?.queued ? 'Saved offline ✓ It will sync when you’re back online.' : 'Saved ✓')
        savedTimerRef.current = setTimeout(() => setSavedStatus(''), SAVED_STATUS_MS)
        amountRef.current?.focus()
      }
    } catch (err) {
      console.error('Error submitting form:', err)
      setError('Error: ' + (err?.message || 'Failed'))
    } finally {
      setSaving(false)
    }
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    submit()
  }

  const handleCancel = () => {
    if (typeof onCancelEdit === 'function') onCancelEdit()
  }

  const amountErrorId = 'income-amount-error'
  const formattedAmount = hasValidAmount ? formatCurrency(numericAmount, activeCurrency) : ''
  const showDateHint = !isEditing && dateDefault.shifted && date === dateDefault.date

  return (
    <form onSubmit={handleSubmit} className="form" noValidate>
      <div className="form-group">
        <label htmlFor="income-amount">Amount ({activeCurrency})</label>
        <input
          id="income-amount"
          ref={amountRef}
          type="number"
          placeholder="0.00"
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value)
            if (errorField === 'amount') {
              setError('')
              setErrorField(null)
            }
          }}
          step="0.01"
          min="0.01"
          inputMode="decimal"
          enterKeyHint="next"
          required
          aria-invalid={errorField === 'amount' || undefined}
          aria-describedby={errorField === 'amount' ? amountErrorId : undefined}
        />
        {formattedAmount && <small className="form-amount-preview" aria-hidden="true">{formattedAmount}</small>}
        <FormError id={amountErrorId} message={errorField === 'amount' ? error : ''} focusOnShow={false} />
      </div>

      <div className="form-group">
        <label htmlFor="income-source">Income source <span className="field-optional">optional</span></label>
        <input
          id="income-source"
          type="text"
          placeholder="e.g., Salary, Freelance, Investment"
          value={source}
          list={recentSources.length ? 'income-source-history' : undefined}
          autoComplete="off"
          onChange={(e) => applySource(e.target.value)}
        />
        {recentSources.length > 0 && (
          <datalist id="income-source-history">
            {recentSources.map((item) => <option key={item} value={item} />)}
          </datalist>
        )}
      </div>

      <div className="form-group">
        <label htmlFor="income-date">Date</label>
        <input
          id="income-date"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          required
          aria-describedby={showDateHint ? 'income-date-hint' : undefined}
        />
        {showDateHint && (
          <small className="form-hint" id="income-date-hint">
            {dateDefault.hint}
          </small>
        )}
      </div>

      <div className="form-group">
        <label htmlFor="income-wallet">Account <span className="field-optional">optional</span></label>
        <select id="income-wallet" value={walletId} onChange={(e) => setWalletId(e.target.value)}>
          <option value="">No account · record only</option>
          {wallets && wallets.length > 0 ? (
            wallets.map(w => {
              const bal = (w.balance !== undefined && w.balance !== null) ? w.balance : w.startingBalance
              return (
                <option key={w.id} value={w.id}>{w.name}{(bal !== undefined && bal !== null) ? ` (${formatCurrency(bal, getWalletCurrency(w))})` : ''}</option>
              )
            })
          ) : (
            <option value="" disabled>No accounts available</option>
          )}
        </select>
      </div>

      <FormError id="income-form-error" message={errorField ? '' : error} />
      {savedStatus && <p className="form-status" role="status">{savedStatus}</p>}

      <div className={isEditing ? 'form-buttons' : 'form-buttons form-buttons--split'}>
        <button type="submit" disabled={saving}>{saving ? 'Saving…' : isEditing ? 'Save income' : 'Add income'}</button>
        {!isEditing && (
          <button type="button" disabled={saving} onClick={() => submit({ keepOpen: true })}>Save &amp; add another</button>
        )}
        {isEditing && <button type="button" onClick={handleCancel}>Cancel</button>}
      </div>
    </form>
  )
}

export default IncomeForm
