import { useMutation } from '@tanstack/react-query'
import { Alert, Button, Checkbox, Dropdown, Form, Input, Tooltip } from 'antd'
import { Languages, MailCheck, Moon, Sun } from 'lucide-react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Navigate, useLocation, useNavigate } from 'react-router'
import { api, ApiError, unwrap } from '@/api/client'
import { Logo } from '@/app/Logo'
import { config, LOCALE_LABELS, LOCALES } from '@/config'
import { useSession } from '@/stores/session'
import { useUi } from '@/stores/ui'
import './auth.css'

const DEMO = { email: 'admin@leakdoc.io', password: 'demo1234' }

/** Two loggers on a pipe and the correlation peak that locates the leak between them. */
function Hero() {
  return (
    <svg className="auth__art" viewBox="0 0 520 220" role="img" aria-hidden="true">
      <path className="auth__curve" pathLength="1" d="M10 118h167l8-3 9 5 10-9 9 12 11-17 9 20 12-26 9 30 12-74 10 96 10-52 10 31 10-22 9 16 10-12 9 8 9-5 8 3h170" />
      <line className="auth__drop" x1="266" y1="44" x2="266" y2="168" />
      <rect className="auth__pipe" x="64" y="168" width="392" height="14" rx="7" />
      <circle className="auth__leak" cx="266" cy="175" r="5" />
      <g className="auth__logger">
        <rect x="52" y="150" width="24" height="34" rx="5" />
        <rect x="444" y="150" width="24" height="34" rx="5" />
      </g>
      <g className="auth__dim">
        <path d="M76 200h186M270 200h174" />
        <text x="169" y="215" textAnchor="middle">70.5 m</text>
        <text x="357" y="215" textAnchor="middle">66.1 m</text>
      </g>
    </svg>
  )
}

export default function Login() {
  const { t } = useTranslation('auth')
  const navigate = useNavigate()
  const location = useLocation()
  const ui = useUi()
  const token = useSession((s) => s.accessToken)
  const signIn = useSession((s) => s.signIn)
  const [mode, setMode] = useState<'signIn' | 'reset' | 'sent'>('signIn')
  const [sentTo, setSentTo] = useState('')
  const [form] = Form.useForm<{ email: string; password: string; remember: boolean }>()

  const login = useMutation({
    mutationFn: (v: { email: string; password: string; remember: boolean }) => unwrap(api.POST('/auth/login', { body: v })),
    onSuccess: (session) => {
      signIn(session)
      void navigate((location.state as { from?: string } | null)?.from ?? '/', { replace: true })
    },
  })
  const reset = useMutation({
    mutationFn: (v: { email: string }) => unwrap(api.POST('/auth/forgot-password', { body: v })),
    onSuccess: (_d, v) => {
      setSentTo(v.email)
      setMode('sent')
    },
  })

  if (token && !login.isSuccess) return <Navigate to="/" replace />
  const error = login.error instanceof ApiError ? (login.error.status === 403 ? t('signIn.disabled') : t('signIn.failed')) : login.error ? t('common:messages.actionFailed') : null

  return (
    <div className="auth">
      <aside className="auth__hero">
        <div className="auth__brand">
          <Logo size={30} />
          <span>LeakDoc</span>
        </div>
        <div className="auth__pitch">
          <Hero />
          <h2>{t('hero.title')}</h2>
          <p>{t('hero.body')}</p>
        </div>
        <p className="auth__caption">{t('hero.caption')}</p>
      </aside>

      <main className="auth__main">
        <div className="auth__tools">
          <Dropdown trigger={['click']} menu={{ selectedKeys: [ui.locale], items: LOCALES.map((l) => ({ key: l, label: LOCALE_LABELS[l] })), onClick: ({ key }) => ui.setLocale(key as (typeof LOCALES)[number]) }}>
            <Button type="text" icon={<Languages size={17} />}>{LOCALE_LABELS[ui.locale]}</Button>
          </Dropdown>
          <Tooltip title={ui.theme === 'light' ? t('nav:header.themeDark') : t('nav:header.themeLight')}>
            <Button type="text" aria-label={ui.theme === 'light' ? t('nav:header.themeDark') : t('nav:header.themeLight')} icon={ui.theme === 'light' ? <Moon size={17} /> : <Sun size={17} />} onClick={ui.toggleTheme} />
          </Tooltip>
        </div>

        <div className="auth__card">
          {mode === 'signIn' && (
            <>
              <h1>{t('signIn.title')}</h1>
              <p className="muted">{t('signIn.subtitle')}</p>
              {error && <Alert type="error" showIcon title={error} style={{ marginTop: 16 }} />}
              <Form form={form} layout="vertical" requiredMark={false} initialValues={{ remember: true }} onFinish={(v) => login.mutate(v)} style={{ marginTop: 20 }}>
                <Form.Item name="email" label={t('signIn.email')} rules={[{ required: true, message: t('common:messages.required') }, { type: 'email', message: t('common:messages.invalidEmail') }]}>
                  <Input size="large" autoComplete="username" autoFocus />
                </Form.Item>
                <Form.Item name="password" label={t('signIn.password')} rules={[{ required: true, message: t('common:messages.required') }]}>
                  <Input.Password size="large" autoComplete="current-password" />
                </Form.Item>
                <div className="row row--between" style={{ marginBottom: 20 }}>
                  <Form.Item name="remember" valuePropName="checked" noStyle>
                    <Checkbox>{t('signIn.remember')}</Checkbox>
                  </Form.Item>
                  <Button type="link" style={{ padding: 0 }} onClick={() => setMode('reset')}>
                    {t('signIn.forgot')}
                  </Button>
                </div>
                <Button type="primary" htmlType="submit" size="large" block loading={login.isPending}>
                  {t('signIn.submit')}
                </Button>
              </Form>
              {config.apiMock && (
                <div className="auth__demo">
                  <div>
                    <strong>{t('signIn.demoTitle')}</strong>
                    <div className="muted">{t('signIn.demoBody')}</div>
                    <code>{DEMO.email}</code> / <code>{DEMO.password}</code>
                  </div>
                  <Button onClick={() => form.setFieldsValue(DEMO)}>{t('signIn.demoUse')}</Button>
                </div>
              )}
            </>
          )}

          {mode === 'reset' && (
            <>
              <h1>{t('reset.title')}</h1>
              <p className="muted">{t('reset.subtitle')}</p>
              <Form layout="vertical" requiredMark={false} onFinish={(v: { email: string }) => reset.mutate(v)} style={{ marginTop: 20 }}>
                <Form.Item name="email" label={t('signIn.email')} rules={[{ required: true, message: t('common:messages.required') }, { type: 'email', message: t('common:messages.invalidEmail') }]}>
                  <Input size="large" autoComplete="username" autoFocus />
                </Form.Item>
                <Button type="primary" htmlType="submit" size="large" block loading={reset.isPending}>
                  {t('reset.submit')}
                </Button>
              </Form>
              <Button type="link" style={{ padding: 0, marginTop: 16 }} onClick={() => setMode('signIn')}>
                {t('reset.back')}
              </Button>
            </>
          )}

          {mode === 'sent' && (
            <>
              <MailCheck size={32} color="var(--c-ok)" />
              <h1 style={{ marginTop: 12 }}>{t('reset.sentTitle')}</h1>
              <p className="muted">{t('reset.sentBody', { email: sentTo })}</p>
              <Button type="primary" size="large" block style={{ marginTop: 24 }} onClick={() => setMode('signIn')}>
                {t('reset.back')}
              </Button>
            </>
          )}
        </div>
      </main>
    </div>
  )
}
