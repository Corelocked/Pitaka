import { useEffect, useMemo, useState } from 'react'
import './Form.css'
import FormError from './FormError'
import { DEFAULT_CURRENCY, formatCurrency, getWalletCurrency } from '../utils/currency'
import { getLocalDateInputValue, parseLocalDate } from '../utils/date'
import { INTERVAL_OPTIONS, getOccurrencesBetween } from '../utils/recurring'

const formatPreviewDate = (dateKey) => parseLocalDate(dateKey)?.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }) || dateKey

// Next few dates the schedule will charge on, counted from today or the start date (whichever is later).
function getSchedulePreview(schedule) {
  const today = getLocalDateInputValue()
  const from = schedule.startDate && schedule.startDate > today ? schedule.startDate : today
  const until = getLocalDateInputValue(new Date(new Date().getFullYear() + 2, 0, 1))
  return getOccurrencesBetween(schedule, from, until, { max: 3 }).map(formatPreviewDate)
}

export default function SubscriptionForm({
  onAddSubscription,
  onUpdateSubscription,
  onCancelEdit,
  editingSubscription,
  wallets = []
}) {
  const [name, setName] = useState('')
  const [walletId, setWalletId] = useState('')
  const [amount, setAmount] = useState('')
  const [startDate, setStartDate] = useState(getLocalDateInputValue())
  const [intervalType, setIntervalType] = useState('monthly')
  const [customIntervalDays, setCustomIntervalDays] = useState('30')

  useEffect(() => {
    if (editingSubscription) {
      setName(editingSubscription.name || '')
      setWalletId(editingSubscription.walletId || '')
      setAmount(String(editingSubscription.amount ?? ''))
      setStartDate(editingSubscription.startDate || getLocalDateInputValue())
      setIntervalType(editingSubscription.intervalType || 'monthly')
      setCustomIntervalDays(String(editingSubscription.customIntervalDays || 30))
      return
    }

    setName('')
    setWalletId('')
    setAmount('')
    setStartDate(getLocalDateInputValue())
    setIntervalType('monthly')
    setCustomIntervalDays('30')
  }, [editingSubscription])

  const selectedWallet = useMemo(
    () => wallets.find((wallet) => wallet.id === walletId),
    [walletId, wallets]
  )

  const activeCurrency = selectedWallet ? getWalletCurrency(selectedWallet) : (editingSubscription?.currency || DEFAULT_CURRENCY)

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

    if (!name.trim() || !walletId || !Number.isFinite(Number(amount)) || Number(amount) <= 0 || !startDate) {
      setError('Enter a subscription name, account, start date, and an amount greater than zero.')
      return
    }
    if (!customDaysValid) {
      setError('Enter a whole number of days (1 or more) for the custom interval.')
      return
    }

    const payload = {
      name: name.trim(),
      walletId,
      amount: parseFloat(amount),
      startDate,
      intervalType,
      customIntervalDays: intervalType === 'custom' ? parseInt(customIntervalDays, 10) : null,
      category: 'Subscription',
      currency: activeCurrency,
      isActive: true
    }

    setSaving(true)
    setError('')
    try {
      if (editingSubscription) {
        await onUpdateSubscription({ ...editingSubscription, ...payload })
      } else {
        await onAddSubscription(payload)
      }
    } catch (err) {
      console.error('SubscriptionForm submit error:', err)
      setError(err.message || 'Could not save subscription. Please try again.')
    } finally { setSaving(false) }
  }

  return (
    <form onSubmit={handleSubmit} className="form">
      <FormError id="subscription-form-error" message={error} />
      <div className="form-group">
        <label htmlFor="subscription-name">Subscription Name</label>
        <input
          id="subscription-name"
          type="text"
          placeholder="e.g., Spotify, Netflix, iCloud"
          value={name}
          onChange={(event) => setName(event.target.value)}
          required
        />
      </div>

      <div className="form-group">
        <label htmlFor="subscription-wallet">Account</label>
        <select
          id="subscription-wallet"
          value={walletId}
          onChange={(event) => setWalletId(event.target.value)}
          required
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
        <label htmlFor="subscription-amount">Amount ({activeCurrency})</label>
        <input
          id="subscription-amount"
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
        <label htmlFor="subscription-date">{intervalType === 'semimonthly' ? 'Start date' : 'First Charge Date'}</label>
        <input
          id="subscription-date"
          type="date"
          value={startDate}
          onChange={(event) => setStartDate(event.target.value)}
          required
        />
      </div>

      <div className="form-group">
        <label htmlFor="subscription-interval">Interval</label>
        <select
          id="subscription-interval"
          value={intervalType}
          onChange={(event) => setIntervalType(event.target.value)}
          aria-describedby="subscription-interval-hint"
          required
        >
          {INTERVAL_OPTIONS.map((option) => (
            <option key={option.value} value={option.value}>{option.label}</option>
          ))}
        </select>
        <small id="subscription-interval-hint">
          {intervalType === 'semimonthly' ? 'Charged on the 15th and the last day of each month. ' : ''}
          {intervalType === 'biweekly' ? 'Charged every 14 days from the start date. ' : ''}
          {schedulePreview.length ? `Next: ${schedulePreview.join(', ')}` : ''}
        </small>
      </div>

      {intervalType === 'custom' && (
        <div className="form-group">
          <label htmlFor="subscription-custom-days">Custom Interval (Days)</label>
          <input
            id="subscription-custom-days"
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

      <div className="form-group">
        <label htmlFor="subscription-category-fixed">Category</label>
        <input id="subscription-category-fixed" type="text" value="Subscription" disabled readOnly />
      </div>

      <div className="form-buttons">
        <button type="submit" disabled={saving}>{saving ? 'Saving…' : editingSubscription ? 'Save subscription' : 'Add subscription'}</button>
        {editingSubscription && <button type="button" onClick={onCancelEdit}>Cancel</button>}
      </div>
    </form>
  )
}
