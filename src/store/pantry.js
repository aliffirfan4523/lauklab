import { reactive } from 'vue'
import { UNIT_FAMILY, convert } from '../lib/units.js'
import { getStapleDefaults } from '../lib/match.js'

export const EQUIPMENT = ['frying pan', 'wok', 'pot', 'oven', 'rice cooker']

const KEY = 'lauklab-pantry'
const FAVOURITES_KEY = 'lauklab-favourites'
const SHOPPING_KEY = 'lauklab-shopping'
const DEFAULTS = {
  items: [],
  confirmedStaples: [],
  servings: 2,
  maxMinutes: 90,
  equipment: ['frying pan'],
  showHalalOnly: false,
  preferredTags: [],
}

const positive = value => typeof value === 'number' && Number.isFinite(value) && value > 0

function read (storage, key) {
  try {
    const raw = storage.getItem(key)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function write (storage, key, value) {
  try {
    storage.setItem(key, JSON.stringify(value))
  } catch {}
}

export function createPantryStore (storage, ingredients) {
  const byId = new Map(ingredients.map(entry => [entry.id, entry]))
  const isId = id => byId.has(id)
  const isUnit = unit => typeof unit === 'string' && unit in UNIT_FAMILY

  function cleanItem (entry) {
    if (!entry || !isId(entry.id) || !positive(entry.amount) || !isUnit(entry.unit)) return null
    return { id: entry.id, amount: entry.amount, unit: entry.unit }
  }

  function validated (raw) {
    const data = raw && typeof raw === 'object' ? raw : {}
    const items = Array.isArray(data.items)
      ? [...new Map(data.items.map(cleanItem).filter(Boolean).map(item => [item.id, item])).values()]
      : []
    const confirmedStaples = Array.isArray(data.confirmedStaples)
      ? [...new Set(data.confirmedStaples.filter(isId))]
      : []
    const equipment = Array.isArray(data.equipment)
      ? data.equipment.filter(name => EQUIPMENT.includes(name))
      : [...DEFAULTS.equipment]
    const preferredTags = Array.isArray(data.preferredTags)
      ? [...new Set(data.preferredTags.filter(tag => typeof tag === 'string' && tag))]
      : []
    return {
      items,
      confirmedStaples,
      servings: positive(data.servings) ? Math.round(data.servings) : DEFAULTS.servings,
      maxMinutes: positive(data.maxMinutes) ? Math.round(data.maxMinutes) : DEFAULTS.maxMinutes,
      equipment,
      showHalalOnly: data.showHalalOnly === true,
      preferredTags,
    }
  }

  const pantry = reactive(validated(read(storage, KEY)))
  const favourites = reactive(read(storage, FAVOURITES_KEY) ?? [])
  const shoppingList = reactive(read(storage, SHOPPING_KEY) ?? [])

  function persist () {
    write(storage, KEY, JSON.parse(JSON.stringify(pantry)))
  }
  function persistFavourites () {
    write(storage, FAVOURITES_KEY, [...favourites])
  }
  function persistShopping () {
    write(storage, SHOPPING_KEY, JSON.parse(JSON.stringify(shoppingList)))
  }

  const find = id => pantry.items.find(item => item.id === id)

  function addItem (id, amount, unit) {
    const value = Number(amount)
    if (!isId(id) || !positive(value) || !isUnit(unit)) return false
    const item = find(id)
    if (item) {
      item.amount = value
      item.unit = unit
    } else {
      pantry.items.push({ id, amount: value, unit })
    }
    persist()
    return true
  }

  function updateAmount (id, amount) {
    const item = find(id)
    const value = Number(amount)
    if (!item || !positive(value)) return false
    item.amount = value
    persist()
    return true
  }

  function setUnit (id, unit) {
    const item = find(id)
    if (!item || !isUnit(unit)) return false
    item.unit = unit
    persist()
    return true
  }

  function removeItem (id) {
    const index = pantry.items.findIndex(item => item.id === id)
    if (index === -1) return false
    pantry.items.splice(index, 1)
    persist()
    return true
  }

  function toggleStaple (id) {
    if (!isId(id)) return false
    const index = pantry.confirmedStaples.indexOf(id)
    if (index === -1) pantry.confirmedStaples.push(id)
    else pantry.confirmedStaples.splice(index, 1)
    persist()
    return true
  }

  function setServings (value) {
    const n = Math.round(Number(value))
    if (!positive(n)) return false
    pantry.servings = n
    persist()
    return true
  }

  function setMaxMinutes (value) {
    const n = Math.round(Number(value))
    if (!positive(n)) return false
    pantry.maxMinutes = n
    persist()
    return true
  }

  function toggleEquipment (name) {
    if (!EQUIPMENT.includes(name)) return false
    const index = pantry.equipment.indexOf(name)
    if (index === -1) pantry.equipment.push(name)
    else pantry.equipment.splice(index, 1)
    persist()
    return true
  }

  function setShowHalalOnly (value) {
    pantry.showHalalOnly = value === true
    persist()
  }

  function togglePreferredTag (tag) {
    if (typeof tag !== 'string' || !tag) return
    const index = pantry.preferredTags.indexOf(tag)
    if (index === -1) pantry.preferredTags.push(tag)
    else pantry.preferredTags.splice(index, 1)
    persist()
  }

  // Fill confirmed staples with sensible defaults only when the list is empty,
  // so a user's manual picks are never overwritten.
  function seedStaples (ingredientList) {
    if (pantry.confirmedStaples.length > 0) return false
    const defaults = getStapleDefaults(ingredientList ?? [])
    if (defaults.length === 0) return false
    pantry.confirmedStaples.push(...defaults)
    persist()
    return true
  }

  function toggleFavourite (recipeId) {
    const index = favourites.indexOf(recipeId)
    if (index === -1) favourites.push(recipeId)
    else favourites.splice(index, 1)
    persistFavourites()
  }

  function isFavourite (recipeId) {
    return favourites.includes(recipeId)
  }

  // Merge items by ingredient id; compatible units sum, incompatible units
  // keep the first entry's unit and just add the raw numbers so nothing is lost.
  function addToShoppingList (items) {
    if (!Array.isArray(items)) return 0
    let added = 0
    for (const entry of items) {
      if (!entry || !isId(entry.id) || !positive(Number(entry.amount)) || !isUnit(entry.unit)) continue
      added += 1
      const existing = shoppingList.find(item => item.id === entry.id)
      if (!existing) {
        shoppingList.push({ id: entry.id, amount: Number(entry.amount), unit: entry.unit })
        continue
      }
      const converted = convert(Number(entry.amount), entry.unit, existing.unit)
      existing.amount = Math.round((existing.amount + (converted ?? Number(entry.amount))) * 100) / 100
    }
    if (added > 0) persistShopping()
    return added
  }

  function removeFromShoppingList (id) {
    const index = shoppingList.findIndex(item => item.id === id)
    if (index === -1) return false
    shoppingList.splice(index, 1)
    persistShopping()
    return true
  }

  function clearShoppingList () {
    shoppingList.splice(0, shoppingList.length)
    persistShopping()
  }

  function reset () {
    Object.assign(pantry, {
      items: [],
      confirmedStaples: [],
      servings: DEFAULTS.servings,
      maxMinutes: DEFAULTS.maxMinutes,
      equipment: [...DEFAULTS.equipment],
      showHalalOnly: DEFAULTS.showHalalOnly,
      preferredTags: [],
    })
    persist()
  }

  return {
    pantry,
    favourites,
    shoppingList,
    addItem,
    updateAmount,
    setUnit,
    removeItem,
    toggleStaple,
    setServings,
    setMaxMinutes,
    toggleEquipment,
    setShowHalalOnly,
    togglePreferredTag,
    seedStaples,
    toggleFavourite,
    isFavourite,
    addToShoppingList,
    removeFromShoppingList,
    clearShoppingList,
    reset,
    hasStaple: id => pantry.confirmedStaples.includes(id),
    nameOf: id => byId.get(id)?.name ?? '',
    ingredientOf: id => byId.get(id) ?? null,
  }
}