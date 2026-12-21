import { lazy } from 'react'
import PageSummary from '../components/PageSummary'
import { CategoryIcon, ChartIcon, ChevronRightIcon } from '../components/Icons'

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
  onBulkDeleteCategories
}) {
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

      <section className="card budget-workspace">
        <div className="card-header">
          <div>
            <h3 className="card-title"><ChartIcon size={18} /> Monthly budgets</h3>
            <p className="card-subtitle">Set monthly category limits and watch what is left for the current month.</p>
          </div>
        </div>
        <BudgetManager
          monthKey={selectedBudgetMonthKey}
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
