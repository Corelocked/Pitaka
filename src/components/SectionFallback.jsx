export default function SectionFallback({ label = 'Loading section...' }) {
  return (
    <div className="card page-hero-card" aria-live="polite">
      <div className="card-header">
        <div>
          <h3 className="card-title">{label}</h3>
          <p className="card-subtitle">Preparing the next view.</p>
        </div>
      </div>
    </div>
  )
}
