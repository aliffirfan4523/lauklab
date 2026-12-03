// Recipe compiler: research/recipes/<source>/<slug>.json -> src/data/recipes.js.
// Reads pre-parsed ingredient lines from research/normalized/ingredients.json for
// amounts/units; keeps only Malaysian-adjacent, savoury, <=90min dishes.

import { readFile, writeFile } from 'node:fs/promises'
import { readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { NAME_MAP, ADDITIONS } from './recipe-mappings.mjs'

const ROOT = 'research/recipes'
const PARSED = 'research/normalized/ingredients.json'
const OUTPUT = 'src/data/recipes.js'


// ---------------------------------------------------------------------------
// Unit handling. The parser normalises to a small set; we map anything outside
// the frozen UNIT_FAMILY enum into one of those.
// ---------------------------------------------------------------------------
const UNIT_ALIAS = {
  stalk: 'piece', sprig: 'piece', handful: 'piece', packet: 'piece',
  oz: 'g', lb: 'g',
}

// Ingredients that go to `extras` (seasonings, aromatics, garnishes) rather
// than `ingredients` (proteins, staples, vegetables).
const EXTRA_IDS = new Set([
  'salt', 'sugar', 'rock-sugar', 'palm-sugar', 'brown-sugar', 'icing-sugar',
  'cooking-oil', 'sesame-oil', 'ghee',
  'soy-sauce', 'dark-soy-sauce', 'sweet-soy-sauce', 'oyster-sauce', 'fish-sauce',
  'tomato-sauce', 'chili-sauce', 'hoisin-sauce', 'vinegar', 'honey',
  'shaoxing-wine',
  'white-pepper', 'black-pepper', 'chili-paste', 'seasoning-powder', 'belacan',
  'cornstarch', 'flour', 'rice-flour', 'tapioca-flour', 'glutinous-rice-flour',
  'baking-powder', 'baking-soda',
  'turmeric', 'curry-powder', 'coriander-powder', 'cumin-powder', 'five-spice',
  'star-anise', 'cinnamon', 'clove-spice', 'cardamom', 'bay-leaf',
  'fried-shallot', 'spring-onion', 'coriander', 'coriander-leaf', 'parsley',
  'mint', 'celery', 'curry-leaf', 'pandan', 'kaffir-lime-leaf', 'banana-leaf',
  'water',
])

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------
function slugify (name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
}

function parseDuration (value) {
  if (!value || typeof value !== 'string') return null
  const m = value.match(/PT(?:(\d+)H)?(?:(\d+)M)?/)
  if (!m) return null
  const mins = (+(m[1] || 0)) * 60 + (+(m[2] || 0))
  return Number.isFinite(mins) && mins > 0 ? mins : null
}

function normalise (name) {
  return String(name || '')
    .toLowerCase()
    .replace(/'/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function parseServings (value) {
  if (value == null) return 2
  const m = String(value).match(/\d+/)
  const n = m ? parseInt(m[0], 10) : NaN
  return Number.isFinite(n) && n > 0 ? n : 2
}

const SOURCE_NAMES = {
  nom: 'Che Nom',
  rasa: 'Rasa Malaysia',
  mck: 'Malaysian Chinese Kitchen',
  huang: 'Huang Kitchen',
  tasteasian: 'Taste Asian Food',
  burning: 'The Burning Kitchen',
  ipohbunny: 'Cook with Ipoh Bunny',
  shiokman: 'Shiokman Recipes',
  babe: 'Babe',
  nanyang: 'Nanyang Kitchen',
  resipikita: 'Resipi Kita',
  rona: 'Rona',
}

// When a scraped `author` field is really just the site key (not a person), the
// site display name is the more useful credit.
function sourceDisplayName (source, author) {
  if (SOURCE_NAMES[source]) return SOURCE_NAMES[source]
  if (!author) return source
  return author
}

function guessEquipment (steps) {
  const text = steps.join(' ').toLowerCase()
  if (/oven|bake/.test(text)) return 'oven'
  if (/rice cooker|penanak/.test(text)) return 'rice cooker'
  if (/kuali|wok/.test(text)) return 'wok'
  if (/periuk|pot|rebus|simmer/.test(text)) return 'pot'
  return 'frying pan'
}

function deriveTags (recipe, steps) {
  const tags = new Set()
  const cat = String(recipe.category || '').toLowerCase()
  for (const t of cat.split(/[\s,/&]+/)) {
    if (t && t.length > 2 && !['recipes', 'course', 'dish', 'main'].includes(t)) tags.add(t)
  }
  const text = (recipe.name + ' ' + steps.join(' ')).toLowerCase()
  if (/goreng|fry|stir.?fry/.test(text)) tags.add('goreng')
  if (/cili|chili|chilli|pedas|spicy|sambal/.test(text)) tags.add('pedas')
  if (/kuah|gravy|braise|rebus/.test(text)) tags.add('kuah')
  if (/sup|soup|broth/.test(text)) tags.add('sup')
  return [...tags].slice(0, 8)
}

function buildFit (items) {
  const names = items.map((i) => i.name.toLowerCase())
  const parts = names.slice(0, 3).map((n) => n.replace(/\s+$/, ''))
  const list = parts.length > 1
    ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1]
    : parts[0] || 'pantry staples'
  return `A quick Malaysian-style dish built around ${list}.`
}

// ---------------------------------------------------------------------------
// Load and index
// ---------------------------------------------------------------------------
const vocabSource = await readFile('src/data/ingredients.js', 'utf8')
const ROW_RE = /\{ id: '([^']+)', name: '((?:\\.|[^'\\])*)', alias: '((?:\\.|[^'\\])*)', group: '([^']+)', halal: '([^']+)', isStaple: (true|false) \}/g
const canonical = [...vocabSource.matchAll(ROW_RE)].map((m) => ({
  id: m[1],
  name: m[2].replace(/\\'/g, "'").replace(/\\\\/g, '\\'),
  alias: m[3].replace(/\\'/g, "'").replace(/\\\\/g, '\\'),
  group: m[4],
  halal: m[5],
}))
const CANONICAL_IDS = new Set(canonical.map((c) => c.id))
const halalById = new Map(canonical.map((c) => [c.id, c.halal]))

const parsed = JSON.parse(await readFile(PARSED, 'utf8'))
const linesBySlug = new Map()
for (const row of parsed) {
  if (!linesBySlug.has(row.recipe)) linesBySlug.set(row.recipe, [])
  linesBySlug.get(row.recipe).push(row)
}

// Lookup tables built once from the canonical vocabulary.
const exactById = new Map()
const exactByName = new Map()
const exactByAlias = new Map()
for (const c of canonical) {
  exactById.set(c.id, c.id)
  exactByName.set(c.name.toLowerCase(), c.id)
  exactByAlias.set(c.alias.toLowerCase(), c.id)
}

// NAME_MAP with keys pre-normalised the same way line names are normalised, so
// lookups succeed even when the scraper left apostrophes or punctuation behind.
const normalisedNameMap = new Map()
for (const [key, value] of Object.entries(NAME_MAP)) {
  normalisedNameMap.set(normalise(key), value)
}

// Words that appear before or after a real ingredient name but carry no identity:
// measures, generic quantities, and preparation phrases. Stripped during resolution
// so "serai dititik" -> lemongrass, "garlic coarsely chopped" -> garlic.
const PREP_WORDS = new Set([
  'secukup', 'rasa', 'secukupnya', 'sedikit', 'secubit', 'sejemput', 'to', 'taste',
  'optional', 'of', 'some', 'few', 'a', 'little', 'adequate', 'sufficient', 'as',
  'needed', 'chopped', 'minced', 'sliced', 'diced', 'ground', 'finely', 'coarsely',
  'grated', 'bruised', 'pounded', 'blended', 'bunched', 'bunch', 'optional',
  'hiris', 'nipis', 'dicincang', 'halus', 'rebus', 'sulah', 'tumbuk', 'titis',
  'ketuk', 'kisar', 'rendam', 'cuci', 'potong', 'merah', 'hijau', 'kuning',
  'seeds', 'seed', 'whole', 'freshly', 'leaves', 'leaf',
])

function lookup (name) {
  if (!name) return null
  if (normalisedNameMap.get(name)) return normalisedNameMap.get(name)
  if (exactById.has(name)) return exactById.get(name)
  if (exactByName.has(name)) return exactByName.get(name)
  if (exactByAlias.has(name)) return exactByAlias.get(name)
  return null
}

// Drop a leading run of measure/quantity words ("kuntum bunga lawang" -> "bunga lawang").
function stripLeading (name) {
  return name.replace(
    /^(sudu (besar|teh|kecil|makan)|cwn|cawan|senduk|kiub|dashes?|dash|biji|ulas|helai|batang|ketul|ikat|kuntum|keping|inci|cm|g|gram|gm|kg|ml|l|liter|litre|tbsp|tsp|cup|cups|piece|pieces|slices?|cloves?|stalks?|leaves|sprigs?|handfuls?|packets?|cans?|bunch(es)?|kepingan)\s+/g,
    '',
  ).trim()
}

// Drop trailing prep words one at a time ("garlic coarsely chopped" -> "garlic").
function stripTrailing (name) {
  let current = name
  for (;;) {
    const words = current.split(' ')
    if (words.length <= 1) return current
    const last = words[words.length - 1]
    if (!PREP_WORDS.has(last)) return current
    current = words.slice(0, -1).join(' ')
  }
}

// Split a compound name on Malay/English conjunctions into its parts
// ("garam dan gula secukup rasa" -> ["garam", "gula"]). Returns null when not compound.
function splitCompound (name) {
  if (!/\b(dan|dengan|and|plus|,)\b/.test(name)) return null
  const parts = name.split(/\b(?:dan|dengan|and|plus)\b|,/g).map((p) => normalise(p)).filter(Boolean)
  return parts.length > 1 ? parts : null
}

function resolveId (raw) {
  const normalised = normalise(raw)
  const candidates = [normalised]
  // Leading measure strip, trailing prep strip, then both.
  const led = stripLeading(normalised)
  if (led && led !== normalised) candidates.push(led)
  candidates.push(stripTrailing(led || normalised))
  for (const candidate of candidates) {
    const hit = lookup(candidate)
    if (hit) return hit
  }
  // Progressive tail (last N words) as a fallback for multiword names.
  const base = stripTrailing(led || normalised)
  const words = base.split(' ')
  for (let take = words.length - 1; take >= 1; take--) {
    const tail = words.slice(-take).join(' ')
    const hit = lookup(tail)
    if (hit) return hit
  }
  return null
}

// Resolve a possibly-compound line into one or more canonical ids.
function resolveIds (raw) {
  const normalised = normalise(raw)
  const parts = splitCompound(normalised)
  if (!parts) {
    const single = resolveId(normalised)
    return single ? [single] : []
  }
  const ids = []
  for (const part of parts) {
    const id = resolveId(part)
    if (id && !ids.includes(id)) ids.push(id)
  }
  return ids
}

function toUnit (raw, amount) {
  // A line with no measurable unit/amount is "secukup rasa" / to-taste: not a
  // blocking requirement. Map it to the `taste` unit (amount 0) so the matcher
  // treats it as optional instead of defaulting to `piece`.
  if (!raw) return { unit: 'taste', amount: 0 }
  if (raw === 'taste' || raw === 'to taste') return { unit: 'taste', amount: 0 }
  const u = UNIT_ALIAS[raw] || raw
  if (u === 'g' && raw === 'oz') return { unit: 'g', amount: (amount ?? 0) * 28.35 }
  if (u === 'g' && raw === 'lb') return { unit: 'g', amount: (amount ?? 0) * 453.592 }
  return { unit: u, amount: amount ?? 0 }
}

// ---------------------------------------------------------------------------
// Walk sources
// ---------------------------------------------------------------------------
function walk (dir, out) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) { walk(full, out); continue }
    if (!entry.endsWith('.json') || entry === 'index.json') continue
    out.push(full)
  }
  return out
}

const files = walk(ROOT, [])
const recipes = []
const unmapped = new Map()

for (const file of files) {
  let raw
  try { raw = JSON.parse(await readFile(file, 'utf8')) } catch { continue }
  const cuisine = String(raw.cuisine || '')
  if (!/malay|melayu|chinese|nyonya|peranakan|hokkien|cantonese|hakka|teochew|hainanese/i.test(cuisine)) continue
  const minutes = parseDuration(raw.totalTime)
  if (minutes == null || minutes > 90) continue
  if (!Array.isArray(raw.ingredients) || raw.ingredients.length < 3) continue
  if (!Array.isArray(raw.steps) || raw.steps.length < 3) continue
  const category = String(raw.category || '')
  if (/kuih|kek|biskut|dessert|puding|ais|cake|bread|baking|cookie|cucur/i.test(category)) continue

  const source = file.split(/[\\/]/)[2]
  const slug = file.replace(/\\/g, '/').split('/').pop().replace(/\.json$/, '')
  const lines = linesBySlug.get(slug) || []

  const items = []
  let mapped = 0
  for (const line of lines) {
    const name = normalise(line.name)
    if (!name) continue
    const ids = resolveIds(name)
    if (ids.length === 0) {
      unmapped.set(name, (unmapped.get(name) || 0) + 1)
      continue
    }
    const { unit, amount } = toUnit(line.unit, line.amount)
    mapped += ids.length
    // A compound line ("garam dan gula") expands to one item per resolved id,
    // sharing the line's amount/unit. Skip ids already present.
    for (const id of ids) {
      if (!CANONICAL_IDS.has(id) || items.some((i) => i.id === id)) continue
      const entry = {
        id,
        amount: Number.isFinite(amount) && amount > 0 ? amount : 0,
        unit,
      }
      if (line.note) entry.note = line.note
      items.push(entry)
    }
  }
  if (mapped < 2 || items.length < 2) continue

  // Split into ingredients vs extras
  const mainItems = []
  const extraItems = []
  for (const item of items) {
    if (EXTRA_IDS.has(item.id)) extraItems.push(item)
    else mainItems.push(item)
  }
  if (mainItems.length === 0) continue

  // Halal determination: any haram-labeled canonical ingredient -> haram
  let halal = 'halal'
  for (const item of items) {
    if (halalById.get(item.id) === 'haram') { halal = 'haram'; break }
  }

  const name = String(raw.name || '').replace(/^Resepi\s+/i, '').trim()
  const ids = mainItems.map((i) => i.id)
  const fit = buildFit(ids.map((id) => {
    const c = canonical.find((x) => x.id === id)
    return { name: c ? c.name : id }
  }))

  recipes.push({
    id: slugify(name) || slug,
    name,
    minutes,
    servings: parseServings(raw.yield),
    equipment: guessEquipment(raw.steps),
    source: {
      name: raw.author || SOURCE_NAMES[source] || source,
      url: raw.sourceUrl || '',
    },
    version: '',
    fit,
    halal,
    tags: deriveTags(raw, raw.steps),
    ingredients: mainItems,
    extras: extraItems,
    steps: raw.steps,
  })
}
// Curated ground-truth recipes that ship regardless of what the scraped corpus
// yields. They are not subject to the scraped filters above, and they always
// come first so the scrape cap never evicts them.
const AUTHORED = JSON.parse(await readFile('scripts/authored-recipes.json', 'utf8'))
for (const r of AUTHORED) {
  if (!r.halal) r.halal = 'halal'
  if (!r.tags) r.tags = []
}
const authoredIds = new Set(AUTHORED.map((r) => r.id))

// Dedup scraped ids (different sources, same dish name), sort by richness, then
// cap — leaving room for the authored rows.
const seenIds = new Set()
const scraped = []
for (const r of recipes) {
  if (authoredIds.has(r.id)) continue
  if (seenIds.has(r.id)) continue
  seenIds.add(r.id)
  scraped.push(r)
}
scraped.sort((a, b) => (b.ingredients.length + b.extras.length) - (a.ingredients.length + a.extras.length))
const kept = [...AUTHORED, ...scraped.slice(0, 120 - AUTHORED.length)]


// ---------------------------------------------------------------------------
// Serialize
// ---------------------------------------------------------------------------
const quote = (v) =>
  "'" + String(v).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '') + "'"

function serialiseItem (item) {
  const fields = [`id: ${quote(item.id)}`, `amount: ${item.amount}`, `unit: ${quote(item.unit)}`]
  if (item.note) fields.push(`note: ${quote(item.note)}`)
  return `      { ${fields.join(', ')} },`
}

function serialiseRecipe (r) {
  const lines = []
  lines.push('  {')
  lines.push(`    id: ${quote(r.id)},`)
  lines.push(`    name: ${quote(r.name)},`)
  lines.push(`    minutes: ${r.minutes},`)
  lines.push(`    servings: ${r.servings},`)
  lines.push(`    equipment: ${quote(r.equipment)},`)
  lines.push(`    source: { name: ${quote(r.source.name)}, url: ${quote(r.source.url)} },`)
  lines.push(`    version: ${quote(r.version)},`)
  lines.push(`    fit: ${quote(r.fit)},`)
  lines.push(`    halal: ${quote(r.halal)},`)
  lines.push(`    tags: [${r.tags.map(quote).join(', ')}],`)
  lines.push('    ingredients: [')
  for (const item of r.ingredients) lines.push(serialiseItem(item))
  lines.push('    ],')
  lines.push('    extras: [')
  for (const item of r.extras) lines.push(serialiseItem(item))
  lines.push('    ],')
  lines.push('    steps: [')
  for (const step of r.steps) lines.push(`      ${quote(step)},`)
  lines.push('    ],')
  lines.push('  },')
  return lines.join('\n')
}

const output = [
  '// Generated by scripts/build-recipes.mjs — edit the script, not this file.',
  '',
  'export const recipes = [',
  ...kept.map(serialiseRecipe),
  ']',
  '',
].join('\n')

await writeFile(OUTPUT, output)
console.log(`Wrote ${kept.length} recipes to ${OUTPUT} (from ${recipes.length} candidates)`)
console.log(`Halal: ${kept.filter((r) => r.halal === 'halal').length}, haram: ${kept.filter((r) => r.halal === 'haram').length}`)
if (unmapped.size > 0) {
  const top = [...unmapped.entries()].sort((a, b) => b[1] - a[1]).slice(0, 20)
  console.log(`Top unmapped names (${unmapped.size} distinct):`)
  for (const [name, count] of top) console.log(`  ${count} ${name}`)
}
