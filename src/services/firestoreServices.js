// On-demand access to firebaseService.js, so signed-out pages never download Firestore.
let services = null
let pending = null

export function loadFirestoreServices() {
  if (!pending) {
    pending = import('./firebaseService')
      .then((module) => {
        services = module
        return module
      })
      .catch((err) => {
        pending = null
        throw err
      })
  }
  return pending
}

// Same methods as the real service. Subscriptions return their unsubscribe function synchronously,
// so callers must await loadFirestoreServices() first; other calls are async and load it themselves.
function lazyService(name) {
  return new Proxy({}, {
    get: (_, method) => (...args) => {
      if (services) return services[name][method](...args)
      if (String(method).startsWith('subscribe')) {
        throw new Error(`${name}.${String(method)} was called before Firestore loaded`)
      }
      return loadFirestoreServices().then((module) => module[name][method](...args))
    }
  })
}

export const incomeService = lazyService('incomeService')
export const recurringIncomeService = lazyService('recurringIncomeService')
export const expenseService = lazyService('expenseService')
export const savingsService = lazyService('savingsService')
export const categoryService = lazyService('categoryService')
export const budgetService = lazyService('budgetService')
export const walletService = lazyService('walletService')
export const transferService = lazyService('transferService')
export const investmentService = lazyService('investmentService')
export const subscriptionService = lazyService('subscriptionService')
export const netWorthSnapshotService = lazyService('netWorthSnapshotService')
export const userSettingsService = lazyService('userSettingsService')
export const userProfileService = lazyService('userProfileService')
