<script setup>
import { computed, inject } from 'vue'
import { recipes } from '../data/recipes.js'

const pantry = inject('pantry')

// Algorithmic flag from the recipe corpus — not a certification claim.
const halalLabel = {
  halal: 'Flagged halal',
  ambiguous: 'Halal unclear',
  haram: 'Contains non-halal',
}

const saved = computed(() =>
  pantry.favourites
    .map(id => recipes.find(recipe => recipe.id === id))
    .filter(Boolean)
)

const isEmpty = computed(() => saved.value.length === 0)
</script>

<template>
  <div class="favourites">
    <header class="fav-head">
      <h1>Saved recipes</h1>
      <p class="lede">Recipes you tapped the heart on, kept on this device only.</p>
    </header>

    <section v-if="isEmpty" class="empty" aria-labelledby="empty-title">
      <h2 id="empty-title">No saved recipes yet</h2>
      <p>Tap the heart on any recipe to save it.</p>
      <a class="button" href="#/app/match">Browse meals</a>
    </section>

    <template v-else>
      <p class="count">{{ saved.length }} recipe{{ saved.length === 1 ? '' : 's' }} saved.</p>
      <ul class="cards">
        <li v-for="recipe in saved" :key="recipe.id" class="card">
          <div class="card-text">
            <h2 class="card-name">
              <a :href="`#/app/recipe/${recipe.id}`">{{ recipe.name }}</a>
            </h2>
            <p class="card-meta">
              {{ recipe.minutes }} min · serves {{ recipe.servings }}
              <span class="badge" :class="`badge-${recipe.halal}`">{{ halalLabel[recipe.halal] ?? 'Halal status not set' }}</span>
            </p>
            <p v-if="recipe.version" class="card-version">{{ recipe.version }}</p>
          </div>
          <div class="card-actions">
            <a class="text-link" :href="`#/app/recipe/${recipe.id}`">Open recipe</a>
            <button
              type="button"
              class="text-button"
              :aria-label="`Remove ${recipe.name} from favourites`"
              @click="pantry.toggleFavourite(recipe.id)"
            >Remove</button>
          </div>
        </li>
      </ul>
      <a class="text-link back" href="#/app/match">← Back to meals</a>
    </template>
  </div>
</template>

<style scoped>
.favourites { display: grid; gap: 1.5rem; }
.favourites h1 { color: var(--green); font-size: clamp(2rem, 4vw, 2.75rem); letter-spacing: -.035em; }
.lede { color: var(--muted); max-width: 60ch; }
.count { color: var(--ink); font-weight: 600; }
.empty { border: 1px solid var(--border); border-radius: 12px; background: var(--paper); padding: 1.7rem; display: grid; gap: 1rem; justify-items: start; }
.empty h2 { color: var(--green); font-size: 1.4rem; letter-spacing: -.02em; }
.cards { list-style: none; padding: 0; margin: 0; display: grid; gap: 1.25rem; grid-template-columns: repeat(auto-fit, minmax(min(100%, 22rem), 1fr)); align-items: start; }
.card { border: 1px solid var(--border); border-radius: 12px; background: var(--paper); padding: 1.5rem; display: grid; gap: .75rem; }
.card-text { display: grid; gap: .35rem; }
.card-name { margin: 0; color: var(--green); font-size: 1.4rem; letter-spacing: -.025em; line-height: 1.15; }
.card-name a { color: inherit; text-decoration: none; }
.card-name a:hover { text-decoration: underline; }
.card-meta { color: var(--muted); font-size: .875rem; display: flex; flex-wrap: wrap; align-items: center; gap: .5rem; margin: 0; }
.badge { display: inline-flex; align-items: center; min-height: 26px; padding: .1rem .55rem; border-radius: 999px; font-size: .75rem; font-weight: 600; border: 1px solid var(--divider); color: var(--muted); background: var(--wash); }
.badge-halal { color: var(--green); border-color: var(--green); }
.badge-ambiguous { color: var(--orange); border-color: var(--orange); }
.badge-haram { color: var(--muted); border-style: dashed; }
.card-version { color: var(--muted); font-size: .875rem; margin: 0; }
.card-actions { display: flex; align-items: center; gap: 1rem; flex-wrap: wrap; }
.text-link { color: var(--primary); font-weight: 600; min-height: 48px; display: inline-flex; align-items: center; }
.back { justify-self: start; }
.text-button { border: 0; background: none; color: var(--muted); font: inherit; font-weight: 600; min-height: 48px; padding: .5rem; cursor: pointer; text-decoration: underline; }
.text-button:hover { color: var(--orange); }
.button { border: 1px solid var(--primary); border-radius: 6px; background: var(--primary); color: var(--on-primary); font: inherit; font-weight: 600; min-height: 48px; padding: .8rem 1.4rem; cursor: pointer; }
.button:hover { background: var(--primary-hover); }
</style>