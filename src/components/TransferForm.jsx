import { useState, useEffect, useRef } from 'react'
import { TransferIcon } from './Icons'
import './Form.css'
import FormError from './FormError'
import { formatCurrency, getWalletCurrency } from '../utils/currency'
import { getLocalDateInputValue } from '../utils/date'

function buildInitialValues(editingTransfer, wallets) {
  if (editingTransfer) {
    return {
      fromWalletId: editingTransfer.fromWalletId || '',
      toWalletId: editingTransfer.toWalletId || '',
      amount: editingTransfer.amount != null ? String(editingTransfer.amount) : '',
      date: editingTransfer.date || getLocalDateInputValue(),
      notes: editingTransfer.notes || ''
    }
  }
  const hasPair = wallets && wallets.length >= 2
  return {
    fromWalletId: hasPair ? wallets[0].id : '',
    toWalletId: hasPair ? wallets[1].id : '',
    amount: '',
    date: getLocalDateInputValue(),
    notes: ''
  }
}

const DIRTY_FIELDS = ['fromWalletId', 'toWalletId', 'amount', 'date', 'notes']

function TransferForm({ onAddTransfer, editingTransfer = null, onUpdateTransfer, onCancelEdit, wallets = [], onDirtyChange }) {
  const [baseline, setBaseline] = useState(() => buildInitialValues(editingTransfer, wallets))
  const [fromWalletId, setFromWalletId] = useState(baseline.fromWalletId)
  const [toWalletId, setToWalletId] = useState(baseline.toWalletId)
  const [amount, setAmount] = useState(baseline.amount)
  const [date, setDate] = useState(baseline.date)
  const [notes, setNotes] = useState(baseline.notes)
  const [error, setError] = useState('')
  const [errorField, setErrorField] = useState(null)
  const [saving, setSaving] = useState(false)
  const amountRef = useRef(null)

  const fromWallet = wallets.find((wallet) => wallet.id === fromWalletId)
  const toWallet = wallets.find((wallet) => wallet.id === toWalletId)
  const transferCurrency = fromWallet ? getWalletCurrency(fromWallet) : (editingTransfer?.currency || null)
  const numericAmount = parseFloat(amount) || 0

  // Accounts can load after the sheet opens: pick a default pair once they do.
  useEffect(() => {
    if (editingTransfer || fromWalletId || !wallets || wallets.length < 2) return
    const next = buildInitialValues(null, wallets)
    setFromWalletId(next.fromWalletId)
    setToWalletId(next.toWalletId)
    setBaseline((current) => ({ ...current, fromWalletId: next.fromWalletId, toWalletId: next.toWalletId }))
  }, [editingTransfer, wallets, fromWalletId])

  const values = { fromWalletId, toWalletId, amount, date, notes }
  const isDirty = DIRTY_FIELDS.some((field) => values[field] !== baseline[field])

  useEffect(() => {
    onDirtyChange?.(isDirty)
  }, [isDirty, onDirtyChange])

  const isOverdraft = Boolean(
    fromWallet &&
    fromWallet.accountType !== 'credit' &&
    numericAmount > 0 &&
    numericAmount > Number(fromWallet.balance || 0) + (editingTransfer?.fromWalletId === fromWallet.id ? Number(editingTransfer.amount || 0) : 0)
  )

  const handleSwapWallets = () => {
    if (!fromWalletId || !toWalletId) return
    setFromWalletId(toWalletId)
    setToWalletId(fromWalletId)
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    if (saving) return
    setError('')
    setErrorField(null)

    if (!fromWalletId || !toWalletId) {
      setError('Please select both source and destination accounts')
      return
    }

    if (fromWalletId === toWalletId) {
      setError('Source and destination accounts must be different')
      return
    }

    if (!amount || !(parseFloat(amount) > 0)) {
      setError('Please enter a valid amount')
      setErrorField('amount')
      amountRef.current?.focus()
      return
    }

    if (fromWallet && toWallet && getWalletCurrency(fromWallet) !== getWalletCurrency(toWallet)) {
      setError('Cross-currency transfers are not supported yet. Please use accounts with the same currency.')
      return
    }

    setSaving(true)
    try {
      const payload = {
        fromWalletId,
        toWalletId,
        amount: parseFloat(amount),
        currency: transferCurrency,
        date,
        notes
      }

      if (editingTransfer && onUpdateTransfer) {
        await onUpdateTransfer(editingTransfer.id, payload)
      } else {
        await onAddTransfer(payload)
        setAmount('')
        setNotes('')
        setDate(getLocalDateInputValue())
      }
    } catch (err) {
      console.error('Transfer error:', err)
      setError(err.message || 'Failed to save transfer')
    } finally {
      setSaving(false)
    }
  }

  if (!wallets || wallets.length < 2) {
    return (
      <div className="form-container">
        <h3>Transfer Money</h3>
        <div className="empty-state">
          <p style={{ color: 'var(--text-secondary)', textAlign: 'center' }}>
            You need two accounts to make a transfer.
          </p>
        </div>
      </div>
    )
  }

  const availableToWallets = wallets.filter((w) => w.id !== fromWalletId)

  return (
    <div className="form-container">
      <h3 className="card-title"><TransferIcon size={18} /> {editingTransfer ? 'Edit Transfer' : 'Transfer Money'}</h3>
      <form onSubmit={handleSubmit} className="form">
        <FormError id="transfer-form-error" message={errorField ? '' : error} />

        <div className="form-group">
          <label className="form-label" htmlFor="transfer-field-1">From account</label>
          <select id="transfer-field-1"
            value={fromWalletId}
            onChange={(e) => {
              setFromWalletId(e.target.value)
              if (e.target.value === toWalletId) {
                const available = wallets.filter((w) => w.id !== e.target.value)
                if (available.length > 0) {
                  setToWalletId(available[0].id)
                }
              }
            }}
            className="form-input"
            required
          >
            {wallets.map((wallet) => (
              <option key={wallet.id} value={wallet.id}>
                {wallet.name} ({formatCurrency(wallet.balance || 0, getWalletCurrency(wallet))})
              </option>
            ))}
          </select>
        </div>

        <div className="transfer-swap-row">
          <button
            type="button"
            className="workspace-action-btn"
            onClick={handleSwapWallets}
            disabled={!fromWalletId || !toWalletId}
            aria-label="Swap source and destination accounts"
          >
            <TransferIcon size={15} />
            Swap accounts
          </button>
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="transfer-field-2">To account</label>
          <select id="transfer-field-2"
            value={toWalletId}
            onChange={(e) => setToWalletId(e.target.value)}
            className="form-input"
            required
          >
            {availableToWallets.map((wallet) => (
              <option key={wallet.id} value={wallet.id}>
                {wallet.name} ({formatCurrency(wallet.balance || 0, getWalletCurrency(wallet))})
              </option>
            ))}
          </select>
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="transfer-field-3">Amount{transferCurrency ? ` (${transferCurrency})` : ''}</label>
          <input id="transfer-field-3"
            ref={amountRef}
            type="number"
            step="0.01"
            min="0.01"
            inputMode="decimal"
            value={amount}
            onChange={(e) => {
              setAmount(e.target.value)
              if (errorField === 'amount') {
                setError('')
                setErrorField(null)
              }
            }}
            className="form-input"
            placeholder="0.00"
            required
            aria-invalid={errorField === 'amount' || undefined}
            aria-describedby={errorField === 'amount' ? 'transfer-amount-error' : undefined}
          />
          <FormError id="transfer-amount-error" message={errorField === 'amount' ? error : ''} focusOnShow={false} />
          {isOverdraft && (
            <small className="form-warning" role="status">
              This exceeds {fromWallet.name}’s current balance ({formatCurrency(fromWallet.balance || 0, transferCurrency)}).
            </small>
          )}
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="transfer-field-4">Date</label>
          <input id="transfer-field-4"
            type="date"
            value={date}
            onChange={(e) => setDate(e.target.value)}
            className="form-input"
            required
          />
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="transfer-field-5">Notes (Optional)</label>
          <textarea id="transfer-field-5"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="form-input"
            placeholder="Add a note about this transfer..."
            rows="2"
            style={{ resize: 'vertical', minHeight: '60px' }}
          />
        </div>

        <div className="form-buttons">
          <button type="submit" className="btn-submit" disabled={saving}>
            {saving
              ? 'Saving…'
              : editingTransfer
                ? 'Save transfer'
                : `Transfer ${transferCurrency ? formatCurrency(amount || 0, transferCurrency) : amount || '0.00'}`}
          </button>
          {editingTransfer && onCancelEdit && (
            <button type="button" onClick={onCancelEdit}>Cancel</button>
          )}
        </div>
      </form>
    </div>
  )
}

export default TransferForm
