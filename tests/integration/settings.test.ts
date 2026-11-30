import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SurveyLabDatabase } from '../../src/data/local/settings'

describe('local appearance settings', () => {
  let database: SurveyLabDatabase

  beforeEach(() => {
    database = new SurveyLabDatabase(`surveylab-${crypto.randomUUID()}`)
  })

  afterEach(async () => {
    await database.delete()
  })

  it('defaults to system appearance on a fresh database', async () => {
    await expect(database.readTheme()).resolves.toBe('system')
  })

  it('preserves an appearance choice across close and reopen', async () => {
    await database.saveTheme('dark')
    const name = database.name
    database.close()
    database = new SurveyLabDatabase(name)

    await expect(database.readTheme()).resolves.toBe('dark')
  })

  it('falls back to system for an unsupported stored value', async () => {
    await database.table('local_settings').put({ key: 'theme', value: 'unsupported' })

    await expect(database.readTheme()).resolves.toBe('system')
  })
})
