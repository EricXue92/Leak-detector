/**
 * Runtime configuration. Defaults make the app run with mock data and no .env file.
 * To talk to a real backend, create `.env.local` (see `.env.example`) with
 * VITE_API_MOCK=false and VITE_API_BASE_URL=<backend url>.
 */
export const config = {
  apiMock: (import.meta.env.VITE_API_MOCK ?? 'true') !== 'false',
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL ?? '/api/v1',
  wsUrl: import.meta.env.VITE_WS_URL ?? '/api/v1/ws',
} as const

export const LOCALES = ['en', 'zh-CN', 'zh-TW'] as const
export type AppLocale = (typeof LOCALES)[number]
export const LOCALE_LABELS: Record<AppLocale, string> = {
  en: 'English',
  'zh-CN': '简体中文',
  'zh-TW': '繁體中文',
}
