// Firestore is the largest part of the Firebase SDK and only signed-in users need it. Keep it out of
// the startup path: reach it through services/firestoreServices.js, never with a static import there.
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager
} from 'firebase/firestore'
import app from './firebase'

export const db = typeof window !== 'undefined'
  ? initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager()
      })
    })
  : getFirestore(app)
