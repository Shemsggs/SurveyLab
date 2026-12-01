import { expect, test } from '@playwright/test'

test('creates points, draws a snapped shape, and keeps the records after reload', async ({ page }) => {
  await page.goto('/projects')
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('textbox', { name: 'Project name' }).fill('Field exercise')
  await page.getByRole('button', { name: 'Create project' }).click()
  await expect(page.getByRole('heading', { name: 'Field exercise' })).toBeVisible()

  for (const [id, east] of [['P1', '500000.50000'], ['P2', '500015.50000']] as const) {
    await page.getByRole('button', { name: 'New point' }).click()
    await expect(page.getByRole('textbox', { name: 'Point ID' })).toBeFocused()
    await page.getByRole('textbox', { name: 'Point ID' }).fill(id)
    await page.getByRole('textbox', { name: /Easting/ }).fill(east)
    await page.getByRole('textbox', { name: /Northing/ }).fill('1500000')
    await page.getByRole('button', { name: 'Add point' }).click()
    await expect(page.getByRole('button', { name: id, exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'New point' })).toBeFocused()
  }

  const firstPoint = page.getByRole('button', { name: 'P1', exact: true })
  await firstPoint.press('Enter')
  await expect(page.getByRole('textbox', { name: 'Point ID' })).toBeFocused()
  await page.getByRole('button', { name: 'Cancel', exact: true }).press('Enter')
  await expect(firstPoint).toBeFocused()

  await page.getByRole('link', { name: 'Plot', exact: true }).click()
  await expect(page.getByRole('img', { name: /plan view of 2/i })).toBeVisible()
  await page.getByLabel('Plot tool').selectOption('line')
  for (const label of ['P1', 'P2']) {
    await page.getByLabel('Add stored vertex').selectOption({ label })
    await page.getByRole('button', { name: 'Add vertex' }).click()
  }
  await page.getByLabel('Shape label').fill('Baseline')
  await page.getByRole('button', { name: 'Save draft shape' }).click()
  await expect(page.getByText('15 m', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(page.getByRole('img', { name: /0 draft shapes/ })).toBeVisible()
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(page.getByRole('img', { name: /1 draft shapes/ })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('img', { name: /1 draft shapes/ })).toBeVisible()
  await page.getByRole('link', { name: 'Points', exact: true }).click()
  await expect(page.getByRole('cell', { name: '500000.5', exact: true })).toBeVisible()
})
