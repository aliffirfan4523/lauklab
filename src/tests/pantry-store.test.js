import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createPantryStore } from '../store/pantry.js'

// Frozen contract shape: only id/name are read by the store.
const ingredients = [
  { id: 'garlic', name: 'Garlic', alias: 'Bawang putih', group: 'Produce' },
  { id: 'egg', name: 'Egg', alias: 'Telur', group: 'Proteins' },
  { id: 'rice', name: 'Rice', alias: 'Beras', group: 'Staples' },
]

function fakeStorage (initial) {
  const map = new Map(initial)
  return {
    map,
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => map.set(key, value),
  }
}

const KEY = 'lauklab-pantry'

test('starts from defaults when storage is empty', () => {
  const store = createPantryStore(fakeStorage(), ingredients)
  assert.deepEqual(store.pantry.items, [])
  assert.deepEqual(store.pantry.confirmedStaples, [])
  assert.equal(store.pantry.servings, 2)
  assert.equal(store.pantry.maxMinutes, 45)
  assert.deepEqual(store.pantry.equipment, ['frying pan'])
})

test('adds a valid item and rejects invalid input', () => {
  const store = createPantryStore(fakeStorage(), ingredients)
  assert.equal(store.addItem('garlic', 3, 'clove'), true)
  assert.deepEqual(store.pantry.items, [{ id: 'garlic', amount: 3, unit: 'clove' }])

  assert.equal(store.addItem('unknown', 1, 'g'), false)
  assert.equal(store.addItem('garlic', 0, 'g'), false)
  assert.equal(store.addItem('garlic', -2, 'g'), false)
  assert.equal(store.addItem('garlic', 5, 'handful'), false)
  assert.equal(store.pantry.items.length, 1)

  // Same id updates in place rather than duplicating.
  assert.equal(store.addItem('garlic', 5, 'g'), true)
  assert.deepEqual(store.pantry.items, [{ id: 'garlic', amount: 5, unit: 'g' }])
})

test('persists and restores through a new store over the same storage', () => {
  const storage = fakeStorage()
  const first = createPantryStore(storage, ingredients)
  first.addItem('rice', 200, 'g')
  first.setServings(4)
  first.setMaxMinutes(30)
  first.toggleEquipment('wok')
  first.toggleStaple('garlic')

  const second = createPantryStore(storage, ingredients)
  assert.deepEqual(second.pantry.items, [{ id: 'rice', amount: 200, unit: 'g' }])
  assert.equal(second.pantry.servings, 4)
  assert.equal(second.pantry.maxMinutes, 30)
  assert.deepEqual(second.pantry.equipment, ['frying pan', 'wok'])
  assert.deepEqual(second.pantry.confirmedStaples, ['garlic'])
  assert.equal(second.hasStaple('garlic'), true)
  assert.equal(second.hasStaple('rice'), false)
})

test('corrupt JSON falls back to defaults without throwing', () => {
  const store = createPantryStore(fakeStorage([[KEY, '{not json']]), ingredients)
  assert.deepEqual(store.pantry.items, [])
  assert.equal(store.pantry.servings, 2)
  assert.deepEqual(store.pantry.equipment, ['frying pan'])

  // getItem throwing (e.g. blocked storage) must not throw either.
  const hostile = { getItem: () => { throw new Error('blocked') }, setItem: () => { throw new Error('blocked') } }
  assert.doesNotThrow(() => createPantryStore(hostile, ingredients).addItem('egg', 2, 'eggs'))
})

test('drops unknown ids and bad shapes on load', () => {
  const blob = JSON.stringify({
    items: [
      { id: 'garlic', amount: 2, unit: 'clove' },
      { id: 'unicorn', amount: 1, unit: 'g' },
      { id: 'egg', amount: 0, unit: 'egg' },
      { id: 'rice', amount: 1, unit: 'bucket' },
    ],
    confirmedStaples: ['rice', 'unicorn'],
    servings: 'lots',
    maxMinutes: -4,
    equipment: ['wok', 'teleporter'],
    bogus: true,
  })
  const store = createPantryStore(fakeStorage([[KEY, blob]]), ingredients)
  assert.deepEqual(store.pantry.items, [{ id: 'garlic', amount: 2, unit: 'clove' }])
  assert.deepEqual(store.pantry.confirmedStaples, ['rice'])
  assert.equal(store.pantry.servings, 2)
  assert.equal(store.pantry.maxMinutes, 45)
  assert.deepEqual(store.pantry.equipment, ['wok'])
})

test('setUnit, updateAmount, setServings, toggleStaple, toggleEquipment and reset', () => {
  const storage = fakeStorage()
  const store = createPantryStore(storage, ingredients)
  store.addItem('egg', 2, 'egg')

  assert.equal(store.setUnit('egg', 'pieces'), true)
  assert.equal(store.pantry.items[0].unit, 'pieces')
  assert.equal(store.setUnit('egg', 'litre'), false)
  assert.equal(store.updateAmount('egg', 4), true)
  assert.equal(store.pantry.items[0].amount, 4)
  assert.equal(store.updateAmount('egg', 0), false)
  assert.equal(store.updateAmount('rice', 5), false)

  assert.equal(store.setServings(3), true)
  assert.equal(store.pantry.servings, 3)
  assert.equal(store.setServings(0), false)

  assert.equal(store.toggleStaple('rice'), true)
  assert.equal(store.hasStaple('rice'), true)
  assert.equal(store.toggleStaple('rice'), true)
  assert.equal(store.hasStaple('rice'), false)
  assert.equal(store.toggleStaple('nope'), false)

  assert.equal(store.toggleEquipment('oven'), true)
  assert.deepEqual(store.pantry.equipment, ['frying pan', 'oven'])
  assert.equal(store.toggleEquipment('frying pan'), true)
  assert.deepEqual(store.pantry.equipment, ['oven'])
  assert.equal(store.toggleEquipment('teleporter'), false)

  assert.equal(store.removeItem('egg'), true)
  assert.deepEqual(store.pantry.items, [])
  assert.equal(store.removeItem('egg'), false)

  store.addItem('egg', 1, 'egg')
  store.setServings(6)
  store.toggleStaple('garlic')
  store.toggleEquipment('pot')
  store.reset()
  assert.deepEqual(store.pantry.items, [])
  assert.deepEqual(store.pantry.confirmedStaples, [])
  assert.equal(store.pantry.servings, 2)
  assert.equal(store.pantry.maxMinutes, 45)
  assert.deepEqual(store.pantry.equipment, ['frying pan'])
  assert.deepEqual(createPantryStore(storage, ingredients).pantry, store.pantry)
})

test('nameOf resolves the vocab name and empty string for unknown ids', () => {
  const store = createPantryStore(fakeStorage(), ingredients)
  assert.equal(store.nameOf('garlic'), 'Garlic')
  assert.equal(store.nameOf('unicorn'), '')
})
