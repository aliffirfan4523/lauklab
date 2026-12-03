import { convert } from './units.js'

const round2 = (n) => Math.round(n * 100) / 100

// { recipeId, status, shortages, unknown, blocked, coverage }
export function matchRecipe (recipe, pantry) {
  const shortages = []
  const unknown = []
  const blocked = []
  const staples = new Set(pantry.confirmedStaples || [])
  const pantryItems = new Map((pantry.items || []).map((item) => [item.id, item]))

  const lines = [...(recipe.ingredients || []), ...(recipe.extras || [])]
  let satisfied = 0

  for (const line of lines) {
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
      unknown.push({ id: line.id, needed: line.amount, unit: line.unit, have: item.amount, haveUnit: item.unit })
    } else if (have >= line.amount) {
      satisfied += 1
    } else {
      shortages.push({ id: line.id, needed: line.amount, unit: line.unit, have: item.amount, missing: round2(line.amount - have) })
    }
  }

  const total = lines.length
  const coverage = total === 0 ? 1 : round2(satisfied / total)

  if (Number.isFinite(pantry.maxMinutes) && pantry.maxMinutes > 0 && recipe.minutes > pantry.maxMinutes) {
    blocked.push({ reason: 'maxMinutes', detail: `takes ${recipe.minutes} min, limit ${pantry.maxMinutes} min` })
  }
  if (Array.isArray(pantry.equipment) && pantry.equipment.length > 0 && !pantry.equipment.includes(recipe.equipment)) {
    blocked.push({ reason: 'equipment', detail: `needs ${recipe.equipment}` })
  }
  if (Number.isFinite(pantry.servings) && pantry.servings > 0 && recipe.servings !== pantry.servings) {
    blocked.push({ reason: 'servings', detail: `serves ${recipe.servings}, you want ${pantry.servings}` })
  }

  let status
  if (blocked.length > 0) status = 'blocked'
  else if (shortages.length > 0 || unknown.length > 0) status = 'extras'
  else status = 'ready'

  return { recipeId: recipe.id, status, shortages, unknown, blocked, coverage }
}

const STATUS_RANK = { ready: 0, extras: 1, blocked: 2 }

export function matchRecipes (recipes, pantry) {
  return recipes
    .map((recipe) => matchRecipe(recipe, pantry))
    .sort((a, b) => {
      const rank = STATUS_RANK[a.status] - STATUS_RANK[b.status]
      if (rank !== 0) return rank
      if (b.coverage !== a.coverage) return b.coverage - a.coverage
      if (a.shortages.length !== b.shortages.length) return a.shortages.length - b.shortages.length
      return a.recipeId < b.recipeId ? -1 : a.recipeId > b.recipeId ? 1 : 0
    })
}
