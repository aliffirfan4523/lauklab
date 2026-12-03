<script setup>
import { computed, inject } from 'vue'
import { recipes } from '../data/recipes.js'
import { useMatch } from '../composables/useMatch.js'

const pantry = inject('pantry')
const { results } = useMatch(pantry)

const nameOf = id => pantry.nameOf(id)

const groups = computed(() => {
  const by = { ready: [], extras: [], blocked: [] }
  for (const result of results.value) {
    if (by[result.status]) by[result.status].push(result)
  }
  return by
})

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

// Missing amount for a shortage: what's still needed, in the recipe's unit.
function missingText (shortage) {
  const amount = shortage.missing ?? shortage.needed
  return `${amount} ${shortage.unit}`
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

const recipeById = id => recipes.find(recipe => recipe.id === id)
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
              <h3 class="card-name">
                <a :href="`#/app/recipe/${result.recipeId}`">{{ recipeById(result.recipeId).name }}</a>
              </h3>
              <p class="card-version">{{ recipeById(result.recipeId).version }}</p>
              <p class="card-meta">
                {{ recipeById(result.recipeId).minutes }} min ·
                serves {{ recipeById(result.recipeId).servings }} ·
                {{ recipeById(result.recipeId).equipment }}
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
    </template>
  </div>
</template>

<style scoped>
.match { display: grid; gap: 2rem; }
.match h1 { color: var(--green); font-size: clamp(2rem, 4vw, 2.75rem); letter-spacing: -.035em; }
.constraints { color: var(--muted); margin-top: .75rem; }
.constraints .text-link { margin-left: .5rem; }
.coverage { color: var(--ink); font-weight: 600; margin-top: .5rem; }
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
.card-name { font-size: 1.6rem; letter-spacing: -.025em; line-height: 1.15; color: var(--green); }
.card-name a { color: inherit; text-decoration: none; }
.card-name a:hover { text-decoration: underline; }
.card-version { color: var(--muted); font-size: .875rem; }
.card-meta { color: var(--muted); font-size: .875rem; border-bottom: 1px solid var(--divider); padding-bottom: .6rem; }
.card-fit { color: var(--ink); font-size: 1rem; margin-top: .2rem; }
.card .availability { margin-top: .3rem; }
.detail { display: grid; gap: .5rem; }
.detail-list { list-style: none; padding: 0; margin: 0; display: grid; gap: .3rem; font-size: .95rem; }
.detail-list li { display: flex; flex-wrap: wrap; gap: .4rem; }
.ing-name { font-weight: 600; }
.unknown-list { color: var(--muted); }
.blocked-list { color: var(--muted); }
.card-actions { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: .5rem 1rem; margin-top: .5rem; }
.card-actions .text-link { color: var(--primary); }
.source { display: inline-flex; align-items: center; min-height: 48px; font-size: .875rem; color: var(--muted); }
</style>
