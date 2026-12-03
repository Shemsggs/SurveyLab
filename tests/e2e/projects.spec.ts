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

test('grouping imported points keeps provenance through undo, redo and a stale edit', async ({ page, context }) => {
  await page.goto('/projects')
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('textbox', { name: 'Project name' }).fill('Imported control')
  await page.getByRole('button', { name: 'Create project' }).click()
  await page.getByRole('link', { name: 'Files', exact: true }).click()
  await page.getByLabel('Point file').setInputFiles({
    name: 'control.csv', mimeType: 'text/csv', buffer: Buffer.from('P1,500000.005,1500000,125.5,COR'),
  })
  await page.getByRole('button', { name: 'Preview import' }).click()
  await page.getByRole('checkbox', { name: /source coordinates use this project/i }).check()
  await page.getByRole('button', { name: 'Import all points' }).click()
  await expect(page.getByText('1 points imported.')).toBeVisible()
  await page.getByRole('link', { name: 'Points', exact: true }).click()

  const source = page.getByRole('cell', { name: 'import', exact: true })
  const observedAt = (await source.getAttribute('title'))!
  expect(observedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/)
  const other = await context.newPage()
  await other.goto(page.url())
  await other.getByRole('button', { name: 'P1', exact: true }).click()
  await other.getByRole('textbox', { name: 'Group', exact: true }).fill('Stale')

  await page.getByRole('checkbox', { name: 'Select P1' }).check()
  await page.getByRole('textbox', { name: 'Group for 1 selected' }).fill('Control')
  await page.getByRole('button', { name: 'Set group' }).click()
  const group = page.getByRole('cell', { name: 'Control', exact: true })
  await expect(group).toBeVisible()
  await expect(source).toHaveAttribute('title', observedAt)
  await other.getByRole('button', { name: 'Save point' }).click()
  await expect(other.getByText(/point changed in another tab/i)).toBeVisible()
  await expect(group).toBeVisible()

  await page.getByRole('button', { name: 'Undo', exact: true }).click()
  await expect(group).toHaveCount(0)
  await expect(source).toHaveAttribute('title', observedAt)
  await page.getByRole('button', { name: 'Redo', exact: true }).click()
  await expect(group).toBeVisible()
  await page.reload()
  await expect(group).toBeVisible()
  await expect(source).toHaveAttribute('title', observedAt)
  await expect(page.getByRole('cell', { name: '500000.005', exact: true })).toBeVisible()

  await page.getByRole('button', { name: 'P1', exact: true }).click()
  await page.getByRole('textbox', { name: 'Group', exact: true }).fill('Verified')
  await page.getByRole('button', { name: 'Save point' }).click()
  await expect(page.getByRole('cell', { name: 'Verified', exact: true })).toBeVisible()
  await expect(source).toHaveAttribute('title', observedAt)
})
