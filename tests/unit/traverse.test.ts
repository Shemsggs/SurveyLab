import { expect, it } from 'vitest'
import { computeTraverse, type TraverseInput } from '../../src/engine/traverse'
import { grid, p } from '../fixtures/phase2'

const legs = [{ distance: 100, azimuth: 90 }, { distance: 80, azimuth: 0 },
  { distance: 90, azimuth: 270 }, { distance: 70, azimuth: 180 }]
const closed = { kind: 'closed', start: p(1000, 2000), legs } as const

it('checks linear and angular misclosure against independently summed cardinal distances', () => {
  const result = computeTraverse(grid, { ...closed, method: 'bowditch', interiorAngles: [89, 90, 90, 90] })
  expect(result.closure).toMatchObject({ deltaEasting: 10, deltaNorthing: 10, distance: Math.sqrt(200) })
  expect(result.angular).toMatchObject({ expected: 360, observed: 359, misclosure: -1, correctionPerAngle: 0.25 })
  expect(result.raw.at(-1)?.end).toEqual(p(1010, 2010))
  expect(result.adjusted?.[0]?.correctionEasting).toBeCloseTo(-50 / 17, 12)
  expect(result.adjusted?.at(-1)?.end.easting).toBeCloseTo(1000, 11)
  expect(result.adjusted?.at(-1)?.end.northing).toBeCloseTo(2000, 11)
})

it('uses separate absolute component totals for a controlled Transit adjustment', () => {
  const result = computeTraverse(grid, { ...closed, method: 'transit' })
  expect(result.adjusted?.[0]?.correctionEasting).toBeCloseTo(-100 / 19, 12)
  expect(result.adjusted?.[0]?.correctionNorthing).toBe(0)
  expect(result.adjusted?.[1]?.correctionNorthing).toBeCloseTo(-16 / 3, 12)
  expect(result.adjusted?.at(-1)?.end.easting).toBeCloseTo(1000, 11)
})

it('distinguishes exact connecting control from a closure that cannot be verified', () => {
  const connecting: TraverseInput = { kind: 'connecting', start: p(10, 10), control: p(30, 10),
    method: 'none', legs: [{ distance: 20, azimuth: 90 }] }
  expect(computeTraverse(grid, connecting).closure).toEqual({ deltaEasting: 0, deltaNorthing: 0, distance: 0, precisionRatio: null })
  const open: TraverseInput = { kind: 'open', start: p(10, 10), method: 'none', legs: connecting.legs }
  expect(computeTraverse(grid, open).closure).toBeNull()
  expect(() => computeTraverse(grid, { ...open, method: 'bowditch' })).toThrow(/control/i)
  expect(() => computeTraverse(grid, { ...connecting, method: 'transit', control: p(30, 11) })).toThrow(/north/i)
})
