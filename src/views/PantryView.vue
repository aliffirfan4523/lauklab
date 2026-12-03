<script setup>

import { computed, inject, ref } from 'vue'
import { UNIT_FAMILY } from '../lib/units.js'
import { EQUIPMENT } from '../store/pantry.js'
import { ingredients } from '../data/ingredients.js'

const pantry = inject('pantry')
if (!pantry) throw new Error('PantryView requires the pantry store to be provided')

const byId = new Map(ingredients.map(entry => [entry.id, entry]))
const GROUPS = ['Proteins', 'Produce', 'Staples']
const UNIT_FAMILIES = ['mass', 'volume', 'count']
const FAMILY_LABEL = { mass: 'Weight (g, kg)', volume: 'Volume (ml, l, tsp, tbsp, cup)', count: 'Count (pieces, eggs, cloves…)' }

// --- ingredient picker ------------------------------------------------------
const query = ref('')
const open = ref(false)
const activeIndex = ref(-1)
const selected = ref(null)
const amount = ref('')
const unit = ref('g')
const listboxId = 'pantry-ingredient-listbox'
const optionId = index => `${listboxId}-option-${index}`

const matches = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return []
  return ingredients
    .filter(entry => {
      const name = (entry.name || '').toLowerCase()
      const alias = (entry.alias || '').toLowerCase()
      return name.includes(q) || alias.includes(q)
    })
    .slice(0, 8)
})

function highlight (text, q) {
  const index = text.toLowerCase().indexOf(q.toLowerCase())
  if (index === -1) return [{ text, match: false }]
  return [
    { text: text.slice(0, index), match: false },
    { text: text.slice(index, index + q.length), match: true },
    { text: text.slice(index + q.length), match: false },
  ].filter(part => part.text)
}

function openList () {
  open.value = true
  activeIndex.value = matches.value.length ? 0 : -1
}

function moveActive (delta) {
  if (!matches.value.length) return
  const next = activeIndex.value === -1 ? 0 : (activeIndex.value + delta + matches.value.length) % matches.value.length
  activeIndex.value = next
}

function choose (entry) {
  selected.value = entry
  query.value = entry.name
  unit.value = entry.group === 'Staples' ? 'g' : 'piece'
  open.value = false
  activeIndex.value = -1
}

function onEnter () {
  if (open.value && activeIndex.value >= 0 && matches.value[activeIndex.value]) choose(matches.value[activeIndex.value])
  else if (selected.value) add()
  else if (matches.value.length) choose(matches.value[0])
}

function add () {
  if (!selected.value) return
  if (!pantry.addItem(selected.value.id, Number(amount.value), unit.value)) return
  amount.value = ''
  query.value = ''
  selected.value = null
  activeIndex.value = -1
  open.value = false
}

// --- pantry list ------------------------------------------------------------
const itemsByGroup = computed(() => {
  const buckets = new Map(GROUPS.map(group => [group, []]))
  for (const item of pantry.pantry.items) {
    const entry = byId.get(item.id)
    if (!entry) continue
    if (!buckets.has(entry.group)) buckets.set(entry.group, [])
    buckets.get(entry.group).push({ ...item, entry })
  }
  return GROUPS.map(group => ({ group, items: buckets.get(group) }))
})

const draftAmounts = ref({})
function draftOf (item) {
  return item.id in draftAmounts.value ? draftAmounts.value[item.id] : item.amount
}
function commitAmount (item) {
  pantry.updateAmount(item.id, Number(draftAmounts.value[item.id]))
  draftAmounts.value[item.id] = pantry.pantry.items.find(entry => entry.id === item.id)?.amount ?? 0
}

const unitsByFamily = UNIT_FAMILIES.map(family => ({
  family,
  units: Object.entries(UNIT_FAMILY).filter(([, value]) => value === family).map(([name]) => name),
}))

// --- seed basics + halal preference ----------------------------------------
const showSeed = computed(() => pantry.pantry.items.length < 5)
function seed () {
  const seeded = pantry.seedStaples(ingredients)
  seedMessage.value = seeded
    ? `Added ${getStapleDefaults(ingredients).length} common staples you can confirm below.`
    : 'Your staples list is already set — nothing to add.'
}

const halalInfo = 'Filters recipe suggestions to ones flagged halal. This is an automatic flag from the recipe data, not a certification.'
</script>

<template>
  <div class="pantry">
    <h1>My pantry</h1>
    <p class="lede">Keep your kitchen's staples here so meals can be matched to what you actually have. Nothing leaves this device.</p>

    <!-- Preferences -->
    <section class="card" aria-labelledby="prefs-heading">
      <h2 id="prefs-heading">Preferences</h2>
      <label class="toggle">
        <input
          type="checkbox"
          :checked="pantry.pantry.showHalalOnly"
          @change="pantry.setShowHalalOnly($event.target.checked)"
        />
        <span>Halal only</span>
      </label>
      <p class="hint">{{ halalInfo }}</p>
      <div v-if="showSeed" class="seed">
        <button type="button" class="button" @click="seed">I have the basics</button>
        <p v-if="seedMessage" class="hint" aria-live="polite" role="status">{{ seedMessage }}</p>
      </div>
    </section>

    <!-- Constraints -->
    <section class="card" aria-labelledby="constraints-heading">
      <h2 id="constraints-heading">Cooking constraints</h2>
      <div class="constraint-grid">
        <div class="field">
          <label for="servings">Servings</label>
          <div class="stepper">
            <button type="button" @click="pantry.setServings(pantry.pantry.servings - 1)" :disabled="pantry.pantry.servings <= 1" aria-label="Fewer servings">−</button>
            <input id="servings" type="number" min="1" :value="pantry.pantry.servings" @change="pantry.setServings($event.target.value)" />
            <button type="button" @click="pantry.setServings(pantry.pantry.servings + 1)" aria-label="More servings">+</button>
          </div>
        </div>
        <div class="field">
          <label for="max-minutes">Max cooking time (minutes)</label>
          <input id="max-minutes" type="number" min="1" step="5" :value="pantry.pantry.maxMinutes" @change="pantry.setMaxMinutes($event.target.value)" />
        </div>
        <fieldset class="field equipment">
          <legend>Equipment I have</legend>
          <label v-for="name in equipmentChoices" :key="name" class="chip">
            <input type="checkbox" :checked="pantry.pantry.equipment.includes(name)" @change="pantry.toggleEquipment(name)" />
            <span>{{ name }}</span>
          </label>
        </fieldset>
      </div>
    </section>

    <!-- Add ingredient -->
    <section class="card" aria-labelledby="add-heading">
      <h2 id="add-heading">Add an ingredient</h2>
      <div v-if="selected" class="picked">
        <p><strong>{{ selected.name }}</strong> <span v-if="selected.alias" class="alias">{{ selected.alias }}</span></p>
        <div class="add-row">
          <div class="field">
            <label for="amount">Amount</label>
            <input id="amount" v-model="amount" type="number" min="0" step="any" placeholder="e.g. 2" />
          </div>
          <div class="field">
            <label for="unit">Unit</label>
            <select id="unit" v-model="unit">
              <optgroup v-for="group in unitsByFamily" :key="group.family" :label="FAMILY_LABEL[group.family]">
                <option v-for="name in group.units" :key="name" :value="name">{{ name }}</option>
              </optgroup>
            </select>
          </div>
          <button type="button" class="button" @click="add" :disabled="!amount">Add</button>
          <button type="button" class="text-button" @click="selected = null">Cancel</button>
        </div>
      </div>
      <div v-else class="field">
        <label for="ingredient-query">Search ingredients</label>
        <input
          id="ingredient-query"
          v-model="query"
          type="text"
          autocomplete="off"
          role="combobox"
          :aria-expanded="open && matches.length > 0"
          :aria-activedescendant="open && activeIndex >= 0 ? optionId(activeIndex) : undefined"
          placeholder="Type a name or Malay alias, e.g. bawang"
          @input="openList"
          @focus="openList"
          @keydown.down.prevent="moveActive(1)"
          @keydown.up.prevent="moveActive(-1)"
          @keydown.enter.prevent="onEnter"
          @keydown.escape="open = false; activeIndex = -1"
        />
        <ul v-if="open && matches.length" :id="listboxId" class="options" role="listbox">
          <li
            v-for="(entry, index) in matches"
            :key="entry.id"
            :id="optionId(index)"
            role="option"
            :aria-selected="index === activeIndex"
            :class="{ active: index === activeIndex }"
            @mouseenter="activeIndex = index"
            @mousedown.prevent="choose(entry)"
          >
            <span v-for="(part, partIndex) in highlight(entry.name, query.trim())" :key="partIndex" :class="{ mark: part.match }">{{ part.text }}</span>
            <span v-if="entry.alias" class="alias">{{ entry.alias }}</span>
          </li>
        </ul>
        <p v-else-if="open && query.trim() && !matches.length" class="hint">No ingredient matches that search.</p>
      </div>
    </section>

    <!-- My pantry -->
    <section class="card" aria-labelledby="list-heading">
      <h2 id="list-heading">My pantry list</h2>
      <p v-if="!pantry.pantry.items.length" class="empty">Your pantry is empty. Add ingredients above to see them grouped here.</p>
      <div v-for="group in itemsByGroup" :key="group.group" class="group">
        <template v-if="group.items.length">
          <h3>{{ group.group }}</h3>
          <ul class="rows">
            <li v-for="item in group.items" :key="item.id" class="row">
              <div class="row-name">
                <span class="name">{{ item.entry.name }}</span>
                <span v-if="item.entry.alias" class="alias">{{ item.entry.alias }}</span>
                <span v-if="item.entry.halal === 'haram'" class="warn">non-halal</span>
              </div>
              <div class="row-edit">
                <label class="sr-only" :for="'amount-' + item.id">Amount of {{ item.entry.name }}</label>
                <input :id="'amount-' + item.id" type="number" min="0" step="any" :value="draftOf(item)" @input="draftAmounts[item.id] = $event.target.value" @change="commitAmount(item)" />
                <label class="sr-only" :for="'unit-' + item.id">Unit for {{ item.entry.name }}</label>
                <select :id="'unit-' + item.id" :value="item.unit" @change="pantry.setUnit(item.id, $event.target.value)">
                  <optgroup v-for="group in unitsByFamily" :key="group.family" :label="FAMILY_LABEL[group.family]">
                    <option v-for="name in group.units" :key="name" :value="name">{{ name }}</option>
                  </optgroup>
                </select>
              </div>
              <button type="button" class="text-button" @click="pantry.removeItem(item.id)">Remove</button>
            </li>
          </ul>
        </template>
      </div>

      <div class="staples" v-if="pantry.pantry.items.length">
        <h3>Confirmed staples</h3>
        <p class="hint">Tick the pantry items you always keep on hand.</p>
        <div class="chip-list">
          <label v-for="item in pantry.pantry.items" :key="item.id" class="chip">
            <input type="checkbox" :checked="pantry.hasStaple(item.id)" @change="pantry.toggleStaple(item.id)" />
            <span>{{ pantry.nameOf(item.id) }}</span>
          </label>
        </div>
      </div>
    </section>
  </div>
</template>

<style scoped>
.pantry { display: grid; gap: 1.5rem; }
.pantry h1 { color: var(--green); font-size: clamp(2rem, 4vw, 2.75rem); letter-spacing: -.035em; }
.lede { color: var(--muted); max-width: 60ch; }
.card { border: 1px solid var(--border); border-radius: 12px; background: var(--paper); padding: 1.5rem; display: grid; gap: 1rem; }
.card h2 { color: var(--green); font-size: 1.4rem; letter-spacing: -.02em; }
.card h3 { font-size: 1rem; font-weight: 600; color: var(--ink); }
.constraint-grid { display: grid; gap: 1.25rem; grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr)); }
.field { display: grid; gap: .4rem; }
.field label, .field legend { font-size: .875rem; font-weight: 600; color: var(--muted); }
.field legend { padding: 0; }
.stepper { display: inline-flex; align-items: stretch; }
.stepper button { min-width: 48px; min-height: 48px; border: 1px solid var(--border); background: var(--wash); color: var(--ink); font-size: 1.25rem; cursor: pointer; }
.stepper button:first-child { border-radius: 8px 0 0 8px; }
.stepper button:last-child { border-radius: 0 8px 8px 0; }
.stepper button:disabled { opacity: .5; cursor: default; }
.stepper input { width: 4rem; text-align: center; }
input, select { min-height: 48px; padding: .5rem .7rem; font: inherit; color: var(--ink); background: var(--cream); border: 1px solid var(--border); border-radius: 8px; }
.equipment { border: 0; padding: 0; margin: 0; }
.chip-list, .equipment { display: flex; flex-wrap: wrap; gap: .5rem; }
.chip { display: inline-flex; align-items: center; gap: .5rem; min-height: 48px; padding: .35rem .8rem; border: 1px solid var(--border); border-radius: 999px; background: var(--wash); font-size: .9rem; cursor: pointer; }
.chip input { accent-color: var(--primary); }
.picked p { margin: 0; }
.add-row { display: flex; flex-wrap: wrap; align-items: flex-end; gap: .75rem; }
.add-row .field label { display: block; }
.button { border: 1px solid var(--primary); border-radius: 6px; background: var(--primary); color: var(--on-primary); font: inherit; font-weight: 600; min-height: 48px; padding: .8rem 1.4rem; cursor: pointer; }
.button:hover:not(:disabled) { background: var(--primary-hover); }
.button:disabled { opacity: .55; cursor: default; }
.text-button { border: 0; background: none; color: var(--muted); font: inherit; font-weight: 600; min-height: 48px; padding: .5rem .5rem; cursor: pointer; text-decoration: underline; }
.text-button:hover { color: var(--orange); }
.options { position: relative; z-index: 2; margin: .25rem 0 0; padding: .3rem; list-style: none; border: 1px solid var(--border); border-radius: 10px; background: var(--cream); max-height: 16rem; overflow: auto; }
.options li { display: flex; justify-content: space-between; gap: 1rem; min-height: 44px; align-items: center; padding: .4rem .6rem; border-radius: 8px; cursor: pointer; }
.options li.active { background: var(--wash); }
.options .mark { background: var(--wash); border-radius: 3px; }
.hint { color: var(--muted); font-size: .875rem; }
.alias { color: var(--muted); font-size: .875rem; }
.empty { color: var(--muted); }
.group { display: grid; gap: .5rem; }
.rows { margin: 0; padding: 0; list-style: none; }
.row { display: flex; align-items: center; flex-wrap: wrap; gap: .75rem 1rem; padding-block: .6rem; border-bottom: 1px solid var(--divider); }
.row:last-child { border-bottom: 0; }
.row-name { flex: 1 1 12rem; display: grid; }
.name { font-weight: 600; }
.row-edit { display: flex; gap: .5rem; }
.row-edit input { width: 6rem; }
.row-edit select { width: 8rem; }
.staples { border-top: 1px solid var(--divider); padding-top: 1rem; display: grid; gap: .5rem; }
.toggle { display: inline-flex; align-items: center; gap: .6rem; font-weight: 600; cursor: pointer; }
.toggle input { width: 1.15rem; height: 1.15rem; accent-color: var(--primary); }
.seed { display: grid; gap: .5rem; justify-items: start; }
.warn { display: inline-flex; align-items: center; min-height: 24px; padding: .05rem .5rem; border-radius: 999px; border: 1px dashed var(--muted); color: var(--muted); font-size: .7rem; font-weight: 600; letter-spacing: .03em; text-transform: uppercase; }

</style>
