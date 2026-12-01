import { readFile } from 'node:fs/promises'
import { expect, test } from '@playwright/test'

test('previews a valid point file, commits it, and reopens points and plots offline', async ({ page, context }) => {
  await page.goto('/projects')
  await page.getByRole('button', { name: 'New project' }).click()
  await page.getByRole('textbox', { name: 'Project name' }).fill('Offline field notes')
  await page.getByRole('button', { name: 'Create project' }).click()
  await expect(page.getByRole('heading', { name: 'Offline field notes' })).toBeVisible()
  await page.getByRole('link', { name: 'Files', exact: true }).click()

  await page.getByLabel('Point file').setInputFiles({
    name: 'records.csv', mimeType: 'text/csv', buffer: Buffer.from('P1,500000.005,1500000,125.5,COR\nP2,500030,1500000,125.4,COR'),
  })
  await page.getByRole('button', { name: 'Preview import' }).click()
  await expect(page.getByText('2 valid · 0 invalid · 2 total records')).toBeVisible()
  await page.getByRole('checkbox', { name: /source coordinates use this project/i }).check()
  await page.getByRole('button', { name: 'Import all points' }).click()
  await expect(page.getByText('2 points imported.')).toBeVisible()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download project backup' }).click()
  const backup = await download
  expect(backup.suggestedFilename()).toBe('Offline field notes.surveylab')
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)

  await context.setOffline(true)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Import point records' })).toBeVisible()
  await page.getByRole('link', { name: 'Points', exact: true }).click()
  await expect(page.getByRole('cell', { name: '500000.005' })).toBeVisible()
  await page.getByRole('link', { name: 'Plot', exact: true }).click()
  await expect(page.getByRole('img', { name: /plan view of 2/i })).toBeVisible()
  const sourceUrl = page.url()
  await page.goto('/projects')
  await page.getByLabel('Restore backup').setInputFiles({
    name: backup.suggestedFilename(), mimeType: 'application/octet-stream', buffer: await readFile(await backup.path()),
  })
  await expect(page.getByRole('heading', { name: 'Offline field notes' })).toBeVisible()
  await expect(page.getByRole('cell', { name: '500000.005' })).toBeVisible()
  expect(page.url().replace(/\/points$/, '')).not.toBe(sourceUrl.replace(/\/plot$/, ''))
})
