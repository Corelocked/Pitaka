import { lazy, useState } from 'react'
import PageSummary from '../components/PageSummary'
import { CategoryIcon, ChartIcon, ChevronRightIcon } from '../components/Icons'
import { STARTER_CATEGORIES } from '../hooks/useBudget'

const BudgetManager = lazy(() => import('../components/BudgetManager'))
const CategoryTable = lazy(() => import('../components/CategoryTable'))

export default function CategoriesScreen({
  selectedBudgetMonthKey,
  categories = [],
  categoryBudgets = [],
  onSaveBudget,
  onDeleteBudget,
  onCopyPreviousMonth,
  onOpenCategorySheet,
  onDeleteCategory,
  onBulkDeleteCategories,
  onAddStarterCategories,
  repeatBudgets = true,
  onRepeatBudgetsChange,
  onNotice
}) {
  const [addingStarters, setAddingStarters] = useState(false)
  const [starterError, setStarterError] = useState('')
  const hasNoCategories = !categories.some((item) => item?.name && item.name !== 'Uncategorized')

  const addStarters = async () => {
    if (addingStarters || !onAddStarterCategories) return
    setAddingStarters(true)
    setStarterError('')
    try {
      const added = await onAddStarterCategories()
      if (added > 0) onNotice?.(`Added ${added} starter categor${added === 1 ? 'y' : 'ies'}`)
    } catch (err) {
      setStarterError(err?.message || 'Could not add the starter categories. Please try again.')
    } finally {
      setAddingStarters(false)
    }
  }

  return (
    <div className="mobile-content page-shell">
      <PageSummary
        title="Categories"
        description="Plan your monthly spending, then see what is left in each category."
        stats={[
          { label: 'Categories', value: categories.length },
          { label: 'Budgets set', value: categoryBudgets.filter((entry) => entry.hasBudget).length }
        ]}
      />

      {hasNoCategories && (
        <section className="card category-starter-card" aria-labelledby="category-starter-title">
          <h3 className="card-title" id="category-starter-title"><CategoryIcon size={18} /> Start with categories</h3>
          <p className="card-subtitle">
            Categories sort your spending and power your budgets. Add a ready-made set for everyday Filipino expenses, or make your own.
          </p>
          <ul className="category-starter-list" aria-label="Starter categories">
            {STARTER_CATEGORIES.map((item) => <li key={item.key}>{item.name}</li>)}
          </ul>
          {starterError && <p className="form-error" role="alert">{starterError}</p>}
          <div className="category-empty-offer-actions">
            {onAddStarterCategories && (
              <button type="button" className="btn btn-primary" disabled={addingStarters} onClick={addStarters}>
                {addingStarters ? 'Adding…' : 'Add starter categories'}
              </button>
            )}
            <button type="button" className="btn btn-secondary" onClick={() => onOpenCategorySheet()}>
              + New category
            </button>
          </div>
        </section>
      )}

      <section className="card budget-workspace">
        <div className="card-header">
          <div>
            <h3 className="card-title"><ChartIcon size={18} /> Monthly budgets</h3>
            <p className="card-subtitle">Set monthly category limits and watch what is left for the current month.</p>
          </div>
        </div>
        <BudgetManager
          monthKey={selectedBudgetMonthKey}
          repeatBudgets={repeatBudgets}
          onRepeatBudgetsChange={onRepeatBudgetsChange}
          categories={categories}
          categoryBudgets={categoryBudgets}
          onSaveBudget={onSaveBudget}
          onDeleteBudget={onDeleteBudget}
          onCopyPreviousMonth={onCopyPreviousMonth}
        />
      </section>

      <details className="settings-preferences categories-library">
        <summary>
          <span className="summary-copy">
            <strong>Manage categories</strong>
            <span>Create, rename, and organize your spending categories</span>
          </span>
          <ChevronRightIcon size={18} className="summary-chevron" />
        </summary>
        <div className="card page-hero-card">
          <div className="card-header">
            <div>
              <h3 className="card-title"><CategoryIcon size={18} /> Categories</h3>
              <p className="card-subtitle">Create and refine the buckets that power dashboard insights and expense tracking.</p>
            </div>
            <button onClick={() => onOpenCategorySheet()} className="btn btn-primary">
              + Add category
            </button>
          </div>
          <CategoryTable
            categories={categories}
            onEditCategory={onOpenCategorySheet}
            onDeleteCategory={onDeleteCategory}
            selectable
            onBulkDelete={onBulkDeleteCategories}
          />
        </div>
      </details>
    </div>
  )
}
