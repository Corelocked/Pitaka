import { formatCurrency } from '../utils/currency'

const DONUT_COLORS = [
  'var(--primary-color, #0b6673)',
  'var(--income-color, #18794e)',
  '#c78b2a',
  'var(--expense-color, #b53b35)',
  '#5a67d8',
  '#7c8ea0'
]

/**
 * Hand-rolled accessible SVG donut chart for category spending breakdown.
 */
export function SpendingDonutChart({ items = [], total = 0, currency = 'PHP', onSelectCategory }) {
  if (!items.length || total <= 0) return null

  const size = 132
  const strokeWidth = 18
  const radius = (size - strokeWidth) / 2
  const circumference = 2 * Math.PI * radius
  const segments = items.reduce((acc, item, index) => {
    const fraction = Math.max(item.amount / total, 0)
    const length = fraction * circumference
    const prevCumulative = acc.length ? acc[acc.length - 1].cumulativeEnd : 0
    const offset = -prevCumulative * circumference
    acc.push({
      ...item,
      color: DONUT_COLORS[index % DONUT_COLORS.length],
      length,
      offset,
      share: fraction * 100,
      cumulativeEnd: prevCumulative + fraction
    })
    return acc
  }, [])

  return (
    <div className="finance-donut-wrap">
      <svg
        className="finance-donut-svg"
        width={size}
        height={size}
        viewBox={`0 0 ${size} ${size}`}
        role="img"
        aria-label={`Spending breakdown totaling ${formatCurrency(total, currency)}`}
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke="var(--surface-muted, rgba(128,128,128,0.16))"
          strokeWidth={strokeWidth}
        />
        {segments.map((seg) => (
          <circle
            key={seg.key}
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={seg.color}
            strokeWidth={strokeWidth}
            strokeDasharray={`${Math.max(seg.length - 1.5, 0)} ${circumference}`}
            strokeDashoffset={seg.offset}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            style={{ cursor: onSelectCategory ? 'pointer' : 'default' }}
            onClick={() => onSelectCategory?.(seg.name)}
          >
            <title>{`${seg.name}: ${formatCurrency(seg.amount, currency)} (${seg.share.toFixed(0)}%)`}</title>
          </circle>
        ))}
        <text
          x="50%"
          y="46%"
          textAnchor="middle"
          className="finance-donut-label"
        >
          Total
        </text>
        <text
          x="50%"
          y="60%"
          textAnchor="middle"
          className="finance-donut-value"
        >
          {formatCurrency(total, currency)}
        </text>
      </svg>
    </div>
  )
}

/**
 * Hand-rolled accessible 6-month Income vs. Expense grouped bar chart.
 */
export function CashFlowTrendChart({ months = [], currency = 'PHP' }) {
  if (!months.length) return null

  const maxVal = Math.max(1, ...months.flatMap((m) => [m.income, m.expense]))
  const width = 360
  const height = 140
  const padTop = 10
  const padBottom = 24
  const plotH = height - padTop - padBottom
  const groupW = width / months.length
  const barW = Math.min(16, (groupW - 14) / 2)

  return (
    <div className="finance-trend-chart">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="finance-trend-svg"
        role="img"
        aria-label={`6-month income and expense trend in ${currency}`}
      >
        {[0.25, 0.5, 0.75, 1].map((step) => {
          const y = padTop + plotH * (1 - step)
          return (
            <line
              key={step}
              x1={0}
              x2={width}
              y1={y}
              y2={y}
              stroke="var(--border-color, rgba(128,128,128,0.18))"
              strokeOpacity="0.35"
              strokeDasharray="3 3"
            />
          )
        })}

        {months.map((m, idx) => {
          const cx = idx * groupW + groupW / 2
          const incH = Math.max((m.income / maxVal) * plotH, m.income > 0 ? 3 : 0)
          const expH = Math.max((m.expense / maxVal) * plotH, m.expense > 0 ? 3 : 0)
          return (
            <g key={m.monthKey}>
              <rect
                x={cx - barW - 2}
                y={padTop + plotH - incH}
                width={barW}
                height={incH}
                rx={4}
                className="trend-bar-income"
              >
                <title>{`${m.label} Income: ${formatCurrency(m.income, currency)}`}</title>
              </rect>
              <rect
                x={cx + 2}
                y={padTop + plotH - expH}
                width={barW}
                height={expH}
                rx={4}
                className="trend-bar-expense"
              >
                <title>{`${m.label} Expenses: ${formatCurrency(m.expense, currency)}`}</title>
              </rect>
              <text
                x={cx}
                y={height - 6}
                textAnchor="middle"
                className="trend-axis-label"
              >
                {m.label}
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}

/**
 * Hand-rolled accessible SVG sparkline for Net Worth history snapshots.
 */
export function NetWorthSparkline({ snapshots = [] }) {
  if (snapshots.length < 2) return null

  const values = snapshots.map((s) => Number(s.total || 0))
  const minVal = Math.min(...values)
  const maxVal = Math.max(...values)
  const range = maxVal - minVal || 1
  const width = 320
  const height = 88
  const padX = 12
  const padY = 12
  const plotW = width - padX * 2
  const plotH = height - padY * 2

  const points = snapshots.map((s, idx) => {
    const x = padX + (idx / (snapshots.length - 1)) * plotW
    const y = padY + plotH - ((Number(s.total || 0) - minVal) / range) * plotH
    return { x, y, snapshot: s }
  })

  const linePath = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ')
  const areaPath = `${linePath} L ${points[points.length - 1].x.toFixed(1)} ${(height - padY).toFixed(1)} L ${points[0].x.toFixed(1)} ${(height - padY).toFixed(1)} Z`

  const first = values[0]
  const last = values[values.length - 1]
  const delta = last - first
  const currency = snapshots[snapshots.length - 1]?.currency || 'PHP'

  return (
    <div className="finance-sparkline-wrap">
      <div className="finance-sparkline-header">
        <span>{snapshots[0].monthKey} → {snapshots[snapshots.length - 1].monthKey}</span>
        <span className={`finance-delta-pill ${delta >= 0 ? 'is-positive' : 'is-negative'}`}>
          {delta >= 0 ? '+' : '−'}{formatCurrency(Math.abs(delta), currency)}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="finance-sparkline-svg"
        role="img"
        aria-label={`Net worth trend from ${formatCurrency(first, currency)} to ${formatCurrency(last, currency)}`}
      >
        <path d={areaPath} className="sparkline-area" />
        <path d={linePath} fill="none" className="sparkline-line" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
        {points.map((p) => (
          <circle key={p.snapshot.id || p.snapshot.monthKey} cx={p.x} cy={p.y} r="3.5" className="sparkline-dot">
            <title>{`${p.snapshot.monthKey}: ${formatCurrency(p.snapshot.total, p.snapshot.currency)}`}</title>
          </circle>
        ))}
      </svg>
    </div>
  )
}
