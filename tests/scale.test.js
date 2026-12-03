import assert from 'node:assert/strict'
import test from 'node:test'
import { scaleFactor, scaleRecipe, formatAmount } from '../src/lib/scale.js'

const recipe = (overrides = {}) => ({
  id: 'r',
  name: 'Recipe',
  servings: 2,
  ingredients: [],
  extras: [],
  ...overrides
})

test('scaleFactor doubles, halves, and holds', () => {
  assert.equal(scaleFactor(2, 4), 2)
  assert.equal(scaleFactor(4, 2), 0.5)
  assert.equal(scaleFactor(2, 2), 1)
})

test('scaleRecipe scales non-optional amounts', () => {
  const input = recipe({
    servings: 2,
    ingredients: [{ id: 'rice', amount: 200, unit: 'g' }],
    extras: [{ id: 'oil', amount: 1, unit: 'tbsp' }]
  })
  const scaled = scaleRecipe(input, 4)
  assert.equal(scaled.ingredients[0].amount, 400)
  assert.equal(scaled.extras[0].amount, 2)
})

test('scaleRecipe leaves optional lines untouched', () => {
  const input = recipe({
    servings: 2,
    ingredients: [
      { id: 'salt', amount: 1, unit: 'taste' },
      { id: 'spring-onion', amount: 1, unit: 'piece', optional: true },
      { id: 'rice', amount: 200, unit: 'g' }
    ]
  })
  const scaled = scaleRecipe(input, 4)
  assert.equal(scaled.ingredients[0].amount, 1)
  assert.equal(scaled.ingredients[1].amount, 1)
  assert.equal(scaled.ingredients[2].amount, 400)
})

test('scaleRecipe does not mutate the input', () => {
  const input = recipe({ ingredients: [{ id: 'rice', amount: 200, unit: 'g' }] })
  const snapshot = JSON.parse(JSON.stringify(input))
  scaleRecipe(input, 6)
  assert.deepEqual(input, snapshot)
})

test('scaleRecipe with same servings returns same amounts', () => {
  const input = recipe({ servings: 3, ingredients: [{ id: 'rice', amount: 300, unit: 'g' }] })
  const scaled = scaleRecipe(input, 3)
  assert.equal(scaled.ingredients[0].amount, 300)
})

test('formatAmount renders counts, fractions, mass, and taste', () => {
  assert.equal(formatAmount(1.5, 'piece'), '1½')
  assert.equal(formatAmount(3, 'g'), '3')
  assert.equal(formatAmount(250, 'ml'), '250')
  assert.equal(formatAmount(0.5, 'taste'), '')
  assert.equal(formatAmount(0.5, 'piece'), '½')
  assert.equal(formatAmount(2.33, 'g'), '2.33')
})
