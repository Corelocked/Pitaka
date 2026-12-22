import { useState, useEffect, useRef } from 'react'
import './Form.css'
import FormError from './FormError'
import { DEFAULT_CURRENCY, getAllowedCurrencies, isCurrencyProOnly } from '../utils/currency'
import { useFirebase } from '../hooks/useFirebase'

const ACCOUNT_TYPE_DEFAULT_THEMES = {
  cash: 'auto-cash',
  ewallet: 'auto-ewallet',
  bank: 'auto-bank',
  credit: 'auto-credit',
  investment: 'auto-investment',
  savings: 'auto-savings',
  other: 'auto-other'
}

// Credit cards store what is owed as a negative starting balance; the form asks for a
// positive "amount owed" instead.
function buildInitialValues(editingWallet) {
  if (!editingWallet) {
    return {
      name: '',
      description: '',
      accountType: 'cash',
      colorTheme: 'auto',
      startingBalance: '',
      creditLimit: '',
      creditAlertPercent: '80',
      creditApr: '',
      creditMinimumPayment: '',
      currency: DEFAULT_CURRENCY
    }
  }
  const isCredit = (editingWallet.accountType || 'cash') === 'credit'
  const balance = Number(editingWallet.startingBalance) || 0
  return {
    name: editingWallet.name || '',
    description: editingWallet.description || '',
    accountType: editingWallet.accountType || 'cash',
    colorTheme: editingWallet.colorTheme || 'auto',
    startingBalance: balance ? String(isCredit ? Math.abs(balance) : balance) : '',
    creditLimit: editingWallet.creditLimit ? String(editingWallet.creditLimit) : '',
    creditAlertPercent: editingWallet.creditAlertPercent ? String(editingWallet.creditAlertPercent) : '80',
    creditApr: editingWallet.creditApr ? String(editingWallet.creditApr) : '',
    creditMinimumPayment: editingWallet.creditMinimumPayment ? String(editingWallet.creditMinimumPayment) : '',
    currency: editingWallet.currency || DEFAULT_CURRENCY
  }
}

const DIRTY_FIELDS = ['name', 'description', 'accountType', 'colorTheme', 'startingBalance', 'creditLimit', 'creditAlertPercent', 'creditApr', 'creditMinimumPayment', 'currency']

function WalletForm({ onAddWallet, editingWallet, onUpdateWallet, onCancelEdit, currencyLocked = false, onDirtyChange, onUpdateBalance }) {
  const { isPro } = useFirebase()
  const [baseline, setBaseline] = useState(() => buildInitialValues(editingWallet))
  const [name, setName] = useState(baseline.name)
  const [description, setDescription] = useState(baseline.description)
  const [accountType, setAccountType] = useState(baseline.accountType)
  const [colorTheme, setColorTheme] = useState(baseline.colorTheme)
  const [startingBalance, setStartingBalance] = useState(baseline.startingBalance)
  const [creditLimit, setCreditLimit] = useState(baseline.creditLimit)
  const [creditAlertPercent, setCreditAlertPercent] = useState(baseline.creditAlertPercent)
  const [creditApr, setCreditApr] = useState(baseline.creditApr)
  const [creditMinimumPayment, setCreditMinimumPayment] = useState(baseline.creditMinimumPayment)
  const [currency, setCurrency] = useState(baseline.currency)
  const [error, setError] = useState('')
  const [errorField, setErrorField] = useState(null)
  const creditLimitRef = useRef(null)

  const values = { name, description, accountType, colorTheme, startingBalance, creditLimit, creditAlertPercent, creditApr, creditMinimumPayment, currency }
  const isDirty = DIRTY_FIELDS.some((field) => values[field] !== baseline[field])

  useEffect(() => {
    onDirtyChange?.(isDirty)
  }, [isDirty, onDirtyChange])

  const resetForm = () => {
    const blank = buildInitialValues(null)
    setName(blank.name)
    setDescription(blank.description)
    setAccountType(blank.accountType)
    setColorTheme(blank.colorTheme)
    setStartingBalance(blank.startingBalance)
    setCreditLimit(blank.creditLimit)
    setCreditAlertPercent(blank.creditAlertPercent)
    setCreditApr(blank.creditApr)
    setCreditMinimumPayment(blank.creditMinimumPayment)
    setCurrency(blank.currency)
    setBaseline(blank)
  }

  const handleAccountTypeChange = (nextType) => {
    // The credit field shows a positive amount owed; keep the absolute value when switching.
    if (nextType === 'credit' && startingBalance !== '') {
      const parsed = parseFloat(startingBalance)
      if (Number.isFinite(parsed)) setStartingBalance(String(Math.abs(parsed)))
    }
    setAccountType(nextType)
  }

  const getStartingBalanceForSave = () => {
    const parsed = parseFloat(startingBalance) || 0
    if (accountType !== 'credit') return parsed
    // An untouched card balance round-trips exactly (including a rare overpaid card).
    if (editingWallet?.accountType === 'credit' && startingBalance === baseline.startingBalance) {
      return Number(editingWallet.startingBalance) || 0
    }
    return -Math.abs(parsed)
  }

  const [saving, setSaving] = useState(false)
  const handleSubmit = async (e) => {
    e.preventDefault()
    if (saving) return
    setError('')
    setErrorField(null)

    if (!name.trim()) {
      setError('Account name is required')
      return
    }

    if (accountType === 'credit' && !(parseFloat(creditLimit) > 0)) {
      setError('Enter a credit limit greater than zero for this card.')
      setErrorField('creditLimit')
      creditLimitRef.current?.focus()
      return
    }

    setSaving(true)
    setError('')
    try {
      const walletData = {
        name: name.trim(),
        description: description.trim(),
        accountType,
        colorTheme,
        startingBalance: getStartingBalanceForSave(),
        creditLimit: accountType === 'credit' ? (parseFloat(creditLimit) || 0) : null,
        creditAlertPercent: accountType === 'credit' ? (parseFloat(creditAlertPercent) || 80) : null,
        creditApr: accountType === 'credit' ? (parseFloat(creditApr) || 0) : null,
        creditMinimumPayment: accountType === 'credit' ? (parseFloat(creditMinimumPayment) || 0) : null,
        currency
      }

      if (editingWallet) {
        await onUpdateWallet({ id: editingWallet.id, ...walletData })
      } else {
        await onAddWallet(walletData)
        resetForm()
      }
    } catch (err) {
      console.error('Wallet form error:', err)
      setError(err.message || 'Failed to save account')
    } finally { setSaving(false) }
  }

  const accountTypes = [
    { value: 'cash', label: 'Cash', color: '#43e97b' },
    { value: 'ewallet', label: 'E-Wallet', color: '#22c55e' },
    { value: 'bank', label: 'Bank Account', color: '#4facfe' },
    { value: 'credit', label: 'Credit Card', color: '#fa709a' },
    { value: 'investment', label: 'Investment Account', color: '#0f766e' },
    { value: 'savings', label: 'Savings Account', color: '#11998e' },
    { value: 'other', label: 'Other', color: '#9ca3af' }
  ]
  const colorThemes = [
    { value: 'auto', label: 'Auto by type', previewClass: ACCOUNT_TYPE_DEFAULT_THEMES[accountType] || 'auto-cash' },
    { value: 'moss', label: 'Moss', previewClass: 'moss' },
    { value: 'sea', label: 'Sea', previewClass: 'sea' },
    { value: 'sky', label: 'Sky', previewClass: 'sky' },
    { value: 'plum', label: 'Plum', previewClass: 'plum' },
    { value: 'amber', label: 'Amber', previewClass: 'amber' },
    { value: 'rose', label: 'Rose', previewClass: 'rose' },
    { value: 'slate', label: 'Slate', previewClass: 'slate' }
  ]
  const availableCurrencies = getAllowedCurrencies(isPro, editingWallet?.currency)
  const isCurrencyLocked = Boolean(editingWallet) && currencyLocked
  const selectedColorTheme = colorThemes.find((theme) => theme.value === colorTheme) || colorThemes[0]

  return (
    <div className="form-container">
      <h3>{editingWallet ? 'Edit account' : 'Add account'}</h3>
      <form onSubmit={handleSubmit} className="form">
        <FormError id="wallet-form-error" message={errorField ? '' : error} />

        <div className="form-group">
          <label className="form-label" htmlFor="wallet-field-1">Account Name</label>
          <input id="wallet-field-1"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="form-input"
            placeholder="e.g., Main Wallet, Bank of America"
            required
          />
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="wallet-field-2">Account Type</label>
          <select id="wallet-field-2"
            value={accountType}
            onChange={(e) => handleAccountTypeChange(e.target.value)}
            className="form-input"
            required
          >
            {accountTypes.map(type => (
              <option key={type.value} value={type.value}>
                {type.label}
              </option>
            ))}
          </select>
        </div>

        <div className="form-group">
          <label className="form-label" htmlFor="wallet-field-3">Currency</label>
          <select id="wallet-field-3"
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            className="form-input"
            required
            disabled={isCurrencyLocked}
            aria-describedby={isCurrencyLocked ? 'wallet-currency-locked' : undefined}
          >
            {availableCurrencies.map((option) => (
              <option key={option.code} value={option.code}>
                {option.code} - {option.label}{!isPro && isCurrencyProOnly(option.code) ? ' (Pro locked)' : ''}
              </option>
            ))}
          </select>
          {isCurrencyLocked && (
            <small id="wallet-currency-locked" style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginTop: '4px', display: 'block' }}>
              Currency can&apos;t be changed after an account has transactions.
            </small>
          )}
          {!isPro && !isCurrencyLocked && (
            <small style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginTop: '4px', display: 'block' }}>
              Basic accounts can use PHP and USD. Upgrade to Pro to unlock more currencies.
            </small>
          )}
        </div>

        {editingWallet && onUpdateBalance && (
          <div className="wallet-reconcile-offer">
            <p>
              Balance in Pitaka doesn&apos;t match your {editingWallet.accountType === 'credit' ? 'card statement' : 'bank or wallet'}?
              Update it to today&apos;s real amount. The difference is recorded as a balance update, not income or spending.
            </p>
            <button type="button" className="btn btn-secondary" onClick={onUpdateBalance}>
              Update balance
            </button>
          </div>
        )}

        <div className="form-group">
          {accountType === 'credit' ? (
            <>
              <label className="form-label" htmlFor="wallet-field-4">Amount currently owed ({currency})</label>
              <input id="wallet-field-4"
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                value={startingBalance}
                onChange={(e) => setStartingBalance(e.target.value)}
                className="form-input"
                placeholder="0.00"
                aria-describedby="wallet-balance-help"
              />
              <small id="wallet-balance-help" style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginTop: '4px', display: 'block' }}>
                Enter 0 if fully paid.
              </small>
            </>
          ) : (
            <>
              <label className="form-label" htmlFor="wallet-field-4">Starting Balance</label>
              <input id="wallet-field-4"
                type="number"
                step="0.01"
                value={startingBalance}
                onChange={(e) => setStartingBalance(e.target.value)}
                className="form-input"
                placeholder="0.00"
                aria-describedby="wallet-balance-help"
              />
              <small id="wallet-balance-help" style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginTop: '4px', display: 'block' }}>
                Initial balance in {currency} when you started tracking this account
              </small>
            </>
          )}
        </div>

        {accountType === 'credit' && (
          <>
            <div className="form-group">
              <label className="form-label" htmlFor="wallet-field-5">Credit Limit</label>
              <input id="wallet-field-5"
                ref={creditLimitRef}
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                value={creditLimit}
                onChange={(e) => {
                  setCreditLimit(e.target.value)
                  if (errorField === 'creditLimit') {
                    setError('')
                    setErrorField(null)
                  }
                }}
                className="form-input"
                placeholder="50000.00"
                required
                aria-invalid={errorField === 'creditLimit' || undefined}
                aria-describedby={errorField === 'creditLimit' ? 'wallet-limit-error wallet-limit-help' : 'wallet-limit-help'}
              />
              <FormError id="wallet-limit-error" message={errorField === 'creditLimit' ? error : ''} focusOnShow={false} />
              <small id="wallet-limit-help" style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginTop: '4px', display: 'block' }}>
                This is the maximum spendable amount for the card in {currency}.
              </small>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="wallet-field-6">Utilization Warning (%)</label>
              <input id="wallet-field-6"
                type="number"
                step="1"
                min="1"
                max="100"
                inputMode="numeric"
                value={creditAlertPercent}
                onChange={(e) => setCreditAlertPercent(e.target.value)}
                className="form-input"
                placeholder="80"
                aria-describedby="wallet-alert-help"
              />
              <small id="wallet-alert-help" style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginTop: '4px', display: 'block' }}>
                Pitaka will flag the card once spending reaches this percentage of the limit.
              </small>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="wallet-field-7">APR (%)</label>
              <input id="wallet-field-7"
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                value={creditApr}
                onChange={(e) => setCreditApr(e.target.value)}
                className="form-input"
                placeholder="24"
              />
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="wallet-field-8">Planned Monthly Payment</label>
              <input id="wallet-field-8"
                type="number"
                step="0.01"
                min="0"
                inputMode="decimal"
                value={creditMinimumPayment}
                onChange={(e) => setCreditMinimumPayment(e.target.value)}
                className="form-input"
                placeholder="2500.00"
              />
            </div>
          </>
        )}

        <div className="form-group">
          <label className="form-label" htmlFor="wallet-field-9">Description (Optional)</label>
          <textarea id="wallet-field-9"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="form-input"
            placeholder="Add notes about this account..."
            rows="2"
            style={{ resize: 'vertical', minHeight: '60px' }}
          />
        </div>

        <details className="form-disclosure">
          <summary>Account color</summary>
          <div className="form-disclosure-content">
        <div className="form-group">
          <span className="form-label">Card Color</span>
          <div className="wallet-color-picker" role="group" aria-label="Card color">
            {colorThemes.map((theme) => (
              <button
                key={theme.value}
                type="button"
                className={`wallet-color-option ${colorTheme === theme.value ? 'active' : ''}`}
                onClick={() => setColorTheme(theme.value)}
                aria-pressed={colorTheme === theme.value}
              >
                <span className={`wallet-color-option-swatch wallet-color-option-swatch--${theme.previewClass}`} />
                <span className="wallet-color-option-label">{theme.label}</span>
              </button>
            ))}
          </div>
          <div className={`wallet-color-preview wallet-color-preview--${selectedColorTheme.previewClass}`}>
            <div className="wallet-color-preview-name">{name.trim() || 'Account preview'}</div>
            <div className="wallet-color-preview-meta">
              <span>{accountTypes.find((type) => type.value === accountType)?.label || 'Account'}</span>
              <span>{currency}</span>
            </div>
          </div>
          <small style={{ color: 'var(--text-secondary)', fontSize: '0.875rem', marginTop: '4px', display: 'block' }}>
            Choose from Pitaka&apos;s toned-down palette or keep the default color for this account type.
          </small>
        </div>
          </div>
        </details>

        <div className="form-buttons" style={{ display: 'flex', gap: '8px' }}>
          {editingWallet && onCancelEdit && (
            <button
              type="button"
              onClick={onCancelEdit}
              className="btn-secondary"
              style={{ flex: 1 }}
            >
              Cancel
            </button>
          )}
          <button type="submit" disabled={saving} className="btn-submit" style={{ flex: 1 }}>
            {saving ? 'Saving…' : editingWallet ? 'Save account' : 'Add account'}
          </button>
        </div>
      </form>
    </div>
  )
}

export default WalletForm
