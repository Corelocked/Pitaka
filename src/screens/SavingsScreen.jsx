import PageSummary from '../components/PageSummary'
import { TrendUpIcon } from '../components/Icons'
import { formatCurrency } from '../utils/currency'
import { formatLocalDate } from '../utils/date'
import { buildSavingsPlan } from '../utils/savingsPlan'

export default function SavingsScreen({
  savings = [],
  featuredSavings = [],
  totalSavingsSummary,
  confirm,
  onNewGoal,
  onFundGoal,
  onWithdrawGoal,
  onEditGoal,
  onDeleteGoal,
  onNotice
}) {
  return (
    <div className="mobile-content page-shell">
      <PageSummary
        title="Savings goals"
        description="Give your plans a goal and build your savings, one contribution at a time."
        stats={[
          { label: 'Savings goals', value: savings.length },
          { label: 'Reserved', value: totalSavingsSummary }
        ]}
      />

      <div className="card savings-overview-card">
        <div className="card-header">
          <div>
            <h3 className="card-title"><TrendUpIcon size={18} /> Savings goals</h3>
            <p className="card-subtitle">{savings.length} active goal{savings.length === 1 ? '' : 's'}</p>
          </div>
          <div className="savings-actions">
            <button onClick={onNewGoal} className="btn btn-primary">
              + New goal
            </button>
          </div>
          <div className="savings-summary-amount">
            {totalSavingsSummary}
          </div>
        </div>

        {featuredSavings.length > 0 ? (
          <div className="savings-goals-stack">
            {featuredSavings.map((goal) => {
              const plan = buildSavingsPlan(goal)
              return (
                <div key={goal.id} className="card savings-detail-card">
                  <div className="savings-detail-top">
                    <div>
                      <div className="savings-goal-name">{goal.goal}</div>
                      <div className="savings-goal-meta">
                        {formatCurrency(goal.currentAmount, goal.currency)} saved of {formatCurrency(goal.targetAmount, goal.currency)}
                      </div>
                    </div>
                    <div className="savings-goal-percent">{goal.progress.toFixed(0)}%</div>
                  </div>

                  <div
                    className="savings-goal-track"
                    role="progressbar"
                    aria-label={`${goal.goal} progress`}
                    aria-valuenow={Math.round(goal.progress)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div className="savings-goal-fill" style={{ width: `${goal.progress}%` }} />
                  </div>

                  <div className="savings-detail-bottom">
                    <div className="savings-goal-timeline">
                      {goal.targetDate
                        ? `Target date: ${formatLocalDate(goal.targetDate, { month: 'long', day: 'numeric', year: 'numeric' }, 'en-US')}`
                        : 'No target date set'}
                      {plan.monthlyNeeded != null && plan.remaining > 0 && (
                        <span className="savings-goal-pace">
                          {' '}· Save {formatCurrency(plan.monthlyNeeded, goal.currency)}/mo
                        </span>
                      )}
                    </div>
                    <div className="savings-goal-remaining">
                      {formatCurrency(Math.max(goal.targetAmount - goal.currentAmount, 0), goal.currency)} left
                    </div>
                  </div>

                  <div className="savings-card-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() => onFundGoal(goal.id)}
                    >
                      Add funds
                    </button>
                    {onWithdrawGoal && goal.currentAmount > 0 && (
                      <button
                        type="button"
                        className="btn btn-secondary"
                        aria-label={`Withdraw from ${goal.goal}`}
                        onClick={() => onWithdrawGoal(goal.id)}
                      >
                        Withdraw
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => onEditGoal(savings.find((entry) => entry.id === goal.id) || goal)}
                    >
                      Edit goal
                    </button>
                    <button
                      type="button"
                      className="btn danger savings-delete-btn"
                      onClick={async () => {
                        const ok = await confirm({
                          title: 'Delete savings goal',
                          description: `Delete "${goal.goal}"? Money moved into this goal from your accounts goes back to those accounts, and withdrawals from it are removed too. This action cannot be undone.`,
                          confirmText: 'Delete',
                          cancelText: 'Cancel'
                        })

                        if (ok) {
                          try {
                            await onDeleteGoal(goal.id)
                            onNotice?.('Savings goal deleted')
                          } catch (err) {
                            onNotice?.(err?.message || 'Could not delete savings goal')
                          }
                        }
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="card">
            <div className="empty-state">
              <div className="empty-state-icon"><TrendUpIcon size={56} /></div>
              <div className="empty-state-title">No savings goals yet</div>
              <div className="empty-state-description">
                Create a goal and start funding it to watch your progress build on the dashboard.
              </div>
              <button className="btn btn-primary" onClick={onNewGoal}>
                Create a goal
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
