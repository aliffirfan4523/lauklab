import { ref } from 'vue'

const HOME = '/app'

function resolve (routes, path) {
  const segments = path.split('/').filter(Boolean)
  for (const route of routes) {
    const pattern = route.path.split('/').filter(Boolean)
    if (pattern.length !== segments.length) continue
    const params = {}
    let matched = true
    for (let i = 0; i < pattern.length && matched; i++) {
      if (pattern[i].startsWith(':')) params[pattern[i].slice(1)] = decodeURIComponent(segments[i])
      else matched = pattern[i] === segments[i]
    }
    if (matched) return { path: route.path, params, component: route.component ?? null }
  }
  return null
}

export function createHashRouter (routes) {
  const current = ref({ path: HOME, params: {}, component: null })

  function hashPath () {
    return location.hash.slice(1) || '/'
  }

  function apply (path) {
    current.value = resolve(routes, path) || resolve(routes, HOME)
    return current.value
  }

  function navigate (path) {
    if (hashPath() === path) apply(path)
    else location.hash = path
  }

  function replace (path) {
    history.replaceState(null, '', '#' + path)
    apply(path)
  }

  function handleHashChange () {
    const path = hashPath()
    if (!resolve(routes, path)) replace(HOME)
    else apply(path)
  }

  function start () {
    handleHashChange()
    addEventListener('hashchange', handleHashChange)
    return () => removeEventListener('hashchange', handleHashChange)
  }

  return { current, navigate, replace, start }
}
