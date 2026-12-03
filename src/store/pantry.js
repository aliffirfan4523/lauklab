import { reactive } from 'vue'
import { UNIT_FAMILY } from '../lib/units.js'

export const EQUIPMENT = ['frying pan', 'wok', 'pot', 'oven', 'rice cooker']

const KEY = 'lauklab-pantry'
const DEFAULTS = {
  items: [],
  confirmedStaples: [],
  servings: 2,
  maxMinutes: 45,
  equipment: ['frying pan'],
}

const positive = value => typeof value === 'number' && Number.isFinite(value) && value > 0

function read (storage) {
  try {
    const raw = storage.getItem(KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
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
    return {
      items,
      confirmedStaples,
      servings: positive(data.servings) ? Math.round(data.servings) : DEFAULTS.servings,
      maxMinutes: positive(data.maxMinutes) ? Math.round(data.maxMinutes) : DEFAULTS.maxMinutes,
      equipment,
    }
  }

  const pantry = reactive(validated(read(storage)))

  function persist () {
    try {
      storage.setItem(KEY, JSON.stringify(pantry))
    } catch {}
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

  function reset () {
    Object.assign(pantry, {
      items: [],
      confirmedStaples: [],
      servings: DEFAULTS.servings,
      maxMinutes: DEFAULTS.maxMinutes,
      equipment: [...DEFAULTS.equipment],
    })
    persist()
  }

  return {
    pantry,
    addItem,
    updateAmount,
    setUnit,
    removeItem,
    toggleStaple,
    setServings,
    setMaxMinutes,
    toggleEquipment,
    reset,
    hasStaple: id => pantry.confirmedStaples.includes(id),
    nameOf: id => byId.get(id)?.name ?? '',
  }
}
