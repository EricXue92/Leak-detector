import dayjs from 'dayjs'
import 'dayjs/locale/zh-cn'
import 'dayjs/locale/zh-tw'
import relativeTime from 'dayjs/plugin/relativeTime'
import i18n from 'i18next'
import { initReactI18next } from 'react-i18next'
import { LOCALES, type AppLocale } from '@/config'
import { useUi } from '@/stores/ui'
import * as enCore from './locales/en/core'
import * as zhCNCore from './locales/zh-CN/core'
import * as zhTWCore from './locales/zh-TW/core'

dayjs.extend(relativeTime)

/**
 * Namespaces:
 * - `common`, `nav`, `enums`: shared strings in ./locales/<locale>/core.ts
 * - one per feature, picked up automatically from
 *   src/features/<feature-dir>/locales/<locale>.ts (default export).
 *   The namespace is the directory name in camelCase: `leak-points` -> `leakPoints`.
 *
 * Lookups fall back to `common`, then `enums`, then `nav`, so inside a feature
 * `t('actions.save')` resolves without a namespace prefix.
 */
type Bundle = Record<string, Record<string, unknown>>

const core: Record<AppLocale, Bundle> = {
  en: { common: enCore.common, nav: enCore.nav, enums: enCore.enums },
  'zh-CN': { common: zhCNCore.common, nav: zhCNCore.nav, enums: zhCNCore.enums },
  'zh-TW': { common: zhTWCore.common, nav: zhTWCore.nav, enums: zhTWCore.enums },
}

const camel = (s: string) => s.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase())

const featureModules = import.meta.glob<{ default: Record<string, unknown> }>(
  '../features/*/locales/*.ts',
  { eager: true },
)

const resources: Record<string, Bundle> = {}
for (const l of LOCALES) resources[l] = { ...core[l] }
for (const [path, mod] of Object.entries(featureModules)) {
  const m = path.match(/features\/([^/]+)\/locales\/([^/]+)\.ts$/)
  if (!m) continue
  const [, dir, locale] = m
  if (resources[locale]) resources[locale][camel(dir)] = mod.default
}

const DAYJS_LOCALE: Record<AppLocale, string> = { en: 'en', 'zh-CN': 'zh-cn', 'zh-TW': 'zh-tw' }

function applyLocale(locale: AppLocale) {
  dayjs.locale(DAYJS_LOCALE[locale])
  document.documentElement.lang = locale
}

const initial = useUi.getState().locale

void i18n.use(initReactI18next).init({
  resources,
  lng: initial,
  fallbackLng: 'en',
  defaultNS: 'common',
  fallbackNS: ['common', 'enums', 'nav'],
  interpolation: { escapeValue: false },
  returnNull: false,
})
applyLocale(initial)

useUi.subscribe((s, prev) => {
  if (s.locale !== prev.locale) {
    void i18n.changeLanguage(s.locale)
    applyLocale(s.locale)
  }
})

export default i18n
