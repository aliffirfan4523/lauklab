import { convert } from './units.js'

const round2 = (n) => Math.round(n * 100) / 100

const STATUS_RANK = { ready: 0, extras: 1, blocked: 2 }

// A line is optional when it is garnish / to-taste / explicitly marked.
function isOptionalLine (line) {
  return line.optional === true || line.unit === 'taste' || line.amount === 0 || line.amount == null
}

// { recipeId, status, shortages, unknown, optional, blocked, coverage, substituteHint }
export function matchRecipe (recipe, pantry) {
  const shortages = []
  const unknown = []
  const optional = []
  const blocked = []
  const substituteHint = []
  const staples = new Set(pantry.confirmedStaples || [])
  const pantryItems = new Map((pantry.items || []).map((item) => [item.id, item]))

  const lines = [...(recipe.ingredients || []), ...(recipe.extras || [])]
  let satisfied = 0
  let total = 0

  for (const line of lines) {
    if (isOptionalLine(line)) {
      optional.push({ id: line.id, amount: line.amount, unit: line.unit })
      continue
    }
    total += 1

    const item = pantryItems.get(line.id)
    if (!item) {
      if (staples.has(line.id)) {
        satisfied += 1
      } else {
        shortages.push({ id: line.id, needed: line.amount, unit: line.unit, have: 0 })
      }
      continue
    }

    const have = convert(item.amount, item.unit, line.unit)
    if (have === null) {
      // Units can't be reconciled (recipe "1 tomato" vs pantry "500 g", or
      // "0.25 tsp" salt vs "5 g"). The ingredient is present, so this is not a
      // shopping gap — a confirmed staple is always on hand, and for anything
      // else the cook can eyeball the amount. Neither blocks `ready`; both are
      // surfaced as a soft note for the UI.
      satisfied += 1
      unknown.push({ id: line.id, needed: line.amount, unit: line.unit, have: item.amount, haveUnit: item.unit })
    } else if (have >= line.amount) {
      satisfied += 1
    } else {
      shortages.push({ id: line.id, needed: line.amount, unit: line.unit, have: item.amount, missing: round2(line.amount - have) })
    }
  }

  const coverage = total === 0 ? 1 : round2(satisfied / total)

  if (Number.isFinite(pantry.maxMinutes) && pantry.maxMinutes > 0 && recipe.minutes > pantry.maxMinutes) {
    blocked.push({ reason: 'maxMinutes', detail: `takes ${recipe.minutes} min, limit ${pantry.maxMinutes} min` })
  }
  // Equipment is a heads-up, not a blocker: a pot recipe is still cookable.
  // Surfaces as a warning card; never forces `blocked`.
  const equipmentWarning =
    Array.isArray(pantry.equipment) && pantry.equipment.length > 0 && !pantry.equipment.includes(recipe.equipment)
      ? [{ reason: 'equipment', detail: `needs ${recipe.equipment}` }]
      : []

  // `unknown` is a soft unit-mismatch note (ingredient present, units can't be
  // compared) — it does not keep a recipe out of `ready`. Only `shortages` or a
  // real blocker do.
  let status
  if (blocked.length > 0) status = 'blocked'
  else if (shortages.length > 0) status = 'extras'
  else status = 'ready'

  return { recipeId: recipe.id, status, shortages, unknown, optional, blocked, equipmentWarning, coverage, substituteHint }
}

export function matchRecipes (recipes, pantry) {
  const showHalalOnly = pantry.showHalalOnly === true
  const preferredTags = Array.isArray(pantry.preferredTags) ? pantry.preferredTags : []

  return recipes
    .filter((recipe) => !(showHalalOnly && recipe.halal !== 'halal'))
    .map((recipe) => {
      const result = matchRecipe(recipe, pantry)
      result.halal = recipe.halal
      result.tags = recipe.tags
      result.tagBoost = preferredTags.length > 0 && Array.isArray(recipe.tags) &&
        recipe.tags.some((tag) => preferredTags.includes(tag))
      return result
    })
    .sort((a, b) => {
      const rank = STATUS_RANK[a.status] - STATUS_RANK[b.status]
      if (rank !== 0) return rank
      if (a.tagBoost !== b.tagBoost) return a.tagBoost ? -1 : 1
      if (b.coverage !== a.coverage) return b.coverage - a.coverage
      if (a.shortages.length !== b.shortages.length) return a.shortages.length - b.shortages.length
      return a.recipeId < b.recipeId ? -1 : a.recipeId > b.recipeId ? 1 : 0
    })
}

// Filter a list of match results to halal only when the pantry asks for it.
export function filterByHalal (results, pantry) {
  if (pantry.showHalalOnly !== true) return results
  return results.filter((r) => r.halal === 'halal')
}

// Sort boosted (tag-matching) recipes first within their status group.
export function filterByTags (results, pantry) {
  const preferredTags = pantry.preferredTags
  if (!Array.isArray(preferredTags) || preferredTags.length === 0) return results
  return [...results].sort((a, b) => {
    const rank = STATUS_RANK[a.status] - STATUS_RANK[b.status]
    if (rank !== 0) return rank
    const aBoost = Array.isArray(a.tags) && a.tags.some((t) => preferredTags.includes(t))
    const bBoost = Array.isArray(b.tags) && b.tags.some((t) => preferredTags.includes(t))
    if (aBoost !== bBoost) return aBoost ? -1 : 1
    return 0
  })
}

// IDs of ingredients the pantry should treat as pre-confirmed staples.
export function getStapleDefaults (ingredients) {
  return ingredients.filter((i) => i.isStaple).map((i) => i.id)
}
