import { computed } from 'vue'
import { matchRecipes, filterByHalal, filterByTags } from '../lib/match.js'
import { recipes } from '../data/recipes.js'

// Thin bridge: the engine owns all matching logic, the store owns state.
// `pantryStore.pantry` is reactive, so `results` re-evaluates on every change.
export function useMatch (pantryStore) {
  const results = computed(() => {
    const raw = matchRecipes(recipes, pantryStore.pantry)
    const halal = filterByHalal(raw, pantryStore.pantry)
    return filterByTags(halal, pantryStore.pantry)
  })
  const resultFor = id => results.value.find(result => result.recipeId === id)
  return { results, resultFor }
}