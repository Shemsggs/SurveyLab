import 'fake-indexeddb/auto'
import { expect, it } from 'vitest'
import { SurveyLabDatabase } from '../../src/data/local/database'
import { ProjectRepository } from '../../src/data/local/projects'
import { previewPointFile } from '../../src/services/import/points'

const benchmark = process.env.SURVEYLAB_BENCHMARK === '1' ? it : it.skip

benchmark('profiles synthetic point import and coordinate read at the target sizes', async () => {
  const db = new SurveyLabDatabase(crypto.randomUUID())
  const repo = new ProjectRepository(db)
  try {
    for (const size of [10_000, 100_000]) {
      const project = await repo.create({ name: 'Benchmark', unit: 'm', notes: '' })
      const csv = Array.from({ length: size }, (_, index) => 'P' + (index + 1) + ',' + (500000 + index / 100) + ',1500000,125.45,COR').join('\n')
      const file = new File([csv], 'benchmark.csv', { type: 'text/csv' })
      const start = performance.now()
      const preview = await previewPointFile(file, { layout: 'PENZD', header: false, delimiter: ',', known: [], custom: {} })
      const parsed = performance.now()
      expect(preview.invalid).toBe(0)
      await repo.savePoints(project.id, preview.rows.map(({ input, original }) => ({ input, original, source: 'import' })), 'm',
        { file, format: 'csv', filename: file.name })
      const saved = performance.now()
      expect((await repo.workspace(project.id))?.points).toHaveLength(size)
      process.stdout.write(size + ' points | preview ' + (parsed - start).toFixed(0) + ' ms | commit ' +
        (saved - parsed).toFixed(0) + ' ms | read ' + (performance.now() - saved).toFixed(0) + ' ms\n')
    }
  } finally { await db.delete() }
}, 120_000)
