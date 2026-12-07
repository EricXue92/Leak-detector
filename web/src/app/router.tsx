import { Button, Spin } from 'antd'
import { lazy, Suspense, type ComponentType } from 'react'
import { useTranslation } from 'react-i18next'
import { createBrowserRouter, Link, Navigate, Outlet, useLocation } from 'react-router'
import { EmptyState } from '@/components/States'
import { useCan, useSession } from '@/stores/session'
import { AppShell } from './AppShell'
import { NAV_ITEMS } from './nav'

/** Each feature directory default-exports its page from index.tsx and is loaded on demand. */
const pages = import.meta.glob<{ default: ComponentType }>('../features/*/index.tsx')
const page = (feature: string) => {
  const load = pages[`../features/${feature}/index.tsx`]
  return lazy(load ?? (() => Promise.resolve({ default: Missing })))
}

function Missing() {
  return (
    <div className="page">
      <EmptyState />
    </div>
  )
}

function Fallback() {
  return (
    <div style={{ display: 'grid', placeItems: 'center', height: '60vh' }}>
      <Spin />
    </div>
  )
}

function RequireAuth() {
  const token = useSession((s) => s.accessToken)
  const location = useLocation()
  if (!token) return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  return <Outlet />
}

function Guard({ permission, children }: { permission: string; children: React.ReactNode }) {
  const allowed = useCan(permission)
  const { t } = useTranslation()
  if (!allowed) {
    return (
      <div className="page">
        <EmptyState
          title={t('messages.forbidden')}
          hint={t('messages.forbiddenHint')}
          action={
            <Link to="/">
              <Button>{t('messages.goToDashboard')}</Button>
            </Link>
          }
        />
      </div>
    )
  }
  return <Suspense fallback={<Fallback />}>{children}</Suspense>
}

function NotFound() {
  const { t } = useTranslation()
  return (
    <div className="page">
      <EmptyState
        title={t('messages.pageNotFound')}
        hint={t('messages.pageNotFoundHint')}
        action={
          <Link to="/">
            <Button type="primary">{t('messages.goToDashboard')}</Button>
          </Link>
        }
      />
    </div>
  )
}

const Login = page('auth')
const Profile = lazy(() => import('../features/auth/Profile'))

export const router = createBrowserRouter([
  {
    path: '/login',
    element: (
      <Suspense fallback={<Fallback />}>
        <Login />
      </Suspense>
    ),
  },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppShell />,
        children: [
          ...NAV_ITEMS.map((item) => {
            const Page = page(item.feature)
            return {
              path: item.path,
              element: (
                <Guard permission={item.permission}>
                  <Page />
                </Guard>
              ),
            }
          }),
          {
            path: '/profile',
            element: (
              <Suspense fallback={<Fallback />}>
                <Profile />
              </Suspense>
            ),
          },
          { path: '*', element: <NotFound /> },
        ],
      },
    ],
  },
], {
  // Vite's `base` ('/' unless the build sets one, e.g. '/Leak-detector/' on GitHub Pages).
  basename: import.meta.env.BASE_URL.replace(/\/$/, '') || '/',
})
