export default function PageSummary({ title, description, stats = [] }) {
  return (
    <section className="workspace-summary" aria-label={`${title} summary`}>
      <p className="workspace-description">{description}</p>
      {stats.length > 0 && (
        <div className="workspace-summary-stats">
          {stats.map((stat) => (
            <div key={stat.label} className="workspace-stat">
              <span>{stat.label}</span>
              <strong>{stat.value}</strong>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}
