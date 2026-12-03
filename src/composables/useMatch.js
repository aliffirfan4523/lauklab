import { computed } from 'vue'
import { matchRecipes } from '../lib/match.js'
import { recipes } from '../data/recipes.js'

// Thin bridge: the engine owns all matching logic, the store owns state.
// `pantryStore.pantry` is reactive, so `results` re-evaluates on every change.
export function useMatch (pantryStore) {
  const results = computed(() => matchRecipes(recipes, pantryStore.pantry))
  const resultFor = id => results.value.find(result => result.recipeId === id)
  return { results, resultFor }
}
