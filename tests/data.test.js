import test from 'node:test'
import assert from 'node:assert/strict'

import { ingredients } from '../src/data/ingredients.js'
import { recipes } from '../src/data/recipes.js'

const GROUPS = ['Produce', 'Proteins', 'Staples']

const MASS = new Set(['g', 'kg'])
const VOLUME = new Set(['ml', 'l', 'tsp', 'tbsp', 'cup'])
const COUNT = new Set(['piece', 'pieces', 'egg', 'eggs', 'clove', 'cloves', 'tomato', 'tomatoes', 'bunch', 'stick', 'can'])
const UNITS = new Set([...MASS, ...VOLUME, ...COUNT])

test('ingredients have required fields and valid groups', () => {
  for (const ingredient of ingredients) {
    assert.ok(ingredient.id.length > 0, 'id must be non-empty')
    assert.ok(ingredient.name.length > 0, 'name must be non-empty')
    assert.ok(ingredient.alias.length > 0, 'alias must be non-empty')
    assert.ok(GROUPS.includes(ingredient.group), `bad group: ${ingredient.group}`)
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
    assert.ok(Array.isArray(recipe.ingredients))
    assert.ok(Array.isArray(recipe.extras))
    assert.ok(Array.isArray(recipe.steps))

    for (const group of [recipe.ingredients, recipe.extras]) {
      for (const item of group) {
        assert.equal(typeof item.id, 'string')
        assert.equal(typeof item.amount, 'number')
        assert.ok(item.amount > 0, `amount must be positive for ${item.id}`)
        assert.ok(UNITS.has(item.unit), `bad unit ${item.unit} for ${item.id}`)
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
