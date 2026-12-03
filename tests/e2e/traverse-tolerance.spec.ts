import { expect, test } from '@playwright/test'

test('flags a traverse misclosure that exceeds the declared tolerance', async ({ page }) => {
  await page.goto('/projects')
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByLabel('Project name').fill('Tolerance check')
  await page.getByRole('button', { name: 'Create project' }).click()
  await page.getByRole('link', { name: 'Traverse', exact: true }).click()

  await page.getByLabel('Traverse type').selectOption('connecting')
  await page.getByLabel('Run name').fill('Loose traverse')
  await page.getByLabel('Start easting').fill('500000')
  await page.getByLabel('Start northing').fill('1614550')
  await page.getByLabel('Control easting').fill('500100')
  await page.getByLabel('Control northing').fill('1614550')
  await page.getByLabel(/distance, azimuth/i).fill('10,90')
  await page.getByRole('button', { name: 'Calculate and save run' }).click()
  await expect(page.getByText(/Misclosure 90 /)).toBeVisible()

  await page.getByLabel('Allowed misclosure in m').fill('1')
  await expect(page.getByText(/exceeds the allowed 1 m/)).toBeVisible()

  await page.getByLabel('Allowed misclosure in m').fill('100')
  await expect(page.getByText(/within the allowed 100 m/)).toBeVisible()

  await page.getByLabel('Allowed misclosure in m').fill('')
  await expect(page.getByText('Relative precision 1:')).toBeVisible()
})
