<script setup>
import { computed, inject, ref } from 'vue'
import { recipes } from '../data/recipes.js'
import { useMatch } from '../composables/useMatch.js'
import { formatAmount } from '../lib/scale.js'

const pantry = inject('pantry')
const { results } = useMatch(pantry)

const nameOf = id => pantry.nameOf(id)
const recipeById = id => recipes.find(recipe => recipe.id === id)

const groups = computed(() => {
  const by = { ready: [], extras: [], blocked: [] }
  for (const result of results.value) {
    if (by[result.status]) by[result.status].push(result)
  }
  return by
})


const availableTags = computed(() => {
  const seen = new Set()
  for (const recipe of recipes) {
    for (const tag of recipe.tags ?? []) seen.add(tag)
  }
  return [...seen].sort((a, b) => a.localeCompare(b))
})

const isPreferred = tag => pantry.pantry.preferredTags.includes(tag)

// Required lines satisfied, shown as "N of M ingredients" on each card.
function coverageText (result) {
  const recipe = recipeById(result.recipeId)
  if (!recipe) return { have: 0, total: 0 }
  const shortageIds = new Set(result.shortages.map(s => s.id))
  const lines = [...(recipe.ingredients ?? []), ...(recipe.extras ?? [])].filter(
    line => !(line.optional === true || line.unit === 'taste' || line.amount == null || line.amount === 0)
  )
  if (lines.length === 0) return { have: 0, total: 0, allOptional: true }
  // A unit-mismatch (`unknown`) is satisfied — the ingredient is on hand, just in
  // incomparable units (matches the engine). Only shortages count as "not have".
  const have = lines.filter(line => !shortageIds.has(line.id)).length
  return { have, total: lines.length }
}

const halalLabel = {
  halal: 'Halal',
  ambiguous: 'Halal unclear',
  haram: 'Contains non-halal',
}

// Shortage rows to hand to the shopping list: group by id, keep the largest
// missing amount per unit, so repeated cards don't double-count.
function shortageItems (result) {
  const byId = new Map()
  for (const shortage of result.shortages) {
    const amount = shortage.missing ?? shortage.needed
    const prev = byId.get(shortage.id)
    if (!prev || amount > prev.amount) {
      byId.set(shortage.id, { id: shortage.id, amount, unit: shortage.unit })
    }
  }
  return [...byId.values()]
}

const justAdded = ref('')
let confirmTimer = null
function addShortages (result) {
  const items = shortageItems(result)
  if (items.length === 0) return
  pantry.addToShoppingList(items)
  const recipe = recipeById(result.recipeId)
  justAdded.value = `${items.length} item${items.length === 1 ? '' : 's'} from ${recipe?.name ?? 'recipe'} added to shopping list`
  clearTimeout(confirmTimer)
  confirmTimer = setTimeout(() => { justAdded.value = '' }, 3000)
}

const justFaved = ref('')
let faveTimer = null
function toggleFavourite (id) {
  pantry.toggleFavourite(id)
  justFaved.value = pantry.isFavourite(id) ? 'Saved to favourites' : 'Removed from favourites'
  clearTimeout(faveTimer)
  faveTimer = setTimeout(() => { justFaved.value = '' }, 2500)
}

const total = recipes.length
const fromPantry = computed(
  () => results.value.filter(result => result.status === 'ready').length
)
const isEmpty = computed(
  () => pantry.pantry.items.length === 0 && pantry.pantry.confirmedStaples.length === 0
)

const constraints = computed(() => {
  const p = pantry.pantry
  const kit = p.equipment.length > 0 ? p.equipment.join(', ') : 'none set'
  return `Serves ${p.servings} · up to ${p.maxMinutes} min · equipment: ${kit}`
})

const statusLabel = {
  ready: 'You have the ingredients',
  extras: 'Needs a few extra ingredients',
  blocked: 'Outside your current settings',
}

function missingText (shortage) {
  const amount = shortage.missing ?? shortage.needed
  return `${formatAmount(amount, shortage.unit)} ${shortage.unit}`.trim()
}

function blockedText (reason) {
  if (reason.reason === 'maxMinutes') {
    const m = reason.detail.match(/takes (\d+) min, limit (\d+) min/)
    return `takes ${m[1]} min, you set a ${m[2]} min limit`
  }
  if (reason.reason === 'equipment') {
    return `needs a ${reason.detail.replace('needs ', '')} — add it in your pantry settings`
  }
  return reason.detail
}

function isScaled (recipe) {
  return pantry.pantry.servings !== recipe.servings
}
</script>

<template>
  <div class="match">
    <header class="match-head">
      <h1>Meals from your pantry</h1>
      <p class="constraints">
        {{ constraints }}
        <a class="text-link" href="#/app/pantry">Edit pantry &amp; settings</a>
      </p>
      <p v-if="total > 0" class="coverage">
        {{ fromPantry }} of {{ total }} recipes need nothing extra right now.
      </p>
    </header>

    <section class="filters" aria-labelledby="filters-heading">
      <h2 id="filters-heading" class="sr-only">Filters</h2>
      <label class="toggle">
        <input
          type="checkbox"
          :checked="pantry.pantry.showHalalOnly"
          @change="pantry.setShowHalalOnly($event.target.checked)"
        />
        <span>Halal only</span>
      </label>
      <div class="tag-block" v-if="availableTags.length > 0">
        <p class="tag-hint">Prefer these tags — matching recipes float to the top.</p>
        <div class="chip-list" role="group" aria-label="Preferred tags">
          <button
            v-for="tag in availableTags"
            :key="tag"
            type="button"
            class="chip"
            :class="{ active: isPreferred(tag) }"
            :aria-pressed="isPreferred(tag)"
            @click="pantry.togglePreferredTag(tag)"
          >{{ tag }}</button>
        </div>
      </div>
    </section>

    <p v-if="justAdded || justFaved" class="flash" aria-live="polite" role="status">
      {{ justAdded || justFaved }}
    </p>

    <section v-if="isEmpty" class="empty" aria-labelledby="empty-title">
      <h2 id="empty-title">Your pantry is empty</h2>
      <p>Add the ingredients you have at home and set your serving size, time limit and equipment. Meals matched to what you actually have will show up here.</p>
      <a class="button" href="#/app/pantry">Add ingredients</a>
    </section>

    <template v-else>
      <section
        v-for="status in ['ready', 'extras', 'blocked']"
        :key="status"
        v-show="groups[status].length > 0"
        class="status-group"
        :class="`group-${status}`"
        :aria-labelledby="`heading-${status}`"
      >
        <h2 :id="`heading-${status}`" class="sr-only">{{ statusLabel[status] }}</h2>
        <p class="status-legend" :class="`legend-${status}`">{{ statusLabel[status] }}</p>
        <ul class="cards">
          <li v-for="result in groups[status]" :key="result.recipeId" class="card" :class="`card-${result.status}`">
            <article>
              <div class="card-top">
                <h3 class="card-name">
                  <a :href="`#/app/recipe/${result.recipeId}`">{{ recipeById(result.recipeId).name }}</a>
                </h3>
                <button
                  type="button"
                  class="fave"
                  :class="{ on: pantry.isFavourite(result.recipeId) }"
                  :aria-pressed="pantry.isFavourite(result.recipeId)"
                  :aria-label="pantry.isFavourite(result.recipeId) ? 'Remove from favourites' : 'Save to favourites'"
                  @click="toggleFavourite(result.recipeId)"
                >{{ pantry.isFavourite(result.recipeId) ? '★' : '☆' }}</button>
              </div>
              <p class="card-version">{{ recipeById(result.recipeId).version }}</p>
              <p class="card-meta">
                {{ recipeById(result.recipeId).minutes }} min ·
                serves {{ recipeById(result.recipeId).servings }}
                <span v-if="isScaled(recipeById(result.recipeId))" class="scaled">(scaled to {{ pantry.pantry.servings }})</span>
                ·
                {{ recipeById(result.recipeId).equipment }}
              </p>
              <p class="badges">
                <span class="badge" :class="`badge-${result.halal}`">{{ halalLabel[result.halal] ?? 'Halal status not set' }}</span>
                <span class="badge badge-count">{{ coverageText(result).allOptional ? 'Optional extras only' : coverageText(result).have + ' of ' + coverageText(result).total + ' ingredients' }}</span>
              </p>
              <p class="card-fit">{{ recipeById(result.recipeId).fit }}</p>
              <p class="availability" :class="{ 'needs-extra': result.status === 'extras' }">
                {{ statusLabel[result.status] }}
              </p>

              <div v-if="result.status === 'extras'" class="detail">
                <ul v-if="result.shortages.length > 0" class="detail-list">
                  <li v-for="shortage in result.shortages" :key="shortage.id">
                    <span class="ing-name">{{ nameOf(shortage.id) }}</span>
                    need {{ missingText(shortage) }} more
                  </li>
                </ul>
                <ul v-if="result.unknown.length > 0" class="detail-list unknown-list">
                  <li v-for="item in result.unknown" :key="item.id">
                    <span class="ing-name">{{ nameOf(item.id) }}</span>
                    amount unclear — check your kitchen
                  </li>
                </ul>
                <button
                  v-if="result.shortages.length > 0"
                  type="button"
                  class="button small"
                  @click="addShortages(result)"
                >Add {{ shortageItems(result).length }} missing to shopping list</button>
              </div>

              <div v-if="result.status === 'blocked'" class="detail">
                <ul class="detail-list blocked-list">
                  <li v-for="reason in result.blocked" :key="reason.reason">{{ blockedText(reason) }}</li>
                </ul>
              </div>

              <div class="card-actions">
                <a class="text-link" :href="`#/app/recipe/${result.recipeId}`">See full recipe</a>
                <a
                  class="source"
                  :href="recipeById(result.recipeId).source.url"
                  target="_blank"
                  rel="noopener"
                >Source: {{ recipeById(result.recipeId).source.name }}</a>
              </div>
            </article>
          </li>
        </ul>
      </section>

      <nav class="quick-links" aria-label="Shopping and saved recipes">
        <a class="text-link" href="#/app/shopping">View shopping list ({{ pantry.shoppingList.length }})</a>
        <a class="text-link" href="#/app/favourites">View saved recipes ({{ pantry.favourites.length }})</a>
      </nav>
    </template>
  </div>
</template>

<style scoped>
.match { display: grid; gap: 2rem; }
.match h1 { color: var(--green); font-size: clamp(2rem, 4vw, 2.75rem); letter-spacing: -.035em; }
.constraints { color: var(--muted); margin-top: .75rem; }
.constraints .text-link { margin-left: .5rem; }
.coverage { color: var(--ink); font-weight: 600; margin-top: .5rem; }
.filters { border: 1px solid var(--border); border-radius: 12px; background: var(--paper); padding: 1.2rem 1.5rem; display: grid; gap: 1rem; }
.toggle { display: inline-flex; align-items: center; gap: .6rem; font-weight: 600; cursor: pointer; }
.toggle input { width: 1.15rem; height: 1.15rem; accent-color: var(--primary); }
.tag-hint { color: var(--muted); font-size: .875rem; margin: 0 0 .5rem; }
.chip-list { display: flex; flex-wrap: wrap; gap: .5rem; }
.chip { min-height: 40px; padding: .3rem .85rem; border: 1px solid var(--border); border-radius: 999px; background: var(--wash); color: var(--ink); font: inherit; font-size: .875rem; cursor: pointer; }
.chip.active { border-color: var(--primary); background: var(--primary); color: var(--on-primary); }
.flash { border-radius: 8px; background: var(--wash); color: var(--ink); font-weight: 600; padding: .6rem .9rem; }
.empty { border: 1px solid var(--border); border-radius: 12px; background: var(--paper); padding: 1.7rem; display: grid; gap: 1rem; justify-items: start; }
.empty h2 { color: var(--green); font-size: 1.4rem; letter-spacing: -.02em; }
.empty .button { margin-top: .5rem; }
.status-group { display: grid; gap: 1rem; }
.status-legend { font-size: .875rem; font-weight: 600; text-transform: uppercase; letter-spacing: .04em; }
.legend-ready { color: var(--green); }
.legend-extras { color: var(--orange); }
.legend-blocked { color: var(--muted); }
.cards { list-style: none; padding: 0; margin: 0; display: grid; gap: 1.25rem; grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr)); align-items: start; }
.card { border: 1px solid var(--border); border-left: 6px solid var(--border); border-radius: 12px; background: var(--paper); padding: 1.7rem; }
.card-ready { border-left-color: var(--green); }
.card-extras { border-left-color: var(--orange); }
.card-blocked { border-left-color: var(--divider); }
.card article { display: grid; gap: .55rem; }
.card-top { display: flex; align-items: start; justify-content: space-between; gap: .75rem; }
.card-name { font-size: 1.6rem; letter-spacing: -.025em; line-height: 1.15; color: var(--green); }
.card-name a { color: inherit; text-decoration: none; }
.card-name a:hover { text-decoration: underline; }
.fave { flex: 0 0 auto; min-width: 48px; min-height: 48px; border: 1px solid var(--border); border-radius: 8px; background: var(--wash); color: var(--ink); font-size: 1.25rem; cursor: pointer; }
.fave.on { color: var(--orange); border-color: var(--orange); }
.card-version { color: var(--muted); font-size: .875rem; }
.card-meta { color: var(--muted); font-size: .875rem; border-bottom: 1px solid var(--divider); padding-bottom: .6rem; }
.scaled { color: var(--orange); font-weight: 600; }
.badges { display: flex; flex-wrap: wrap; gap: .4rem; margin: 0; }
.badge { display: inline-flex; align-items: center; min-height: 28px; padding: .15rem .6rem; border-radius: 999px; font-size: .75rem; font-weight: 600; letter-spacing: .02em; border: 1px solid var(--divider); color: var(--muted); background: var(--wash); }
.badge-halal { color: var(--green); border-color: var(--green); }
.badge-ambiguous { color: var(--orange); border-color: var(--orange); }
.badge-haram { color: var(--muted); border-style: dashed; }
.badge-count { color: var(--ink); }
.card-fit { color: var(--ink); font-size: 1rem; margin-top: .2rem; }
.card .availability { margin-top: .3rem; }
.detail { display: grid; gap: .5rem; }
.detail-list { list-style: none; padding: 0; margin: 0; display: grid; gap: .3rem; font-size: .95rem; }
.detail-list li { display: flex; flex-wrap: wrap; gap: .4rem; }
.ing-name { font-weight: 600; }
.unknown-list, .blocked-list { color: var(--muted); }
.button.small { min-height: 40px; padding: .4rem 1rem; font-size: .9rem; justify-self: start; }
.card-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .5rem 1rem; margin-top: .5rem; }
.card-actions .text-link { color: var(--primary); }
.source { display: inline-flex; align-items: center; min-height: 48px; font-size: .875rem; color: var(--muted); }
.quick-links { display: flex; flex-wrap: wrap; gap: 1rem 2rem; }
.quick-links .text-link { color: var(--primary); font-weight: 600; }
</style>