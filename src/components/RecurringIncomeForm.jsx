import { useEffect, useMemo, useState } from 'react'
import './Form.css'
import FormError from './FormError'
import { DEFAULT_CURRENCY, formatCurrency, getWalletCurrency } from '../utils/currency'
import { getLocalDateInputValue, parseLocalDate } from '../utils/date'
import { INTERVAL_OPTIONS, getOccurrencesBetween } from '../utils/recurring'

const formatPreviewDate = (dateKey) => parseLocalDate(dateKey)?.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) || dateKey

// Next few dates the schedule will pay out on, counted from today or the start date (whichever is later).
function getSchedulePreview(schedule) {
  const today = getLocalDateInputValue()
  const from = schedule.startDate && schedule.startDate > today ? schedule.startDate : today
  const until = getLocalDateInputValue(new Date(new Date().getFullYear() + 2, 0, 1))
  return getOccurrencesBetween(schedule, from, until, { max: 3 }).map(formatPreviewDate)
}

export default function RecurringIncomeForm({
  onAddRecurringIncome,
  onUpdateRecurringIncome,
  onCancelEdit,
  editingRecurringIncome,
  wallets = []
}) {
  const [source, setSource] = useState('')
  const [walletId, setWalletId] = useState('')
  const [amount, setAmount] = useState('')
  const [startDate, setStartDate] = useState(getLocalDateInputValue())
  const [intervalType, setIntervalType] = useState('monthly')
  const [customIntervalDays, setCustomIntervalDays] = useState('30')

  useEffect(() => {
    if (editingRecurringIncome) {
      setSource(editingRecurringIncome.source || '')
      setWalletId(editingRecurringIncome.walletId || '')
      setAmount(String(editingRecurringIncome.amount ?? ''))
      setStartDate(editingRecurringIncome.startDate || getLocalDateInputValue())
      setIntervalType(editingRecurringIncome.intervalType || 'monthly')
      setCustomIntervalDays(String(editingRecurringIncome.customIntervalDays || 30))
      return
    }

    setSource('')
    setWalletId('')
    setAmount('')
    setStartDate(getLocalDateInputValue())
    setIntervalType('monthly')
    setCustomIntervalDays('30')
  }, [editingRecurringIncome])

  const selectedWallet = useMemo(
    () => wallets.find((wallet) => wallet.id === walletId),
    [walletId, wallets]
  )

  const activeCurrency = selectedWallet ? getWalletCurrency(selectedWallet) : (editingRecurringIncome?.currency || DEFAULT_CURRENCY)

  const customDaysValid = intervalType !== 'custom' || (Number.isInteger(Number(customIntervalDays)) && Number(customIntervalDays) >= 1)
  const schedulePreview = useMemo(() => (
    startDate && customDaysValid
      ? getSchedulePreview({ intervalType, startDate, customIntervalDays: intervalType === 'custom' ? Number(customIntervalDays) : null })
      : []
  ), [customDaysValid, customIntervalDays, intervalType, startDate])

  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const handleSubmit = async (event) => {
    event.preventDefault()
    if (saving) return

    if (!source.trim() || !Number.isFinite(Number(amount)) || Number(amount) <= 0 || !startDate) {
      setError('Enter an income source, start date, and an amount greater than zero.')
      return
    }
    if (!customDaysValid) {
      setError('Enter a whole number of days (1 or more) for the custom interval.')
      return
    }

    const payload = {
      source: source.trim(),
      walletId: walletId || null,
      amount: parseFloat(amount),
      startDate,
      intervalType,
      customIntervalDays: intervalType === 'custom' ? parseInt(customIntervalDays, 10) : null,
      currency: activeCurrency,
      isActive: true
    }

    setSaving(true)
    setError('')
    try {
      if (editingRecurringIncome) {
        await onUpdateRecurringIncome({ ...editingRecurringIncome, ...payload })
      } else {
        await onAddRecurringIncome(payload)
      }
    } catch (err) { setError(err.message || 'Could not save recurring income. Please try again.') } finally { setSaving(false) }
  }

  return (
    <form onSubmit={handleSubmit} className="form">
      <FormError id="recurring-income-form-error" message={error} />
      <div className="form-group">
        <label htmlFor="recurring-income-source">Income Source</label>
        <input
          id="recurring-income-source"
          type="text"
          placeholder="e.g., Monthly Salary, Allowance, Retainer"
          value={source}
          onChange={(event) => setSource(event.target.value)}
          required
        />
      </div>

      <div className="form-group">
        <label htmlFor="recurring-income-wallet">Account</label>
        <select
          id="recurring-income-wallet"
          value={walletId}
          onChange={(event) => setWalletId(event.target.value)}
        >
          <option value="">Select an account</option>
          {wallets.map((wallet) => {
            const balance = wallet.balance ?? wallet.startingBalance
            return (
              <option key={wallet.id} value={wallet.id}>
                {wallet.name}{balance !== undefined && balance !== null ? ` (${formatCurrency(balance, getWalletCurrency(wallet))})` : ''}
              </option>
            )
          })}
        </select>
      </div>

      <div className="form-group">
        <label htmlFor="recurring-income-amount">Amount ({activeCurrency})</label>
        <input
          id="recurring-income-amount"
          type="number"
          placeholder="0.00"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          step="0.01"
          min="0.01"
          inputMode="decimal"
          required
        />
      </div>

      <div className="form-group">
        <label htmlFor="recurring-income-date">{intervalType === 'semimonthly' ? 'Start date' : 'First Payout Date'}</label>
        <input
          id="recurring-income-date"
          type="date"
          value={startDate}
          onChange={(event) => setStartDate(event.target.value)}
          required
        />
      </div>

      <div className="form-group">
        <label htmlFor="recurring-income-interval">Interval</label>
        <select
          id="recurring-income-interval"
          value={intervalType}
          onChange={(event) => setIntervalType(event.target.value)}
          aria-describedby="recurring-income-interval-hint"
          required
        >
          {INTERVAL_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
        <small id="recurring-income-interval-hint">
          {intervalType === 'semimonthly' ? 'Paid on the 15th and the last day of each month (kinsenas at katapusan). ' : ''}
          {intervalType === 'biweekly' ? 'Paid every 14 days from the start date. ' : ''}
          {schedulePreview.length ? `Next: ${schedulePreview.join(', ')}` : ''}
        </small>
      </div>

      {intervalType === 'custom' && (
        <div className="form-group">
          <label htmlFor="recurring-income-custom-days">Custom Interval (Days)</label>
          <input
            id="recurring-income-custom-days"
            type="number"
            min="1"
            step="1"
            inputMode="numeric"
            value={customIntervalDays}
            onChange={(event) => setCustomIntervalDays(event.target.value)}
            required
          />
        </div>
      )}

      <div className="form-buttons">
        <button type="submit" disabled={saving}>{saving ? 'Saving…' : editingRecurringIncome ? 'Save recurring income' : 'Add recurring income'}</button>
        {editingRecurringIncome ? <button type="button" onClick={onCancelEdit}>Cancel</button> : null}
      </div>
    </form>
  )
}
