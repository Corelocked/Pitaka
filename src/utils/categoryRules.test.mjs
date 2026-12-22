import assert from 'node:assert/strict'
import { suggestCategory } from './categoryRules.js'

const categories = [{ name: 'Food' }, { name: 'Transport' }, { name: 'Subscription' }]

assert.equal(suggestCategory('Weekly groceries', categories), 'Food')
assert.equal(suggestCategory('Grab ride home', categories), 'Transport')
assert.equal(suggestCategory('Spotify Premium', categories), 'Subscription')
assert.equal(suggestCategory('Mystery charge', categories), '')

const descriptiveCategories = [{ name: 'Food & groceries' }, { name: 'Health & Wellness' }, { name: 'Home Utilities' }]
assert.equal(suggestCategory('Jollibee lunch', descriptiveCategories), 'Food & groceries')
assert.equal(suggestCategory('Mercury Drug vitamins', descriptiveCategories), 'Health & Wellness')
assert.equal(suggestCategory('Meralco bill', descriptiveCategories), 'Home Utilities')

console.log('categoryRules tests passed')
