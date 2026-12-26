import { Suspense, lazy, useCallback, useEffect, useRef } from 'react'
import SectionFallback from './SectionFallback'
import { ExpenseIcon, TrendUpIcon } from './Icons'
import { formatCurrency } from '../utils/currency'
import { getBottomSheetTitle } from '../config/appRoutes'
import { useConfirm } from '../contexts/useConfirm'
import { useDialogFocus } from '../hooks/useDialogFocus'
import { useFirebase } from '../hooks/useFirebase'
import {
  describeEntryDate,
  getLastWalletId,
  isDateInViewedPeriod,
  resolveDefaultWalletId,
  setLastWalletId
} from '../utils/entryPrefs'

const IncomeForm = lazy(() => import('./IncomeForm'))
const ExpenseForm = lazy(() => import('./ExpenseForm'))
const TransferForm = lazy(() => import('./TransferForm'))
const WalletForm = lazy(() => import('./WalletForm'))
const CategoryForm = lazy(() => import('./CategoryForm'))
const SubscriptionForm = lazy(() => import('./SubscriptionForm'))
const SavingsForm = lazy(() => import('./SavingsForm'))
const AddToSavingsForm = lazy(() => import('./AddToSavingsForm'))
const RecurringIncomeForm = lazy(() => import('./RecurringIncomeForm'))
const InvestmentForm = lazy(() => import('./InvestmentForm'))
const ReconcileForm = lazy(() => import('./ReconcileForm'))
const WithdrawFromSavingsForm = lazy(() => import('./WithdrawFromSavingsForm'))
const ImportWizardSheet = lazy(() => import('./ImportWizardSheet'))

// Sheets added after the shared title map in config/appRoutes.
const EXTRA_SHEET_TITLES = {
  reconcileWallet: 'Update balance',
  withdrawSavings: 'Withdraw from goal'
}

// Online, a new category normally resolves in well under a second; never hold the
// expense form longer than this (the write stays queued and syncs later).
const CATEGORY_WAIT_MS = 4000

const normalizeName = (value) => String(value || '').trim().replace(/\s+/g, ' ').toLowerCase()

const formatSignedAmount = (amount, currency) => {
  const value = Number(amount) || 0
  return `${value > 0 ? '+' : '−'}${formatCurrency(Math.abs(value), currency)}`
}

// Offline, Firestore only resolves a write once the server acknowledges it, but the
// write is already queued locally, so give quick failures a moment then let the user go.
const OFFLINE_SAVE_GRACE_MS = 400

const isBrowserOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false

const OFFLINE_NOTE = "offline — it will sync when you're back online."

// Notices are a string or { message, actionText, onAction } (see closeBottomSheet).
const withOfflineNote = (notice) => (
  typeof notice === 'string'
    ? `${notice} ${OFFLINE_NOTE}`
    : { ...notice, message: `${notice.message} ${OFFLINE_NOTE}` }
)

export default function AppBottomSheet({
  open,
  sheetRef,
  content,
  onChangeContent,
  onClose,
  onNavigate,
  onNotice,
  isPro,
  budget,
  lastImportBatch,
  setLastImportBatch,
  onUndoImport,
  onAddStarterCategories,
  closeGuardRef
}) {
  const confirm = useConfirm()
  const { user } = useFirebase()
  const uid = user?.uid || ''

  // Bumped whenever the sheet opens, closes or switches forms, so a save that resolves
  // late never closes a sheet the user opened afterwards. Unsaved-changes state resets too.
  const sessionRef = useRef(0)
  const dirtyRef = useRef(false)
  const confirmingRef = useRef(false)
  useEffect(() => {
    sessionRef.current += 1
    dirtyRef.current = false
  }, [open, content])

  const handleDirtyChange = useCallback((dirty) => {
    dirtyRef.current = Boolean(dirty)
  }, [])

  // Backdrop, the close button, Escape and Android back all ask before discarding typed values.
  const guardedClose = useCallback(async () => {
    if (!dirtyRef.current) {
      onClose()
      return
    }
    if (confirmingRef.current) return
    confirmingRef.current = true
    const session = sessionRef.current
    try {
      const discard = await confirm({
        title: 'Discard this entry?',
        description: 'What you typed has not been saved.',
        confirmText: 'Discard',
        cancelText: 'Keep editing'
      })
      if (discard && sessionRef.current === session) onClose()
    } finally {
      confirmingRef.current = false
    }
  }, [confirm, onClose])

  useEffect(() => {
    if (!closeGuardRef) return undefined
    closeGuardRef.current = open ? guardedClose : null
    return () => {
      if (closeGuardRef.current === guardedClose) closeGuardRef.current = null
    }
  }, [closeGuardRef, open, guardedClose])

  // Lives here, not in the app shell: this component loads on demand, and the focus trap needs its DOM.
  useDialogFocus(sheetRef, open, guardedClose)

  if (!open) return null

  const {
    editingIncome,
    editingExpense,
    editingSavings,
    editingCategory,
    editingSubscription,
    editingRecurringIncome,
    walletBalances,
    wallets,
    categories,
    savings,
    incomes,
    expenses,
    transfers,
    investments,
    subscriptions,
    recurringIncomes,
    addIncome,
    updateIncome,
    editIncome,
    addExpense,
    updateExpense,
    editExpense,
    addTransfer,
    updateTransfer,
    addWallet,
    updateWallet,
    addSavings,
    updateSavings,
    editSavings,
    addToSavingsGoal,
    withdrawFromSavings,
    reconcileWallet,
    addCategory,
    updateCategory,
    editCategory,
    addSubscription,
    updateSubscription,
    editSubscription,
    addInvestment,
    updateInvestment,
    addRecurringIncome,
    updateRecurringIncome,
    editRecurringIncome,
    categoryBudgets,
    selectedMonth,
    selectedYear,
    timePeriod,
    setSelectedMonth,
    setSelectedYear
  } = budget

  // { type: 'addExpense' | 'addIncome', prefill } opens a fresh add form with copied values
  // (e.g. "Duplicate"). It is never an edit, whatever is being edited elsewhere.
  const prefillContent = content && typeof content === 'object' && ['addExpense', 'addIncome'].includes(content.type)
    ? content
    : null
  const viewedPeriod = { selectedMonth, selectedYear, timePeriod }

  const contentType = typeof content === 'string' ? content : content?.type
  const title = EXTRA_SHEET_TITLES[contentType] || getBottomSheetTitle(content, {
    editingIncome: prefillContent ? null : editingIncome,
    editingExpense: prefillContent ? null : editingExpense,
    editingCategory,
    editingSubscription,
    editingRecurringIncome
  })

  // waitForServer keeps the sheet open until the server acknowledges the save, even offline.
  // Use it when the hook action chains writes (the next one is only queued after the
  // previous ack), e.g. subscriptions (category + subscription) and category renames.
  // keepOpen saves without closing ("Save & add another") and resolves to { queued } so the
  // form can say the entry is waiting to sync.
  const saveAndClose = async (save, message, { waitForServer = false, keepOpen = false } = {}) => {
    const session = sessionRef.current
    const closeIfCurrent = (notice) => {
      if (!keepOpen && sessionRef.current === session) onClose(notice)
    }
    const pending = Promise.resolve(save())
    if (waitForServer || !isBrowserOffline()) {
      await pending
      closeIfCurrent(message)
      return { queued: false }
    }
    // A failure after the sheet has let the user go would otherwise go unnoticed.
    let outlivedGrace = false
    pending.catch((err) => {
      if (outlivedGrace) onNotice?.(`Couldn't save: ${err?.message || 'Please try again.'}`)
    })
    const settled = await Promise.race([
      pending.then(() => true),
      new Promise((resolve) => setTimeout(() => resolve(false), OFFLINE_SAVE_GRACE_MS))
    ])
    if (!settled) outlivedGrace = true
    closeIfCurrent(settled ? message : withOfflineNote(message))
    return { queued: !settled }
  }

  // "Expense added", or with a View action when the entry lands outside the viewed period.
  const buildAddedNotice = (noun, date) => {
    if (isDateInViewedPeriod(date, viewedPeriod)) return `${noun} added`
    const target = describeEntryDate(date)
    if (!target) return `${noun} added`
    return {
      message: `${noun} added to ${target.label}`,
      actionText: 'View',
      onAction: () => {
        setSelectedMonth?.(target.month)
        setSelectedYear?.(target.year)
      }
    }
  }

  const saveNewEntry = async (kind, payload, options = {}) => {
    const first = Array.isArray(payload) ? payload[0] : payload
    const noun = kind === 'expense' ? 'Expense' : 'Income'
    const save = kind === 'expense' ? () => addExpense(payload) : () => addIncome(payload)
    const result = await saveAndClose(save, buildAddedNotice(noun, first?.date), { keepOpen: Boolean(options.keepOpen) })
    setLastWalletId(uid, kind, first?.walletId)
    return result
  }

  // "+ New category…" in the expense form. Resolves to the name to select: an existing
  // category with the same name (any case) is reused instead of failing.
  const createCategoryForExpense = async (rawName) => {
    const name = String(rawName || '').trim().replace(/\s+/g, ' ')
    if (!name) throw new Error('Enter a name for the new category.')
    const findExisting = () => (categories || []).find((item) => normalizeName(item?.name) === normalizeName(name))
    const existing = findExisting()
    if (existing) return existing.name
    const pending = Promise.resolve(addCategory({ name, description: '' }))
    let timedOut = false
    pending.catch((err) => {
      if (timedOut && !/already exists/i.test(err?.message || '')) {
        onNotice?.(`Couldn't save the category "${name}": ${err?.message || 'please try again.'}`)
      }
    })
    try {
      const settled = await Promise.race([
        pending.then(() => true),
        new Promise((resolve) => setTimeout(() => resolve(false), isBrowserOffline() ? OFFLINE_SAVE_GRACE_MS : CATEGORY_WAIT_MS))
      ])
      if (!settled) timedOut = true
    } catch (err) {
      if (/already exists/i.test(err?.message || '')) return findExisting()?.name || name
      throw err
    }
    return name
  }

  const getDefaultWalletId = (kind) => resolveDefaultWalletId(walletBalances, getLastWalletId(uid, kind))

  const renderIncomeForm = (prefill = null) => (
    <IncomeForm
      key={prefill ? 'prefill' : 'income'}
      onAddIncome={(income, options) => saveNewEntry('income', income, options)}
      editingIncome={prefill ? null : editingIncome}
      onUpdateIncome={async (income) => {
        await saveAndClose(() => updateIncome(income), 'Income updated')
      }}
      onCancelEdit={() => {
        editIncome(null)
        onClose()
      }}
      wallets={walletBalances}
      history={incomes}
      prefill={prefill}
      defaultWalletId={getDefaultWalletId('income')}
      viewedPeriod={viewedPeriod}
      onDirtyChange={handleDirtyChange}
    />
  )

  const renderExpenseForm = (prefill = null) => (
    <ExpenseForm
      key={prefill ? 'prefill' : 'expense'}
      onAddExpense={(expense, options) => saveNewEntry('expense', expense, options)}
      editingExpense={prefill ? null : editingExpense}
      onUpdateExpense={async (expense) => {
        await saveAndClose(() => updateExpense(expense), 'Expense updated')
      }}
      onCancelEdit={() => {
        editExpense(null)
        onClose()
      }}
      categories={categories}
      wallets={walletBalances}
      history={expenses}
      categoryBudgets={categoryBudgets}
      prefill={prefill}
      defaultWalletId={getDefaultWalletId('expense')}
      viewedPeriod={viewedPeriod}
      onDirtyChange={handleDirtyChange}
      onCreateCategory={createCategoryForExpense}
      onAddStarterCategories={onAddStarterCategories}
    />
  )

  const renderContent = () => {
    if (!content) return null

    switch (content) {
      case 'addIncome':
        return renderIncomeForm()

      case 'addExpense':
        return renderExpenseForm()

      case 'addTransfer':
        return (
          <TransferForm
            onAddTransfer={async (transfer) => {
              await saveAndClose(() => addTransfer(transfer), 'Transfer recorded')
            }}
            wallets={walletBalances}
            onDirtyChange={handleDirtyChange}
          />
        )

      case 'addWallet':
        return (
          <WalletForm
            onAddWallet={async (wallet) => {
              await saveAndClose(() => addWallet(wallet), 'Account added')
            }}
            onDirtyChange={handleDirtyChange}
          />
        )

      case 'addSavings':
        return (
          <SavingsForm
            onAddSavings={async (goal) => {
              await saveAndClose(() => addSavings(goal), 'Savings goal added')
            }}
            editingSavings={editingSavings}
            onUpdateSavings={async (goal) => {
              await saveAndClose(() => updateSavings(goal), 'Savings goal updated')
            }}
            onCancelEdit={() => {
              editSavings(null)
              onClose()
            }}
          />
        )

      case 'addCategory':
        return (
          <CategoryForm
            onAddCategory={async (category) => {
              await saveAndClose(() => addCategory(category), 'Category added')
            }}
            editingCategory={editingCategory}
            onUpdateCategory={async (category) => {
              await saveAndClose(() => updateCategory(category), 'Category updated', { waitForServer: true })
            }}
            onCancelEdit={() => {
              editCategory(null)
              onClose()
            }}
          />
        )

      case 'addSubscription':
        return isPro ? (
          <SubscriptionForm
            onAddSubscription={async (subscription) => {
              await saveAndClose(() => addSubscription(subscription), 'Subscription added', { waitForServer: true })
            }}
            editingSubscription={editingSubscription}
            onUpdateSubscription={async (subscription) => {
              await saveAndClose(() => updateSubscription(subscription), 'Subscription updated', { waitForServer: true })
            }}
            onCancelEdit={() => {
              editSubscription(null)
              onClose()
            }}
            wallets={walletBalances}
          />
        ) : (
          <div className="form-container">
            <h3 className="card-title"><ExpenseIcon size={18} /> Pro Required</h3>
            <p className="card-subtitle" style={{ marginTop: '0.75rem' }}>
              Automatic subscription logging and upcoming bill tracking are part of Pitaka Pro.
            </p>
            <div className="form-buttons" style={{ display: 'flex', gap: '8px', marginTop: '1rem' }}>
              <button type="button" className="btn-secondary" style={{ flex: 1 }} onClick={onClose}>
                Close
              </button>
              <button
                type="button"
                className="btn-primary"
                style={{ flex: 1 }}
                onClick={() => {
                  onClose()
                  onNavigate('pro')
                }}
              >
                View Pro Access
              </button>
            </div>
          </div>
        )

      case 'addInvestment':
        return isPro ? (
          <InvestmentForm
            onAddInvestment={async (investment) => {
              await saveAndClose(() => addInvestment(investment), 'Investment added')
            }}
          />
        ) : (
          <div className="form-container">
            <h3 className="card-title"><TrendUpIcon size={18} /> Pro Required</h3>
            <p className="card-subtitle" style={{ marginTop: '0.75rem' }}>
              Investment tracking is part of Pitaka Pro. View Pro features to learn more.
            </p>
            <div className="form-buttons" style={{ display: 'flex', gap: '8px', marginTop: '1rem' }}>
              <button type="button" className="btn-secondary" style={{ flex: 1 }} onClick={onClose}>
                Close
              </button>
              <button
                type="button"
                className="btn-primary"
                style={{ flex: 1 }}
                onClick={() => {
                  onClose()
                  onNavigate('pro')
                }}
              >
                View Pro Access
              </button>
            </div>
          </div>
        )

      case 'addRecurringIncome':
        return isPro ? (
          <RecurringIncomeForm
            onAddRecurringIncome={async (recurringIncome) => {
              await saveAndClose(() => addRecurringIncome(recurringIncome), 'Income schedule added')
            }}
            editingRecurringIncome={editingRecurringIncome}
            onUpdateRecurringIncome={async (recurringIncome) => {
              await saveAndClose(() => updateRecurringIncome(recurringIncome), 'Income schedule updated')
            }}
            onCancelEdit={() => {
              editRecurringIncome(null)
              onClose()
            }}
            wallets={walletBalances}
          />
        ) : (
          <div style={{ padding: '20px', textAlign: 'center' }}>
            <p style={{ marginBottom: '16px' }}>Recurring Income is a Pro feature.</p>
            <button
              onClick={() => {
                onClose()
                onNavigate('pro')
              }}
              className="btn btn-primary"
            >
              Upgrade to Pro
            </button>
          </div>
        )

      default:
        if (prefillContent) {
          const prefill = prefillContent.prefill || {}
          return prefillContent.type === 'addIncome' ? renderIncomeForm(prefill) : renderExpenseForm(prefill)
        }
        if (content?.type === 'editTransfer') {
          return (
            <TransferForm
              editingTransfer={content.transfer}
              onUpdateTransfer={async (id, updates) => {
                await saveAndClose(() => updateTransfer(id, updates), 'Transfer updated')
              }}
              onCancelEdit={onClose}
              wallets={walletBalances}
              onDirtyChange={handleDirtyChange}
            />
          )
        }
        if (content?.type === 'editWallet') {
          const walletId = content.wallet?.id
          const currencyLocked = Boolean(walletId) && (
            [...incomes, ...expenses, ...(subscriptions || []), ...(recurringIncomes || [])].some((entry) => entry.walletId === walletId)
            || transfers.some((entry) => entry.fromWalletId === walletId || entry.toWalletId === walletId)
          )
          return (
            <WalletForm
              editingWallet={content.wallet}
              currencyLocked={currencyLocked}
              onUpdateWallet={async (wallet) => {
                await saveAndClose(() => updateWallet(wallet), 'Account updated')
              }}
              onCancelEdit={onClose}
              onDirtyChange={handleDirtyChange}
              onUpdateBalance={walletId ? async () => {
                // Switching forms drops typed account edits, so ask first.
                if (dirtyRef.current && !(await confirm({
                  title: 'Discard account changes?',
                  description: 'Your edits to this account have not been saved.',
                  confirmText: 'Discard',
                  cancelText: 'Keep editing'
                }))) return
                onChangeContent({ type: 'reconcileWallet', walletId })
              } : undefined}
            />
          )
        }
        if (content?.type === 'editSavings') {
          return (
            <SavingsForm
              editingSavings={content.savings}
              onUpdateSavings={async (goal) => {
                await saveAndClose(() => updateSavings(goal), 'Savings goal updated')
              }}
              onCancelEdit={() => {
                editSavings(null)
                onClose()
              }}
            />
          )
        }
        if (content?.type === 'fundSavings') {
          return (
            <div className="form-container">
              <h3 className="card-title"><TrendUpIcon size={18} /> Add funds to goal</h3>
              <AddToSavingsForm
                savings={savings}
                wallets={walletBalances}
                initialSelectedId={content.savingsId}
                onAddToSavings={async (savingsId, amount, options) => {
                  await saveAndClose(() => addToSavingsGoal(savingsId, amount, options), 'Savings contribution recorded')
                }}
              />
            </div>
          )
        }
        if (content?.type === 'reconcileWallet') {
          const wallet = walletBalances.find((entry) => entry.id === content.walletId)
          const rawWallet = (wallets || []).find((entry) => entry.id === content.walletId) || wallet
          return (
            <ReconcileForm
              wallet={rawWallet ? { ...rawWallet, balance: wallet?.balance } : null}
              ledger={{ incomes, expenses, transfers }}
              onReconcile={async ({ actualBalance, date, note, preview, currency }) => {
                const message = preview?.direction
                  ? `Balance updated (${formatSignedAmount(preview.difference, currency)} adjustment)`
                  : 'Balance checked: it already matches'
                await saveAndClose(() => reconcileWallet(content.walletId, actualBalance, { date, note }), message)
              }}
              onCancel={onClose}
              onDirtyChange={handleDirtyChange}
            />
          )
        }
        if (content?.type === 'withdrawSavings') {
          const goal = savings.find((entry) => entry.id === content.savingsId) || null
          return (
            <WithdrawFromSavingsForm
              goal={goal}
              wallets={walletBalances}
              onWithdraw={async (withdrawal) => {
                const goalCurrency = goal?.currency || 'PHP'
                await saveAndClose(
                  () => withdrawFromSavings(withdrawal),
                  `Withdrew ${formatCurrency(withdrawal.amount, goalCurrency)} from ${goal?.goal || 'your goal'}`
                )
              }}
              onCancel={onClose}
              onDirtyChange={handleDirtyChange}
            />
          )
        }
        if (content?.type === 'editInvestment') {
          return isPro ? (
            <InvestmentForm
              editingInvestment={content.investment}
              onUpdateInvestment={async (id, updates) => {
                await saveAndClose(() => updateInvestment(id, updates), 'Investment updated')
              }}
              onCancelEdit={onClose}
            />
          ) : null
        }
        if (['importMapping', 'importData', 'importResult'].includes(content?.type)) {
          return (
            <ImportWizardSheet
              sheetState={content}
              onChangeSheet={onChangeContent}
              onClose={onClose}
              onNotice={onNotice}
              existing={{
                wallets: walletBalances,
                categories,
                incomes,
                expenses,
                transfers,
                investments
              }}
              actions={{
                addWallet,
                addCategory,
                addIncome,
                addExpense,
                addTransfer,
                addInvestment
              }}
              isPro={isPro}
              lastImportBatch={lastImportBatch}
              setLastImportBatch={setLastImportBatch}
              onUndoImport={onUndoImport}
            />
          )
        }
        return null
    }
  }

  return (
    <>
      <div className="bottom-sheet-backdrop open" onClick={guardedClose} />
      <div
        className="bottom-sheet open"
        role="dialog"
        aria-modal="true"
        aria-label={content ? undefined : 'Pitaka action sheet'}
        aria-labelledby={content ? 'bottom-sheet-title' : undefined}
        tabIndex={-1}
        ref={sheetRef}
      >
        <div className="bottom-sheet-handle" />
        {content && (
          <div className="bottom-sheet-header">
            <h2 id="bottom-sheet-title">{title}</h2>
            <button type="button" className="bottom-sheet-close" onClick={guardedClose} aria-label="Close sheet">
              <span aria-hidden="true">&times;</span>
            </button>
          </div>
        )}
        <Suspense fallback={<SectionFallback label="Loading tools..." compact />}>
          {renderContent()}
        </Suspense>
      </div>
    </>
  )
}
