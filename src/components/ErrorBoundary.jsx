import { Component } from 'react'
import { reportAppError } from '../utils/errorReporting'

function renderDefaultFallback(onGoHome) {
  return (
    <div className="mobile-content page-shell">
      <div className="card error-boundary-card" role="alert">
        <h2>Something went wrong on this screen</h2>
        <p>Your data is safe. Go back to Home or reload the app to try again.</p>
        <div className="error-boundary-actions">
          {onGoHome && (
            <button type="button" className="btn btn-primary" onClick={onGoHome}>Go to Home</button>
          )}
          <button type="button" className="btn btn-secondary" onClick={() => window.location.reload()}>Reload</button>
        </div>
      </div>
    </div>
  )
}

/**
 * Catches render errors (including failed lazy chunk loads) below it so the rest of the
 * app stays usable. Props:
 * - scope: label used for error reporting
 * - fallback: ({ error, reset }) => ReactNode; defaults to a "Something went wrong" card
 * - resetKey: when it changes the boundary clears its error (e.g. the current view)
 * - onGoHome: optional handler for the default fallback's "Go to Home" button
 */
export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props)
    this.state = { error: null, resetKey: props.resetKey }
    this.reset = this.reset.bind(this)
  }

  static getDerivedStateFromError(error) {
    return { error }
  }

  static getDerivedStateFromProps(props, state) {
    if (props.resetKey !== state.resetKey) {
      return { error: null, resetKey: props.resetKey }
    }
    return null
  }

  componentDidCatch(error, info) {
    reportAppError(this.props.scope || 'render', error, { componentStack: info?.componentStack || '' })
  }

  reset() {
    this.setState({ error: null })
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    const { fallback, onGoHome } = this.props
    if (typeof fallback === 'function') return fallback({ error, reset: this.reset })
    return renderDefaultFallback(onGoHome ? () => { this.reset(); onGoHome() } : null)
  }
}
