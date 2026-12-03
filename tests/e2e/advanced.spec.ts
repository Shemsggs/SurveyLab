import { expect, test } from '@playwright/test'
import { readFile } from 'node:fs/promises'
import { strToU8, zipSync } from 'fflate'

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

test('validates XML overlay coordinates before preview and export', async ({ page }) => {
  await page.goto('/projects')
  await page.getByRole('button', { name: 'Create sample project' }).click()
  await page.getByRole('link', { name: 'Map', exact: true }).click()
  const file = page.getByLabel('Local overlay file')
  const download = page.getByRole('button', { name: 'Download overlay' })
  const kml = (geometry: string) => `<kml xmlns="http://www.opengis.net/kml/2.2" xmlns:gx="http://www.google.com/kml/ext/2.2"><Placemark>${geometry}</Placemark></kml>`
  const point = (coordinates: string) => `<Point><coordinates>${coordinates}</coordinates></Point>`
  const gpx = (geometry: string) => `<gpx version="1.1" creator="SurveyLab test" xmlns="http://www.topografix.com/GPX/1/1">${geometry}</gpx>`
  const upload = (name: string, content: string | Uint8Array) => file.setInputFiles({
    name, mimeType: 'application/octet-stream', buffer: Buffer.from(typeof content === 'string' ? strToU8(content) : content),
  })

  await upload('outside.kml', kml(point('181,14.6')))
  await expect(page.getByRole('alert')).toContainText('KML longitude')
  await expect(download).toHaveCount(0)

  await upload('boundary.kml', kml(point('180,-90,8')))
  await expect(page.getByRole('status')).toContainText('boundary.kml · 1 features')
  for (const [name, content, message] of [
    ['nested.kml', kml(`<MultiGeometry>${point('121,14.6')}<LineString><coordinates>121,14.6 120,91</coordinates></LineString></MultiGeometry>`), 'KML latitude'],
    ['malformed.kml', kml(`<MultiGeometry>${point('121,14.6')}${point('west,14.6')}</MultiGeometry>`), 'KML coordinates'],
    ['broken.kml', kml(point('121,14.6')).replace('</kml>', '<broken></kml>'), 'XML is malformed'],
    ['outside.kmz', zipSync({ 'doc.kml': strToU8(kml(point('-181,0'))) }), 'KML longitude'],
    ['track.kml', kml('<gx:Track><when>2026-12-01T00:00:00Z</when><gx:coord>121 -91 0</gx:coord></gx:Track>'), 'KML latitude'],
    ['waypoint.gpx', gpx('<wpt lat="14.6" lon="180"/>'), 'GPX longitude'],
    ['route.gpx', gpx('<rte><rtept lat="14.6" lon="121"/><rtept lat="91" lon="121"/></rte>'), 'GPX latitude'],
    ['track.gpx', gpx('<trk><trkseg><trkpt lat="14.6" lon="121"/><trkpt lat="14.6"/></trkseg></trk>'), 'GPX longitude'],
    ['partial.gpx', gpx('<wpt lat="14.6north" lon="121"/>'), 'GPX latitude'],
  ] as const) {
    await upload(name, content)
    await expect(page.getByRole('alert')).toContainText(message)
    await expect(page.getByRole('status')).toContainText('boundary.kml · 1 features')
  }

  const geojsonDownload = page.waitForEvent('download')
  await download.click()
  const exported = JSON.parse(await readFile(await (await geojsonDownload).path(), 'utf8'))
  expect(exported.features.map((feature: { geometry: unknown }) => feature.geometry)).toEqual([
    { type: 'Point', coordinates: [180, -90, 8] },
  ])

  await page.getByLabel('Overlay export format').selectOption('gpx')
  const gpxDownload = page.waitForEvent('download')
  await download.click()
  const gpxPath = await (await gpxDownload).path()
  expect(await readFile(gpxPath, 'utf8')).toContain('lon="-180"')
  await upload('boundary.gpx', await readFile(gpxPath))
  await expect(page.getByRole('status')).toContainText('boundary.gpx · 1 features')
  await expect(page.getByRole('alert')).toHaveCount(0)

  const polygon = '<Polygon><outerBoundaryIs><LinearRing><coordinates>120,14 121,14 121,15 120,14</coordinates></LinearRing></outerBoundaryIs></Polygon>'
  await upload('boundary.kmz', zipSync({ 'doc.kml': strToU8(kml(polygon)) }))
  await expect(page.getByRole('status')).toContainText('boundary.kmz · 1 features')
  await page.getByRole('button', { name: 'Clear overlay' }).click()
  await expect(download).toHaveCount(0)
})
