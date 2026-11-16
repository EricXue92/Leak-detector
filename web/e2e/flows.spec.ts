import { expect, test, type Locator, type Page } from '@playwright/test'

// Same noise list as smoke.spec.ts.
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

/** Sign in, open `path`, return the console problem list to assert on at the end of the flow. */
async function start(page: Page, path: string) {
  const problems = collectProblems(page)
  await signIn(page)
  await page.goto(path)
  return problems
}

const toast = (page: Page, text: string | RegExp) => page.locator('.ant-message-notice').filter({ hasText: text })
const modal = (page: Page) => page.locator('.ant-modal:visible').last()
const row = (page: Page, text: string | RegExp) => page.locator('.ant-table-row').filter({ hasText: text })

test('alarms: acknowledge one with a note, then bulk acknowledge', async ({ page }) => {
  const problems = await start(page, '/alarms')
  const openRows = row(page, 'Open')
  await expect(openRows.first()).toBeVisible()
  await openRows.first().locator('td').nth(3).click()
  const d = page.locator('.ant-drawer')
  await expect(d.getByText('Open', { exact: true }).first()).toBeVisible()
  await d.getByRole('button', { name: 'Acknowledge alarm' }).click()
  await modal(page).getByLabel('Note').fill('checked by e2e')
  await modal(page).getByRole('button', { name: 'Acknowledge alarm' }).click()
  await expect(toast(page, 'Alarm acknowledged')).toBeVisible()
  await expect(d.locator('.ant-drawer-title').getByText('Acknowledged', { exact: true })).toBeVisible()
  await expect(d.getByText('checked by e2e')).toBeVisible()
  await d.getByRole('button', { name: /close/i }).first().click()
  await expect(d).toBeHidden()

  // Bulk
  const boxes = row(page, 'Open').locator('.ant-checkbox-input')
  await expect(boxes.nth(1)).toBeVisible()
  await boxes.nth(0).check()
  await boxes.nth(1).check()
  await expect(page.getByText('2 selected')).toBeVisible()
  await page.getByRole('button', { name: 'Acknowledge selected' }).click()
  await expect(toast(page, '2 alarms acknowledged')).toBeVisible()
  await expect(page.getByText('2 selected')).toBeHidden()
  expect(problems).toEqual([])
})

/** Choose an option in an open-able antd Select, then wait for its dropdown to be gone so the next one is unambiguous. */
async function choose(page: Page, select: Locator, option: string | RegExp) {
  await select.click()
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option').filter({ hasText: option }).first().click()
  await expect(page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')).toHaveCount(0)
}

/** Pick an option in an antd Select found by its aria-label (works for single and multiple mode). */
async function pick(page: Page, label: string, option: string | RegExp) {
  await page.getByRole('combobox', { name: label, exact: true }).click()
  await page.locator('.ant-select-dropdown:visible .ant-select-item-option').filter({ hasText: option }).first().click()
}

test('leak points: confirm a suspected leak, comment on the timeline', async ({ page }) => {
  const problems = await start(page, '/leak-points')
  await pick(page, 'Status', 'Suspected')
  await page.keyboard.press('Escape')
  await expect(row(page, 'Suspected').first()).toBeVisible()
  await expect(row(page, /Confirmed|Repaired|Dismissed/)).toHaveCount(0)
  const first = row(page, 'Suspected').first()
  const code = (await first.locator('td').nth(1).innerText()).trim()
  await first.locator('td').nth(2).click()
  const d = page.locator('.ant-drawer')
  await expect(d.locator('.ant-drawer-title')).toContainText(code)
  await d.getByRole('button', { name: 'Confirm leak' }).click()
  await modal(page).getByLabel('Note (optional)').fill('confirmed on site')
  await modal(page).getByRole('button', { name: 'Confirm leak' }).click()
  await expect(toast(page, 'Leak confirmed')).toBeVisible()
  await expect(d.locator('.ant-drawer-title').getByText('Confirmed', { exact: true })).toBeVisible()
  const timeline = d.locator('.ant-timeline')
  await expect(timeline.getByText('Status changed').first()).toBeVisible()
  await expect(timeline.getByText('confirmed on site')).toBeVisible()
  await d.getByLabel('Write a comment for the team').fill('hello from e2e')
  await d.getByRole('button', { name: 'Add comment' }).click()
  await expect(toast(page, 'Comment added')).toBeVisible()
  await expect(timeline.getByText('hello from e2e')).toBeVisible()
  expect(problems).toEqual([])
})

test('leak points: report a leak point by coordinates', async ({ page }) => {
  const problems = await start(page, '/leak-points')
  await page.getByRole('button', { name: 'Report leak point' }).click()
  const d = page.locator('.ant-drawer').filter({ hasText: 'Pick on map' })
  await d.getByLabel('Latitude').fill('22.2776')
  await d.getByLabel('Longitude').fill('114.1741')
  await d.getByLabel('Address').fill('1 E2E Test Street')
  await d.getByRole('button', { name: 'Report leak point' }).click()
  await expect(toast(page, 'Leak point reported')).toBeVisible()
  await page.keyboard.press('Escape')
  await page.getByPlaceholder('Search by code, address or sensor').fill('E2E Test Street')
  await expect(row(page, '1 E2E Test Street')).toHaveCount(1)
  expect(problems).toEqual([])
})

test('work orders: create, assign, start, complete, comment', async ({ page }) => {
  const problems = await start(page, '/work-orders')
  const title = `E2E replace valve ${Date.now() % 100000}`
  await page.getByRole('button', { name: 'New work order' }).click()
  const m = modal(page)
  await m.getByLabel('Title').fill(title)
  await m.getByRole('button', { name: 'Create work order' }).click()
  await expect(toast(page, /Work order WO-\S+ created/)).toBeVisible()
  const d = page.locator('.ant-drawer')
  await expect(d.locator('.ant-drawer-title')).toContainText('Open') // creating opens the new order
  await d.getByRole('button', { name: 'Close' }).click()
  await expect(d).toBeHidden()

  await page.getByText('List', { exact: true }).click()
  await page.getByPlaceholder('Search by code, title or device').fill(title)
  await expect(row(page, title)).toHaveCount(1)
  await row(page, title).locator('td').nth(2).click()

  const badge = d.locator('.ant-drawer-title')
  await expect(badge).toContainText('Open')
  await d.getByRole('button', { name: 'Assign', exact: true }).click()
  await modal(page).getByRole('combobox', { name: 'Assignee' }).click()
  await page.locator('.ant-select-dropdown:visible .ant-select-item-option').first().click()
  await modal(page).getByRole('button', { name: 'Assign', exact: true }).click()
  await expect(toast(page, 'Work order assigned')).toBeVisible()
  await expect(badge).toContainText('Assigned')
  await d.getByRole('button', { name: 'Start work' }).click()
  await expect(toast(page, 'Work started')).toBeVisible()
  await expect(badge).toContainText('In progress')
  await d.getByRole('button', { name: 'Complete work' }).click()
  await expect(toast(page, 'Work completed')).toBeVisible()
  await expect(badge).toContainText('Completed')

  await d.getByRole('textbox', { name: 'Comment' }).fill('looks fine, e2e')
  await d.getByRole('button', { name: 'Add comment' }).click()
  await expect(toast(page, 'Comment added')).toBeVisible()
  await expect(d.locator('.wo-timeline').getByText('looks fine, e2e')).toBeVisible()
  expect(problems).toEqual([])
})

test('correlation: inspect a result, apply a filter, run a new correlation', async ({ page }) => {
  const problems = await start(page, '/correlation')
  const items = page.locator('.corr-item')
  await expect(items.first()).toBeVisible()
  await items.filter({ hasText: 'Completed' }).first().click()
  const panel = page.locator('.corr-result')
  await expect(panel.locator('.corr-result__conf')).toContainText('confidence')
  await expect(panel.locator('.corr-result__conf .num')).toHaveText(/^\d+%$/)
  await expect(panel.locator('canvas').first()).toBeVisible()
  await expect(panel.locator('.pipe-diagram__track')).toBeVisible()
  await expect(panel.locator('.pipe-diagram__seg').first()).toBeVisible()
  await expect(panel.locator('.corr-rec')).toHaveCount(2)
  await expect(panel.getByRole('button', { name: 'Play' })).toHaveCount(2)

  await panel.getByRole('spinbutton', { name: 'High' }).fill('1500')
  await panel.getByRole('button', { name: 'Apply filter' }).click()
  await expect(toast(page, 'Correlation recalculated')).toBeVisible()

  // New correlation
  await page.getByRole('button', { name: 'New correlation' }).first().click()
  const m = modal(page)
  const selectSensor = async (label: string, index: number) => {
    const box = m.getByRole('combobox', { name: label })
    await box.click()
    // Options load from the API; keys pressed before they arrive select nothing.
    await expect(page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option').first()).toBeVisible()
    for (let i = 0; i <= index; i++) await box.press('ArrowDown')
    await box.press('Enter')
  }
  await selectSensor('Sensor A', 0)
  await selectSensor('Sensor B', 1)
  await expect(m.locator('.seg-editor__row').first()).toBeVisible()
  await m.getByRole('button', { name: 'Run correlation' }).click()
  await expect(toast(page, 'Correlation created')).toBeVisible()
  await expect(m).toBeHidden()
  await expect(page).toHaveURL(/id=/)
  const newId = new URL(page.url()).searchParams.get('id')!
  expect(newId).toBeTruthy()
  await expect(items.first()).toHaveAttribute('data-active', '')
  expect(problems).toEqual([])
})

test('correlation: create a leak point from a result', async ({ page }) => {
  const problems = await start(page, '/correlation')
  await expect(page.locator('.corr-item').first()).toBeVisible()
  // First completed record without a leak point and with confidence >= 30%.
  const index = await page.locator('.corr-item').evaluateAll((els) =>
    els.findIndex((el) => {
      const text = el.textContent ?? ''
      const pct = Number(/(\d+)%/.exec(el.querySelector('.corr-item__conf')?.textContent ?? '')?.[1] ?? 0)
      return text.includes('Completed') && !text.includes('Leak point created') && pct >= 30
    }),
  )
  expect(index, 'a suitable record exists in the sample data').toBeGreaterThanOrEqual(0)
  await page.locator('.corr-item').nth(index).click()
  const panel = page.locator('.corr-result')
  await panel.getByRole('button', { name: 'Create leak point' }).click()
  await expect(toast(page, 'Leak point created')).toBeVisible()
  await expect(panel.getByRole('link', { name: 'Open leak point' })).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Create leak point' })).toHaveCount(0)
  expect(problems).toEqual([])
})

/** Open the Devices page, filtered to devices whose online status is Normal. */
async function devicesNormal(page: Page, path = '/devices') {
  const problems = await start(page, path)
  await pick(page, 'Status', 'Normal')
  await page.keyboard.press('Escape')
  await expect(row(page, 'Normal').first()).toBeVisible()
  return problems
}

test('devices: change the configuration and see it waiting for the device', async ({ page }) => {
  const problems = await start(page, '/devices')
  await expect(row(page, /.+/).first()).toBeVisible()
  await row(page, /.+/).first().locator('td').nth(1).click()
  const d = page.locator('.ant-drawer')
  await d.getByRole('tab', { name: 'Configuration' }).click()
  const interval = d.locator('#uploadIntervalMin')
  await expect(interval).toBeVisible()
  const before = Number(await interval.inputValue())
  const next = before === 360 ? 720 : 360
  await interval.fill(String(next))
  await expect(d.getByText('Differs').first()).toBeVisible()
  await d.getByRole('button', { name: 'Save configuration' }).click()
  await expect(toast(page, /Configuration saved/)).toBeVisible()
  await expect(d.getByText('Changes are waiting for the device')).toBeVisible()
  expect(problems).toEqual([])
})

test('devices: send a command to two devices and see both in the Commands tab', async ({ page }) => {
  const problems = await start(page, '/devices')
  const rows = page.locator('.ant-table-row')
  await expect(rows.nth(1)).toBeVisible()
  const names = [(await rows.nth(0).locator('td').nth(1).innerText()).trim(), (await rows.nth(1).locator('td').nth(1).innerText()).trim()]
  await rows.nth(0).locator('.ant-checkbox-input').check()
  await rows.nth(1).locator('.ant-checkbox-input').check()
  const bulk = page.getByRole('region', { name: 'Actions for selected devices' })
  await expect(bulk).toContainText('2')
  await bulk.getByRole('button', { name: 'Send command' }).click()
  const m = modal(page)
  await expect(m).toContainText('Send command to 2 devices')
  await m.getByRole('combobox', { name: 'Command' }).click()
  await page.locator('.ant-select-dropdown:visible .ant-select-item-option').filter({ hasText: 'Sync clock' }).click()
  await m.getByRole('button', { name: 'Send command' }).click()
  await expect(toast(page, 'Command queued for 2 devices')).toBeVisible()

  await page.getByRole('tab', { name: 'Commands' }).click()
  for (const name of names) {
    await page.getByPlaceholder('Search by device name').fill(name)
    const mine = row(page, name).filter({ hasText: 'Sync clock' }).filter({ hasText: /Queued|Sent|Delivered|Executed|Failed/ })
    await expect(mine.first(), `command for ${name}`).toBeVisible()
  }
  expect(problems).toEqual([])
})

test('devices: a command to a normal device reaches a final status', async ({ page }) => {
  test.setTimeout(120_000)
  const problems = await devicesNormal(page)
  const first = row(page, 'Normal').first()
  const name = (await first.locator('td').nth(1).innerText()).trim()
  await first.locator('.ant-checkbox-input').check()
  await page.getByRole('region', { name: 'Actions for selected devices' }).getByRole('button', { name: 'Send command' }).click()
  await modal(page).getByRole('combobox', { name: 'Command' }).click()
  await page.locator('.ant-select-dropdown:visible .ant-select-item-option').filter({ hasText: 'Ping' }).click()
  await modal(page).getByRole('button', { name: 'Send command' }).click()
  await expect(toast(page, 'Command queued for 1 device')).toBeVisible()

  await page.getByRole('tab', { name: 'Commands' }).click()
  await page.getByPlaceholder('Search by device name').fill(name)
  const newest = row(page, name).filter({ hasText: 'Ping' }).first()
  await expect(newest).toContainText(/Queued|Sent|Delivered|Executed|Failed/)
  await expect
    .poll(async () => (await newest.locator('.status').first().innerText().catch(() => newest.innerText())).trim(), { timeout: 60_000, intervals: [1000] })
    .toMatch(/Executed|Failed/)
  expect(problems).toEqual([])
})

test('devices: received data, add device and duplicate serial, firmware', async ({ page }) => {
  const problems = await start(page, '/devices')
  // Duplicate serial number: take one from the list first.
  await expect(row(page, /.+/).first()).toBeVisible()
  const serial = (await row(page, /.+/).first().locator('td').nth(2).innerText()).trim()

  await page.getByRole('button', { name: 'Add device' }).click()
  const m = modal(page)
  const unique = `E2E-${Date.now() % 1000000}`
  await m.getByLabel('Serial number').fill(unique)
  await m.getByLabel('Name', { exact: true }).fill(`E2E logger ${unique}`)
  await m.getByRole('button', { name: 'Add device' }).click()
  await expect(toast(page, `Device E2E logger ${unique} added`)).toBeVisible()
  const d = page.locator('.ant-drawer')
  await expect(d.locator('.ant-drawer-title')).toContainText(`E2E logger ${unique}`)
  await d.getByRole('button', { name: 'Close' }).click()
  await expect(d).toBeHidden()
  await page.getByPlaceholder('Search by name, serial number or IMEI').fill(unique)
  await expect(row(page, unique)).toHaveCount(1)

  await page.getByRole('button', { name: 'Add device' }).click()
  await m.getByLabel('Serial number').fill(serial)
  await m.getByLabel('Name', { exact: true }).fill('E2E duplicate')
  await m.getByRole('button', { name: 'Add device' }).click()
  await expect(m.getByText('A device with this serial number already exists')).toBeVisible()
  await m.getByRole('button', { name: 'Cancel' }).click()

  await page.getByRole('tab', { name: 'Received data' }).click()
  const received = page.getByRole('tabpanel', { name: 'Received data' })
  const first = received.locator('tbody tr', { hasText: 'MKK-' }).first()
  await expect(first).toBeVisible()
  await first.getByRole('button', { name: 'Expand row' }).click()
  await expect(received.locator('.dev-payload').first()).toBeVisible()
  await expect(received.locator('.dev-payload').first()).toContainText('{')

  await page.getByRole('tab', { name: 'Firmware' }).click()
  const panels = page.locator('.dev-firmware .panel')
  await expect(panels).toHaveCount(2)
  await expect(panels.nth(0).locator('.ant-table-row').first()).toBeVisible()
  await expect(panels.nth(1).locator('.ant-table-row').first()).toBeVisible()
  // The browser itself logs the 409 that the duplicate serial number is meant to produce; nothing else is allowed.
  expect(problems.filter((p) => !/status of 409/.test(p))).toEqual([])
})

test('users: add, edit role, disable, delete', async ({ page }) => {
  const problems = await start(page, '/users')
  const stamp = String(Date.now() % 1000000)
  const email = `e2e.${stamp}@example.com`
  const name = `E2E User ${stamp}`
  await page.getByRole('button', { name: 'Add user' }).click()
  const m = modal(page)
  await m.getByLabel('Email', { exact: true }).fill(email)
  await m.getByLabel('Name', { exact: true }).fill(name)
  await choose(page, m.getByRole('combobox', { name: 'Role' }), 'Operator')
  await choose(page, m.getByRole('combobox', { name: 'Organization' }), /.+/)
  await m.getByRole('button', { name: 'Add user' }).click()
  await expect(toast(page, `User added. An invitation was sent to ${email}.`)).toBeVisible()
  await expect(m).toBeHidden()

  await page.getByPlaceholder('Search by name or email').fill(stamp)
  const mine = row(page, email)
  await expect(mine).toHaveCount(1)
  await expect(mine).toContainText('Invited')
  await expect(mine).toContainText('Operator')

  const openMenu = async (item: string) => {
    await mine.getByRole('button', { name: 'Actions' }).click()
    await page.getByRole('menuitem', { name: item, exact: true }).click()
  }
  await openMenu('Edit')
  await choose(page, modal(page).getByRole('combobox', { name: 'Role' }), 'Viewer')
  await modal(page).getByRole('button', { name: 'Save changes' }).click()
  await expect(toast(page, 'User updated')).toBeVisible()
  await expect(mine).toContainText('Viewer')
  await expect(mine).not.toContainText('Operator')

  await openMenu('Disable')
  await modal(page).getByRole('button', { name: 'Disable' }).click()
  await expect(toast(page, 'User disabled')).toBeVisible()
  await expect(mine).toContainText('Disabled')

  await openMenu('Delete')
  await page.locator('.ant-modal-confirm').getByRole('button', { name: 'Delete' }).click()
  await expect(toast(page, 'User deleted')).toBeVisible()
  await expect(mine).toHaveCount(0)
  expect(problems).toEqual([])
})

test('users: custom role keeps its permissions; password policy saves', async ({ page }) => {
  const problems = await start(page, '/users?tab=roles')
  const roleName = `E2E role ${Date.now() % 1000000}`
  await page.getByRole('button', { name: 'New role' }).click()
  await modal(page).getByLabel('Role name').fill(roleName)
  await modal(page).getByRole('button', { name: 'Create role' }).click()
  await expect(toast(page, 'Role created')).toBeVisible()
  const item = page.locator('.users-roles__item').filter({ hasText: roleName })
  await expect(item).toHaveAttribute('aria-pressed', 'true')
  const boxes = page.locator('.users-matrix__item input[type=checkbox]')
  await expect(boxes.first()).toBeVisible()
  const wanted = [0, 1, 4]
  const keys: string[] = []
  for (const i of wanted) {
    await boxes.nth(i).check()
    keys.push((await page.locator('.users-matrix__key').nth(i).innerText()).trim())
  }
  await expect(page.getByText(`${wanted.length} of`)).toBeVisible()
  await page.getByRole('button', { name: 'Save role' }).click()
  await expect(toast(page, 'Role saved')).toBeVisible()

  await page.locator('.users-roles__item').first().click()
  await expect(item).toHaveAttribute('aria-pressed', 'false')
  await item.click()
  await expect(item).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByText(`${wanted.length} of`)).toBeVisible()
  for (const i of wanted) await expect(boxes.nth(i), `permission ${keys[wanted.indexOf(i)]}`).toBeChecked()
  await expect(boxes.nth(2)).not.toBeChecked()

  await page.getByRole('tab', { name: 'Password policy' }).click()
  const min = page.getByLabel('Minimum length')
  await expect(min).toBeVisible()
  const cur = Number(await min.inputValue())
  await min.fill(String(cur >= 12 ? 10 : cur + 2))
  await page.getByRole('button', { name: 'Save policy' }).click()
  await expect(toast(page, 'Password policy saved')).toBeVisible()
  expect(problems).toEqual([])
})

const statValue = (page: Page, label: string) => page.locator('.stat').filter({ has: page.locator('.stat__label', { hasText: new RegExp(`^${label}$`) }) }).locator('.stat__value')

test('notifications: read one, mark all as read', async ({ page }) => {
  const problems = await start(page, '/notifications')
  const unreadRows = page.locator('.ant-table-row').filter({ has: page.locator('.ntf-dot') })
  await expect(unreadRows.first()).toBeVisible()
  const unreadBefore = Number(await statValue(page, 'Unread').innerText())
  expect(unreadBefore).toBeGreaterThan(1)
  const title = (await unreadRows.first().locator('.ntf-title').innerText()).trim()
  await unreadRows.first().locator('.ntf-title').click()
  const d = page.locator('.ant-drawer')
  await expect(d.locator('.ant-drawer-title')).toHaveText(title)
  await d.getByRole('button', { name: 'Close' }).click()
  await expect(d).toBeHidden()
  const same = page.locator('.ant-table-row').filter({ hasText: title }).first()
  await expect(same.locator('.ntf-dot')).toHaveCount(0)
  await expect(same.locator('td').last()).toHaveText('Read')
  await expect(statValue(page, 'Unread')).toHaveText(String(unreadBefore - 1))

  await page.getByRole('button', { name: 'Mark all as read' }).click()
  await expect(toast(page, 'All notifications marked as read')).toBeVisible()
  await expect(statValue(page, 'Unread')).toHaveText('0')
  await expect(page.locator('.ntf-dot')).toHaveCount(0)
  expect(problems).toEqual([])
})

test('notifications: toggle a rule, create a rule, test a channel', async ({ page }) => {
  const problems = await start(page, '/notifications?tab=rules')
  const firstSwitch = page.locator('.ant-table-row').first().getByRole('switch')
  await expect(firstSwitch).toBeVisible()
  const was = await firstSwitch.getAttribute('aria-checked')
  await firstSwitch.click()
  await expect(toast(page, was === 'true' ? 'Rule disabled' : 'Rule enabled')).toBeVisible()
  await expect(firstSwitch).toHaveAttribute('aria-checked', was === 'true' ? 'false' : 'true')

  const ruleName = `E2E rule ${Date.now() % 1000000}`
  await page.getByRole('button', { name: 'New rule' }).click()
  const d = page.locator('.ant-drawer')
  await d.getByLabel('Rule name').fill(ruleName)
  await d.getByLabel('Extra email addresses').fill('ops-e2e@example.com')
  await d.getByLabel('Extra email addresses').press('Enter')
  await d.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(toast(page, 'Rule created')).toBeVisible()
  await expect(d).toBeHidden()
  await expect(row(page, ruleName)).toHaveCount(1)
  await expect(row(page, ruleName)).toContainText('1 email')

  await page.getByRole('tab', { name: 'Channels' }).click()
  const panel = page.locator('.ntf-channels-grid .panel').first()
  await expect(panel).toBeVisible()
  await expect(panel.locator('.ant-alert')).toHaveCount(0)
  await panel.getByRole('button', { name: 'Send test' }).click()
  await expect(panel.locator('.ant-alert')).toBeVisible()
  await expect(panel.locator('.ant-alert')).toContainText(/Test passed|Test failed/)
  await expect(panel).not.toContainText('Not tested yet')
  expect(problems).toEqual([])
})

test('organizations: new project shows up in the table and in the project switcher', async ({ page }) => {
  const problems = await start(page, '/organizations')
  const stamp = String(Date.now() % 1000000)
  const name = `A-E2E project ${stamp}`
  await expect(page.getByRole('button', { name: 'New project' })).toBeVisible()
  await page.getByRole('button', { name: 'New project' }).click()
  const m = modal(page)
  await m.getByLabel('Name', { exact: true }).fill(name)
  await m.getByLabel('Code', { exact: true }).fill(`E2E${stamp}`)
  await m.getByLabel('Center latitude').fill('22.37')
  await m.getByLabel('Center longitude').fill('114.12')
  await m.getByRole('button', { name: 'Create', exact: true }).click()
  await expect(toast(page, 'Project created')).toBeVisible()
  await expect(m).toBeHidden()
  await expect(row(page, name)).toHaveCount(1)

  await page.getByRole('combobox', { name: 'Switch project' }).click()
  await expect(page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)').getByText(name, { exact: true })).toBeVisible()
  expect(problems).toEqual([])
})

test('network: pipe drawer, material legend, new zone', async ({ page }) => {
  const problems = await start(page, '/network')
  await page.getByRole('tab', { name: 'Pipes' }).click()
  const first = page.getByRole('tabpanel', { name: 'Pipes' }).locator('.ant-table-row').first()
  await expect(first).toBeVisible()
  const code = (await first.locator('td').first().innerText()).trim()
  await first.locator('td').first().click()
  const d = page.locator('.ant-drawer')
  await expect(d).toBeVisible()
  await expect(d).toContainText(code)
  await expect(page).toHaveURL(/pipe=/)
  await d.getByRole('button', { name: 'Close' }).click()
  await expect(d).toBeHidden()

  await expect(page.locator('.network__legend')).toHaveCount(0)
  await page.getByText('By material', { exact: true }).click()
  const legend = page.getByLabel('Pipe colour legend')
  await expect(legend).toBeVisible()
  await expect(legend.locator('.network__legend-item').first()).toBeVisible()

  const stamp = String(Date.now() % 1000000)
  const name = `E2E zone ${stamp}`
  await page.getByRole('button', { name: 'New zone' }).click()
  const m = modal(page)
  await m.getByLabel('Name', { exact: true }).fill(name)
  await m.getByLabel('Code', { exact: true }).fill(`E2E-${stamp}`)
  await m.getByLabel('Boundary', { exact: true }).fill('22.3101, 114.1652\n22.3101, 114.1741\n22.3178, 114.1741\n22.3178, 114.1652')
  await m.getByRole('button', { name: 'Create zone' }).click()
  await expect(toast(page, `Zone ${name} created`)).toBeVisible()
  await expect(m).toBeHidden()
  await expect(d).toBeVisible() // the new zone opens in its drawer
  await expect(d).toContainText(name)
  await d.getByRole('button', { name: 'Close' }).click()
  await page.getByRole('tab', { name: 'Zones' }).click()
  await expect(row(page, name)).toHaveCount(1)
  expect(problems).toEqual([])
})

test('reports: request an export that becomes ready; create a schedule', async ({ page }) => {
  const problems = await start(page, '/reports')
  await page.getByRole('button', { name: 'Export report' }).click()
  const m = modal(page)
  await choose(page, m.getByRole('combobox', { name: 'Report type' }), 'Work order summary')
  await choose(page, m.getByRole('combobox', { name: 'Format' }), 'CSV')
  await m.getByRole('button', { name: 'Request export' }).click()
  await expect(toast(page, /Export requested/)).toBeVisible()
  await expect(page.getByRole('tab', { name: 'Exports', selected: true })).toBeVisible()

  const newest = page.getByRole('tabpanel', { name: 'Exports' }).locator('.ant-table-row').first()
  await expect(newest).toContainText('Work order summary')
  await expect(newest).toContainText('Preparing')
  await expect(newest).toContainText('Ready', { timeout: 15_000 })
  await expect(newest.getByRole('button').first()).toBeVisible() // download action appears with the file

  await page.getByRole('tab', { name: 'Schedules' }).click()
  const name = `E2E weekly ${Date.now() % 1000000}`
  await page.getByRole('button', { name: 'New schedule' }).click()
  const s = modal(page)
  await s.getByLabel('Name', { exact: true }).fill(name)
  await s.getByLabel('Recipients').fill('reports-e2e@example.com')
  await s.getByLabel('Recipients').press('Enter')
  await s.getByRole('button', { name: 'Create schedule' }).click()
  await expect(toast(page, 'Schedule created')).toBeVisible()
  await expect(s).toBeHidden()
  await expect(row(page, name)).toHaveCount(1)
  await expect(row(page, name)).toContainText('Weekly')
  await expect(row(page, name)).toContainText('reports-e2e@example.com')
  expect(problems).toEqual([])
})

test('audit: an acknowledged alarm leaves a trace', async ({ page }) => {
  const problems = await start(page, '/alarms')
  const openRow = row(page, 'Open').first()
  await expect(openRow).toBeVisible()
  const message = (await openRow.locator('.alarm-msg').innerText()).trim()
  await openRow.locator('td').nth(3).click()
  const d = page.locator('.ant-drawer')
  await d.getByRole('button', { name: 'Acknowledge alarm' }).click()
  await modal(page).getByRole('button', { name: 'Acknowledge alarm' }).click()
  await expect(toast(page, 'Alarm acknowledged')).toBeVisible()

  // Navigate inside the app: a full page load would reset the mock data.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Audit log' }).click()
  await expect(page.getByRole('heading', { name: 'Audit log', level: 1 })).toBeVisible()
  const entry = row(page, `Acknowledged: ${message}`)
  await expect(entry.first()).toBeVisible()
  await expect(entry.first()).toContainText('Alex Morgan')
  expect(problems).toEqual([])
})

test('settings: save the platform name; create an API key', async ({ page }) => {
  const problems = await start(page, '/settings')
  const name = page.getByLabel('Platform name')
  await expect(name).toBeVisible()
  const save = page.getByRole('button', { name: 'Save changes' })
  await expect(save).toBeDisabled()
  const next = `LeakDoc E2E ${Date.now() % 100000}`
  await name.fill(next)
  await expect(save).toBeEnabled()
  await save.click()
  await expect(toast(page, 'Settings saved')).toBeVisible()
  await expect(name).toHaveValue(next)

  await page.getByRole('tab', { name: 'API keys' }).click()
  const keyName = `E2E key ${Date.now() % 100000}`
  await expect(page.locator('.ant-table-row').first()).toBeVisible()
  const before = await page.locator('.ant-table-row').count()
  await page.getByRole('button', { name: 'Create API key' }).first().click()
  const m = modal(page)
  await m.getByLabel('Name', { exact: true }).fill(keyName)
  await m.getByRole('combobox', { name: 'Scopes' }).click()
  await page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden) .ant-select-item-option').filter({ hasText: /devices\.read/ }).first().click()
  await m.locator('.ant-modal-title').click() // close the multi-select dropdown by clicking elsewhere
  await expect(page.locator('.ant-select-dropdown:not(.ant-select-dropdown-hidden)')).toHaveCount(0)
  await m.getByRole('button', { name: 'Create API key' }).click()
  await expect(m.getByText('API key created')).toBeVisible()
  const secret = m.locator('.settings__secret')
  await expect(secret).toHaveText(/\S{16,}/)
  await m.getByRole('button', { name: 'Done' }).click()
  await expect(m).toBeHidden()
  const rows = page.locator('.ant-table-row')
  await expect(rows).toHaveCount(before + 1)
  await expect(rows.filter({ hasText: keyName })).toHaveCount(1)
  expect(problems).toEqual([])
})

test('sensors: request an upload; open a recording', async ({ page }) => {
  const problems = await start(page, '/sensors')
  const rows = page.locator('.sensors__list .ant-table-row')
  await expect(rows.first()).toBeVisible()
  await rows.first().click()
  const d = page.locator('.ant-drawer')
  await expect(d.getByRole('tab', { name: 'Recordings' })).toBeVisible()
  await d.getByRole('button', { name: 'Send command' }).click()
  await page.getByRole('menuitem', { name: 'Request upload' }).click()
  await expect(toast(page, /queued/i)).toBeVisible()

  await d.getByRole('tab', { name: 'Recordings' }).click()
  const rec = d.getByRole('tabpanel', { name: 'Recordings' }).locator('.ant-table-row').first()
  await expect(rec).toBeVisible()
  await rec.click()
  await expect(d.getByRole('button', { name: 'Play' }).first()).toBeVisible()
  expect(problems).toEqual([])
})
