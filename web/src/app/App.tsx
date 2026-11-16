import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { App as AntApp, ConfigProvider } from 'antd'
import enUS from 'antd/locale/en_US'
import zhCN from 'antd/locale/zh_CN'
import zhTW from 'antd/locale/zh_TW'
import { useEffect, useMemo } from 'react'
import { RouterProvider } from 'react-router'
import { ApiError } from '@/api/client'
import type { AppLocale } from '@/config'
import { useUi } from '@/stores/ui'
import { buildAntdTheme } from '@/theme/antdTheme'
import { applyPalette } from '@/theme/tokens'
import { router } from './router'

const ANTD_LOCALE: Record<AppLocale, typeof enUS> = { en: enUS, 'zh-CN': zhCN, 'zh-TW': zhTW }

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 20_000,
      refetchOnWindowFocus: false,
      // Client errors will not fix themselves; retry only network and server failures, once.
      retry: (count, error) => count < 1 && !(error instanceof ApiError && error.status < 500),
    },
  },
})

export function App() {
  const mode = useUi((s) => s.theme)
  const locale = useUi((s) => s.locale)
  useEffect(() => applyPalette(mode), [mode])
  const theme = useMemo(() => buildAntdTheme(mode, locale), [mode, locale])

  return (
    <ConfigProvider theme={theme} locale={ANTD_LOCALE[locale]}>
      <AntApp message={{ maxCount: 2 }} style={{ minHeight: '100%' }}>
        <QueryClientProvider client={queryClient}>
          <RouterProvider router={router} />
        </QueryClientProvider>
      </AntApp>
    </ConfigProvider>
  )
}
