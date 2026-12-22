import { Suspense, lazy } from 'react'
import SectionFallback from './SectionFallback'
import ImportWizardSheet from './ImportWizardSheet'
import { ExpenseIcon, TrendUpIcon } from './Icons'
import { getBottomSheetTitle } from '../config/appRoutes'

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
  onUndoImport
}) {
  if (!open) return null

  const {
    editingIncome,
    editingExpense,
    editingSavings,
    editingCategory,
    editingSubscription,
    editingRecurringIncome,
    walletBalances,
    categories,
    savings,
    incomes,
    expenses,
    transfers,
    investments,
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
    editRecurringIncome
  } = budget

  const title = getBottomSheetTitle(content, {
    editingIncome,
    editingExpense,
    editingCategory,
    editingSubscription,
    editingRecurringIncome
  })

  const renderContent = () => {
    if (!content) return null

    switch (content) {
      case 'addIncome':
        return (
          <IncomeForm
            onAddIncome={async (income) => {
              await addIncome(income)
              onClose('Income added')
            }}
            editingIncome={editingIncome}
            onUpdateIncome={async (income) => {
              await updateIncome(income)
              onClose('Income updated')
            }}
            onCancelEdit={() => {
              editIncome(null)
              onClose()
            }}
            wallets={walletBalances}
          />
        )

      case 'addExpense':
        return (
          <ExpenseForm
            onAddExpense={async (expense) => {
              await addExpense(expense)
              onClose('Expense added')
            }}
            editingExpense={editingExpense}
            onUpdateExpense={async (expense) => {
              await updateExpense(expense)
              onClose('Expense updated')
            }}
            onCancelEdit={() => {
              editExpense(null)
              onClose()
            }}
            categories={categories}
            wallets={walletBalances}
          />
        )

      case 'addTransfer':
        return (
          <TransferForm
            onAddTransfer={async (transfer) => {
              await addTransfer(transfer)
              onClose('Transfer recorded')
            }}
            wallets={walletBalances}
          />
        )

      case 'addWallet':
        return (
          <WalletForm
            onAddWallet={async (wallet) => {
              await addWallet(wallet)
              onClose('Account added')
            }}
          />
        )

      case 'addSavings':
        return (
          <SavingsForm
            onAddSavings={async (goal) => {
              await addSavings(goal)
              onClose('Savings goal added')
            }}
            editingSavings={editingSavings}
            onUpdateSavings={async (goal) => {
              await updateSavings(goal)
              onClose('Savings goal updated')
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
              await addCategory(category)
              onClose('Category added')
            }}
            editingCategory={editingCategory}
            onUpdateCategory={async (category) => {
              await updateCategory(category)
              onClose('Category updated')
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
              await addSubscription(subscription)
              onClose('Subscription added')
            }}
            editingSubscription={editingSubscription}
            onUpdateSubscription={async (subscription) => {
              await updateSubscription(subscription)
              onClose('Subscription updated')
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
              await addInvestment(investment)
              onClose('Investment added')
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
              await addRecurringIncome(recurringIncome)
              onClose('Income schedule added')
            }}
            editingRecurringIncome={editingRecurringIncome}
            onUpdateRecurringIncome={async (recurringIncome) => {
              await updateRecurringIncome(recurringIncome)
              onClose('Income schedule updated')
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
        if (content?.type === 'editTransfer') {
          return (
            <TransferForm
              editingTransfer={content.transfer}
              onUpdateTransfer={async (id, updates) => {
                await updateTransfer(id, updates)
                onClose('Transfer updated')
              }}
              onCancelEdit={onClose}
              wallets={walletBalances}
            />
          )
        }
        if (content?.type === 'editWallet') {
          return (
            <WalletForm
              editingWallet={content.wallet}
              onUpdateWallet={async (wallet) => {
                await updateWallet(wallet)
                onClose('Account updated')
              }}
              onCancelEdit={onClose}
            />
          )
        }
        if (content?.type === 'editSavings') {
          return (
            <SavingsForm
              editingSavings={content.savings}
              onUpdateSavings={async (goal) => {
                await updateSavings(goal)
                onClose('Savings goal updated')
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
                  await addToSavingsGoal(savingsId, amount, options)
                  onClose('Savings contribution recorded')
                }}
              />
            </div>
          )
        }
        if (content?.type === 'editInvestment') {
          return isPro ? (
            <InvestmentForm
              editingInvestment={content.investment}
              onUpdateInvestment={async (id, updates) => {
                await updateInvestment(id, updates)
                onClose('Investment updated')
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
      <div className="bottom-sheet-backdrop open" onClick={onClose} />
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
            <button type="button" className="bottom-sheet-close" onClick={onClose} aria-label="Close sheet">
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
