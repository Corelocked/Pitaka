import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './MobileApp.css'
import ModernApp from './ModernApp.jsx'
import './Redesign.css'
import './FinanceWorkspace.css'
import { FirebaseProvider } from './contexts/FirebaseContext.jsx'
import { ConfirmProvider } from './contexts/ConfirmContext'
import { SpeedInsights } from '@vercel/speed-insights/react'
import { Analytics } from '@vercel/analytics/react'
import ErrorBoundary from './components/ErrorBoundary'
import { reportAppError } from './utils/errorReporting'

const CHUNK_RELOAD_KEY = 'pitaka.chunkReload'
const CHUNK_RELOAD_WINDOW_MS = 30000

if (typeof window !== 'undefined') {
  window.addEventListener('error', (event) => {
    reportAppError('global', event.error || event.message, { source: event.filename, line: event.lineno })
  })
  window.addEventListener('unhandledrejection', (event) => {
    reportAppError('global', event.reason, { type: 'unhandledrejection' })
  })
  // A deploy replaced the hashed chunks this page references: reload once to pick up the new build.
  // If it fails again within 30 s, let the error reach the error boundaries instead of looping.
  window.addEventListener('vite:preloadError', (event) => {
    let lastReload = 0
    try { lastReload = Number(window.sessionStorage.getItem(CHUNK_RELOAD_KEY)) || 0 } catch { /* ignore */ }
    if (Date.now() - lastReload < CHUNK_RELOAD_WINDOW_MS) {
      reportAppError('chunk.load', event.payload, { reloaded: true })
      return
    }
    event.preventDefault()
    try { window.sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now())) } catch { /* ignore */ }
    window.location.reload()
  })
}

// Root fallback: plain markup with inline styles, so it renders even if app context or CSS failed.
function renderRootFallback() {
  return (
    <div role="alert" style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, background: '#f2f5f7', color: '#1b1c1c', fontFamily: 'Inter, system-ui, sans-serif' }}>
      <div style={{ maxWidth: 420, padding: 24, borderRadius: 12, background: '#ffffff', boxShadow: '0 8px 24px rgba(11, 102, 115, 0.08)' }}>
        <h1 style={{ margin: '0 0 8px', fontSize: 20, fontFamily: 'Manrope, Inter, system-ui, sans-serif' }}>Pitaka hit a problem</h1>
        <p style={{ margin: '0 0 16px', lineHeight: 1.5, color: '#414941' }}>Your data is safe. Reload to try again.</p>
        <button type="button" onClick={() => window.location.reload()} style={{ minHeight: 44, padding: '0 20px', border: 'none', borderRadius: 8, background: '#07515c', color: '#ffffff', fontWeight: 600, cursor: 'pointer' }}>Reload</button>
      </div>
    </div>
  )
}

// Prevent mouse wheel from changing focused number inputs by blurring them.
if (typeof window !== 'undefined') {
  window.addEventListener('wheel', () => {
    const el = document.activeElement
    if (el && el.tagName === 'INPUT' && el.type === 'number') {
      // remove focus so wheel scrolls the page instead of changing the input value
      try { el.blur() } catch { /* ignore */ }
    }
  }, { passive: true })
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary scope="root" fallback={renderRootFallback}>
      <FirebaseProvider>
        <ConfirmProvider>
          <ModernApp />
          <Analytics />
          <SpeedInsights />
        </ConfirmProvider>
      </FirebaseProvider>
    </ErrorBoundary>
  </StrictMode>,
)

if (import.meta.env.PROD && typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js')
      .catch(() => {
        // Offline installation is optional; the app still works without it.
      })
  })
} else if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.getRegistrations().then((registrations) => {
    registrations.forEach((registration) => registration.unregister())
  })
  caches.keys().then((keys) => {
    keys.filter((key) => key.startsWith('pitaka-')).forEach((key) => caches.delete(key))
  })
}
