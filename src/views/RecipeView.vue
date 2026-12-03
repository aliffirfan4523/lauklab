<script setup>
import { computed, inject, ref } from 'vue'
import { recipes } from '../data/recipes.js'
import { ingredients } from '../data/ingredients.js'
import { matchRecipe } from '../lib/match.js'
import { convert } from '../lib/units.js'
import { scaleRecipe, formatAmount } from '../lib/scale.js'

const pantry = inject('pantry')
const nameOf = id => pantry.nameOf(id)
const aliasById = new Map(ingredients.map(entry => [entry.id, entry.alias]))
const aliasOf = id => aliasById.get(id) ?? ''

// Route param read straight from the hash — no router import needed here.
const id = location.hash.split('/').pop()
const recipe = recipes.find(entry => entry.id === id)

const targetServings = ref(pantry.pantry.servings)

// Scaled recipe drives both the display amounts and the cook deduction, so a
// cook at a non-default serving count deducts the amount actually used.
const scaled = computed(() => (recipe ? scaleRecipe(recipe, targetServings.value) : null))
const isScaled = computed(() => recipe && targetServings.value !== recipe.servings)

const result = computed(() => (recipe ? matchRecipe(scaled.value, pantry.pantry) : null))

const shortageIds = computed(() => new Set((result.value?.shortages ?? []).map(line => line.id)))
const unknownIds = computed(() => new Set((result.value?.unknown ?? []).map(line => line.id)))

// Satisfied = engine did not flag the line as a shortage or an unknown family mismatch.
const isSatisfied = line => !shortageIds.value.has(line.id) && !unknownIds.value.has(line.id)
const isUnknown = id => unknownIds.value.has(id)

// Recipe lines (with their scaled amount/unit) for every shortage, to show in "extras".
const shortageLines = computed(() => {
  if (!scaled.value) return []
  const lines = [...(scaled.value.ingredients ?? []), ...(scaled.value.extras ?? [])]
  return lines.filter(line => shortageIds.value.has(line.id))
})

const satisfiedIngredients = computed(() => (scaled.value?.ingredients ?? []).filter(isSatisfied))
const extraLines = computed(() => [...(scaled.value?.extras ?? []), ...shortageLines.value])

function amountText (line) {
  const amount = formatAmount(line.amount, line.unit)
  return `${amount} ${line.unit}`.trim()
}

// Shopping list rows for shortages: largest missing amount per ingredient id.
function shortageItems () {
  const byId = new Map()
  for (const shortage of result.value?.shortages ?? []) {
    const amount = shortage.missing ?? shortage.needed
    const prev = byId.get(shortage.id)
    if (!prev || amount > prev.amount) {
      byId.set(shortage.id, { id: shortage.id, amount, unit: shortage.unit })
    }
  }
  return [...byId.values()]
}

// A line is deductible when satisfied, measurable (not unknown-family) and not a confirmed staple.
function deductibles () {
  if (!scaled.value || !result.value) return []
  const out = []
  for (const line of [...(scaled.value.ingredients ?? []), ...(scaled.value.extras ?? [])]) {
    if (!isSatisfied(line) || pantry.hasStaple(line.id)) continue
    const item = pantry.pantry.items.find(entry => entry.id === line.id)
    if (!item) continue
    const reduction = convert(line.amount, line.unit, item.unit)
    if (reduction === null) continue // unknown unit / family mismatch — never deduct
    out.push({ line, item, reduction })
  }
  return out
}

const message = ref('')
const cooked = ref(false)

function cookNow () {
  const pending = deductibles()
  if (pending.length === 0) {
    cooked.value = false
    message.value = 'Nothing to deduct. Everything here is a confirmed staple, has an unclear amount, or is still missing from your pantry.'
    return
  }
  const parts = []
  for (const { line, item, reduction } of pending) {
    const next = Math.round((item.amount - reduction) * 100) / 100
    parts.push(`${nameOf(line.id).toLowerCase()} by ${reduction} ${item.unit}`)
    if (next <= 0) pantry.removeItem(line.id)
    else pantry.updateAmount(line.id, next)
  }
  cooked.value = true
  message.value = `Reduced ${parts.join(', ')}.`
}

const shoppingMessage = ref('')
let shoppingTimer = null
function addMissing () {
  const items = shortageItems()
  if (items.length === 0) return
  pantry.addToShoppingList(items)
  shoppingMessage.value = `${items.length} item${items.length === 1 ? '' : 's'} added to your shopping list`
  clearTimeout(shoppingTimer)
  shoppingTimer = setTimeout(() => { shoppingMessage.value = '' }, 3000)
}

function setServings (value) {
  const n = Math.round(Number(value))
  if (!Number.isFinite(n) || n < 1) return
  targetServings.value = n
}

function stepServings (delta) {
  setServings(targetServings.value + delta)
}

function toggleFavourite () {
  pantry.toggleFavourite(id)
}

// Algorithmic flag from the recipe corpus — not a certification claim.
const halalLabel = {
  halal: 'Flagged halal',
  ambiguous: 'Halal unclear',
  haram: 'Contains non-halal',
}
</script>

<template>
  <div class="recipe">
    <section v-if="!recipe" class="missing" aria-labelledby="missing-title">
      <h1 id="missing-title">Recipe not found</h1>
      <p>We don't have a recipe at this address. It may have moved or been removed.</p>
      <a class="button" href="#/app/match">Back to meals</a>
    </section>

    <template v-else>
      <header class="recipe-head">
        <p><a class="text-link" href="#/app/match">← All meals</a></p>
        <div class="title-row">
          <h1>{{ recipe.name }}</h1>
          <button
            type="button"
            class="fave"
            :class="{ on: pantry.isFavourite(id) }"
            :aria-pressed="pantry.isFavourite(id)"
            :aria-label="pantry.isFavourite(id) ? 'Remove from favourites' : 'Save to favourites'"
            @click="toggleFavourite"
          >{{ pantry.isFavourite(id) ? '★ Saved' : '☆ Save' }}</button>
        </div>
        <p class="version">{{ recipe.version }}</p>
        <p class="meta">
          <span class="badge" :class="`badge-${recipe.halal}`">{{ halalLabel[recipe.halal] ?? 'Halal status not set' }}</span>
          {{ recipe.minutes }} min · {{ recipe.equipment }}
        </p>
        <p class="fit">{{ recipe.fit }}</p>
        <a class="source" :href="recipe.source.url" target="_blank" rel="noopener">
          Source: {{ recipe.source.name }}
        </a>
      </header>

      <section class="block scaler" aria-labelledby="scaler-heading">
        <h2 id="scaler-heading">Servings</h2>
        <div class="stepper">
          <button type="button" @click="stepServings(-1)" :disabled="targetServings <= 1" aria-label="Fewer servings">−</button>
          <label class="sr-only" for="servings-input">Servings</label>
          <input id="servings-input" type="number" min="1" :value="targetServings" @change="setServings($event.target.value)" />
          <button type="button" @click="stepServings(1)" aria-label="More servings">+</button>
        </div>
        <p v-if="isScaled" class="scaled-note">
          Amounts below are scaled for {{ targetServings }} servings (recipe is written for {{ recipe.servings }}).
        </p>
        <p v-else class="scaled-note">Amounts below match the recipe's original {{ recipe.servings }} servings.</p>
      </section>

      <section class="block" aria-labelledby="ingredients-title">
        <h2 id="ingredients-title">Ingredients</h2>
        <div class="ing-grid">
          <div class="ing-col">
            <h3>From your pantry</h3>
            <ul class="ing-list have-list">
              <li v-for="line in satisfiedIngredients" :key="line.id">
                <span class="ing-name">{{ nameOf(line.id) }}</span>
                <span class="ing-alias">{{ aliasOf(line.id) }}</span>
                <span class="ing-amount">{{ amountText(line) }}</span>
              </li>
              <li v-if="satisfiedIngredients.length === 0" class="none">
                None of the core ingredients are covered by your pantry yet.
              </li>
            </ul>
          </div>
          <div class="ing-col">
            <h3>Extra ingredients</h3>
            <ul class="ing-list extra-list">
              <li v-for="line in extraLines" :key="line.id + (isUnknown(line.id) ? '-unknown' : '-short')">
                <span class="ing-name">{{ nameOf(line.id) }}</span>
                <span class="ing-alias">{{ aliasOf(line.id) }}</span>
                <span class="ing-amount">{{ amountText(line) }}</span>
                <span v-if="isUnknown(line.id)" class="ing-note">amount unclear — check your kitchen</span>
              </li>
              <li v-if="extraLines.length === 0" class="none">No extra ingredients needed.</li>
            </ul>
            <button
              v-if="shortageLines.length > 0"
              type="button"
              class="button"
              @click="addMissing"
            >Add {{ shortageItems().length }} missing to shopping list</button>
            <p v-if="shoppingMessage" class="flash" aria-live="polite" role="status">{{ shoppingMessage }}</p>
          </div>
        </div>
      </section>

      <section class="block" aria-labelledby="steps-title">
        <h2 id="steps-title">Steps</h2>
        <ol class="step-list">
          <li v-for="(step, index) in recipe.steps" :key="index">{{ step }}</li>
        </ol>
      </section>

      <section class="block cook" aria-labelledby="cook-title">
        <h2 id="cook-title">Cooked this?</h2>
        <p class="cook-note">
          Deducting keeps your pantry accurate. Amounts follow the servings you picked above.
          Confirmed staples and ingredients with unclear amounts stay untouched.
        </p>
        <button class="button" type="button" @click="cookNow">Deduct ingredients from pantry</button>
        <p v-if="message" class="cook-message" :class="{ ok: cooked }" aria-live="polite" role="status">
          {{ message }}
        </p>
      </section>
    </template>
  </div>
</template>

<style scoped>
.recipe { display: grid; gap: 2rem; }
.missing { border: 1px solid var(--border); border-radius: 12px; background: var(--paper); padding: 1.7rem; display: grid; gap: 1rem; justify-items: start; }
.missing h1 { color: var(--green); font-size: clamp(2rem, 4vw, 2.75rem); letter-spacing: -.035em; }
.recipe-head { display: grid; gap: .55rem; }
.recipe-head h1 { color: var(--green); font-size: clamp(2rem, 4vw, 2.75rem); letter-spacing: -.035em; }
.title-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 1rem; }
.fave { flex: 0 0 auto; min-height: 48px; padding: 0 1rem; border: 1px solid var(--border); border-radius: 8px; background: var(--wash); color: var(--ink); font: inherit; font-weight: 600; cursor: pointer; }
.fave.on { color: var(--orange); border-color: var(--orange); }
.version { color: var(--muted); font-size: .95rem; }
.meta { color: var(--muted); font-size: .875rem; display: flex; align-items: center; gap: .6rem; flex-wrap: wrap; }
.badge { display: inline-flex; align-items: center; min-height: 28px; padding: .15rem .6rem; border-radius: 999px; font-size: .75rem; font-weight: 600; letter-spacing: .02em; border: 1px solid var(--divider); color: var(--muted); background: var(--wash); }
.badge-halal { color: var(--green); border-color: var(--green); }
.badge-ambiguous { color: var(--orange); border-color: var(--orange); }
.badge-haram { color: var(--muted); border-style: dashed; }
.fit { color: var(--ink); max-width: 60ch; }
.source { display: inline-flex; align-items: center; min-height: 48px; font-size: .875rem; color: var(--muted); }
.block { border: 1px solid var(--border); border-radius: 12px; background: var(--paper); padding: 1.7rem; display: grid; gap: 1rem; }
.block h2 { color: var(--green); font-size: 1.4rem; letter-spacing: -.02em; }
.block h3 { font-size: 1rem; font-weight: 600; color: var(--ink); }
.stepper { display: inline-flex; align-items: stretch; }
.stepper button { min-width: 48px; min-height: 48px; border: 1px solid var(--border); background: var(--wash); color: var(--ink); font-size: 1.25rem; cursor: pointer; }
.stepper button:first-child { border-radius: 8px 0 0 8px; }
.stepper button:last-child { border-radius: 0 8px 8px 0; }
.stepper button:disabled { opacity: .5; cursor: default; }
.stepper input { width: 4rem; text-align: center; }
input { min-height: 48px; padding: .5rem .7rem; font: inherit; color: var(--ink); background: var(--cream); border: 1px solid var(--border); border-radius: 8px; }
.scaled-note { color: var(--muted); font-size: .95rem; }
.ing-grid { display: grid; gap: 1.5rem; grid-template-columns: repeat(auto-fit, minmax(min(100%, 16rem), 1fr)); }
.ing-col { display: grid; gap: .5rem; align-content: start; }
.ing-list { list-style: none; padding: 0; margin: 0; display: grid; gap: .55rem; font-size: 1rem; }
.ing-list li { display: flex; flex-wrap: wrap; align-items: baseline; gap: .35rem .6rem; padding-bottom: .55rem; border-bottom: 1px solid var(--divider); }
.ing-list li:last-child { border-bottom: 0; }
.have-list .ing-name { color: var(--green); font-weight: 600; }
.extra-list .ing-name { color: var(--orange); font-weight: 600; }
.ing-alias { color: var(--muted); font-size: .875rem; }
.ing-amount { color: var(--muted); font-size: .875rem; }
.ing-note { color: var(--muted); font-size: .8rem; width: 100%; }
.none { color: var(--muted); }
.step-list { margin: 0; padding-left: 1.4rem; display: grid; gap: .75rem; }
.step-list li { padding-left: .35rem; }
.cook { border-top: 4px solid var(--divider); }
.cook-note { color: var(--muted); max-width: 55ch; }
.cook .button, .ing-col .button { justify-self: start; }
.cook-message { color: var(--muted); font-weight: 600; }
.cook-message.ok { color: var(--green); }
.flash { color: var(--green); font-weight: 600; }
</style>