import { devices, expect, test } from '@playwright/test'

test.use({ ...devices['Pixel 7'] })

test('meets install requirements and reopens a point saved offline on mobile', async ({ page, context }) => {
  await page.goto('/settings')
  await expect(page.getByText('Ready to reopen offline.')).toBeVisible()

  const cdp = await context.newCDPSession(page)
  const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors')
  // Playwright uses an incognito context, which disables the install prompt.
  expect(installabilityErrors.filter(({ errorId }) => errorId !== 'in-incognito')).toEqual([])
  const { parsed } = await cdp.send('Page.getAppManifest')
  expect(parsed?.scope).toBe(new URL('/', page.url()).href)
  await cdp.detach()

  await page.close()
  await context.setOffline(true)
  const offline = await context.newPage()
  await offline.goto('/')
  await expect(offline.getByRole('heading', { name: 'Survey workspace' })).toBeVisible()

  await offline.getByRole('link', { name: 'Projects', exact: true }).click()
  await offline.getByRole('button', { name: 'New project' }).click()
  await offline.getByRole('textbox', { name: 'Project name' }).fill('Phone offline test')
  await offline.getByRole('button', { name: 'Create project' }).click()
  await offline.getByRole('button', { name: 'New point' }).click()
  await offline.getByRole('textbox', { name: 'Point ID' }).fill('OFF-1')
  await offline.getByRole('textbox', { name: /Easting/ }).fill('100')
  await offline.getByRole('textbox', { name: /Northing/ }).fill('200')
  await offline.getByRole('button', { name: 'Add point' }).click()
  await expect(offline.getByRole('button', { name: 'OFF-1', exact: true })).toBeVisible()

  const projectUrl = offline.url()
  await offline.close()
  const reopened = await context.newPage()
  await reopened.goto(projectUrl)
  await expect(reopened.getByRole('heading', { name: 'Phone offline test' })).toBeVisible()
  await expect(reopened.getByRole('button', { name: 'OFF-1', exact: true })).toBeVisible()
  await expect(reopened.getByRole('cell', { name: '100', exact: true })).toBeVisible()
  await expect(reopened.getByRole('cell', { name: '200', exact: true })).toBeVisible()
  await reopened.getByRole('link', { name: 'Plot', exact: true }).click()
  await expect(reopened.getByRole('img', { name: /plan view of 1/i })).toBeVisible()
})
