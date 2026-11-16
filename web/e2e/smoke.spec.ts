import { expect, test, type Page } from '@playwright/test'

/** Every page in the navigation, with the heading it must show (English). */
const PAGES: [path: string, heading: string][] = [
  ['/', 'Dashboard'],
  ['/sensors', 'Sensors'],
  ['/correlation', 'Correlation'],
  ['/network', 'Pipe network'],
  ['/alarms', 'Alarms'],
  ['/leak-points', 'Leak points'],
  ['/work-orders', 'Work orders'],
  ['/reports', 'Reports'],
  ['/devices', 'Devices'],
  ['/users', 'Users & roles'],
  ['/notifications', 'Notifications'],
  ['/organizations', 'Organizations'],
  ['/audit', 'Audit log'],
  ['/settings', 'Settings'],
  ['/profile', 'Profile'],
]

// Noise that is not caused by the application: basemap style warnings from the tile provider,
// and WebGL performance notes from the software renderer of headless Chrome.
const IGNORED = [/highway-shield|road_shield/, /Failed to load resource.*tiles\.openfreemap|arcgisonline/, /GL Driver Message/]

function collectProblems(page: Page): string[] {
  const problems: string[] = []
  page.on('console', (m) => {
    if ((m.type() === 'error' || m.type() === 'warning') && !IGNORED.some((r) => r.test(m.text()))) problems.push(`${m.type()}: ${m.text().slice(0, 300)}`)
  })
  page.on('pageerror', (e) => problems.push(`pageerror: ${e.message}`))
  return problems
}

async function signIn(page: Page) {
  await page.goto('/login')
  await page.evaluate(() => {
    localStorage.clear()
    localStorage.setItem('ld.ui', JSON.stringify({ state: { theme: 'light', locale: 'en', siderCollapsed: false, basemap: 'streets' }, version: 0 }))
  })
  await page.goto('/login')
  await page.getByLabel('Email').fill('admin@leakdoc.io')
  await page.getByLabel('Password').fill('demo1234')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible()
}

test('rejects a wrong password and accepts the demo account', async ({ page }) => {
  await page.goto('/login')
  await page.getByLabel('Email').fill('admin@leakdoc.io')
  await page.getByLabel('Password').fill('wrong-password')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByText('Email or password is incorrect')).toBeVisible()
  await signIn(page)
})

test('every page opens without console errors', async ({ page }) => {
  test.setTimeout(240_000)
  const problems = collectProblems(page)
  await signIn(page)
  for (const [path, heading] of PAGES) {
    await page.goto(path)
    await expect(page.getByRole('heading', { name: heading, level: 1 }), `heading on ${path}`).toBeVisible()
    await page.waitForLoadState('networkidle').catch(() => undefined)
    await page.waitForTimeout(800)
    expect(problems, `console problems on ${path}`).toEqual([])
  }
})

test('language and theme switch', async ({ page }) => {
  await signIn(page)
  await page.getByRole('button', { name: 'Language' }).click()
  await page.getByRole('menuitem', { name: '简体中文' }).click()
  await expect(page.getByRole('heading', { name: '总览', level: 1 })).toBeVisible()
  await page.getByRole('button', { name: '语言' }).click()
  await page.getByRole('menuitem', { name: '繁體中文' }).click()
  await expect(page.getByRole('heading', { name: '總覽', level: 1 })).toBeVisible()
  await page.getByRole('button', { name: '切換至深色主題' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
})

test('sensor list filters and opens the detail drawer', async ({ page }) => {
  await signIn(page)
  await page.goto('/sensors?status=alarm')
  const rows = page.locator('.sensors__list .ant-table-row')
  await expect(rows.first()).toBeVisible()
  for (const badge of await rows.locator('.status--pill').allTextContents()) expect(badge).toBe('Alarm')
  await rows.first().click()
  await expect(page).toHaveURL(/id=dev_/)
  await expect(page.getByRole('tab', { name: 'Recordings' })).toBeVisible()
  await page.getByRole('tab', { name: 'Trends' }).click()
  await expect(page.locator('.ant-drawer canvas').first()).toBeVisible()
})

test('switching project rescopes the data', async ({ page }) => {
  await signIn(page)
  await page.goto('/sensors')
  const count = page.locator('.toolbar .muted').last()
  await expect(count).toContainText('sensors')
  const before = await count.textContent()
  await page.getByRole('combobox', { name: 'Switch project' }).click()
  await page.getByText('Wan Chai', { exact: true }).click()
  await expect(count).not.toHaveText(before ?? '')
})

test('a remembered project that no longer exists falls back to the first project', async ({ page }) => {
  await signIn(page)
  // The scope is kept in the browser and can outlive the project (archived, access withdrawn).
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('ld.session')!)
    s.state.projectId = 'prj_gone'
    s.state.organizationId = 'org_gone'
    localStorage.setItem('ld.session', JSON.stringify(s))
  })
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Dashboard', level: 1 })).toBeVisible()
  await expect(page.locator('.ant-select').first()).toHaveText('Mong Kok & Yau Ma Tei')
  // Data loaded for the missing project is replaced, not left on screen.
  await expect(page.getByText('sensors installed').locator('..')).toHaveText(/^[1-9]\d*\s*sensors installed$/)
})
