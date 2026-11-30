import { radiansToDegrees } from './angles'
import { requireFinite } from './units'

export function slope(run: number, rise: number) {
  if (requireFinite(run, 'Horizontal run') < 0) throw new RangeError('Horizontal run must be nonnegative.')
  requireFinite(rise, 'Elevation difference')
  const distance = requireFinite(Math.hypot(run, rise), 'Slope distance')
  const grade = run === 0 ? null : requireFinite((rise / run) * 100, 'Grade')
  const angle = distance === 0 ? null : radiansToDegrees(Math.atan2(rise, run))
  return { distance, grade, angle }
}

export function differentialLevel(start: number, observations: readonly { backsight: number; foresight: number }[]) {
  let elevation = requireFinite(start, 'Starting elevation')
  if (!observations.length) throw new RangeError('Provide at least one backsight and foresight pair.')
  const stations = observations.map(({ backsight, foresight }) => {
    if (requireFinite(backsight, 'Backsight') < 0 || requireFinite(foresight, 'Foresight') < 0) {
      throw new RangeError('Backsights and foresights must be nonnegative.')
    }
    const instrument = requireFinite(elevation + backsight, 'Height of instrument')
    elevation = requireFinite(instrument - foresight, 'Station elevation')
    return { instrument, elevation }
  })
  return { stations, change: requireFinite(elevation - start, 'Elevation change') }
}
