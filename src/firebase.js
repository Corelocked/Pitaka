// Firebase configuration and initialization
import { initializeApp } from 'firebase/app'
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager
} from 'firebase/firestore'
import { getAuth } from 'firebase/auth'

// Firebase configuration - Replace with your actual config from Firebase Console
const firebaseConfig = {
  apiKey: 'AIzaSyBpi8nmC4BhYYNkQl3cWnaJsaFDIrx-DFA',
  authDomain: 'budgetbook-5b9c3.firebaseapp.com',
  projectId: 'budgetbook-5b9c3',
  storageBucket: 'budgetbook-5b9c3.firebasestorage.app',
  messagingSenderId: '481451551366',
  appId: '1:481451551366:web:d2744036a9133ababfbf07',
  measurementId: 'G-0KXJQVMW7Q'
}

// Initialize Firebase
const app = initializeApp(firebaseConfig)

if (typeof window !== 'undefined') {
  // Analytics is not needed to show the app, so it loads after the page has finished loading.
  const startAnalytics = () => {
    import('firebase/analytics')
      .then(async ({ getAnalytics, isSupported }) => {
        if (await isSupported()) getAnalytics(app)
      })
      .catch(() => {
        // Ignore analytics startup failures in unsupported environments like native WebViews.
      })
  }
  if (document.readyState === 'complete') startAnalytics()
  else window.addEventListener('load', startAnalytics, { once: true })
}

// Initialize Firebase services
export const db = typeof window !== 'undefined'
  ? initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager()
      })
    })
  : getFirestore(app)
export const auth = getAuth(app)

export default app
