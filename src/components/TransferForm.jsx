import { useState, useEffect } from 'react'
import { TransferIcon } from './Icons'
import './Form.css'
import { formatCurrency, getWalletCurrency } from '../utils/currency'
import { getLocalDateInputValue } from '../utils/date'

function TransferForm({ onAddTransfer, editingTransfer = null, onUpdateTransfer, onCancelEdit, wallets = [] }) {
  const [fromWalletId, setFromWalletId] = useState('')
  const [toWalletId, setToWalletId] = useState('')
  const [amount, setAmount] = useState('')
  const [date, setDate] = useState(getLocalDateInputValue())
  const [notes, setNotes] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const fromWallet = wallets.find((wallet) => wallet.id === fromWalletId)
  const toWallet = wallets.find((wallet) => wallet.id === toWalletId)
  const transferCurrency = fromWallet ? getWalletCurrency(fromWallet) : (editingTransfer?.currency || null)
  const numericAmount = parseFloat(amount) || 0

  useEffect(() => {
    if (editingTransfer) {
      setFromWalletId(editingTransfer.fromWalletId || '')
      setToWalletId(editingTransfer.toWalletId || '')
      setAmount(editingTransfer.amount != null ? String(editingTransfer.amount) : '')
      setDate(editingTransfer.date || getLocalDateInputValue())
      setNotes(editingTransfer.notes || '')
      setError('')
    } else if (wallets && wallets.length >= 2 && !fromWalletId) {
      setFromWalletId(wallets[0].id)
      setToWalletId(wallets[1].id)
    }
  }, [editingTransfer, wallets, fromWalletId])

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

    if (!fromWalletId || !toWalletId) {
      setError('Please select both source and destination accounts')
      return
    }

    if (fromWalletId === toWalletId) {
      setError('Source and destination accounts must be different')
      return
    }

    if (!amount || parseFloat(amount) <= 0) {
      setError('Please enter a valid amount')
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
        {error && <p className="form-error" role="alert">{error}</p>}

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
            type="number"
            step="0.01"
            min="0.01"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="form-input"
            placeholder="0.00"
            required
          />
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
