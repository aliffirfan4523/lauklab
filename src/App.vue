<script setup>
import { ref } from 'vue'
import LandingPage from './views/LandingPage.vue'
import AppLayout from './views/AppLayout.vue'
import { useTheme } from './composables/useTheme.js'

useTheme()

// Hash routing between the landing page and the app.
// '' or '#/' renders the landing; any '#/app…' renders the app shell.
function readIsApp() {
  return typeof window !== 'undefined' && window.location.hash.startsWith('#/app')
}
const isApp = ref(readIsApp())

if (typeof window !== 'undefined') {
  window.addEventListener('hashchange', () => { isApp.value = readIsApp() })
}
</script>

<template>
  <AppLayout v-if="isApp" />
  <LandingPage v-else />
</template>
