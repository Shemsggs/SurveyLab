import { expect, test } from '@playwright/test'

test('opens a sample on mobile and checks draft lots, subdivision and terrain', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/projects')
  await page.getByRole('button', { name: 'Create sample project' }).click()
  await expect(page.getByRole('img', { name: /4 survey points and 1 draft shape/ })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  const tools = page.getByRole('navigation', { name: 'Project tools' })
  await tools.getByRole('link', { name: 'Lots', exact: true }).click()
  await expect(page.getByText('1,200 m² area · 140 m perimeter')).toBeVisible()
  await tools.getByRole('link', { name: 'Subdivision' }).click()
  await page.getByRole('button', { name: 'Calculate proposal' }).click()
  await expect(page.getByRole('img', { name: 'Proposal with 2 draft lots' })).toBeVisible()
  await expect(page.getByRole('cell', { name: '600', exact: true })).toHaveCount(2)
  await tools.getByRole('link', { name: 'Terrain' }).click()
  await page.getByRole('spinbutton', { name: /contour elevation/i }).fill('125.5')
  await page.getByRole('spinbutton', { name: /cut\/fill plane/i }).fill('125.5')
  await page.getByRole('checkbox', { name: /elevations use one common/i }).check()
  await page.getByRole('button', { name: 'Calculate terrain' }).click()
  await expect(page.getByRole('img', { name: /terrain with 2 triangles/i })).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390)
  await tools.getByRole('link', { name: 'Files', exact: true }).click()
  await page.getByLabel('Export format').selectOption('pdf')
  const pdf = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download export' }).click()
  expect((await pdf).suggestedFilename()).toBe('Synthetic rectangle.pdf')
})

test('converts a verified Philippine UTM point and shows the source and target', async ({ page }) => {
  await page.goto('/converter')
  await page.getByRole('spinbutton', { name: 'Longitude (degrees)' }).fill('121')
  await page.getByRole('spinbutton', { name: 'Latitude (degrees)' }).fill('14.6')
  await page.getByRole('button', { name: 'Convert', exact: true }).click()
  await expect(page.getByText('EPSG:4326 to EPSG:32651 · WGS 84 horizontal 2D conversion')).toBeVisible()
  await expect(page.getByText(/284552\.1247/)).toBeVisible()
})

test('invalidates subdivision and terrain results after a linked point changes in another tab', async ({ page, context }) => {
  await page.goto('/projects')
  await page.getByRole('button', { name: 'Create sample project' }).click()
  await expect(page.getByRole('img', { name: /4 survey points and 1 draft shape/ })).toBeVisible()
  const project = page.url().replace(/\/plot$/, '')
  const terrain = await context.newPage()
  await terrain.goto(project + '/terrain')
  await terrain.getByLabel(/contour elevation/i).fill('125.5')
  await terrain.getByLabel(/cut\/fill plane/i).fill('125.5')
  await terrain.getByLabel(/elevations use one common/i).check()
  await terrain.getByRole('button', { name: 'Calculate terrain' }).click()
  const estimate = terrain.getByRole('heading', { name: 'Draft estimates' })
  await expect(estimate).toBeVisible()

  await page.getByRole('link', { name: 'Subdivision', exact: true }).click()
  await page.getByRole('button', { name: 'Calculate proposal' }).click()
  await expect(page.getByRole('cell', { name: '600', exact: true })).toHaveCount(2)
  const exportDraft = page.getByRole('button', { name: 'Download draft coordinates' })
  await expect(exportDraft).toBeVisible()

  const editor = await context.newPage()
  await editor.goto(project + '/points')
  await editor.getByRole('button', { name: 'P001', exact: true }).click()
  await editor.getByLabel('Easting (m)').fill('500001')
  await editor.getByRole('button', { name: 'Save point' }).click()
  await expect(editor.getByRole('cell', { name: '500001', exact: true })).toBeVisible()

  await expect.soft(exportDraft).toHaveCount(0)
  await expect.soft(estimate).toHaveCount(0)
  await page.getByRole('button', { name: 'Calculate proposal' }).click()
  await expect(page.getByRole('cell', { name: '590', exact: true })).toHaveCount(2)
  await terrain.getByRole('button', { name: 'Calculate terrain' }).click()
  await expect(estimate).toBeVisible()
  await terrain.getByLabel(/contour elevation/i).fill('125.6')
  await expect(estimate).toHaveCount(0)
})

test('previews and exports a local WGS 84 overlay without enabling map tiles', async ({ page }) => {
  const tileRequests: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('tile.openstreetmap.org')) tileRequests.push(request.url())
  })
  await page.goto('/projects')
  await page.getByRole('button', { name: 'Create sample project' }).click()
  await page.getByRole('link', { name: 'Map', exact: true }).click()
  const map = page.getByRole('region', { name: 'Geographic map' })
  for (const name of ['Zoom in', 'Zoom out']) {
    const button = map.getByRole('button', { name, exact: true })
    await expect(button).toBeVisible()
    const bounds = (await button.boundingBox())!
    expect(bounds.width).toBeGreaterThanOrEqual(24)
    expect(bounds.height).toBeGreaterThanOrEqual(24)
  }
  await page.getByLabel('Local overlay file').setInputFiles({
    name: 'control.geojson', mimeType: 'application/geo+json',
    buffer: Buffer.from(JSON.stringify({ type: 'Feature', geometry: { type: 'Point', coordinates: [121, 14.6, 8] }, properties: { name: 'Example' } })),
  })
  await expect(page.getByText('control.geojson · 1 features')).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByLabel('Overlay export format').selectOption('kmz')
  await page.getByRole('button', { name: 'Download overlay' }).click()
  expect((await download).suggestedFilename()).toBe('overlay.kmz')
  expect(tileRequests).toEqual([])
})
