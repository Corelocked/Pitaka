import React, { createContext, useCallback, useEffect, useMemo, useState } from 'react'
import { Capacitor, registerPlugin } from '@capacitor/core'
import { onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, GoogleAuthProvider, signInWithCredential, signInWithPopup, EmailAuthProvider, reauthenticateWithCredential, reauthenticateWithPopup, sendPasswordResetEmail } from 'firebase/auth'
import { auth } from '../firebase'
import { getAuthErrorMessage } from '../utils/authErrors'
import { loadFirestoreServices, userProfileService } from '../services/firestoreServices'
import { reportAppError } from '../utils/errorReporting'

const FirebaseContext = createContext()
const NativeGoogleAuth = registerPlugin('NativeGoogleAuth')
const AUTH_TIMEOUT_MS = 10000
const SUMMARY_CACHE_PREFIX = 'pitaka.summaryCache:'
const SUMMARY_CACHE_MAX_AGE_MONTHS = 2

function getStorage() {
  try {
    return typeof window === 'undefined' ? null : window.localStorage
  } catch {
    return null
  }
}

// Summary cache keys look like `pitaka.summaryCache:<uid>:<timePeriod>:<year>:<monthIndex>` (useBudget).
function clearSummaryCache(uid) {
  const storage = getStorage()
  if (!storage) return
  const prefix = uid ? `${SUMMARY_CACHE_PREFIX}${uid}:` : SUMMARY_CACHE_PREFIX
  try {
    for (const key of Object.keys(storage)) {
      if (key.startsWith(prefix)) storage.removeItem(key)
    }
  } catch {
    // Storage can be unavailable (private mode, quota); the cache is only a speed-up.
  }
}

function pruneSummaryCache(uid, now = new Date()) {
  const storage = getStorage()
  if (!storage || !uid) return
  const prefix = `${SUMMARY_CACHE_PREFIX}${uid}:`
  const currentMonth = now.getFullYear() * 12 + now.getMonth()
  try {
    for (const key of Object.keys(storage)) {
      if (!key.startsWith(prefix)) continue
      const [, year, month] = key.slice(prefix.length).split(':')
      const keyMonth = Number.parseInt(year, 10) * 12 + Number.parseInt(month, 10)
      if (!Number.isFinite(keyMonth) || currentMonth - keyMonth > SUMMARY_CACHE_MAX_AGE_MONTHS) storage.removeItem(key)
    }
  } catch {
    // Ignore storage failures.
  }
}

export function FirebaseProvider({ children }) {
  const [user, setUser] = useState(null)
  const [userProfile, setUserProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [authResolved, setAuthResolved] = useState(false)
  const [error, setError] = useState(null)
  const [accountDeleting, setAccountDeleting] = useState(false)
  const [connectionSlow, setConnectionSlow] = useState(false)

  // Firebase authentication
  useEffect(() => {
    let unsubscribeProfile = null
    let generation = 0
    let authTimeout = null

    // A slow network must never look like a lost session: stop the spinner and, if Firebase already
    // restored a user, flag the slow connection instead of signing them out. Firestore keeps serving
    // cached data and the profile fills in whenever it arrives.
    const armAuthTimeout = () => {
      clearTimeout(authTimeout)
      authTimeout = setTimeout(() => {
        authTimeout = null
        setLoading(false)
        setAuthResolved(true)
        if (auth.currentUser) setConnectionSlow(true)
      }, AUTH_TIMEOUT_MS)
    }
    const clearAuthTimeout = () => {
      clearTimeout(authTimeout)
      authTimeout = null
    }

    armAuthTimeout()

    const unsubscribe = onAuthStateChanged(auth, (user) => {
      const currentGeneration = ++generation
      unsubscribeProfile?.()
      unsubscribeProfile = null
      setUserProfile(null)
      setAuthResolved(true)

      if (user) {
        setUser(user)
        setError(null)
        pruneSummaryCache(user.uid)
        // A sign-in after the startup timer already fired gets its own slow-connection timer.
        if (!authTimeout) armAuthTimeout()

        // Subscribe first: the snapshot is served from the offline cache, so returning users get in
        // without waiting on the network. A missing doc (fresh signup) arrives as null; the plan
        // stays basic until ensureUserProfile creates it and the snapshot fires again.
        // If Firestore cannot be downloaded, the slow-connection timer ends the loading screen and
        // useBudget shows the error.
        loadFirestoreServices().then(() => {
          if (currentGeneration !== generation) return undefined
          unsubscribeProfile = userProfileService.subscribeToUserProfile(user.uid, (profile) => {
            if (currentGeneration !== generation) return
            clearAuthTimeout()
            setConnectionSlow(false)
            setUserProfile(profile)
            setLoading(false)
          })
          return userProfileService.ensureUserProfile(user)
        }).catch((err) => {
          if (currentGeneration !== generation) return
          reportAppError('auth.ensureUserProfile', err)
        })
      } else {
        clearAuthTimeout()
        setConnectionSlow(false)
        setUser(null)
        setUserProfile(null)
        setLoading(false)
      }
    })

    return () => {
      generation++
      clearAuthTimeout()
      unsubscribeProfile?.()
      unsubscribe()
    }
  }, [])

  const login = useCallback(async (email, password) => {
    try {
      setError(null)
      setLoading(true)
      await signInWithEmailAndPassword(auth, email, password)
    } catch (err) {
      console.error('Auth login error:', err)
      const msg = getAuthErrorMessage(err)
      setError(msg)
      setLoading(false)
      throw err
    }
  }, [])

  const signup = useCallback(async (email, password) => {
    try {
      setError(null)
      setLoading(true)
      await createUserWithEmailAndPassword(auth, email, password)
    } catch (err) {
      console.error('Auth signup error:', err)
      const msg = getAuthErrorMessage(err)
      setError(msg)
      setLoading(false)
      throw err
    }
  }, [])

  const logout = useCallback(async () => {
    try {
      setError(null)
      // Cached balances are personal: drop them for every account on this device. Cleared again
      // after signOut in case a summary was written while the sign-out was in flight.
      clearSummaryCache()
      await signOut(auth)
      clearSummaryCache()
      if (Capacitor.getPlatform() === 'android') {
        await NativeGoogleAuth.signOut().catch(() => {})
      }
    } catch (err) {
      console.error('Auth logout error:', err)
      const msg = getAuthErrorMessage(err)
      setError(msg)
      throw err
    }
  }, [])

  const googleSignIn = useCallback(async () => {
    try {
      setError(null)
      setLoading(true)
      if (Capacitor.getPlatform() === 'android') {
        const { idToken } = await NativeGoogleAuth.signIn()
        const credential = GoogleAuthProvider.credential(idToken)
        await signInWithCredential(auth, credential)
      } else {
        const provider = new GoogleAuthProvider()
        await signInWithPopup(auth, provider)
      }
    } catch (err) {
      console.error('Auth googleSignIn error:', err)
      const msg = getAuthErrorMessage(err)
      setError(msg)
      setLoading(false)
      throw err
    }
  }, [])

  const isPro = userProfile?.plan === 'pro' || userProfile?.tags?.includes?.('pro')

  const resetPassword = useCallback((email) => sendPasswordResetEmail(auth, email.trim()), [])

  const deleteAccount = useCallback(async (password) => {
    if (!user || accountDeleting) return
    setAccountDeleting(true)
    try {
      if (user.providerData.some((provider) => provider.providerId === 'password')) {
        await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password))
      } else if (Capacitor.getPlatform() === 'android') {
        const { idToken } = await NativeGoogleAuth.signIn()
        await reauthenticateWithCredential(user, GoogleAuthProvider.credential(idToken))
      } else {
        await reauthenticateWithPopup(user, new GoogleAuthProvider())
      }
      const base = import.meta.env.VITE_ACCOUNT_API_BASE || import.meta.env.VITE_BILLING_API_BASE || (Capacitor.isNativePlatform() ? 'https://pitaka-sigma.vercel.app/api' : '/api')
      const response = await fetch(`${base.replace(/\/$/, '')}/account/delete`, { method: 'POST', headers: { Authorization: `Bearer ${await user.getIdToken(true)}` } })
      const result = await response.json().catch(() => ({}))
      if (!response.ok || !result.ok) throw new Error(result.error || 'Account deletion is temporarily unavailable. Please try again later.')
      clearSummaryCache(user.uid)
      for (const key of ['pitaka.themePreferences', 'pitaka.dashboardLayouts']) {
        try { const preferences = JSON.parse(localStorage.getItem(key) || '{}'); delete preferences[user.uid]; localStorage.setItem(key, JSON.stringify(preferences)) } catch { localStorage.removeItem(key) }
      }
      await logout()
    } catch (err) {
      if (err.code?.startsWith('auth/')) throw new Error(getAuthErrorMessage(err))
      throw err
    } finally {
      setAccountDeleting(false)
    }
  }, [user, accountDeleting, logout])

  const value = useMemo(() => ({
    user,
    userProfile,
    loading,
    authResolved,
    error,
    login,
    signup,
    logout,
    googleSignIn,
    resetPassword,
    deleteAccount,
    accountDeleting,
    connectionSlow,
    isAuthenticated: !!user,
    isPro
  }), [user, userProfile, loading, authResolved, error, login, signup, logout, googleSignIn, resetPassword, deleteAccount, accountDeleting, connectionSlow, isPro])

  return (
    <FirebaseContext.Provider value={value}>
      {children}
    </FirebaseContext.Provider>
  )
}

export { FirebaseContext }
