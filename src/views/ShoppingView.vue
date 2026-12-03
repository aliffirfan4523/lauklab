<script setup>
import { computed, inject } from 'vue'
import { ingredients } from '../data/ingredients.js'
import { formatAmount } from '../lib/scale.js'

const pantry = inject('pantry')

const byId = new Map(ingredients.map(entry => [entry.id, entry]))
const GROUPS = ['Proteins', 'Produce', 'Staples']

const grouped = computed(() => {
  const buckets = new Map(GROUPS.map(group => [group, []]))
  for (const item of pantry.shoppingList) {
    const entry = byId.get(item.id)
    if (!entry) continue
    if (!buckets.has(entry.group)) buckets.set(entry.group, [])
    buckets.get(entry.group).push({ ...item, entry })
  }
  return GROUPS
    .map(group => ({ group, items: buckets.get(group) }))
    .filter(entry => entry.items.length > 0)
})

const isEmpty = computed(() => pantry.shoppingList.length === 0)

function amountText (item) {
  return `${formatAmount(item.amount, item.unit)} ${item.unit}`.trim()
}
</script>

<template>
  <div class="shopping">
    <header class="shopping-head">
      <h1>Shopping list</h1>
      <p class="lede">Missing ingredients from your recipes, grouped by aisle. Nothing here leaves this device.</p>
    </header>

    <section v-if="isEmpty" class="empty" aria-labelledby="empty-title">
      <h2 id="empty-title">Your shopping list is empty</h2>
      <p>Add ingredients from a recipe that needs extras.</p>
      <a class="button" href="#/app/match">Browse meals</a>
    </section>

    <template v-else>
      <p class="count">{{ pantry.shoppingList.length }} item{{ pantry.shoppingList.length === 1 ? '' : 's' }} to buy.</p>
      <section
        v-for="entry in grouped"
        :key="entry.group"
        class="group"
        :aria-labelledby="`group-${entry.group}`"
      >
        <h2 :id="`group-${entry.group}`">{{ entry.group }}</h2>
        <ul class="rows">
          <li v-for="item in entry.items" :key="item.id" class="row">
            <div class="row-name">
              <span class="name">{{ item.entry.name }}</span>
              <span v-if="item.entry.alias && item.entry.alias !== item.entry.name" class="alias">{{ item.entry.alias }}</span>
            </div>
            <span class="amount">{{ amountText(item) }}</span>
            <button
              type="button"
              class="text-button"
              :aria-label="`Remove ${item.entry.name} from shopping list`"
              @click="pantry.removeFromShoppingList(item.id)"
            >Remove</button>
          </li>
        </ul>
      </section>

      <div class="actions">
        <a class="text-link" href="#/app/match">← Back to meals</a>
        <button type="button" class="button" @click="pantry.clearShoppingList()">Clear all</button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.shopping { display: grid; gap: 1.5rem; }
.shopping h1 { color: var(--green); font-size: clamp(2rem, 4vw, 2.75rem); letter-spacing: -.035em; }
.lede { color: var(--muted); max-width: 60ch; }
.count { color: var(--ink); font-weight: 600; }
.empty { border: 1px solid var(--border); border-radius: 12px; background: var(--paper); padding: 1.7rem; display: grid; gap: 1rem; justify-items: start; }
.empty h2 { color: var(--green); font-size: 1.4rem; letter-spacing: -.02em; }
.group { border: 1px solid var(--border); border-radius: 12px; background: var(--paper); padding: 1.5rem; display: grid; gap: 1rem; }
.group h2 { color: var(--green); font-size: 1.4rem; letter-spacing: -.02em; margin: 0; }
.rows { margin: 0; padding: 0; list-style: none; display: grid; gap: .5rem; }
.row { display: flex; align-items: center; flex-wrap: wrap; gap: .75rem 1rem; padding-block: .6rem; border-bottom: 1px solid var(--divider); }
.row:last-child { border-bottom: 0; }
.row-name { flex: 1 1 12rem; display: grid; }
.name { font-weight: 600; }
.alias { color: var(--muted); font-size: .875rem; }
.amount { color: var(--ink); font-variant-numeric: tabular-nums; }
.text-button { border: 0; background: none; color: var(--muted); font: inherit; font-weight: 600; min-height: 48px; padding: .5rem; cursor: pointer; text-decoration: underline; }
.text-button:hover { color: var(--orange); }
.actions { display: flex; align-items: center; justify-content: space-between; gap: 1rem; flex-wrap: wrap; }
.text-link { color: var(--primary); font-weight: 600; min-height: 48px; display: inline-flex; align-items: center; }
.button { border: 1px solid var(--primary); border-radius: 6px; background: var(--primary); color: var(--on-primary); font: inherit; font-weight: 600; min-height: 48px; padding: .8rem 1.4rem; cursor: pointer; }
.button:hover { background: var(--primary-hover); }
</style>