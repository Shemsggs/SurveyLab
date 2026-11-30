import { expect, test } from '@playwright/test'

test('opens as a guest without external services and fits desktop and mobile', async ({ page, baseURL }) => {
  const externalRequests: string[] = []
  await page.route('**/*', (route) => {
    const url = route.request().url()
    if (new URL(url).origin === baseURL) return route.continue()
    externalRequests.push(url)
    return route.abort()
  })

  await page.goto('/')
  await expect(page).toHaveURL('/dashboard')
  await expect(page.getByRole('heading', { name: 'Survey workspace' })).toBeVisible()
  await expect(page.getByText('Guest workspace')).toBeVisible()
  await expect(page.getByRole('table').getByRole('row')).toHaveCount(5)
  await page.evaluate(() => document.fonts.ready)
  expect(externalRequests).toEqual([])

  await page.keyboard.press('Tab')
  await expect(page.getByRole('link', { name: 'Skip to workspace' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()

  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 900 })
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }

  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320)
})

test('persists appearance across reload and follows device appearance in system mode', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'light' })
  await page.goto('/settings')

  const html = page.locator('html')
  const system = page.getByRole('radio', { name: 'System' })
  const dark = page.getByRole('radio', { name: 'Dark' })
  const light = page.getByRole('radio', { name: 'Light' })
  await expect(system).toBeChecked()
  await expect(system).toBeEnabled()
  await expect(html).toHaveCSS('color-scheme', 'light')

  await system.focus()
  await page.keyboard.press('ArrowLeft')
  await expect(dark).toBeChecked()
  await expect(dark).toBeFocused()
  await expect(html).toHaveCSS('color-scheme', 'dark')
  await page.reload()
  await expect(dark).toBeChecked()
  await expect(html).toHaveCSS('color-scheme', 'dark')

  await page.emulateMedia({ colorScheme: 'dark' })
  await light.click()
  await expect(light).toBeChecked()
  await expect(html).toHaveCSS('color-scheme', 'light')
  await page.reload()
  await expect(light).toBeChecked()
  await system.click()
  await expect(system).toBeChecked()
  await expect(html).toHaveCSS('color-scheme', 'dark')
  await page.emulateMedia({ colorScheme: 'light' })
  await expect(html).toHaveCSS('color-scheme', 'light')
})

test('keeps the workspace usable when browser storage is unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { value: undefined })
  })
  await page.goto('/settings')
  await expect(page.getByRole('alert')).toContainText('could not be loaded')
  await page.getByText('Dark', { exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('could not be saved')
  await expect(page.getByRole('radio', { name: 'System' })).toBeChecked()
  await page.getByRole('link', { name: 'Overview' }).click()
  await expect(page.getByRole('heading', { name: 'Survey workspace' })).toBeVisible()
})
