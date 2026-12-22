import { useMemo, useRef, useState } from 'react'
import './Form.css'
import FormError from './FormError'
import { formatCurrency, SUPPORTED_CURRENCIES } from '../utils/currency'
import { useConfirm } from '../contexts/useConfirm'

function formatMonthLabel(monthKey) {
  const [year, month] = String(monthKey || '').split('-').map(Number)
  if (!year || !month) return 'Selected Month'
  return new Date(year, month - 1, 1).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric'
  })
}

export default function BudgetManager({
  monthKey,
  categories = [],
  categoryBudgets = [],
  onSaveBudget,
  onDeleteBudget,
  onCopyPreviousMonth,
  repeatBudgets = true,
  onRepeatBudgetsChange
}) {
  const [selectedCategoryId, setSelectedCategoryId] = useState('')
  const [amount, setAmount] = useState('')
  const [carryover, setCarryover] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [editingCategoryId, setEditingCategoryId] = useState('')
  const [currency, setCurrency] = useState('PHP')
  const [error, setError] = useState('')
  const [copyStatus, setCopyStatus] = useState('')
  const [copying, setCopying] = useState(false)
  const [rolloverUnspent, setRolloverUnspent] = useState(false)
  const [formMonthKey, setFormMonthKey] = useState(monthKey)
  const [savingRepeat, setSavingRepeat] = useState(false)
  const repeatOn = repeatBudgets !== false
  const amountRef = useRef(null)
  const confirm = useConfirm()

  const resetForm = () => {
    setSelectedCategoryId('')
    setAmount('')
    setCarryover('')
    setEditingCategoryId('')
    setCurrency('PHP')
  }

  // Drop any in-progress edit when the selected month changes so it can't be saved into the new month
  if (formMonthKey !== monthKey) {
    setFormMonthKey(monthKey)
    resetForm()
    setError('')
    setCopyStatus('')
  }

  const availableCategories = useMemo(() => (
    categories.filter((category) => {
      const existing = categoryBudgets.find((entry) => entry.categoryId === category.id && entry.hasBudget)
      return !existing || existing.categoryId === selectedCategoryId
    })
  ), [categories, categoryBudgets, selectedCategoryId])

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (!selectedCategoryId || submitting) return

    setSubmitting(true)
    setError('')
    setCopyStatus('')
    try {
      await onSaveBudget({
        categoryId: selectedCategoryId,
        monthKey,
        amount: Number(amount),
        currency,
        carryover: Number(carryover || 0)
      })
      resetForm()
    } catch (err) {
      setError(err.message || 'Could not save this budget. Please try again.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleCopyPrevious = async () => {
    if (!onCopyPreviousMonth || copying) return
    setCopying(true)
    setError('')
    setCopyStatus('')
    try {
      const { copied, skipped } = await onCopyPreviousMonth({ includeCarryover: rolloverUnspent })
      if (copied > 0) {
        setCopyStatus(`Copied ${copied} budget${copied === 1 ? '' : 's'} from last month${skipped ? ` (${skipped} already set)` : ''}.`)
      } else {
        setCopyStatus('No unbudgeted categories found in last month’s budgets.')
      }
    } catch (err) {
      setError(err.message || 'Could not copy last month’s budgets.')
    } finally {
      setCopying(false)
    }
  }

  const handleRepeatToggle = async () => {
    if (!onRepeatBudgetsChange || savingRepeat) return
    setSavingRepeat(true)
    setError('')
    try {
      await onRepeatBudgetsChange(!repeatOn)
    } catch (err) {
      setError(err.message || 'Could not change this setting. Please try again.')
    } finally {
      setSavingRepeat(false)
    }
  }

  const startEdit = (entry) => {
    setSelectedCategoryId(entry.categoryId)
    setAmount(String(entry.amount || ''))
    setCarryover(String(entry.carryover || ''))
    setEditingCategoryId(entry.categoryId)
    setCurrency(entry.currency || 'PHP')
    amountRef.current?.focus()
  }

  return (
    <div className="budget-manager">
      <form onSubmit={handleSubmit} className="form budget-manager-form">
        <FormError id="budget-form-error" message={error} />
        {copyStatus && <p className="form-status" role="status">{copyStatus}</p>}
        {categories.length === 0 && <p className="form-hint">Open Manage categories below to add your first category.</p>}
        {categories.length > 0 && availableCategories.length === 0 && !editingCategoryId && (
          <p className="form-hint">All categories already have a budget for {formatMonthLabel(monthKey)}. Edit one below or add another in Manage categories.</p>
        )}

        <div className="form-group">
          <label htmlFor="budget-category">Category</label>
          <select
            id="budget-category"
            value={selectedCategoryId}
            onChange={(event) => setSelectedCategoryId(event.target.value)}
            required
          >
            <option value="">Select category</option>
            {availableCategories.map((category) => (
              <option key={category.id} value={category.id}>{category.name}</option>
            ))}
          </select>
        </div>

        <div className="form-group">
          <label htmlFor="budget-amount">Monthly Budget</label>
          <input
            id="budget-amount"
            ref={amountRef}
            type="number"
            min="0"
            step="0.01"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
            placeholder="0.00"
            required
          />
        </div>

        <div className="form-group">
          <label htmlFor="budget-currency">Budget currency</label>
          <select id="budget-currency" value={currency} onChange={(event) => setCurrency(event.target.value)}>
            {SUPPORTED_CURRENCIES.map((option) => (
              <option key={option.code} value={option.code}>{option.code} — {option.label}</option>
            ))}
          </select>
          <small>Only expenses in this currency count toward this budget.</small>
        </div>

        <div className="form-group">
          <label htmlFor="budget-carryover">Carryover <span className="field-optional">optional</span></label>
          <input id="budget-carryover" type="number" inputMode="decimal" min="0" step="0.01" value={carryover} onChange={(event) => setCarryover(event.target.value)} placeholder="0.00" />
        </div>

        <div className="form-buttons">
          <button type="submit" disabled={submitting || !selectedCategoryId}>
            {submitting ? 'Saving…' : `${editingCategoryId ? 'Update' : 'Save'} budget`}
          </button>
          {editingCategoryId ? (
            <button
              type="button"
              onClick={resetForm}
            >
              Cancel
            </button>
          ) : null}
        </div>
      </form>

      {onCopyPreviousMonth && availableCategories.length > 0 && (
        <div className="budget-copy-bar">
          <label className="budget-copy-toggle">
            <input
              type="checkbox"
              checked={rolloverUnspent}
              onChange={(e) => setRolloverUnspent(e.target.checked)}
            />
            <span>Roll over unspent balance into carryover</span>
          </label>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={handleCopyPrevious}
            disabled={copying}
          >
            {copying ? 'Copying…' : 'Copy last month’s budgets'}
          </button>
        </div>
      )}

      {onRepeatBudgetsChange && (
        <div className="budget-copy-bar budget-repeat-bar">
          <label className="budget-copy-toggle">
            <input
              type="checkbox"
              checked={repeatOn}
              onChange={handleRepeatToggle}
              disabled={savingRepeat}
              aria-describedby="budget-repeat-hint"
            />
            <span>{savingRepeat ? 'Saving…' : 'Repeat budgets every month'}</span>
          </label>
          <p id="budget-repeat-hint" className="form-hint">
            {repeatOn
              ? 'A new month with no budgets gets last month’s budgets once. Budgets you remove stay removed.'
              : 'Off: each month starts empty. Use “Copy last month’s budgets” when you need them.'}
          </p>
        </div>
      )}

      <div className="card budget-coverage-card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Budget progress</h3>
            <p className="card-subtitle">Track how each category is pacing against your budget for {formatMonthLabel(monthKey)}.</p>
          </div>
        </div>

        <div className="budget-coverage-list">
          {!categoryBudgets.some((entry) => entry.hasBudget) && (
            <div className="card-subtitle">No budgets set for this month. Choose a category and a limit above, or copy last month’s budgets.</div>
          )}

          {categoryBudgets.filter((entry) => entry.hasBudget).map((entry) => {
            const progressWidth = entry.hasBudget ? `${Math.min(entry.utilization, 100)}%` : '0%'

            return (
              <div
                key={entry.categoryId}
                className="budget-coverage-item"
                data-status={entry.status}
              >
                <div className="budget-coverage-header">
                  <div>
                    <div className="budget-title-row">
                      <span style={{ fontWeight: 700 }}>{entry.categoryName}</span>
                      {entry.hasBudget && (
                        <span className={`budget-status-pill budget-status-pill--${entry.status || 'ok'}`}>
                          {Math.round(entry.utilization)}% · {entry.status === 'over' ? 'Over budget' : entry.status === 'warning' ? 'Near limit' : 'On track'}
                        </span>
                      )}
                    </div>
                    <div className="card-subtitle" style={{ marginTop: '0.2rem' }}>
                      Budget {entry.hasBudget ? formatCurrency(entry.amount, entry.currency) : 'not set'}{entry.carryover > 0 ? ` + ${formatCurrency(entry.carryover, entry.currency)} carryover` : ''} | Spent {formatCurrency(entry.spent, entry.currency)}
                    </div>
                  </div>
                  {entry.hasBudget ? (
                    <div className="budget-row-actions">
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={() => startEdit(entry)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        onClick={async () => {
                          if (!await confirm({ title: 'Remove budget?', description: `Your transactions and category will stay saved.${onRepeatBudgetsChange && repeatOn ? ' This budget won’t be copied into next month either.' : ''}`, confirmText: 'Remove budget' })) return
                          try { await onDeleteBudget(entry.budgetId) } catch (err) { setError(err.message || 'Could not remove this budget.') }
                        }}
                      >
                        Remove
                      </button>
                    </div>
                  ) : null}
                </div>

                <div className="budget-coverage-progress">
                  <div className="budget-progress-track">
                    <div
                      className="budget-progress-fill"
                      data-status={entry.status}
                      style={{ '--budget-progress': progressWidth }}
                    />
                  </div>
                  <div className="card-subtitle">
                    {entry.hasBudget
                      ? `${entry.remaining >= 0 ? 'Remaining' : 'Over by'} ${formatCurrency(Math.abs(entry.remaining), entry.currency)}${entry.dailyAllowance != null ? ` | ${formatCurrency(entry.dailyAllowance, entry.currency)} per day` : ''}`
                      : 'No budget set for this category yet.'}
                  </div>
                </div>
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
