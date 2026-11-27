import { useEffect, useState } from 'react'

export type ThemePref = 'light' | 'dark' | 'system'
const KEY = 'suis_theme'
const media = () => window.matchMedia('(prefers-color-scheme: dark)')

export function readTheme(): ThemePref {
  try {
    const v = localStorage.getItem(KEY)
    if (v === 'light' || v === 'dark' || v === 'system') return v
  } catch { /* storage blocked */ }
  return 'light'
}

export function applyTheme(pref: ThemePref) {
  const dark = pref === 'dark' || (pref === 'system' && media().matches)
  document.documentElement.classList.toggle('dark', dark)
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
}

/** Light by default; "system" follows the OS and reacts to changes. */
export function useTheme() {
  const [theme, setThemeState] = useState<ThemePref>(readTheme)

  useEffect(() => {
    applyTheme(theme)
    if (theme !== 'system') return
    const m = media()
    const onChange = () => applyTheme('system')
    m.addEventListener('change', onChange)
    return () => m.removeEventListener('change', onChange)
  }, [theme])

  function setTheme(next: ThemePref) {
    try { localStorage.setItem(KEY, next) } catch { /* ignore */ }
    setThemeState(next)
  }

  return { theme, setTheme }
}
