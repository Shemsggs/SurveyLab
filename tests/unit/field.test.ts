import { expect, it } from 'vitest'
import { differentialLevel, slope } from '../../src/engine/field'

it('checks differential leveling against hand-computed elevations', () => {
  const result = differentialLevel(100, [{ backsight: 1.5, foresight: 2 }, { backsight: .75, foresight: .25 }])
  expect(result.stations).toEqual([{ instrument: 101.5, elevation: 99.5 }, { instrument: 100.25, elevation: 100 }])
  expect(result.change).toBe(0)
  expect(() => differentialLevel(100, [{ backsight: -1, foresight: 2 }])).toThrow(/nonnegative/)
})

it('handles signed slopes and the vertical and coincident cases', () => {
  expect(slope(100, 5).grade).toBe(5)
  expect(slope(4, -3)).toMatchObject({ distance: 5, grade: -75 })
  expect(slope(0, -4)).toEqual({ distance: 4, grade: null, angle: -90 })
  expect(slope(0, 0)).toEqual({ distance: 0, grade: null, angle: null })
})
