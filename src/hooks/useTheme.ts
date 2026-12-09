import { useEffect, useSyncExternalStore } from 'react'

export type ThemePref = 'light' | 'dark' | 'auto'
const KEY = 'scorentia.theme'
const listeners = new Set<() => void>()

function getPref(): ThemePref {
  return (localStorage.getItem(KEY) as ThemePref) || 'auto'
}

function apply(pref: ThemePref) {
  const dark = pref === 'dark' || (pref === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light')
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#11131B' : '#F7F8FA')
}

export function setThemePref(pref: ThemePref) {
  localStorage.setItem(KEY, pref)
  apply(pref)
  listeners.forEach((l) => l())
}

export function useTheme() {
  const pref = useSyncExternalStore(
    (cb) => {
      listeners.add(cb)
      return () => listeners.delete(cb)
    },
    getPref,
  )
  useEffect(() => {
    apply(pref)
    if (pref !== 'auto') return
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const on = () => apply('auto')
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [pref])
  const resolved = document.documentElement.getAttribute('data-theme') as 'light' | 'dark'
  return { pref, resolved, setPref: setThemePref }
}
