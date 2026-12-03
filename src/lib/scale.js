import { familyOf } from './units.js'

// Serving scaler: pure functions for scaling recipe amounts to a target serving count.

export function scaleFactor (fromServings, toServings) {
  return toServings / fromServings
}

const round2 = (n) => Math.round(n * 100) / 100

const isOptionalLine = (line) =>
  line.optional === true || line.unit === 'taste' || line.amount == null || line.amount === 0

// Non-optional ingredient/extras amounts multiplied by the factor.
// Optional lines (garnish / to-taste) are left untouched.
// Does not mutate the input recipe.
export function scaleRecipe (recipe, targetServings) {
  const factor = scaleFactor(recipe.servings, targetServings)
  const scaleLine = (line) => {
    if (isOptionalLine(line)) return line
    return { ...line, amount: round2(line.amount * factor) }
  }
  return {
    ...recipe,
    ingredients: (recipe.ingredients || []).map(scaleLine),
    extras: (recipe.extras || []).map(scaleLine)
  }
}

// Amount for display. Count units round to whole or .5 → ½; mass/volume keep
// up to 2 decimals with trailing zeros stripped. 'taste' shows no amount.
export function formatAmount (amount, unit) {
  if (unit === 'taste' || amount == null) return ''
  const family = familyOf(unit)
  if (family === 'count') {
    const whole = Math.floor(amount)
    const frac = amount - whole
    if (frac < 0.25) return String(whole)
    if (frac < 0.75) return whole === 0 ? '½' : `${whole}½`
    return String(whole + 1)
  }
  return String(round2(amount))
}
