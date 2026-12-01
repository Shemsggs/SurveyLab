import { expect, test } from '@playwright/test'

for (const [tool, change] of [['Plot', 'units'], ['Traverse', 'units'], ['Traverse', 'CRS']] as const) {
  test(`rejects a ${tool} draft entered before another tab changes ${change}`, async ({ page, context }) => {
    await page.goto('/projects')
    await page.getByRole('button', { name: 'New project' }).click()
    await page.getByLabel('Project name').fill('Concurrent draft')
    await page.getByRole('button', { name: 'Create project' }).click()
    await page.getByRole('link', { name: tool, exact: true }).click()

    const save = page.getByRole('button', { name: tool === 'Plot' ? 'Save draft shape' : 'Calculate and save run' })
    if (tool === 'Plot') {
      await page.getByLabel('Plot tool').selectOption('line')
      await page.getByLabel('Snap to survey points').uncheck()
      const plot = page.getByRole('img', { name: /plan view of 0 survey points/i })
      await plot.click({ position: { x: 100, y: 120 } })
      await plot.click({ position: { x: 110, y: 120 } })
      await expect(page.getByText('2 vertices')).toBeVisible()
    } else {
      await page.getByLabel('Traverse type').selectOption('open')
      await page.getByLabel('Run name').fill('Entered in metres')
      await page.getByLabel('Start easting').fill('500000')
      await page.getByLabel('Start northing').fill('1614550')
      await page.getByLabel(/distance, azimuth/i).fill('10,90')
    }

    const other = await context.newPage()
    await other.goto(page.url())
    await other.getByText('Project details', { exact: true }).click()
    if (change === 'CRS') await other.getByLabel('Coordinate reference system').selectOption('EPSG:3123')
    else await other.getByLabel('Grid unit').selectOption('ft')
    await other.getByRole('button', { name: 'Save project details' }).click()
    await expect(page.getByText(change === 'CRS' ? 'EPSG:3123 · m · Stored in this browser' :
      'Local grid · ft · Stored in this browser')).toBeVisible()

    await save.click()
    await expect(page.getByRole('alert')).toContainText(/project CRS or unit changed/i)
    if (tool === 'Plot') {
      const plot = page.getByRole('img', { name: /0 draft shapes/ })
      await expect(plot).toBeVisible()
      await page.getByRole('button', { name: 'Discard draft vertices' }).click()
      await plot.click({ position: { x: 100, y: 120 } })
      await plot.click({ position: { x: 110, y: 120 } })
      await save.click()
      await expect(page.getByRole('img', { name: /1 draft shape/ })).toBeVisible()
    } else {
      await expect(page.getByText('No traverse runs saved.')).toBeVisible()
      await page.getByRole('button', { name: 'Clear traverse draft' }).click()
      await expect(page.getByLabel(/distance, azimuth/i)).toHaveValue('')
      await page.getByLabel('Traverse type').selectOption('open')
      await page.getByLabel('Run name').fill('Entered on current grid')
      await page.getByLabel('Start easting').fill('500000')
      await page.getByLabel('Start northing').fill('1614550')
      await page.getByLabel(/distance, azimuth/i).fill('20,90')
      await save.click()
      await expect(page.getByText('Total observed length 20 ' + (change === 'CRS' ? 'm' : 'ft'))).toBeVisible()
    }
  })
}
