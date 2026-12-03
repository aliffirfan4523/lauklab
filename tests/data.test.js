import test from 'node:test'
import assert from 'node:assert/strict'

import { ingredients } from '../src/data/ingredients.js'
import { recipes } from '../src/data/recipes.js'

const GROUPS = ['Produce', 'Proteins', 'Staples']

const MASS = new Set(['g', 'kg'])
const VOLUME = new Set(['ml', 'l', 'tsp', 'tbsp', 'cup'])
const COUNT = new Set([
  'piece', 'pieces', 'egg', 'eggs', 'clove', 'cloves', 'tomato', 'tomatoes',
  'bunch', 'stick', 'can',
  'leaf', 'pinch', 'taste', 'cm',
  'biji', 'helai', 'ulas', 'senduk',
])
const UNITS = new Set([...MASS, ...VOLUME, ...COUNT])

test('ingredients have required fields and valid groups', () => {
  for (const ingredient of ingredients) {
    assert.ok(ingredient.id.length > 0, 'id must be non-empty')
    assert.ok(ingredient.name.length > 0, 'name must be non-empty')
    assert.ok(ingredient.alias.length > 0, 'alias must be non-empty')
    assert.ok(GROUPS.includes(ingredient.group), `bad group: ${ingredient.group}`)
  }
})

test('every ingredient has halal status and isStaple flag', () => {
  for (const ingredient of ingredients) {
    assert.ok(
      ingredient.halal === 'halal' || ingredient.halal === 'haram',
      `bad halal for ${ingredient.id}: ${ingredient.halal}`,
    )
    assert.equal(typeof ingredient.isStaple, 'boolean', `bad isStaple for ${ingredient.id}`)
  }
})

test('pork-derived and alcohol-bearing ingredients are haram', () => {
  const byId = new Map(ingredients.map((i) => [i.id, i]))
  for (const id of ['pork', 'shaoxing-wine']) {
    assert.equal(byId.get(id)?.halal, 'haram', `${id} must be haram`)
  }
  assert.equal(byId.get('chicken')?.halal, 'halal')
  assert.equal(byId.get('belacan')?.halal, 'halal', 'seafood-derived belacan is halal')
})

test('household staples are flagged', () => {
  const byId = new Map(ingredients.map((i) => [i.id, i]))
  for (const id of ['salt', 'sugar', 'cooking-oil', 'garlic', 'shallot', 'egg', 'water',
    'soy-sauce', 'sweet-soy-sauce', 'oyster-sauce', 'fish-sauce', 'chili-paste',
    'white-pepper', 'black-pepper', 'belacan', 'cooked-rice', 'rice',
    'wheat-noodle', 'coconut-milk', 'turmeric', 'lemongrass', 'ginger',
    'tamarind', 'tomato-sauce', 'chili-sauce']) {
    assert.equal(byId.get(id)?.isStaple, true, `${id} must be flagged as a staple`)
  }
})

test('ingredient ids are unique and sorted', () => {
  const ids = ingredients.map((ingredient) => ingredient.id)
  assert.equal(new Set(ids).size, ids.length, 'ids must be unique')
  assert.deepEqual([...ids].sort((a, b) => a.localeCompare(b)), ids, 'ids must be sorted')
})

test('recipes have all contract fields with correct types', () => {
  for (const recipe of recipes) {
    assert.equal(typeof recipe.id, 'string')
    assert.equal(typeof recipe.name, 'string')
    assert.equal(typeof recipe.minutes, 'number')
    assert.equal(typeof recipe.servings, 'number')
    assert.equal(typeof recipe.equipment, 'string')
    assert.equal(typeof recipe.source.name, 'string')
    assert.equal(typeof recipe.source.url, 'string')
    assert.equal(typeof recipe.version, 'string')
    assert.equal(typeof recipe.fit, 'string')
    assert.ok(['halal', 'haram', 'ambiguous'].includes(recipe.halal),
      `bad halal for ${recipe.id}: ${recipe.halal}`)
    assert.ok(Array.isArray(recipe.tags), `tags must be an array for ${recipe.id}`)
    for (const tag of recipe.tags) assert.equal(typeof tag, 'string')
    assert.ok(Array.isArray(recipe.ingredients))
    assert.ok(Array.isArray(recipe.extras))
    assert.ok(Array.isArray(recipe.steps))

    for (const group of [recipe.ingredients, recipe.extras]) {
      for (const item of group) {
        assert.equal(typeof item.id, 'string')
        assert.equal(typeof item.amount, 'number')
        assert.ok(item.amount >= 0, `amount must be non-negative for ${item.id}`)
        assert.ok(UNITS.has(item.unit), `bad unit ${item.unit} for ${item.id}`)
        // note / optional are optional and may be undefined
        if (item.note !== undefined) assert.equal(typeof item.note, 'string')
        if (item.optional !== undefined) assert.equal(typeof item.optional, 'boolean')
      }
    }
  }
})

test('every recipe ingredient id resolves in the vocabulary', () => {
  const known = new Set(ingredients.map((ingredient) => ingredient.id))
  for (const recipe of recipes) {
    for (const item of [...recipe.ingredients, ...recipe.extras]) {
      assert.ok(known.has(item.id), `unknown ingredient id ${item.id} in ${recipe.id}`)
    }
  }
})

test('recipe ids are unique', () => {
  const ids = recipes.map((recipe) => recipe.id)
  assert.equal(new Set(ids).size, ids.length)
})

test('each recipe has enough steps and at least one ingredient', () => {
  for (const recipe of recipes) {
    assert.ok(recipe.steps.length >= 3, `${recipe.id} needs at least 3 steps`)
    assert.ok(recipe.ingredients.length + recipe.extras.length >= 1, `${recipe.id} needs at least 1 ingredient`)
  }
})

test('corpus is large enough to be useful', () => {
  assert.ok(recipes.length >= 30, `expected >=30 recipes, got ${recipes.length}`)
})

test('authored ground-truth recipes are present', () => {
  const ids = new Set(recipes.map((r) => r.id))
  for (const id of ['nasi-goreng-kampung', 'mee-goreng-mamak', 'bihun-goreng']) {
    assert.ok(ids.has(id), `${id} must be in the corpus`)
  }
})
