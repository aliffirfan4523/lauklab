import assert from 'node:assert/strict'
import test from 'node:test'
import { convert, familyOf, toBase } from '../src/lib/units.js'
import { matchRecipe, matchRecipes } from '../src/lib/match.js'

const pantry = (overrides = {}) => ({
  items: [],
  confirmedStaples: [],
  servings: 2,
  maxMinutes: 45,
  equipment: ['frying pan'],
  ...overrides
})

const recipe = (overrides = {}) => ({
  id: 'r',
  name: 'Recipe',
  minutes: 30,
  servings: 2,
  equipment: 'frying pan',
  ingredients: [],
  extras: [],
  ...overrides
})

test('units: families and base values', () => {
  assert.equal(familyOf('kg'), 'mass')
  assert.equal(familyOf('tbsp'), 'volume')
  assert.equal(familyOf('cloves'), 'count')
  assert.equal(familyOf('nope'), undefined)
  assert.deepEqual(toBase(0.5, 'kg'), { family: 'mass', value: 500 })
  assert.deepEqual(toBase(2, 'cup'), { family: 'volume', value: 480 })
  assert.deepEqual(toBase(3, 'eggs'), { family: 'count', value: 3 })
  assert.equal(convert(1, 'tbsp', 'ml'), 15)
  assert.equal(convert(0.5, 'kg', 'g'), 500)
  assert.equal(convert(2, 'pieces', 'eggs'), 2)
  assert.equal(convert(100, 'g', 'ml'), null)
  assert.equal(convert(1, 'g', 'bogus'), null)
})

test('mass shortage: 400 g needed, 250 g have → 150 g missing', () => {
  const result = matchRecipe(
    recipe({ ingredients: [{ id: 'cooked-rice', amount: 400, unit: 'g' }] }),
    pantry({ items: [{ id: 'cooked-rice', amount: 250, unit: 'g' }] })
  )
  assert.equal(result.status, 'extras')
  assert.deepEqual(result.shortages, [
    { id: 'cooked-rice', needed: 400, unit: 'g', have: 250, missing: 150 }
  ])
})

test('kg vs g: 0.5 kg have vs 600 g need → 100 g missing', () => {
  const result = matchRecipe(
    recipe({ ingredients: [{ id: 'rice', amount: 600, unit: 'g' }] }),
    pantry({ items: [{ id: 'rice', amount: 0.5, unit: 'kg' }] })
  )
  assert.equal(result.shortages.length, 1)
  assert.equal(result.shortages[0].missing, 100)
  assert.equal(result.shortages[0].have, 0.5)
})

test('volume: tbsp need vs ml have', () => {
  const enough = matchRecipe(
    recipe({ ingredients: [{ id: 'oil', amount: 2, unit: 'tbsp' }] }),
    pantry({ items: [{ id: 'oil', amount: 40, unit: 'ml' }] })
  )
  assert.equal(enough.status, 'ready')
  const short = matchRecipe(
    recipe({ ingredients: [{ id: 'oil', amount: 2, unit: 'tbsp' }] }),
    pantry({ items: [{ id: 'oil', amount: 10, unit: 'ml' }] })
  )
  assert.equal(short.shortages[0].missing, 1.33)
})

test('family mismatch lands in unknown and is never ready', () => {
  const result = matchRecipe(
    recipe({ ingredients: [{ id: 'eggs', amount: 3, unit: 'pieces' }] }),
    pantry({ items: [{ id: 'eggs', amount: 100, unit: 'g' }] })
  )
  assert.equal(result.status, 'extras')
  assert.deepEqual(result.shortages, [])
  assert.deepEqual(result.unknown, [
    { id: 'eggs', needed: 3, unit: 'pieces', have: 100, haveUnit: 'g' }
  ])
  assert.equal(result.coverage, 0)
})

test('missing ingredient → shortage with have 0', () => {
  const result = matchRecipe(
    recipe({ ingredients: [{ id: 'kangkung', amount: 1, unit: 'bunch' }] }),
    pantry()
  )
  assert.deepEqual(result.shortages, [
    { id: 'kangkung', needed: 1, unit: 'bunch', have: 0 }
  ])
  assert.equal(result.status, 'extras')
})

test('confirmed staple is satisfied even with no pantry entry', () => {
  const result = matchRecipe(
    recipe({
      ingredients: [
        { id: 'salt', amount: 1, unit: 'tsp' },
        { id: 'rice', amount: 400, unit: 'g' }
      ]
    }),
    pantry({
      items: [{ id: 'rice', amount: 400, unit: 'g' }],
      confirmedStaples: ['salt']
    })
  )
  assert.deepEqual(result.shortages, [])
  assert.equal(result.status, 'ready')
  assert.equal(result.coverage, 1)
})

test('a staple id that is neither present nor confirmed is a shortage', () => {
  const result = matchRecipe(
    recipe({ ingredients: [{ id: 'cooking-oil', amount: 15, unit: 'ml' }] }),
    pantry({ confirmedStaples: ['salt'] })
  )
  assert.deepEqual(result.shortages, [
    { id: 'cooking-oil', needed: 15, unit: 'ml', have: 0 }
  ])
})

test('exact match → ready with coverage 1', () => {
  const result = matchRecipe(
    recipe({ ingredients: [{ id: 'rice', amount: 400, unit: 'g' }] }),
    pantry({ items: [{ id: 'rice', amount: 400, unit: 'g' }] })
  )
  assert.equal(result.status, 'ready')
  assert.equal(result.coverage, 1)
  assert.deepEqual(result.shortages, [])
  assert.deepEqual(result.unknown, [])
  assert.deepEqual(result.blocked, [])
})

test('maxMinutes blocks the recipe', () => {
  const result = matchRecipe(
    recipe({ minutes: 60 }),
    pantry({ maxMinutes: 45 })
  )
  assert.equal(result.status, 'blocked')
  assert.deepEqual(result.blocked.map((b) => b.reason), ['maxMinutes'])
})

test('equipment blocks the recipe', () => {
  const result = matchRecipe(
    recipe({ equipment: 'oven' }),
    pantry({ equipment: ['frying pan'] })
  )
  assert.equal(result.status, 'blocked')
  assert.deepEqual(result.blocked.map((b) => b.reason), ['equipment'])
})

test('servings blocks the recipe', () => {
  const result = matchRecipe(
    recipe({ servings: 4 }),
    pantry({ servings: 2 })
  )
  assert.equal(result.status, 'blocked')
  assert.deepEqual(result.blocked.map((b) => b.reason), ['servings'])
})

test('matchRecipes sorts ready, extras, blocked, then coverage, shortages, id', () => {
  const recipes = [
    recipe({ id: 'z-blocked', minutes: 90 }),
    recipe({ id: 'b-ready' }),
    recipe({ id: 'a-extras-two', ingredients: [
      { id: 'x', amount: 1, unit: 'g' },
      { id: 'y', amount: 1, unit: 'g' }
    ] }),
    recipe({ id: 'c-extras-one', ingredients: [{ id: 'x', amount: 1, unit: 'g' }] }),
    recipe({ id: 'a-ready' })
  ]
  const sorted = matchRecipes(recipes, pantry()).map((r) => r.recipeId)
  assert.deepEqual(sorted, [
    'a-ready',
    'b-ready',
    'c-extras-one',
    'a-extras-two',
    'z-blocked'
  ])
})

test('inputs are not mutated', () => {
  const input = recipe({ ingredients: [{ id: 'rice', amount: 400, unit: 'g' }] })
  const snapshot = JSON.parse(JSON.stringify(input))
  matchRecipe(input, pantry())
  assert.deepEqual(input, snapshot)
})
