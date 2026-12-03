import { readFile, writeFile } from 'node:fs/promises'
import { ADDITIONS } from './recipe-mappings.mjs'

const VOCABULARY = new URL('../research/normalized/vocabulary.json', import.meta.url)
const OUTPUT = new URL('../src/data/ingredients.js', import.meta.url)

// Research canonical ids that are incoherent merges and are dropped outright.
// Each entry must have a reason; the script fails if a dropped id is ever mapped.
const DROPPED = new Set([
  'fish', // mixes dried cuttlefish, salted fish, fish paste and stock cubes
  'polygonum', // taxonomy name; mixes daun kesum with unrelated herbs
])

// Split / merge notes, applied in the table below:
// - chili -> birdseye-chili, dried-chili, red-chili, chili-paste, chili-sauce.
//   Dropped: chili bean paste, chili oil.
// - flour -> flour (wheat), rice-flour, glutinous-rice-flour, tapioca-flour.
//   Dropped: bread, cake, pau and sago flour variants.
// - prawn -> prawn, dried-shrimp. Shrimp paste stays in belacan.
// - lime -> lime, kaffir-lime-leaf.
// - potato -> potato, sweet-potato.
// - pepper -> bell-pepper. Black and white pepper already have their own ids.
// - yam -> yam (taro). Dropped: tom yam paste, yam bean.
// - fish, polygonum -> dropped (see DROPPED).
// - cooking-wine -> merged into shaoxing-wine.
// - egg, chicken, tamarind keep their good aliases and ignore bad merges.
// - wheat-noodle (yellow noodles) and rice-vermicelli (bihun) are pantry staples used by the
//   authored meals but have no research canonical; they are hand-curated rows.
// - peanut-butter comes from the `peanut` research id, which mixes roasted peanuts with the
//   spread; the label below is hand-curated.
// - The remaining research ids (red-date, duck, candlenut and the long tail of
//   mooncake/dim sum/herbal-soup specials) are outside the starter pantry and left unmapped.
//
// `from` lists the research canonical ids that supply the `name`/`alias` label; empty means
// the row is hand-curated because no matching research id exists.
const TABLE = [
  { id: 'anchovy', name: 'Dried anchovies', alias: 'Ikan bilis', group: 'Proteins', from: ['anchovy'] },
  { id: 'baking-powder', name: 'Baking powder', alias: 'Baking powder', group: 'Staples', from: ['baking-powder'] },
  { id: 'baking-soda', name: 'Baking soda', alias: 'Baking soda', group: 'Staples', from: ['baking-soda'] },
  { id: 'bean-sprouts', name: 'Bean sprouts', alias: 'Taugeh', group: 'Produce', from: ['bean-sprouts'] },
  { id: 'beef', name: 'Beef', alias: 'Beef', group: 'Proteins', from: ['beef'] },
  { id: 'belacan', name: 'Belacan', alias: 'Belacan', group: 'Staples', from: ['belacan'] },
  { id: 'bell-pepper', name: 'Bell pepper', alias: 'Bell pepper', group: 'Produce', from: ['pepper'] },
  { id: 'birdseye-chili', name: "Bird's eye chilli", alias: 'Cili padi', group: 'Produce', from: ['chili', 'birdseye-chili'] },
  { id: 'black-pepper', name: 'Black pepper', alias: 'Lada hitam', group: 'Staples', from: ['black-pepper'] },
  { id: 'butter', name: 'Butter', alias: 'Butter', group: 'Staples', from: ['butter'] },
  { id: 'cabbage', name: 'Cabbage', alias: 'Cabbage', group: 'Produce', from: ['cabbage'] },
  { id: 'carrot', name: 'Carrot', alias: 'Lobak merah', group: 'Produce', from: ['carrot'] },
  { id: 'chicken', name: 'Chicken', alias: 'Ayam', group: 'Proteins', from: ['chicken'] },
  { id: 'chili-paste', name: 'Chili paste', alias: 'Cili kisar', group: 'Staples', from: ['chili', 'chili-paste'] },
  { id: 'chili-sauce', name: 'Chili sauce', alias: 'Sos cili', group: 'Staples', from: ['chili', 'chili-sauce'] },
  { id: 'coconut-milk', name: 'Coconut milk', alias: 'Santan', group: 'Staples', from: ['coconut-milk'] },
  { id: 'cooked-rice', name: 'Cooked rice', alias: 'Nasi', group: 'Staples', from: ['cooked-rice'] },
  { id: 'cooking-oil', name: 'Cooking oil', alias: 'Minyak masak', group: 'Staples', from: ['cooking-oil'] },
  { id: 'coriander', name: 'Coriander', alias: 'Coriander', group: 'Produce', from: ['coriander'] },
  { id: 'cornstarch', name: 'Cornstarch', alias: 'Tepung jagung', group: 'Staples', from: ['cornstarch'] },
  { id: 'cucumber', name: 'Cucumber', alias: 'Timun', group: 'Produce', from: ['cucumber'] },
  { id: 'curry-powder', name: 'Curry powder', alias: 'Serbuk kari', group: 'Staples', from: ['curry-powder'] },
  { id: 'dark-soy-sauce', name: 'Dark soy sauce', alias: 'Dark soy sauce', group: 'Staples', from: ['dark-soy-sauce'] },
  { id: 'dried-chili', name: 'Dried chilli', alias: 'Cili kering', group: 'Produce', from: ['chili', 'dried-chili'] },
  { id: 'dried-shrimp', name: 'Dried shrimp', alias: 'Udang kering', group: 'Proteins', from: ['prawn'] },
  { id: 'egg', name: 'Eggs', alias: 'Telur', group: 'Proteins', from: ['egg'] },
  { id: 'fish-sauce', name: 'Fish sauce', alias: 'Sos ikan', group: 'Staples', from: ['fish-sauce'] },
  { id: 'flour', name: 'All-purpose flour', alias: 'Tepung gandum', group: 'Staples', from: ['flour'] },
  { id: 'galangal', name: 'Galangal', alias: 'Lengkuas', group: 'Produce', from: ['galangal'] },
  { id: 'garlic', name: 'Garlic', alias: 'Bawang putih', group: 'Produce', from: ['garlic'] },
  { id: 'ginger', name: 'Ginger', alias: 'Halia', group: 'Produce', from: ['ginger'] },
  { id: 'glutinous-rice-flour', name: 'Glutinous rice flour', alias: 'Glutinous rice flour', group: 'Staples', from: ['flour'] },
  { id: 'kaffir-lime-leaf', name: 'Kaffir lime leaves', alias: 'Daun limau purut', group: 'Produce', from: ['lime'] },
  { id: 'shiitake', name: 'Dried shiitake', alias: 'Dried shiitake', group: 'Produce', from: [] },
  { id: 'lime', name: 'Lime', alias: 'Limau nipis', group: 'Produce', from: ['lime'] },
  { id: 'milk', name: 'Milk', alias: 'Milk', group: 'Staples', from: ['milk'] },
  { id: 'mushroom', name: 'Mushroom', alias: 'Mushroom', group: 'Produce', from: ['mushroom'] },
  { id: 'onion', name: 'Onion', alias: 'Bawang besar', group: 'Produce', from: ['onion'] },
  { id: 'oyster-sauce', name: 'Oyster sauce', alias: 'Sos tiram', group: 'Staples', from: ['oyster-sauce'] },
  { id: 'pandan', name: 'Pandan leaves', alias: 'Daun pandan', group: 'Produce', from: ['pandan'] },
  { id: 'peanut-butter', name: 'Peanut butter', alias: 'Peanut butter', group: 'Staples', from: ['peanut'] },
  { id: 'pork', name: 'Pork', alias: 'Pork', group: 'Proteins', from: ['pork'] },
  { id: 'potato', name: 'Potato', alias: 'Kentang', group: 'Produce', from: ['potato'] },
  { id: 'prawn', name: 'Prawns', alias: 'Udang', group: 'Proteins', from: ['prawn'] },
  { id: 'red-chili', name: 'Red chilli', alias: 'Cili merah', group: 'Produce', from: ['chili', 'red-chili'] },
  { id: 'rice', name: 'Rice', alias: 'Beras', group: 'Staples', from: ['rice'] },
  { id: 'rice-flour', name: 'Rice flour', alias: 'Tepung beras', group: 'Staples', from: ['flour', 'rice-flour'] },
  { id: 'rice-vermicelli', name: 'Rice vermicelli', alias: 'Bihun', group: 'Staples', from: [] },
  { id: 'salt', name: 'Salt', alias: 'Garam', group: 'Staples', from: ['salt'] },
  { id: 'sawi', name: 'Sawi', alias: 'Sawi', group: 'Produce', from: [] },
  { id: 'seasoning-powder', name: 'Seasoning powder', alias: 'Serbuk perasa', group: 'Staples', from: ['seasoning-powder'] },
  { id: 'sesame-oil', name: 'Sesame oil', alias: 'Sesame oil', group: 'Staples', from: ['sesame-oil'] },
  { id: 'shallot', name: 'Shallot', alias: 'Bawang merah', group: 'Produce', from: ['shallot'] },
  { id: 'shaoxing-wine', name: 'Shaoxing wine', alias: 'Shaoxing wine', group: 'Staples', from: ['shaoxing-wine', 'cooking-wine'] },
  { id: 'soy-sauce', name: 'Light soy sauce', alias: 'Light soy sauce', group: 'Staples', from: ['soy-sauce'] },
  { id: 'spring-onion', name: 'Spring onion', alias: 'Spring onion', group: 'Produce', from: ['spring-onion'] },
  { id: 'sugar', name: 'Sugar', alias: 'Gula', group: 'Staples', from: ['sugar'] },
  { id: 'sweet-potato', name: 'Sweet potato', alias: 'Sweet potato', group: 'Produce', from: ['potato'] },
  { id: 'sweet-soy-sauce', name: 'Sweet soy sauce', alias: 'Kicap manis', group: 'Staples', from: ['sweet-soy-sauce'] },
  { id: 'tamarind', name: 'Tamarind', alias: 'Asam jawa', group: 'Staples', from: ['tamarind'] },
  { id: 'tamarind-slice', name: 'Tamarind slices', alias: 'Asam gelugor', group: 'Staples', from: ['tamarind-slice'] },
  { id: 'tapioca-flour', name: 'Tapioca flour', alias: 'Tapioca flour', group: 'Staples', from: ['flour'] },
  { id: 'tofu', name: 'Tofu', alias: 'Tauhu', group: 'Proteins', from: ['tofu'] },
  { id: 'tomato', name: 'Tomato', alias: 'Tomato', group: 'Produce', from: ['tomato'] },
  { id: 'tomato-sauce', name: 'Tomato sauce', alias: 'Sos tomato', group: 'Staples', from: ['tomato-sauce'] },
  { id: 'turmeric', name: 'Turmeric', alias: 'Kunyit', group: 'Staples', from: ['turmeric'] },
  { id: 'water', name: 'Water', alias: 'Air', group: 'Staples', from: ['water'] },
  { id: 'water-spinach', name: 'Water spinach', alias: 'Kangkung', group: 'Produce', from: ['water-spinach'] },
  { id: 'wheat-noodle', name: 'Yellow noodles', alias: 'Mi kuning', group: 'Staples', from: [] },
  { id: 'white-pepper', name: 'White pepper', alias: 'White pepper', group: 'Staples', from: ['white-pepper'] },
  { id: 'yam', name: 'Yam', alias: 'Yam', group: 'Produce', from: ['yam'] },
  { id: 'yeast', name: 'Yeast', alias: 'Yeast', group: 'Staples', from: ['yeast'] },
  { id: 'lemongrass', name: 'Lemongrass', alias: 'Serai', group: 'Produce', from: [] },
]

// Rows introduced by the recipe compiler (scripts/build-recipes.mjs) that have no
// research canonical; appended here so both scripts agree on the canonical set.
const existingIds = new Set(TABLE.map((entry) => entry.id))
for (const entry of ADDITIONS) {
  if (!existingIds.has(entry.id)) TABLE.push(entry)
}

const GROUPS = new Set(['Produce', 'Proteins', 'Staples'])

const quote = (value) => "'" + value.replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'"

const research = JSON.parse(await readFile(VOCABULARY, 'utf8'))
const researchIds = new Set(research.canonical.map((entry) => entry.id))

for (const id of DROPPED) {
  if (TABLE.some((entry) => entry.from.includes(id))) {
    throw new Error(`Dropped research id is still mapped: ${id}`)
  }
}

const covered = new Set()
for (const entry of TABLE) {
  if (!entry.id || !entry.name || !entry.alias) throw new Error(`Incomplete entry: ${JSON.stringify(entry)}`)
  if (!GROUPS.has(entry.group)) throw new Error(`Bad group for ${entry.id}: ${entry.group}`)
  for (const source of entry.from) {
    if (!researchIds.has(source)) throw new Error(`Unknown research id for ${entry.id}: ${source}`)
    covered.add(source)
  }
}
if (TABLE.length < 80 || TABLE.length > 180) {
  throw new Error(`Ingredient table should contain 80-180 entries, got ${TABLE.length}`)
}

// Halal status. Only pork-derived and alcohol-bearing ingredients are haram;
// everything else (including seafood-derived belacan / ikan bilis) is halal.
const HARAM = new Set(['pork', 'lard', 'shaoxing-wine', 'cooking-wine', 'bacon', 'chinese-sausage'])

// Malaysian household staples (from the research pantry) — surfaced for the
// "what do you have at home?" onboarding flow.
const STAPLES = new Set([
  'salt', 'sugar', 'cooking-oil', 'garlic', 'shallot', 'egg', 'water',
  'soy-sauce', 'sweet-soy-sauce', 'oyster-sauce', 'fish-sauce', 'chili-paste',
  'white-pepper', 'black-pepper', 'belacan', 'cooked-rice', 'rice',
  'wheat-noodle', 'coconut-milk', 'turmeric', 'lemongrass', 'ginger',
  'tamarind', 'tomato-sauce', 'chili-sauce',
])

// Research ids that are neither mapped nor dropped are out of scope for now: the starter
// pantry only needs Malaysian cooking staples, not mooncake or herbal-soup specials.
const ingredients = [...TABLE].sort((a, b) => a.id.localeCompare(b.id))
const lines = ingredients.map(
  ({ id, name, alias, group }) => {
    const halal = HARAM.has(id) ? 'haram' : 'halal'
    const isStaple = STAPLES.has(id)
    const parts = [
      `id: ${quote(id)}`,
      `name: ${quote(name)}`,
      `alias: ${quote(alias)}`,
      `group: ${quote(group)}`,
      `halal: ${quote(halal)}`,
      `isStaple: ${isStaple}`,
    ]
    return `  { ${parts.join(', ')} },`
  },
)

const output = [
  '// Generated by scripts/build-vocabulary.mjs — edit the script, not this file.',
  '',
  'export const ingredients = [',
  ...lines,
  ']',
  '',
].join('\n')

await writeFile(OUTPUT, output)
console.log(`Wrote ${ingredients.length} ingredients to src/data/ingredients.js`)
