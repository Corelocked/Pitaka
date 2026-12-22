import { useState, useEffect, useMemo, useRef } from 'react'
import './Form.css'
import FormError from './FormError'
import { DEFAULT_CURRENCY, formatCurrency, getWalletCurrency } from '../utils/currency'
import { getLocalDateInputValue } from '../utils/date'
import { findHistoryMatch, getFrequentCategories, getRecentDescriptions, sortByRecency, suggestCategory } from '../utils/categoryRules'
import { getDefaultEntryDate, getMonthLabel } from '../utils/entryPrefs'
import { splitExpenseAmount } from '../utils/transactions'

const SAVED_STATUS_MS = 2000
// Picker value that opens the inline "new category" field instead of selecting a category.
const NEW_CATEGORY_VALUE = '__new_category__'
const DIRTY_FIELDS = ['description', 'category', 'amount', 'date', 'walletId', 'notes', 'tags', 'splitCategory', 'splitAmount']

const parseTags = (value) => value.split(',').map((tag) => tag.trim()).filter(Boolean)

function buildInitialValues({ editingExpense, prefill, wallets, categories, defaultWalletId, defaultDate }) {
  if (editingExpense) {
    return {
      description: editingExpense.description || '',
      category: editingExpense.category || '',
      amount: String(editingExpense.amount ?? ''),
      date: editingExpense.date || getLocalDateInputValue(),
      walletId: editingExpense.walletId || '',
      notes: editingExpense.notes || '',
      tags: (editingExpense.tags || []).join(', '),
      splitCategory: '',
      splitAmount: ''
    }
  }
  const prefillWalletId = prefill?.walletId && wallets.some((wallet) => wallet.id === prefill.walletId) ? prefill.walletId : ''
  // A duplicated entry may point at a category that has since been deleted; ask for one instead.
  const prefillCategory = prefill?.category && (prefill.category === 'Uncategorized' || (categories || []).some((item) => item?.name === prefill.category))
    ? prefill.category
    : ''
  return {
    description: prefill?.description || '',
    category: prefillCategory,
    amount: prefill?.amount != null && prefill.amount !== '' ? String(prefill.amount) : '',
    date: defaultDate,
    walletId: prefillWalletId || defaultWalletId || '',
    notes: prefill?.notes || '',
    tags: Array.isArray(prefill?.tags) ? prefill.tags.join(', ') : (prefill?.tags || ''),
    splitCategory: '',
    splitAmount: ''
  }
}

function ExpenseForm({
  onAddExpense,
  editingExpense: initialEditingExpense,
  onUpdateExpense,
  onCancelEdit,
  categories = [],
  wallets = [],
  history = [],
  categoryBudgets = [],
  prefill = null,
  defaultWalletId = '',
  viewedPeriod = null,
  onDirtyChange,
  onCreateCategory,
  onAddStarterCategories
}) {
  // The entry being edited is fixed for the life of the form: the hook clears its own copy
  // as soon as the update resolves, which must not flip this form into add mode before it closes.
  const [editingExpense] = useState(initialEditingExpense || null)
  const [dateDefault] = useState(() => getDefaultEntryDate(viewedPeriod || {}))
  const [baseline, setBaseline] = useState(() => buildInitialValues({
    editingExpense,
    prefill,
    wallets,
    categories,
    defaultWalletId,
    defaultDate: dateDefault.date
  }))
  const [description, setDescription] = useState(baseline.description)
  const [category, setCategory] = useState(baseline.category)
  const [amount, setAmount] = useState(baseline.amount)
  const [date, setDate] = useState(baseline.date)
  const [walletId, setWalletId] = useState(baseline.walletId)
  const [notes, setNotes] = useState(baseline.notes)
  const [tags, setTags] = useState(baseline.tags)
  const [splitCategory, setSplitCategory] = useState('')
  const [splitAmount, setSplitAmount] = useState('')
  const [autoSuggested, setAutoSuggested] = useState(false)
  const [error, setError] = useState('')
  const [errorField, setErrorField] = useState(null)
  const [saving, setSaving] = useState(false)
  const [savedStatus, setSavedStatus] = useState('')
  const [creatingCategory, setCreatingCategory] = useState(false)
  const [newCategoryName, setNewCategoryName] = useState('')
  const [categoryBusy, setCategoryBusy] = useState(false)
  const [categoryError, setCategoryError] = useState('')
  const [starterBusy, setStarterBusy] = useState(false)
  const newCategoryRef = useRef(null)
  const amountRef = useRef(null)
  const splitAmountRef = useRef(null)
  const categoryRef = useRef(null)
  const detailsRef = useRef(null)
  const savedTimerRef = useRef(null)

  const isEditing = Boolean(editingExpense)
  const selectedWallet = wallets.find((wallet) => wallet.id === walletId)
  const activeCurrency = selectedWallet ? getWalletCurrency(selectedWallet) : (editingExpense?.currency || DEFAULT_CURRENCY)
  const numericAmount = Number(amount)
  const hasValidAmount = amount !== '' && Number.isFinite(numericAmount) && numericAmount > 0

  const recentHistory = useMemo(() => sortByRecency(history), [history])
  const recentDescriptions = useMemo(() => getRecentDescriptions(recentHistory, 50), [recentHistory])
  const frequentCategories = useMemo(() => getFrequentCategories(history, categories), [history, categories])

  const values = { description, category, amount, date, walletId, notes, tags, splitCategory, splitAmount }
  // A half-typed new category name counts as unsaved input too.
  const isDirty = DIRTY_FIELDS.some((field) => values[field] !== baseline[field]) || Boolean(creatingCategory && newCategoryName.trim())
  const hasNoCategories = !(categories || []).some((item) => item?.name && item.name !== 'Uncategorized')
  // A category picked before it reached the list (e.g. created offline) still needs an option.
  const categoryMissingFromList = Boolean(category) && category !== 'Uncategorized' && !(categories || []).some((item) => item?.name === category)

  useEffect(() => {
    onDirtyChange?.(isDirty)
  }, [isDirty, onDirtyChange])

  // Amount comes first, so put the cursor there for new entries. Wait a frame so the
  // sheet's own initial focus does not take it back.
  useEffect(() => {
    if (isEditing) return undefined
    const frame = requestAnimationFrame(() => amountRef.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [isEditing])

  useEffect(() => () => clearTimeout(savedTimerRef.current), [])

  // "₱X left in Food this month" for the selected month's budget, add mode only.
  const budgetHint = useMemo(() => {
    if (isEditing || !category || !viewedPeriod || !date) return null
    const [year, month] = date.split('-').map(Number)
    if (year !== Number(viewedPeriod.selectedYear) || month - 1 !== Number(viewedPeriod.selectedMonth)) return null
    const entry = categoryBudgets.find((item) => item.categoryName === category)
    if (!entry?.hasBudget || entry.remaining == null || entry.currency !== activeCurrency) return null
    let primaryAmount = hasValidAmount ? numericAmount : 0
    if (splitCategory && Number(splitAmount) > 0 && Number(splitAmount) < primaryAmount) primaryAmount -= Number(splitAmount)
    const now = new Date()
    const isCurrentMonth = year === now.getFullYear() && month - 1 === now.getMonth()
    const period = isCurrentMonth ? 'this month' : `in ${getMonthLabel(year, month - 1, now)}`
    const remaining = Number(entry.remaining)
    const overBy = Math.round((primaryAmount - remaining) * 100) / 100
    const daily = entry.dailyAllowance != null && remaining > 0 ? ` (${formatCurrency(entry.dailyAllowance, activeCurrency)}/day)` : ''
    return {
      text: remaining >= 0
        ? `${formatCurrency(remaining, activeCurrency)} left in ${category} ${period}${daily}`
        : `${category} is already ${formatCurrency(Math.abs(remaining), activeCurrency)} over budget ${period}`,
      warning: primaryAmount > 0 && overBy > 0 ? `This puts ${category} ${formatCurrency(overBy, activeCurrency)} over.` : ''
    }
  }, [isEditing, category, viewedPeriod, date, categoryBudgets, activeCurrency, hasValidAmount, numericAmount, splitCategory, splitAmount])

  const clearFieldError = (field) => {
    if (errorField !== field) return
    setError('')
    setErrorField(null)
  }

  const showFieldError = (field, message, ref) => {
    setError(message)
    setErrorField(field)
    if (field === 'split' && detailsRef.current) detailsRef.current.open = true
    ref.current?.focus()
  }

  const applyDescription = (nextDescription) => {
    setDescription(nextDescription)
    const match = findHistoryMatch(nextDescription, recentHistory)
    if (match?.walletId && !walletId && wallets.some((wallet) => wallet.id === match.walletId)) {
      setWalletId(match.walletId)
    }
    if (!category || autoSuggested) {
      const suggestion = suggestCategory(nextDescription, categories, recentHistory)
      if (suggestion) {
        setCategory(suggestion)
        setAutoSuggested(true)
      } else if (autoSuggested) {
        setCategory('')
        setAutoSuggested(false)
      }
    }
  }

  const selectCategory = (name) => {
    setCategory(name)
    setAutoSuggested(false)
    clearFieldError('category')
  }

  const openNewCategory = () => {
    setCreatingCategory(true)
    setCategoryError('')
    requestAnimationFrame(() => newCategoryRef.current?.focus())
  }

  const closeNewCategory = ({ focusPicker = true } = {}) => {
    setCreatingCategory(false)
    setNewCategoryName('')
    setCategoryError('')
    if (focusPicker) requestAnimationFrame(() => categoryRef.current?.focus())
  }

  const createCategory = async () => {
    if (categoryBusy || !onCreateCategory) return
    const name = newCategoryName.trim()
    if (!name) {
      setCategoryError('Enter a name for the new category.')
      newCategoryRef.current?.focus()
      return
    }
    setCategoryBusy(true)
    setCategoryError('')
    try {
      const savedName = await onCreateCategory(name)
      selectCategory(savedName || name)
      closeNewCategory()
    } catch (err) {
      setCategoryError(err?.message || 'Could not add this category. Please try again.')
      newCategoryRef.current?.focus()
    } finally {
      setCategoryBusy(false)
    }
  }

  const addStarterCategories = async () => {
    if (starterBusy || !onAddStarterCategories) return
    setStarterBusy(true)
    setCategoryError('')
    try {
      await onAddStarterCategories()
    } catch (err) {
      setCategoryError(err?.message || 'Could not add the starter categories. Please try again.')
    } finally {
      setStarterBusy(false)
    }
  }

  const showSavedStatus = (result) => {
    clearTimeout(savedTimerRef.current)
    setSavedStatus(result?.queued ? 'Saved offline ✓ It will sync when you’re back online.' : 'Saved ✓')
    savedTimerRef.current = setTimeout(() => setSavedStatus(''), SAVED_STATUS_MS)
  }

  const submit = async ({ keepOpen = false } = {}) => {
    if (saving) return
    setError('')
    setErrorField(null)
    if (!hasValidAmount) {
      showFieldError('amount', 'Enter an amount greater than zero.', amountRef)
      return
    }
    // A typed-but-not-added category wins over any earlier pick, so the name is never silently dropped.
    if (creatingCategory && newCategoryName.trim()) {
      showFieldError('category', 'Tap Add to create the new category, or choose one.', newCategoryRef)
      return
    }
    if (!category) {
      showFieldError('category', 'Choose a category.', categoryRef)
      return
    }
    if (!date) {
      setError('Choose a date.')
      return
    }
    let amounts = null
    if (!isEditing && splitCategory) {
      try {
        amounts = splitExpenseAmount(parseFloat(amount), splitAmount)
      } catch (err) {
        showFieldError('split', err.message, splitAmountRef)
        return
      }
    }
    const savedDescription = description.trim() || category || 'Expense'
    const base = {
      description: savedDescription,
      date,
      walletId: walletId || null,
      currency: activeCurrency,
      notes: notes.trim(),
      tags: parseTags(tags)
    }
    setSaving(true)
    try {
      if (isEditing) {
        await onUpdateExpense({ ...editingExpense, ...base, category, amount: parseFloat(amount) })
        return
      }
      const result = await onAddExpense(amounts
        ? [{ ...base, category, amount: amounts[0] }, { ...base, description: `${savedDescription} (split)`, category: splitCategory, amount: amounts[1] }]
        : { ...base, category, amount: parseFloat(amount) }, { keepOpen })
      if (keepOpen) {
        // Keep the date, account and category for the next entry in a batch.
        const next = { ...values, description: '', amount: '', notes: '', tags: '', splitCategory: '', splitAmount: '' }
        setDescription('')
        setAmount('')
        setNotes('')
        setTags('')
        setSplitCategory('')
        setSplitAmount('')
        setAutoSuggested(false)
        setBaseline(next)
        showSavedStatus(result)
        amountRef.current?.focus()
      }
    } catch (err) {
      setError(err.message || 'Could not save this expense. Please try again.')
    } finally {
      setSaving(false)
    }
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    submit()
  }

  const handleCancel = () => {
    onCancelEdit()
  }

  const amountErrorId = 'expense-amount-error'
  const categoryErrorId = 'expense-category-error'
  const splitErrorId = 'expense-split-error'
  const formattedAmount = hasValidAmount ? formatCurrency(numericAmount, activeCurrency) : ''
  const showDateHint = !isEditing && dateDefault.shifted && date === dateDefault.date

  return (
    <form onSubmit={handleSubmit} className="form" noValidate>
      <FormError id="expense-form-error" message={errorField ? '' : error} />
      <div className="form-group">
        <label htmlFor="expense-amount">Amount ({activeCurrency})</label>
        <input
          id="expense-amount"
          ref={amountRef}
          type="number"
          placeholder="0.00"
          value={amount}
          onChange={(e) => {
            setAmount(e.target.value)
            clearFieldError('amount')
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
        <label htmlFor="expense-category">Category</label>
        {!isEditing && frequentCategories.length > 0 && (
          <div className="entry-chip-row" role="group" aria-label="Frequent categories">
            {frequentCategories.map((name) => (
              <button
                key={name}
                type="button"
                className={`entry-chip${category === name ? ' active' : ''}`}
                aria-pressed={category === name}
                onClick={() => {
                  setCategory(name)
                  setAutoSuggested(false)
                  clearFieldError('category')
                }}
              >
                {name}
              </button>
            ))}
          </div>
        )}
        <select
          id="expense-category"
          ref={categoryRef}
          value={category}
          onChange={(e) => {
            if (e.target.value === NEW_CATEGORY_VALUE) {
              openNewCategory()
              return
            }
            selectCategory(e.target.value)
          }}
          required
          aria-invalid={errorField === 'category' || undefined}
          aria-describedby={errorField === 'category' ? categoryErrorId : undefined}
        >
          <option value="">Select a category</option>
          <option value="Uncategorized">Uncategorized</option>
          {categoryMissingFromList && <option value={category}>{category}</option>}
          {categories && categories.length > 0 ? categories.map(cat => (
            cat.name !== 'Uncategorized' && <option key={cat.id} value={cat.name}>{cat.name}</option>
          )) : (
            <option value="" disabled>No categories yet</option>
          )}
          {onCreateCategory && <option value={NEW_CATEGORY_VALUE}>+ New category…</option>}
        </select>
        {creatingCategory && (
          <div className="inline-create" role="group" aria-label="New category">
            <label htmlFor="expense-new-category">New category name</label>
            <div className="inline-create-row">
              <input
                id="expense-new-category"
                ref={newCategoryRef}
                type="text"
                value={newCategoryName}
                maxLength={60}
                autoComplete="off"
                enterKeyHint="done"
                placeholder="e.g., Pets, School, Coffee"
                onChange={(e) => {
                  setNewCategoryName(e.target.value)
                  setCategoryError('')
                }}
                onKeyDown={(e) => {
                  // Enter adds the category instead of submitting the expense;
                  // Escape closes this field without closing the sheet.
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    createCategory()
                  } else if (e.key === 'Escape') {
                    e.preventDefault()
                    e.stopPropagation()
                    closeNewCategory()
                  }
                }}
                aria-invalid={categoryError ? true : undefined}
                aria-describedby={categoryError ? 'expense-new-category-error' : undefined}
              />
              <button type="button" className="btn btn-primary" disabled={categoryBusy} onClick={createCategory}>
                {categoryBusy ? 'Adding…' : 'Add'}
              </button>
              <button type="button" className="btn btn-secondary" disabled={categoryBusy} onClick={() => closeNewCategory()}>
                Cancel
              </button>
            </div>
          </div>
        )}
        {!creatingCategory && hasNoCategories && (onAddStarterCategories || onCreateCategory) && (
          <div className="category-empty-offer">
            <p>No categories yet. Start with common ones like Food, Transport and Bills &amp; Utilities, or make your own.</p>
            <div className="category-empty-offer-actions">
              {onAddStarterCategories && (
                <button type="button" className="btn btn-primary" disabled={starterBusy} onClick={addStarterCategories}>
                  {starterBusy ? 'Adding…' : 'Add starter categories'}
                </button>
              )}
              {onCreateCategory && (
                <button type="button" className="btn btn-secondary" onClick={openNewCategory}>
                  + New category
                </button>
              )}
            </div>
          </div>
        )}
        <FormError id="expense-new-category-error" message={categoryError} focusOnShow={false} />
        {autoSuggested && category && (
          <small className="form-autosuggest-hint">Suggested from description</small>
        )}
        <FormError id={categoryErrorId} message={errorField === 'category' ? error : ''} focusOnShow={false} />
        {budgetHint && (
          <div className="form-budget-hint" aria-live="polite">
            <small>{budgetHint.text}</small>
            {budgetHint.warning && <small className="form-budget-hint-over">{budgetHint.warning}</small>}
          </div>
        )}
      </div>
      <div className="form-group">
        <label htmlFor="expense-description">Description <span className="field-optional">optional</span></label>
        <input
          id="expense-description"
          type="text"
          placeholder={category ? `e.g., ${category}` : 'e.g., Groceries, Rent, Utilities'}
          value={description}
          list={recentDescriptions.length ? 'expense-description-history' : undefined}
          autoComplete="off"
          onChange={(e) => applyDescription(e.target.value)}
        />
        {recentDescriptions.length > 0 && (
          <datalist id="expense-description-history">
            {recentDescriptions.map((item) => <option key={item} value={item} />)}
          </datalist>
        )}
      </div>
      <div className="form-group">
        <label htmlFor="expense-date">Date</label>
        <input
          id="expense-date"
          type="date"
          value={date}
          onChange={(e) => setDate(e.target.value)}
          required
          aria-describedby={showDateHint ? 'expense-date-hint' : undefined}
        />
        {showDateHint && (
          <small className="form-hint" id="expense-date-hint">
            {dateDefault.hint}
          </small>
        )}
      </div>

      <div className="form-group">
        <label htmlFor="expense-wallet">Account <span className="field-optional">optional</span></label>
        <select id="expense-wallet" value={walletId} onChange={(e) => setWalletId(e.target.value)}>
          <option value="">No account · record only</option>
          {wallets && wallets.length > 0 ? wallets.map(w => {
            const bal = (w.balance !== undefined && w.balance !== null) ? w.balance : w.startingBalance
            return <option key={w.id} value={w.id}>{w.name}{(bal !== undefined && bal !== null) ? ` (${formatCurrency(bal, getWalletCurrency(w))})` : ''}</option>
          }) : (
            <option value="" disabled>No accounts available</option>
          )}
        </select>
      </div>

      <details ref={detailsRef} className="form-disclosure" open={Boolean(editingExpense?.notes || editingExpense?.tags?.length || prefill?.notes || prefill?.tags?.length)}>
      <summary>Notes, tags{!isEditing && ' & split'}</summary>
      <div className="form-disclosure-content">
      <div className="form-group">
        <label htmlFor="expense-tags">Tags</label>
        <input id="expense-tags" type="text" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="work, reimbursable" />
      </div>

      <div className="form-group">
        <label htmlFor="expense-notes">Notes</label>
        <textarea id="expense-notes" value={notes} onChange={(e) => setNotes(e.target.value)} rows="3" />
      </div>

      {!isEditing && (
        <div className="form-row">
          <div className="form-group">
            <label htmlFor="expense-split-category">Split category</label>
            <select
              id="expense-split-category"
              value={splitCategory}
              onChange={(e) => {
                setSplitCategory(e.target.value)
                clearFieldError('split')
              }}
            >
              <option value="">No split</option>
              {categories.filter((item) => item.name !== category).map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}
            </select>
          </div>
          <div className="form-group">
            <label htmlFor="expense-split-amount">Split amount</label>
            <input
              id="expense-split-amount"
              ref={splitAmountRef}
              type="number"
              inputMode="decimal"
              min="0"
              max={amount || undefined}
              step="0.01"
              value={splitAmount}
              onChange={(e) => {
                setSplitAmount(e.target.value)
                clearFieldError('split')
              }}
              disabled={!splitCategory}
              aria-invalid={errorField === 'split' || undefined}
              aria-describedby={errorField === 'split' ? `${splitErrorId} split-help` : 'split-help'}
            />
          </div>
        </div>
      )}
      {!isEditing && <FormError id={splitErrorId} message={errorField === 'split' ? error : ''} focusOnShow={false} />}
      {!isEditing && <p className="form-hint" id="split-help">A split moves part of this amount to a second category. Your total stays the same.</p>}
      </div>
      </details>

      {savedStatus && <p className="form-status" role="status">{savedStatus}</p>}

      <div className={isEditing ? 'form-buttons' : 'form-buttons form-buttons--split'}>
        <button type="submit" disabled={saving}>{saving ? 'Saving…' : isEditing ? 'Save expense' : 'Add expense'}</button>
        {!isEditing && (
          <button type="button" disabled={saving} onClick={() => submit({ keepOpen: true })}>Save &amp; add another</button>
        )}
        {isEditing && <button type="button" onClick={handleCancel}>Cancel</button>}
      </div>
    </form>
  )
}

export default ExpenseForm
