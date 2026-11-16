import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { LOCALES, type AppLocale } from '@/config'
import type { ThemeMode } from '@/theme/tokens'

function detectLocale(): AppLocale {
  const nav = typeof navigator === 'undefined' ? 'en' : navigator.language
  if (/^zh-(TW|HK|MO|Hant)/i.test(nav)) return 'zh-TW'
  if (/^zh/i.test(nav)) return 'zh-CN'
  return 'en'
}

interface UiState {
  theme: ThemeMode
  locale: AppLocale
  siderCollapsed: boolean
  basemap: 'streets' | 'satellite'
  setTheme: (t: ThemeMode) => void
  toggleTheme: () => void
  setLocale: (l: AppLocale) => void
  setSiderCollapsed: (c: boolean) => void
  setBasemap: (b: 'streets' | 'satellite') => void
}

/** Per-browser interface preferences. Persisted in localStorage. */
export const useUi = create<UiState>()(
  persist(
    (set, get) => ({
      theme: 'light',
      locale: detectLocale(),
      siderCollapsed: false,
      basemap: 'streets',
      setTheme: (theme) => set({ theme }),
      toggleTheme: () => set({ theme: get().theme === 'light' ? 'dark' : 'light' }),
      setLocale: (locale) => set({ locale: LOCALES.includes(locale) ? locale : 'en' }),
      setSiderCollapsed: (siderCollapsed) => set({ siderCollapsed }),
      setBasemap: (basemap) => set({ basemap }),
    }),
    { name: 'ld.ui' },
  ),
)
