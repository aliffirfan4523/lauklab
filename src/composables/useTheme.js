import { ref } from 'vue'
import { createThemePreference } from '../theme.js'

// Single owner of the document theme preference. The controller is created once
// per document and shared, so the landing and the app always show one theme.
function createController() {
  if (typeof document === 'undefined') {
    return { themePreference: ref('system'), changeTheme: () => {} }
  }
  const appearance = createThemePreference(document.documentElement, () => window.localStorage)
  const themePreference = ref(appearance.preference)
  function changeTheme(value) {
    appearance.set(value)
    themePreference.value = value
  }
  return { themePreference, changeTheme }
}

let controller
export function useTheme() {
  if (!controller) controller = createController()
  return controller
}
