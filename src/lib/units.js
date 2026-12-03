// Frozen unit rules for the pantry match engine.
// Mass: base g (kg = 1000 g). Volume: base ml (l = 1000, tsp 5, tbsp 15, cup 240).
// Count: base 1, never interconvertible with mass or volume.
export const UNIT_FAMILY = {
  g: 'mass', kg: 'mass',
  ml: 'volume', l: 'volume', tsp: 'volume', tbsp: 'volume', cup: 'volume',
  piece: 'count', pieces: 'count', egg: 'count', eggs: 'count',
  clove: 'count', cloves: 'count', tomato: 'count', tomatoes: 'count',
  bunch: 'count', stick: 'count', can: 'count',
  leaf: 'count', pinch: 'count', taste: 'count', cm: 'count',
  biji: 'count', helai: 'count', ulas: 'count', senduk: 'count'
}

const TO_BASE = {
  g: 1, kg: 1000,
  ml: 1, l: 1000, tsp: 5, tbsp: 15, cup: 240
}

export function familyOf (unit) {
  return UNIT_FAMILY[unit]
}

// { family, value } in base units (g / ml / count), or null when the unit is unknown.
export function toBase (amount, unit) {
  const family = UNIT_FAMILY[unit]
  if (family === undefined) return null
  if (family === 'count') return { family, value: amount }
  return { family, value: amount * TO_BASE[unit] }
}

// Converted number, or null when families differ or either unit is unknown.
export function convert (amount, fromUnit, toUnit) {
  const from = toBase(amount, fromUnit)
  const to = toBase(1, toUnit)
  if (!from || !to || from.family !== to.family) return null
  if (toUnit === fromUnit) return amount
  return from.value / to.value
}
