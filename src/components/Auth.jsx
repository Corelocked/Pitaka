import { useState, useContext, useEffect } from 'react'
import { FirebaseContext } from '../contexts/FirebaseContext'
import Login from './Login'
import Signup from './Signup'
import { loadFirestoreServices } from '../services/firestoreServices'

// Long enough for the form to become usable first on a slow phone.
const FIRESTORE_PRELOAD_DELAY_MS = 1500

function Auth({ initialMode = 'login' }) {
  const [isLogin, setIsLogin] = useState(() => initialMode !== 'signup')
  const { login, signup, googleSignIn, resetPassword, error } = useContext(FirebaseContext)

  useEffect(() => {
    setIsLogin(initialMode !== 'signup')
  }, [initialMode])

  useEffect(() => {
    const previousTheme = document.body.dataset.theme
    const appearance = window.matchMedia('(prefers-color-scheme: dark)')
    const applySystemAppearance = () => {
      const theme = appearance.matches ? 'dark' : 'light'
      document.body.dataset.theme = theme
      document.documentElement.style.colorScheme = theme
    }

    applySystemAppearance()
    appearance.addEventListener('change', applySystemAppearance)

    return () => {
      appearance.removeEventListener('change', applySystemAppearance)
      if (previousTheme) {
        document.body.dataset.theme = previousTheme
        document.documentElement.style.colorScheme = previousTheme
      }
    }
  }, [])

  // Fetch the database code while the user types, so signing in does not wait for it.
  useEffect(() => {
    const timer = setTimeout(() => { loadFirestoreServices().catch(() => {}) }, FIRESTORE_PRELOAD_DELAY_MS)
    return () => clearTimeout(timer)
  }, [])

  const handleLogin = async (email, password) => {
    await login(email, password)
  }

  const handleSignup = async (email, password) => {
    await signup(email, password)
  }

  const handleGoogleSignIn = async () => {
    await googleSignIn()
  }

  const switchToSignup = () => setIsLogin(false)
  const switchToLogin = () => setIsLogin(true)

  if (isLogin) {
    return (
      <Login
        onLogin={handleLogin}
        onResetPassword={resetPassword}
        onGoogleSignIn={handleGoogleSignIn}
        onSwitchToSignup={switchToSignup}
        error={error}
      />
    )
  }

  return (
    <Signup
      onSignup={handleSignup}
      onSwitchToLogin={switchToLogin}
      error={error}
    />
  )
}

export default Auth
