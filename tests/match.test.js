import assert from 'node:assert/strict'
import test from 'node:test'
import { convert, familyOf, toBase } from '../src/lib/units.js'
import { matchRecipe, matchRecipes, filterByHalal, filterByTags, getStapleDefaults } from '../src/lib/match.js'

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

test('family mismatch is a soft note: present ingredient still counts as ready', () => {
  const result = matchRecipe(
    recipe({ ingredients: [{ id: 'eggs', amount: 3, unit: 'pieces' }] }),
    pantry({ items: [{ id: 'eggs', amount: 100, unit: 'g' }] })
  )
  assert.equal(result.status, 'ready')
  assert.deepEqual(result.shortages, [])
  // The mismatch is surfaced for the UI but does not block cooking.
  assert.deepEqual(result.unknown, [
    { id: 'eggs', needed: 3, unit: 'pieces', have: 100, haveUnit: 'g' }
  ])
  assert.equal(result.coverage, 1)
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

test('equipment mismatch surfaces a warning but does not block', () => {
  const result = matchRecipe(
    recipe({ equipment: 'oven' }),
    pantry({ equipment: ['frying pan'] })
  )
  assert.equal(result.status, 'ready')
  assert.deepEqual(result.blocked.map((b) => b.reason), [])
  assert.deepEqual(result.equipmentWarning.map((b) => b.reason), ['equipment'])
})

test('servings no longer blocks: 4-serving recipe matches a 2-serving pantry', () => {
  const result = matchRecipe(
    recipe({ servings: 4, ingredients: [{ id: 'rice', amount: 400, unit: 'g' }] }),
    pantry({ servings: 2, items: [{ id: 'rice', amount: 400, unit: 'g' }] })
  )
  assert.equal(result.status, 'ready')
  assert.deepEqual(result.blocked.map((b) => b.reason), [])
})

test('optional line is surfaced and excluded from coverage', () => {
  const result = matchRecipe(
    recipe({
      ingredients: [
        { id: 'rice', amount: 400, unit: 'g' },
        { id: 'spring-onion', amount: 1, unit: 'piece', optional: true }
      ]
    }),
    pantry({ items: [{ id: 'rice', amount: 400, unit: 'g' }] })
  )
  assert.equal(result.status, 'ready')
  assert.equal(result.coverage, 1)
  assert.deepEqual(result.optional, [{ id: 'spring-onion', amount: 1, unit: 'piece' }])
})

test('unit taste is optional', () => {
  const result = matchRecipe(
    recipe({
      ingredients: [
        { id: 'salt', amount: 1, unit: 'taste' },
        { id: 'rice', amount: 400, unit: 'g' }
      ]
    }),
    pantry({ items: [{ id: 'rice', amount: 200, unit: 'g' }] })
  )
  assert.equal(result.status, 'extras')
  assert.equal(result.coverage, 0)
  assert.equal(result.shortages[0].id, 'rice')
  assert.deepEqual(result.optional, [{ id: 'salt', amount: 1, unit: 'taste' }])
})

test('all-optional recipe is ready with coverage 1', () => {
  const result = matchRecipe(
    recipe({
      ingredients: [
        { id: 'salt', amount: 1, unit: 'taste' },
        { id: 'chili', amount: 0, unit: 'piece' }
      ]
    }),
    pantry()
  )
  assert.equal(result.status, 'ready')
  assert.equal(result.coverage, 1)
  assert.equal(result.optional.length, 2)
})

test('coverage excludes optional lines from the denominator', () => {
  const result = matchRecipe(
    recipe({
      ingredients: [
        { id: 'a', amount: 1, unit: 'g' },
        { id: 'b', amount: 1, unit: 'g' },
        { id: 'garnish', amount: 1, unit: 'piece', optional: true }
      ]
    }),
    pantry({ items: [{ id: 'a', amount: 1, unit: 'g' }] })
  )
  // 1 of 2 required satisfied → 0.5, the optional line does not dilute.
  assert.equal(result.coverage, 0.5)
})

test('filterByHalal respects pantry.showHalalOnly', () => {
  const results = [
    { recipeId: 'a', halal: 'halal', status: 'ready' },
    { recipeId: 'b', halal: 'haram', status: 'ready' },
    { recipeId: 'c', halal: 'ambiguous', status: 'extras' }
  ]
  assert.deepEqual(filterByHalal(results, pantry()).map((r) => r.recipeId), ['a', 'b', 'c'])
  assert.deepEqual(filterByHalal(results, pantry({ showHalalOnly: true })).map((r) => r.recipeId), ['a'])
})

test('matchRecipes skips non-halal when showHalalOnly', () => {
  const recipes = [
    recipe({ id: 'a', halal: 'halal' }),
    recipe({ id: 'b', halal: 'haram' })
  ]
  const out = matchRecipes(recipes, pantry({ showHalalOnly: true }))
  assert.deepEqual(out.map((r) => r.recipeId), ['a'])
})

test('filterByTags boosts matching-tag recipes within their status group', () => {
  const results = [
    { recipeId: 'plain', status: 'ready' },
    { recipeId: 'tagged', status: 'ready', tags: ['ayam'] },
    { recipeId: 'other', status: 'ready', tags: ['ikan'] }
  ]
  const boosted = filterByTags(results, pantry({ preferredTags: ['ayam'] }))
  assert.equal(boosted[0].recipeId, 'tagged')
  assert.equal(boosted.length, 3)
  // No preferredTags → original order preserved.
  const untouched = filterByTags(results, pantry())
  assert.deepEqual(untouched.map((r) => r.recipeId), ['plain', 'tagged', 'other'])
})

test('matchRecipes boosts tag-matching recipes first within status', () => {
  const recipes = [
    recipe({ id: 'plain', tags: [] }),
    recipe({ id: 'fav', tags: ['pedas'] })
  ]
  const out = matchRecipes(recipes, pantry({ preferredTags: ['pedas'] }))
  assert.equal(out[0].recipeId, 'fav')
})

test('getStapleDefaults returns ids of staple ingredients', () => {
  const ingredients = [
    { id: 'salt', isStaple: true },
    { id: 'rice', isStaple: false },
    { id: 'oil', isStaple: true },
    { id: 'kangkung', isStaple: false }
  ]
  assert.deepEqual(getStapleDefaults(ingredients), ['salt', 'oil'])
  assert.deepEqual(getStapleDefaults([]), [])
})

test('inputs are not mutated', () => {
  const input = recipe({ ingredients: [{ id: 'rice', amount: 400, unit: 'g' }] })
  const snapshot = JSON.parse(JSON.stringify(input))
  matchRecipe(input, pantry())
  assert.deepEqual(input, snapshot)
})
