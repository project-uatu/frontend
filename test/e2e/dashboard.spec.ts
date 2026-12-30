import { expect, test } from '@playwright/test'
import type { Cookie, Page } from '@playwright/test'

async function login(page: Page) {
  await page.goto('/')
  await page.getByRole('link', { name: 'Sign in with your organization' }).click()
  await page.getByRole('button', { name: 'Continue as OSPO member' }).click()
  await expect(page.getByRole('heading', { name: 'Employees', exact: true })).toBeVisible()
}

test('OIDC login, projects directory, directory search and pagination, profile, coverage, chart, activity, and logout', async ({ page }) => {
  const errors: string[] = []
  page.on('pageerror', error => errors.push(error.message))
  const requests: string[] = []
  page.on('request', request => {
    const url = new URL(request.url())
    if (url.pathname.startsWith('/api/')) requests.push(url.pathname)
  })
  await login(page)
  const employeeRow = page.getByRole('row').filter({ has: page.getByRole('link', { name: /Alex Rivera/ }) })
  await expect(employeeRow.getByRole('cell', { name: '1', exact: true })).toBeVisible()
  await expect(employeeRow.locator('.directory-source')).toContainText('GitHub')
  expect(new Set(requests)).toEqual(new Set(['/api/persons']))
  const employeeLink = employeeRow.getByRole('link')
  await employeeLink.hover()
  await expect(employeeLink.locator('.person-name')).toHaveCSS('text-decoration-line', 'underline')
  await expect(employeeLink).toHaveCSS('text-decoration-line', 'none')
  await page.getByRole('button', { name: 'Add employee', exact: true }).click()
  const onboarding = page.getByRole('dialog', { name: 'Add tracked employee' })
  await onboarding.getByLabel('Display name', { exact: true }).fill('New Employee')
  await onboarding.getByLabel('Account login', { exact: true }).fill('already-tracked')
  await onboarding.getByRole('button', { name: 'Add tracked employee', exact: true }).click()
  await expect(onboarding.getByRole('alert')).toContainText('already assigned')
  await onboarding.getByLabel('Account login', { exact: true }).fill('new-employee')
  await onboarding.getByRole('button', { name: 'Add tracked employee', exact: true }).click()
  await expect(onboarding.getByRole('status')).toContainText('Employee added')
  await onboarding.getByRole('link', { name: 'View employee', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'New Employee', exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Back to employees' }).click()
  await expect(page.getByRole('link', { name: 'Alex Rivera' })).toBeVisible()
  requests.length = 0
  await page.getByRole('link', { name: 'Projects', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Projects', exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Projects', exact: true })).toHaveAttribute('aria-current', 'page')
  const shared = page.getByRole('row').filter({ hasText: 'example/project' })
  await expect(shared.getByRole('link', { name: 'Alex Rivera' })).toBeVisible()
  await expect(shared.getByRole('link', { name: 'Sam Chen' })).toBeVisible()
  await expect(shared.getByRole('cell', { name: '4', exact: true })).toBeVisible()
  await expect(shared.getByRole('cell', { name: '4', exact: true })).toHaveClass('numeric')
  await expect(shared.locator('.project-name')).toContainText('GitHub')
  expect(new Set(requests)).toEqual(new Set(['/api/projects']))
  await expect(shared.locator('.project-contributors .avatar')).toHaveCount(2)
  await shared.getByRole('button', { name: 'example/project', exact: true }).focus()
  await page.keyboard.press('Enter')
  const projectDialog = page.getByRole('dialog', { name: 'example/project', exact: true })
  await expect(projectDialog.getByRole('link', { name: /Alex Rivera/ })).toBeVisible()
  await expect(projectDialog.getByRole('link', { name: /Sam Chen/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(projectDialog).toBeHidden()
  await expect(shared.getByRole('button', { name: 'example/project', exact: true })).toBeFocused()
  await page.getByRole('button', { name: 'Project', exact: true }).click()
  await expect(page.getByRole('columnheader', { name: 'Project', exact: true })).toHaveAttribute('aria-sort', 'ascending')
  await expect(page.getByRole('button', { name: 'Project', exact: true })).toBeFocused()
  await expect(page.locator('.projects-directory tbody tr').first()).toContainText('another/project')
  await page.getByRole('button', { name: 'Recorded events', exact: true }).click()
  await expect(page.locator('.projects-directory tbody tr').first()).toContainText('example/project')
  await page.getByRole('searchbox').fill('another/')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.getByText('example/project', { exact: true })).toBeHidden()
  await expect(page.getByText('another/project', { exact: true })).toBeVisible()
  await page.getByRole('searchbox').fill('Alex')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.getByText('another/project', { exact: true })).toBeHidden()
  await page.getByRole('button', { name: 'example/project', exact: true }).click()
  const contributorLink = projectDialog.getByRole('link', { name: /Alex Rivera/ })
  await contributorLink.hover()
  await expect(contributorLink.locator('.person-name')).toHaveCSS('text-decoration-line', 'underline')
  await expect(contributorLink).toHaveCSS('text-decoration-line', 'none')
  await expect(contributorLink.locator('small')).toHaveCSS('text-decoration-line', 'none')
  await contributorLink.click()
  await expect(page.getByRole('heading', { name: 'Alex Rivera' })).toBeVisible()
  await page.getByRole('link', { name: 'Back to employees' }).click()
  await expect(page.getByRole('link', { name: 'Alex Rivera' })).toBeVisible()
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Sam Chen' })).toBeVisible()
  await page.getByRole('button', { name: 'Previous', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Alex Rivera' })).toBeVisible()
  await page.getByRole('searchbox').fill('nobody')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await expect(page.getByText('No tracked employees found for this search.')).toBeVisible()
  await page.getByRole('searchbox').fill('Alex')
  await page.getByRole('button', { name: 'Search', exact: true }).click()
  await page.getByRole('link', { name: 'Alex Rivera' }).click()
  await expect(page.getByRole('heading', { name: 'Alex Rivera' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Collection status', exact: true })).toBeVisible()
  await expect(page.getByText(/Retrying/)).toBeVisible()
  const coverageButton = page.getByRole('button', { name: 'Collection coverage Incomplete collection' })
  await expect(coverageButton).toBeVisible()
  await expect(page.getByText('Gap: Repository scan limit reached')).toBeHidden()
  await coverageButton.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByText('Gap: Repository scan limit reached')).toBeVisible()
  await expect(page.getByText('Forge instance', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByText('Gap: Repository scan limit reached')).toBeHidden()
  await expect(coverageButton).toBeFocused()
  await coverageButton.click()
  await page.getByRole('button', { name: 'Close', exact: true }).click()
  await expect(page.getByRole('dialog')).toBeHidden()
  await expect(page.getByText('Recorded commit abc123', { exact: true })).toBeVisible()
  await expect(page.getByRole('cell', { name: 'example/project', exact: true })).toBeVisible()
  await page.getByText('View chart data (UTC)', { exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Daily contribution heatmap' })).toBeVisible()
  await expect(page.locator('.history-controls').getByLabel('Contribution metric', { exact: true })).toBeVisible()
  await expect(page.locator('.history-controls').getByLabel('History period', { exact: true })).toBeVisible()
  await expect(page.getByRole('img', { name: /: 3 commits$/ })).toBeVisible()
  await expect(page.getByRole('img', { name: /: Unknown$/ }).first()).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Most active projects across recorded history' })).toBeVisible()
  await expect(page.locator('.echarts-for-react canvas')).toHaveCount(2)
  for (const canvas of await page.locator('.echarts-for-react canvas').all()) await expect(canvas).toBeVisible()
  await expect(page.getByRole('cell', { name: '3', exact: true }).first()).toBeVisible()
  await expect(page.getByRole('cell', { name: '999', exact: true })).toHaveCount(0)
  const activity = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Recorded activity' }) })
  await activity.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.getByText('Earlier recorded commit', { exact: true })).toBeVisible()
  await page.getByLabel('History period', { exact: true }).selectOption('range')
  await page.locator('#contribution-history').getByLabel('From (UTC)', { exact: true }).fill('2020-01-01')
  await page.getByRole('button', { name: 'Apply dates' }).click()
  await expect(page.getByRole('alert')).toHaveText('Choose a valid date range of 1 to 366 days.')
  await page.getByRole('button', { name: 'Account menu', exact: true }).click()
  await page.getByRole('button', { name: 'Sign out', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Sign in with your organization' })).toBeVisible()
  expect((await page.request.get('/api/persons')).status()).toBe(401)
  expect(errors).toEqual([])
})

test('an authenticated but unapproved identity cannot access the organization', async ({ page }) => {
  await page.goto('/auth/login')
  await page.getByRole('button', { name: 'Continue as outsider' }).click()
  await expect(page.getByRole('alert')).toContainText('not authorized')
  expect((await page.request.get('/api/persons')).status()).toBe(401)
})

test('the first paint already uses the chosen appearance', async ({ page }) => {
  // Without the app script, only what the browser paints before it is left.
  await page.route('**/assets/*.js', route => route.abort())
  const canvas = page.locator('html')
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  await expect(canvas).toHaveCSS('background-color', 'rgb(16, 23, 36)')
  await page.evaluate("localStorage.setItem('uatu.appearance', 'light')")
  await page.reload()
  await expect(canvas).toHaveCSS('background-color', 'rgb(246, 248, 251)')
  await page.evaluate("localStorage.setItem('uatu.appearance', 'dark')")
  await page.emulateMedia({ colorScheme: 'light' })
  await page.reload()
  await expect(canvas).toHaveCSS('background-color', 'rgb(16, 23, 36)')
})

test('appearance follows system settings, persists overrides, and renders readable profile labels', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await page.getByLabel('Appearance', { exact: true }).selectOption('light')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.reload()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await page.getByLabel('Appearance', { exact: true }).selectOption('dark')
  await page.getByRole('link', { name: 'Sign in with your organization' }).click()
  await page.getByRole('button', { name: 'Continue as OSPO member' }).click()
  await expect(page.getByRole('img', { name: 'Signed in as OSPO Reader' })).toBeVisible()
  await expect(page.locator('.account')).not.toContainText('OSPO Reader')
  await expect(page.getByLabel('Appearance', { exact: true })).toBeHidden()
  await expect(page.getByRole('button', { name: 'Sign out', exact: true })).toBeHidden()
  const accountButton = page.getByRole('button', { name: 'Account menu', exact: true })
  await accountButton.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByLabel('Appearance', { exact: true })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.getByLabel('Appearance', { exact: true })).toBeHidden()
  await expect(accountButton).toBeFocused()
  await accountButton.click()
  await page.getByRole('link', { name: 'Profile', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Profile', exact: true })).toBeVisible()
  await expect(page.getByText('OSPO Reader', { exact: true })).toBeVisible()
  await expect(page.getByText('Organization SSO', { exact: true })).toBeVisible()
  await page.getByRole('link', { name: 'Browse employees' }).click()
  await page.getByRole('button', { name: 'Account menu', exact: true }).click()
  await page.getByRole('heading', { name: 'Employees', exact: true }).click()
  await expect(page.getByLabel('Appearance', { exact: true })).toBeHidden()
  await page.getByRole('link', { name: 'Alex Rivera' }).click()
  await expect(page.getByRole('heading', { name: 'GitHub', exact: true })).toBeVisible()
  await expect(page.locator('.profile-sources')).toContainText('GitHub')
  await expect(page.locator('.profile-sources')).toContainText('Partial coverage')
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await expect(page.locator('.echarts-for-react canvas')).toHaveCount(2)
  await page.getByRole('button', { name: 'Account menu', exact: true }).click()
  await page.getByLabel('Appearance', { exact: true }).selectOption('system')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
})

test.describe('authenticated pages', () => {
  // Share one login so the suite stays within the sign-in rate limit.
  let cookies: Cookie[]
  test.beforeAll(async ({ browser }) => {
    const context = await browser.newContext()
    await login(await context.newPage())
    cookies = await context.cookies()
    await context.close()
  })
  test.beforeEach(({ context }) => context.addCookies(cookies))

  test('project charts rank only the visible page and refresh on pagination', async ({ page }) => {
    await page.route('**/api/persons/*/projects?*', async route => {
      const next = new URL(route.request().url()).searchParams.has('cursor')
      await route.fulfill({ json: next
        ? { data: [{ project: 'next/project', count: 7 }], page: { has_more: false } }
        : { data: [{ project: 'first/project', count: 2 }, { project: 'busy/project', count: 10 }],
          page: { has_more: true, next_cursor: 'next' } },
      })
    })
    await page.goto('/')
    await page.getByRole('link', { name: 'Alex Rivera' }).click()
    const projects = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Contributed projects', exact: true }) })
    await expect(projects.getByRole('heading', { name: 'Most active projects on this page' })).toBeVisible()
    await expect(projects.locator('canvas')).toBeVisible()
    await expect(projects.getByRole('cell', { name: 'busy/project' })).toBeVisible()
    await projects.getByRole('button', { name: 'Next', exact: true }).click()
    await expect(projects.getByRole('cell', { name: 'next/project' })).toBeVisible()
    await expect(projects.getByRole('cell', { name: 'busy/project' })).toHaveCount(0)
    await expect(projects.getByRole('heading', { name: 'Most active projects on this page' })).toBeVisible()
    await expect(projects.locator('canvas')).toBeVisible()
  })

  test('moves between pages without reloading and restores the previous view', async ({ page }) => {
    const people = Array.from({ length: 25 }, (_, index) => ({ id: `00000000-0000-4000-8000-0000000001${index + 10}`, display_name: `Person ${index}`, event_count: 1 }))
    await page.route('**/api/projects?*', route => {
      const params = new URL(route.request().url()).searchParams
      const name = `${params.get('sort')}-${params.get('cursor') ?? 'first'}`
      return route.fulfill({ json: {
        data: people.map((person, index) => ({ forge: 'github.com', project: `${name}/${index}`, event_count: 1, contributor_count: 1,
          contributors: [index === 24 ? { id: '00000000-0000-4000-8000-000000000001', display_name: 'Alex Rivera', event_count: 1 } : person] })),
        page: params.has('cursor') ? { has_more: false, total: 50 } : { has_more: true, next_cursor: 'second', total: 50 },
      } })
    })
    const menu = page.getByRole('complementary', { name: 'Main navigation' })
    let documents = 0
    let api: string[] = []
    page.on('request', request => {
      if (request.isNavigationRequest()) documents++
      if (request.url().includes('/api/')) api.push(request.url())
    })
    await page.goto('/')
    await expect(page.getByRole('link', { name: 'Alex Rivera' })).toBeVisible()
    await expect(page).toHaveTitle('Employees - Uatu')
    await menu.getByRole('link', { name: 'Projects', exact: true }).click()
    await expect(page.getByText('contributors-first/0', { exact: true })).toBeVisible()
    await expect(page).toHaveTitle('Projects - Uatu')
    await expect(page.getByRole('main', { name: 'Projects' })).toBeFocused()
    await page.getByRole('searchbox').fill('alex')
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await page.getByRole('button', { name: 'Recorded events', exact: true }).click()
    await expect(page.getByText('events-first/0', { exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Next', exact: true }).click()
    await expect(page.getByText('events-second/0', { exact: true })).toBeVisible()
    await page.getByRole('link', { name: 'Alex Rivera' }).scrollIntoViewIfNeeded()
    const position = await page.evaluate<number>('window.scrollY')
    expect(position).toBeGreaterThan(300)
    await page.getByRole('link', { name: 'Alex Rivera' }).click()
    await expect(page.getByRole('heading', { name: 'Alex Rivera' })).toBeVisible()
    await expect(page).toHaveTitle('Alex Rivera - Uatu')
    expect(await page.evaluate<number>('window.scrollY')).toBe(0)
    await page.getByLabel('Contribution metric', { exact: true }).selectOption('reviews')
    await page.getByRole('navigation', { name: 'Profile sections' }).getByRole('link', { name: 'Activity' }).click()
    await expect(page).toHaveURL(/#recorded-activity$/)
    await expect(page.getByLabel('Contribution metric', { exact: true })).toHaveValue('reviews')
    const metric = page.getByLabel('Contribution metric', { exact: true })
    await metric.selectOption('issues')
    await page.goBack()
    await expect(page).not.toHaveURL(/#/)
    await expect(metric).toHaveValue('reviews')
    await page.goForward()
    await expect(metric).toHaveValue('issues')
    await page.goBack()
    await expect(metric).toHaveValue('reviews')
    await expect(page.getByRole('heading', { name: 'Alex Rivera' })).toBeVisible()

    api = []
    await page.goBack()
    await expect(page.getByText('events-second/0', { exact: true })).toBeVisible()
    await expect(page.getByText('Page 2 of 2')).toBeVisible()
    await expect(page.getByRole('searchbox')).toHaveValue('alex')
    await expect.poll(() => page.evaluate<number>('window.scrollY')).toBeGreaterThan(position - 50)
    expect(api).toEqual([])
    await page.goForward()
    await expect(page.getByLabel('Contribution metric', { exact: true })).toHaveValue('reviews')
    expect(documents).toBe(1)

    await menu.getByRole('link', { name: 'Projects', exact: true }).click()
    await expect(page.getByRole('searchbox')).toHaveValue('')
    await expect(page.getByText('contributors-first/0', { exact: true })).toBeVisible()
    api = []
    await menu.getByRole('link', { name: 'Projects', exact: true }).click()
    await expect.poll(() => api.length).toBe(1)
    const opened = page.context().waitForEvent('page')
    await page.getByRole('link', { name: 'Employees', exact: true }).click({ modifiers: ['ControlOrMeta'] })
    await (await opened).close()
    await expect(page).toHaveURL(/\/projects$/)
  })

  test('restores the scroll position when the list has to load again', async ({ page }) => {
    let requests = 0
    let release = () => {}
    let held: Promise<void> | undefined
    const hold = () => { held = new Promise(resolve => { release = resolve }) }
    await page.route('**/api/projects?*', async route => {
      requests++
      await held
      await route.fulfill({ json: {
        data: Array.from({ length: 25 }, (_, index) => ({ forge: 'github.com', project: `long/${index}`, event_count: 1, contributor_count: 1,
          contributors: [{ id: '00000000-0000-4000-8000-000000000001', display_name: `Alex ${index}`, event_count: 1 }] })),
        page: { has_more: false, total: 25 },
      } })
    })
    const scroll = () => page.evaluate<number>('window.scrollY')
    const link = page.getByRole('link', { name: 'Alex 20', exact: true })
    const now = Date.now()
    await page.goto('/projects')
    await link.scrollIntoViewIfNeeded()
    const position = await scroll()
    expect(position).toBeGreaterThan(300)
    await link.click()
    await expect(page.getByRole('heading', { name: 'Alex Rivera' })).toBeVisible()

    await page.clock.setFixedTime(now + 120000)
    hold()
    await page.goBack()
    await expect(page.getByText('Loading projects...')).toBeAttached()
    await expect.poll(() => requests).toBe(2)
    release()
    await expect(link).toBeVisible()
    await expect.poll(scroll).toBe(position)

    hold()
    await page.reload()
    await expect(page.getByText('Loading projects...')).toBeAttached()
    release()
    await expect(link).toBeVisible()
    await expect.poll(scroll).toBe(position)

    // Scrolling while the list loads takes over from the saved position.
    await link.click()
    await expect(page.getByRole('heading', { name: 'Alex Rivera' })).toBeVisible()
    await page.clock.setFixedTime(now + 240000)
    hold()
    await page.goBack()
    await expect(page.getByText('Loading projects...')).toBeAttached()
    await page.mouse.move(600, 400)
    await page.mouse.wheel(0, -2000)
    await expect.poll(scroll).toBe(0)
    release()
    await expect(page.getByText('long/0', { exact: true })).toBeVisible()
    await page.waitForTimeout(300)
    expect(await scroll()).toBe(0)

    // Input that cannot scroll any further also replaces the saved position.
    await page.setViewportSize({ width: 1280, height: 1000 })
    await link.scrollIntoViewIfNeeded()
    await link.click()
    await expect(page.getByRole('heading', { name: 'Alex Rivera' })).toBeVisible()
    await page.clock.setFixedTime(now + 360000)
    hold()
    await page.goBack()
    await expect(page.getByText('Loading projects...')).toBeAttached()
    await page.waitForTimeout(100)
    expect(await scroll()).toBe(0)
    await page.mouse.wheel(0, -100)
    await page.waitForTimeout(100)
    release()
    await expect(page.getByText('long/0', { exact: true })).toBeVisible()
    await page.reload()
    await expect(page.getByText('long/0', { exact: true })).toBeVisible()
    await page.waitForTimeout(300)
    expect(await scroll()).toBe(0)

    // Leaving right after scrolling keeps the latest position.
    await page.getByRole('link', { name: 'Employees', exact: true }).click()
    await page.getByRole('link', { name: 'Projects', exact: true }).click()
    await expect(page.getByText('long/0', { exact: true })).toBeVisible()
    await page.evaluate('window.scrollTo(0, 300)')
    await page.waitForTimeout(300)
    await page.evaluate('window.scrollTo(0, 700); requestAnimationFrame(() => requestAnimationFrame(() => history.back()))')
    await expect(page.getByRole('main', { name: 'Employees' })).toBeVisible()
    await page.goForward()
    await expect(page.getByText('long/0', { exact: true })).toBeVisible()
    await page.waitForTimeout(300)
    expect(await scroll()).toBe(700)
  })

  test('repeating a search returns to the first page', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: 'Next', exact: true }).click()
    await expect(page.getByRole('link', { name: 'Sam Chen' })).toBeVisible()
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await expect(page.getByRole('link', { name: 'Alex Rivera' })).toBeVisible()
  })

  test('shows where keyboard focus lands after moving to another page', async ({ page }) => {
    await page.goto('/')
    const link = page.getByRole('complementary', { name: 'Main navigation' }).getByRole('link', { name: 'Projects', exact: true })
    await expect(page.getByRole('link', { name: 'Alex Rivera' })).toBeVisible()
    await link.focus()
    await page.keyboard.press('Enter')
    const main = page.getByRole('main', { name: 'Projects' })
    await expect(main).toBeFocused()
    await expect(main).toHaveCSS('outline-style', 'solid')
    await page.getByRole('link', { name: 'Employees', exact: true }).click()
    await expect(page.getByRole('main', { name: 'Employees' })).toBeFocused()
    await expect(page.getByRole('main', { name: 'Employees' })).toHaveCSS('outline-style', 'none')
  })

test('collection status shows progress and refreshes active jobs', async ({ page }) => {
  const job = {
    id: '00000000-0000-4000-8000-000000000011', person_id: '00000000-0000-4000-8000-000000000001',
    source: 'github_commits', status: 'running', attempts: 1, max_attempts: 10,
    created_at: '2026-12-25T20:00:00Z', updated_at: '2026-12-25T20:00:00Z', forge: 'github.com',
    display_name: 'Alex Rivera', scan_mode: 'backfill', progress: { stage: 'commits', completed: 12, total: 50 },
  }
  let calls = 0
  await page.route('**/api/jobs?*', route => {
    calls++
    const finished = calls > 1
    return route.fulfill({ json: { data: [{ ...job, status: 'succeeded', progress: { stage: 'commits', completed: finished ? 50 : 12, total: 50 } }], page: {
      has_more: !finished, ...(finished ? {} : { next_cursor: 'next' }),
      totals: { queued: 0, running: finished ? 0 : 1, succeeded: 1, failed: 0, canceled: 0 },
    } } })
  })
  await page.goto('/')
  await page.getByRole('link', { name: 'Collection status', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Collection status', exact: true })).toBeVisible()
  await expect(page.getByText(/12 of 50 repositories/)).toBeVisible()
  await expect.poll(() => calls, { timeout: 7000 }).toBe(2)
  await expect(page.getByText(/Finished · Commits: 50 of 50 repositories/)).toBeVisible()
})

  test('organization map shows connections, search and project details', async ({ page }) => {
    const requests: string[] = []
    page.on('request', request => {
      const url = new URL(request.url())
      if (url.pathname.startsWith('/api/')) requests.push(url.pathname)
    })
    await page.goto('/map')
    await expect(page.getByRole('heading', { name: 'Organization insights', exact: true })).toBeVisible()
    await expect(page.getByRole('img', { name: 'Selected project and its top contributors' })).toBeVisible()
    await expect(page.locator('.map-edge')).toHaveCount(2)
    await expect(page.getByRole('complementary', { name: 'Selected project details' })).toContainText('example/project')
    await expect(page.locator('.timeline-summary')).toBeVisible()
    expect(new Set(requests)).toEqual(new Set(['/api/projects', '/api/organization/activity']))
    await page.getByRole('searchbox').fill('another/')
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'another/project', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: /example\/project/ })).toHaveCount(0)
    await page.getByRole('complementary', { name: 'Selected project details' }).getByRole('link', { name: /Sam Chen/ }).click()
    await expect(page.getByRole('heading', { name: 'Sam Chen', exact: true })).toBeVisible()
  })

  test('organization map connection lines have readable contrast in both themes', async ({ page }) => {
    const ids = [
      '00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-000000000022',
      '00000000-0000-4000-8000-000000000023', '00000000-0000-4000-8000-000000000024',
    ]
    const projects = ['github.com', 'gitlab.com', 'codeberg.org', 'example.com'].map((forge, index) => ({
      forge, project: `${forge}/project`, event_count: 1, contributor_count: 1,
      contributors: [{ id: ids[index], display_name: `Person ${index}`, event_count: 1 }],
    }))
    await page.route('**/api/projects?*', route => route.fulfill({ json: { data: projects, page: { has_more: false, total: projects.length } } }))
    await page.goto('/map')
    await expect(page.locator('.map-edge')).toHaveCount(1)
    const ratios = () => page.evaluate<number[]>(`(() => {
      const parse = value => (value.match(/[0-9.]+/g) || []).slice(0, 3).map(Number)
      const luminance = color => {
        const [r, g, b] = color.map(value => {
          const v = value / 255
          return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
        })
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      const background = parse(getComputedStyle(document.querySelector('.map-canvas')).backgroundColor)
      return [...document.querySelectorAll('.map-edge')].map(line => {
        const style = getComputedStyle(line)
        const foreground = parse(style.stroke)
        const opacity = Number(style.opacity)
        const composite = foreground.map((value, index) => value * opacity + background[index] * (1 - opacity))
        const a = luminance(composite), b = luminance(background)
        return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
      })
    })()`)
    const passes = async () => {
      const values = await ratios()
      return values.length > 0 && values.every(ratio => ratio >= 3)
    }
    for (let index = 0; index < projects.length; index++) {
      await page.locator('.map-project-picker button').nth(index).click()
      await expect(page.getByRole('complementary', { name: 'Selected project details' })).toContainText(projects[index].project)
      await expect.poll(passes).toBe(true)
    }
    await page.emulateMedia({ colorScheme: 'dark' })
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    for (let index = 0; index < projects.length; index++) {
      await page.locator('.map-project-picker button').nth(index).click()
      await expect(page.getByRole('complementary', { name: 'Selected project details' })).toContainText(projects[index].project)
      await expect.poll(passes).toBe(true)
    }
  })

  test('retries a failed history job and refreshes the row', async ({ page }) => {
    await page.goto('/status')
    const retry = page.getByRole('button', { name: /Retry collection for Sam Chen on codeberg.org/ })
    const row = page.getByRole('row').filter({ has: retry })
    await expect(row).toContainText('Failed')
    await retry.click()
    await expect(page.getByRole('row').filter({ hasText: 'Sam Chen' }).filter({ hasText: 'Codeberg' })).toContainText('Queued')
    await expect(page.getByRole('button', { name: /Retry collection/ })).toHaveCount(0)
  })

  test('identity administration supports claims and merges for admins', async ({ page }) => {
    const operations: { url: string; headers: Record<string, string> }[] = []
    page.on('request', request => {
      if (request.method() === 'POST' && request.url().includes('/api/persons/')) operations.push({ url: request.url(), headers: request.headers() })
    })
    await page.goto('/')
    await page.getByRole('link', { name: 'Alex Rivera' }).click()
    await expect(page.getByRole('heading', { name: 'Identity administration' })).toBeVisible()
    await page.getByRole('button', { name: 'Claim identity' }).click()
    await page.getByLabel('Value', { exact: true }).fill('new-login')
    await page.getByRole('button', { name: 'Submit claim' }).click()
    await expect(page.getByText(/Identity operation accepted/)).toBeVisible()
    await page.getByRole('button', { name: 'Merge person' }).click()
    await page.locator('.person-search').getByLabel('Find a person').fill('Sam')
    await page.locator('.person-search').getByRole('button', { name: 'Search', exact: true }).click()
    await expect(page.locator('.person-search-results').getByRole('button', { name: /Sam Chen/ })).toBeVisible()
    await expect(page.locator('.person-search-results').getByRole('button', { name: /Alex Rivera/ })).toHaveCount(0)
    await page.locator('.person-search-results').getByRole('button', { name: /Sam Chen/ }).click()
    await page.getByRole('button', { name: 'Merge into selected person' }).click()
    await expect(page.getByText(/Identity operation accepted/)).toBeVisible()
    expect(operations).toHaveLength(2)
    expect(operations[0].url).toContain('/identity-claims')
    expect(operations[1].url).toContain('/merge')
    for (const operation of operations) {
      expect(operation.headers['idempotency-key']).toBeTruthy()
      expect(operation.headers['x-csrf-token']).toBeTruthy()
    }
  })

  test('recovers from a missing chart chunk with a single reload', async ({ page }) => {
    await page.goto('/')
    let missing = true
    let loads = 0
    await page.route('**/assets/HistoryChart-*.js', route => {
      if (!missing) return route.continue()
      missing = false
      return route.fulfill({ status: 404, body: '' })
    })
    page.on('load', () => { loads++ })
    await page.getByRole('link', { name: 'Alex Rivera' }).click()
    await expect(page.getByRole('heading', { name: 'Daily contribution heatmap' })).toBeVisible()
    expect(missing).toBe(false)
    expect(loads).toBe(1)
  })

  test('offers a manual reload when a chart chunk stays missing', async ({ page }) => {
    await page.goto('/')
    let requests = 0
    await page.route('**/assets/HistoryChart-*.js', route => { requests++; return route.fulfill({ status: 404, body: '' }) })
    await page.getByRole('link', { name: 'Alex Rivera' }).click()
    await expect(page.getByRole('button', { name: 'Reload page' })).toBeVisible()
    await page.waitForTimeout(500)
    await expect(page.getByRole('heading', { name: 'Alex Rivera' })).toBeVisible()
    expect(requests).toBeLessThanOrEqual(4)
  })
})

test('profile sections have independent all-history defaults, presets, date ranges and pagination', async ({ page }) => {
  const requests: URL[] = []
  const activityRequests: URL[] = []
  const historyRequests: URL[] = []
  page.on('request', request => {
    const url = new URL(request.url())
    if (url.pathname.endsWith('/activity')) activityRequests.push(url)
    if (url.pathname.endsWith('/counts')) historyRequests.push(url)
  })
  await page.route('**/api/persons/*/projects?*', async route => {
    const url = new URL(route.request().url())
    requests.push(url)
    const ranged = url.searchParams.has('from')
    const next = url.searchParams.has('cursor')
    await route.fulfill({ json: {
      data: [{ project: ranged ? 'recent/project' : next ? 'older/project' : 'historic/project', count: 2 }],
      page: !ranged && !next ? { has_more: true, next_cursor: 'older' } : { has_more: false },
    } })
  })
  await login(page)
  await page.getByRole('link', { name: 'Alex Rivera' }).click()
  const projects = page.locator('section').filter({ has: page.getByRole('heading', { name: 'Contributed projects', exact: true }) })
  const history = page.locator('#contribution-history')
  const activity = page.locator('#recorded-activity')
  await expect(page.getByLabel('History period', { exact: true })).toHaveValue('year')
  await expect(page.getByLabel('Activity history', { exact: true })).toHaveValue('all')
  await expect(page.getByLabel('Activity type', { exact: true })).toHaveValue('')
  await expect(activity.getByText('Recorded commit abc123', { exact: true })).toBeVisible()
  expect(activityRequests[0].searchParams.has('from')).toBe(false)
  expect(activityRequests[0].searchParams.has('kind')).toBe(false)
  const initialHistory = historyRequests[0]
  const duration = Date.parse(initialHistory.searchParams.get('to')!) - Date.parse(initialHistory.searchParams.get('from')!)
  expect(duration / 86400000).toBeGreaterThanOrEqual(365)
  expect(duration / 86400000).toBeLessThanOrEqual(366)
  await expect(projects.getByRole('cell', { name: 'historic/project' })).toBeVisible()
  expect(requests[0].searchParams.has('from')).toBe(false)
  expect(requests[0].searchParams.has('to')).toBe(false)
  await projects.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(projects.getByRole('cell', { name: 'older/project' })).toBeVisible()
  await activity.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(activity.getByText('Earlier recorded commit', { exact: true })).toBeVisible()
  const projectRequestCount = requests.length
  const activityRequestCount = activityRequests.length
  await page.getByLabel('History period', { exact: true }).selectOption('ytd')
  await expect.poll(() => historyRequests.at(-1)?.searchParams.get('from')).toContain('-01-01T')
  await expect(projects.getByRole('cell', { name: 'older/project' })).toBeVisible()
  await expect(activity.getByText('Earlier recorded commit', { exact: true })).toBeVisible()
  expect(requests).toHaveLength(projectRequestCount)
  expect(activityRequests).toHaveLength(activityRequestCount)
  await page.getByLabel('History period', { exact: true }).selectOption('range')
  await history.getByLabel('From (UTC)', { exact: true }).fill('2026-01-01')
  await history.getByLabel('Through (UTC, inclusive)', { exact: true }).fill('2026-01-31')
  await history.getByRole('button', { name: 'Apply dates' }).click()
  await expect.poll(() => historyRequests.at(-1)?.searchParams.get('to')).toBe('2026-02-01T00:00:00.000Z')
  await page.getByLabel('Project history', { exact: true }).selectOption('range')
  await projects.getByRole('button', { name: 'Apply dates' }).click()
  await expect(projects.getByRole('cell', { name: 'recent/project' })).toBeVisible()
  expect(requests.at(-1)?.searchParams.has('from')).toBe(true)
  expect(requests.at(-1)?.searchParams.has('to')).toBe(true)
  expect(requests.at(-1)?.searchParams.has('cursor')).toBe(false)
  await expect(projects.getByRole('button', { name: 'Previous', exact: true })).toBeDisabled()
  await page.getByLabel('Project history', { exact: true }).selectOption('all')
  await expect(projects.getByRole('cell', { name: 'historic/project' })).toBeVisible()
  await page.getByLabel('Activity history', { exact: true }).selectOption('range')
  await activity.getByRole('button', { name: 'Apply dates' }).click()
  await expect(activity.getByText('Recorded commit abc123', { exact: true })).toBeVisible()
  expect(activityRequests.at(-1)?.searchParams.has('from')).toBe(true)
  expect(activityRequests.at(-1)?.searchParams.has('cursor')).toBe(false)
  await page.getByLabel('Activity type', { exact: true }).selectOption('commit_authored')
  await expect.poll(() => activityRequests.at(-1)?.searchParams.get('kind')).toBe('commit_authored')
  await page.getByLabel('Activity history', { exact: true }).selectOption('all')
  await expect.poll(() => activityRequests.at(-1)?.searchParams.has('from')).toBe(false)
  expect(historyRequests.at(-1)?.searchParams.get('to')).toBe('2026-02-01T00:00:00.000Z')
})

test('tampered OIDC state fails closed', async ({ page }) => {
  await page.goto('/auth/login')
  await page.locator('input[name="state"]').evaluate(input => input.setAttribute('value', 'tampered'))
  await page.getByRole('button', { name: 'Continue as OSPO member' }).click()
  await expect(page.getByRole('alert')).toContainText('Sign-in failed')
  expect((await page.request.get('/api/persons')).status()).toBe(401)
})

for (const field of ['nonce', 'code_challenge']) {
  test(`tampered OIDC ${field} fails closed`, async ({ page }) => {
    await page.goto('/auth/login')
    await page.locator(`input[name="${field}"]`).evaluate(input => input.setAttribute('value', 'tampered'))
    await page.getByRole('button', { name: 'Continue as OSPO member' }).click()
    await expect(page.getByRole('alert')).toContainText('Sign-in failed')
    expect((await page.request.get('/api/persons')).status()).toBe(401)
  })
}

test('session expiry returns the browser to sign-in', async ({ page, request }) => {
  await login(page)
  await request.post('http://127.0.0.1:4301/test/expire')
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(page.getByRole('link', { name: 'Sign in with your organization' })).toBeVisible()
})

test('backend outage is explicit and can be retried', async ({ page, request }) => {
  await login(page)
  try {
    await request.post('http://127.0.0.1:4302/test/failure/on')
    await page.getByRole('button', { name: 'Next', exact: true }).click()
    await expect(page.getByRole('alert')).toContainText('Contribution service is unavailable')
  } finally {
    await request.post('http://127.0.0.1:4302/test/failure/off')
  }
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByRole('link', { name: 'Sam Chen' })).toBeVisible()
})

test('unauthenticated routes and missing assets never fall through to the SPA', async ({ request }) => {
  expect((await request.get('/api/persons')).status()).toBe(401)
  expect((await request.get('/assets/not-found.js')).status()).toBe(404)
  expect((await request.get('/.env')).status()).toBe(404)
  expect((await request.get('/auth/unknown')).status()).toBe(404)
  const profile = await request.get('/persons/00000000-0000-4000-8000-000000000001', { headers: { Accept: 'text/html' } })
  expect(profile.status()).toBe(200)
  expect(await profile.text()).not.toContain('fixture-backend-key')
})
