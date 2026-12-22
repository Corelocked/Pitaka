export default function SectionFallback({ label = 'Loading section...', compact = false }) {
  return (
    <div className={compact ? 'section-fallback' : 'mobile-content page-shell section-fallback'} aria-live="polite">
      <div className="card page-hero-card">
        <div className="card-header">
          <div>
            <h3 className="card-title">{label}</h3>
            <p className="card-subtitle">Preparing the next view.</p>
          </div>
        </div>
      </div>
    </div>
  )
}
