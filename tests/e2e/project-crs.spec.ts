import { expect, test } from '@playwright/test'

for (const crs of ['EPSG:32651', 'EPSG:3123'] as const) {
  test(`opens the ${crs} project map and keeps the point after an offline reload`, async ({ page, context }) => {
    await page.goto('/projects')
    await page.getByRole('button', { name: 'New project' }).click()
    await page.getByRole('textbox', { name: 'Project name' }).fill('Projected control')
    await page.getByLabel('Coordinate reference system').selectOption(crs)
    await page.getByRole('button', { name: 'Create project' }).click()
    await expect(page.getByRole('heading', { name: 'Projected control' })).toBeVisible()

    if (crs === 'EPSG:32651') {
      await page.getByRole('link', { name: 'Files', exact: true }).click()
      await page.getByLabel('Point file').setInputFiles({
        name: 'control.geojson', mimeType: 'application/geo+json',
        buffer: Buffer.from(JSON.stringify({ type: 'Feature', properties: { name: 'Control A' },
          geometry: { type: 'Point', coordinates: [121, 14.6, 27] } })),
      })
      await page.getByRole('button', { name: 'Preview import' }).click()
      await expect(page.getByRole('cell', { name: '121', exact: true })).toBeVisible()
      await expect(page.getByRole('cell', { name: '14.6', exact: true })).toBeVisible()
      await page.getByRole('checkbox', { name: /source points use WGS 84/i }).check()
      await page.getByRole('button', { name: 'Import all points' }).click()
      await expect(page.getByText('1 points imported.')).toBeVisible()
    } else {
      await page.getByRole('button', { name: 'New point' }).click()
      await page.getByRole('textbox', { name: 'Point ID' }).fill('Control A')
      await page.getByRole('textbox', { name: /Easting/ }).fill('500000')
      const northing = page.getByRole('textbox', { name: /Northing/ })
      await northing.fill('0')
      await page.getByRole('button', { name: 'Add point' }).click()
      await expect(page.getByRole('alert')).toHaveText(/outside the area of use/i)
      await northing.fill('1614550.8153')
      await page.getByRole('button', { name: 'Add point' }).click()
      await expect(page.getByRole('button', { name: 'Control A', exact: true })).toBeVisible()
    }

    await page.getByRole('link', { name: 'Map', exact: true }).click()
    const mapStatus = page.getByText(crs === 'EPSG:3123' ? 'Native EPSG:3123 view · 1 project points' :
      '1 project points · source EPSG:32651', { exact: true })
    await expect(mapStatus).toBeVisible()
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
    await context.setOffline(true)
    await page.reload()
    await expect(mapStatus).toBeVisible()
    await page.getByRole('link', { name: 'Points', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Control A', exact: true })).toBeVisible()
  })
}

test('rejects a point entered under the grid that another tab changed', async ({ page, context }) => {
  await page.goto('/projects')
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('textbox', { name: 'Project name' }).fill('Concurrent grid change')
  await page.getByRole('button', { name: 'Create project' }).click()
  await page.getByRole('button', { name: 'New point' }).click()
  await page.getByRole('textbox', { name: 'Point ID' }).fill('A')
  await page.getByRole('textbox', { name: /Easting/ }).fill('500000')
  await page.getByRole('textbox', { name: /Northing/ }).fill('1614550.8153')

  const other = await context.newPage()
  await other.goto(page.url())
  await other.getByText('Project details', { exact: true }).click()
  await other.getByLabel('Coordinate reference system').selectOption('EPSG:3123')
  await other.getByRole('button', { name: 'Save project details' }).click()
  await expect(page.getByText(/EPSG:3123 · m · Stored/)).toBeVisible()
  await page.getByRole('button', { name: 'Add point' }).click()
  await expect(page.getByText(/project CRS or unit changed/i)).toBeVisible()
  await expect(page.getByText('0 of 0 points')).toBeVisible()
})
