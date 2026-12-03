<script setup>
import { defineAsyncComponent, provide, onMounted } from 'vue'
import PantryView from './PantryView.vue'
import { createHashRouter } from '../router.js'
import { createPantryStore } from '../store/pantry.js'
import { ingredients } from '../data/ingredients.js'

const MatchView = defineAsyncComponent(() => import('./MatchView.vue'))
const RecipeView = defineAsyncComponent(() => import('./RecipeView.vue'))
const ShoppingView = defineAsyncComponent(() => import('./ShoppingView.vue'))
const FavouritesView = defineAsyncComponent(() => import('./FavouritesView.vue'))

const router = createHashRouter([
  { path: '/app', component: PantryView },
  { path: '/app/pantry', component: PantryView },
  { path: '/app/match', component: MatchView },
  { path: '/app/recipe/:id', component: RecipeView },
  { path: '/app/shopping', component: ShoppingView },
  { path: '/app/favourites', component: FavouritesView },
])
router.start()

const pantryStore = createPantryStore(window.localStorage, ingredients)
provide('pantry', pantryStore)

// First-run: pre-tick common staples so matching has something to work with.
onMounted(() => { pantryStore.seedStaples(ingredients) })

const currentRoute = router.current
function isActive (path) {
  return currentRoute.value.path === path || (path === '/app/pantry' && currentRoute.value.path === '/app')
}
</script>

<template>
  <div class="app-shell">
    <a class="skip-link" href="#app-main">Skip to main content</a>
    <header class="app-header">
      <div class="app-header-inner shell">
        <a class="wordmark" href="#/">lauklab</a>
        <nav class="app-nav" aria-label="App">
          <a href="#/app/pantry" :aria-current="isActive('/app/pantry') ? 'page' : undefined">Pantry</a>
          <a href="#/app/match" :aria-current="isActive('/app/match') ? 'page' : undefined">Meals</a>
          <a href="#/app/shopping" :aria-current="isActive('/app/shopping') ? 'page' : undefined">Shopping</a>
          <a href="#/app/favourites" :aria-current="isActive('/app/favourites') ? 'page' : undefined">Saved</a>
        </nav>
      </div>
      <p v-if="currentRoute.params.id" class="breadcrumb shell">
        <span aria-hidden="true">›</span> recipe: {{ currentRoute.params.id }}
      </p>
    </header>
    <main id="app-main" class="app-main shell">
      <component :is="currentRoute.component" />
    </main>
  </div>
</template>

<style scoped>
.app-shell { min-height: 100vh; display: flex; flex-direction: column; }
.app-header { border-bottom: 1px solid var(--border); background: var(--paper); }
.app-header-inner { display: flex; align-items: center; flex-wrap: wrap; gap: .75rem 2rem; padding-block: .75rem; }
.app-header .wordmark { font-size: 1.75rem; }
.app-nav { display: flex; gap: 1.5rem; }
.app-nav a { min-height: 48px; display: inline-flex; align-items: center; font-weight: 600; color: var(--muted); text-decoration: none; }
.app-nav a:hover { color: var(--ink); text-decoration: underline; }
.app-nav a[aria-current="page"] { color: var(--green); }
.breadcrumb { font-size: .875rem; color: var(--muted); padding-block: 0 .75rem; }
.breadcrumb span { margin-right: .4rem; }
.app-main { flex: 1; width: 100%; padding-block: 2rem 4rem; }
</style>
