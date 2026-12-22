import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const rules = readFileSync(new URL('./firestore.rules', import.meta.url), 'utf8')

assert.match(rules, /function ownsBoth\(\)/)
assert.match(rules, /resource\.data\.userId == request\.auth\.uid/)
assert.match(rules, /request\.resource\.data\.userId == request\.auth\.uid/)
assert.match(rules, /function nonNegativeNumber\(field\)/)
assert.match(rules, /request\.resource\.data\[field\] >= 0/)
assert.match(rules, /match \/netWorthSnapshots\/\{snapshotId\}/)
assert.match(rules, /allow update: if ownsBoth\(\)/)
assert.match(rules, /request\.resource\.data\.plan == 'basic'/)
assert.match(rules, /request\.resource\.data\.tags == \[\]/)
assert.match(rules, /affectedKeys\(\)\.hasOnly\(\['email', 'displayName', 'updatedAt'\]\)/)
assert.doesNotMatch(rules, /request\.resource\.data\.plan in \['basic', 'pro'\]/)

// Synced user settings: one owner-only doc per user, id == uid
assert.match(rules, /match \/userSettings\/\{settingsUserId\}/)
const settingsBlock = rules.slice(rules.indexOf('match /userSettings/'), rules.indexOf('match /users/'))
assert.match(settingsBlock, /allow get: if signedIn\(\)\s+&& settingsUserId == request\.auth\.uid\s+&& \(resource == null \|\| resource\.data\.userId == request\.auth\.uid\)/)
assert.match(settingsBlock, /allow create: if ownsIncoming\(\) && settingsUserId == request\.auth\.uid && validUserSettingsDoc\(\)/)
assert.match(settingsBlock, /allow update: if ownsBoth\(\) && settingsUserId == request\.auth\.uid && validUserSettingsDoc\(\)/)
assert.doesNotMatch(settingsBlock, /allow (read|write)/)
assert.match(rules, /function validUserSettingsDoc\(\) \{\s+return optionalBool\('repeatBudgets'\) && optionalMap\('budgetAutoCopiedMonths'\);/)

// Transfers (including one-sided adjustments and savings withdrawals) keep non-negative amounts
const transfersBlock = rules.slice(rules.indexOf('match /transfers/'), rules.indexOf('match /investments/'))
assert.match(transfersBlock, /allow create: if ownsIncoming\(\) && validTransferDoc\(\)/)
assert.match(transfersBlock, /allow update: if ownsBoth\(\) && validTransferDoc\(\)/)
assert.match(rules, /function validTransferDoc\(\) \{\s+return validMoneyDoc\(\) && optionalString\('transferKind'\);/)
// No rule requires both wallet ids, so one-sided transfers are accepted
assert.doesNotMatch(transfersBlock, /fromWalletId|toWalletId/)
// Savings goals can never go below zero (withdrawals are rejected server-side if they would)
assert.match(rules, /nonNegativeNumber\('currentAmount'\)/)
// Wallet reconcile fields
assert.match(rules, /optionalNumber\('lastReconciledBalance'\)/)
assert.match(rules, /optionalString\('lastReconciledAt'\)/)

console.log('firestore.rules checks passed')
