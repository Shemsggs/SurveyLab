import { requireFinite } from './units'

export interface DmsAngle {
  readonly sign: 1 | -1
  readonly degrees: number
  readonly minutes: number
  readonly seconds: number
}

const cardinalAzimuths = { N: 0, E: 90, S: 180, W: 270 } as const

export type Bearing =
  | { kind: 'cardinal'; direction: keyof typeof cardinalAzimuths }
  | { kind: 'quadrant'; northSouth: 'N' | 'S'; angleDegrees: number; eastWest: 'E' | 'W' }

export function degreesToRadians(degrees: number): number {
  return requireFinite(degrees, 'Degrees') * (Math.PI / 180)
}

export function radiansToDegrees(radians: number): number {
  return requireFinite(requireFinite(radians, 'Radians') * (180 / Math.PI), 'Angle in degrees')
}

export function normalizeDegrees(degrees: number): number {
  const remainder = requireFinite(degrees, 'Degrees') % 360
  if (remainder === 0) return 0
  const wrapped = remainder < 0 ? remainder + 360 : remainder
  return wrapped === 360 ? 0 : wrapped
}

export function decimalDegreesToDms(value: number): DmsAngle {
  const absolute = Math.abs(requireFinite(value, 'Degrees'))
  let degrees = Math.trunc(absolute)
  if (!Number.isSafeInteger(degrees)) throw new RangeError('Degrees exceed the safe integer range.')

  const minutesWithFraction = (absolute - degrees) * 60
  let minutes = Math.trunc(minutesWithFraction)
  let seconds = (minutesWithFraction - minutes) * 60
  if (seconds === 60) {
    seconds = 0
    minutes += 1
  }
  if (minutes === 60) {
    minutes = 0
    degrees += 1
  }

  return { sign: value < 0 ? -1 : 1, degrees, minutes, seconds }
}

export function dmsToDecimalDegrees({ sign, degrees, minutes, seconds }: DmsAngle): number {
  if ((sign !== 1 && sign !== -1) || !Number.isSafeInteger(degrees) || degrees < 0 ||
      !Number.isInteger(minutes) || minutes < 0 || minutes >= 60 ||
      !Number.isFinite(seconds) || seconds < 0 || seconds >= 60) {
    throw new RangeError('Use a sign of ±1, whole nonnegative degrees, whole minutes below 60, and seconds below 60.')
  }
  const magnitude = degrees + (minutes + seconds / 60) / 60
  if (magnitude > Number.MAX_SAFE_INTEGER) throw new RangeError('Degrees exceed the safe integer range.')
  return magnitude === 0 ? 0 : sign * magnitude
}

export function azimuthToBearing(azimuthDegrees: number): Bearing {
  const azimuth = normalizeDegrees(azimuthDegrees)
  switch (azimuth) {
    case 0: return { kind: 'cardinal', direction: 'N' }
    case 90: return { kind: 'cardinal', direction: 'E' }
    case 180: return { kind: 'cardinal', direction: 'S' }
    case 270: return { kind: 'cardinal', direction: 'W' }
  }
  if (azimuth < 90) return { kind: 'quadrant', northSouth: 'N', angleDegrees: azimuth, eastWest: 'E' }
  if (azimuth < 180) return { kind: 'quadrant', northSouth: 'S', angleDegrees: 180 - azimuth, eastWest: 'E' }
  if (azimuth < 270) return { kind: 'quadrant', northSouth: 'S', angleDegrees: azimuth - 180, eastWest: 'W' }
  return { kind: 'quadrant', northSouth: 'N', angleDegrees: 360 - azimuth, eastWest: 'W' }
}

export function bearingToAzimuth(bearing: Bearing): number {
  if (bearing.kind === 'cardinal' && Object.hasOwn(cardinalAzimuths, bearing.direction)) {
    return cardinalAzimuths[bearing.direction]
  }
  if (bearing.kind !== 'quadrant') throw new RangeError('Unsupported bearing.')

  const { northSouth, angleDegrees, eastWest } = bearing
  if ((northSouth !== 'N' && northSouth !== 'S') || (eastWest !== 'E' && eastWest !== 'W') ||
      !(angleDegrees > 0 && angleDegrees < 90) || !Number.isFinite(angleDegrees)) {
    throw new RangeError('Use a quadrant angle strictly between 0° and 90°, or a cardinal direction.')
  }
  const eastward = eastWest === 'E'
  const azimuth = northSouth === 'N'
    ? (eastward ? angleDegrees : -angleDegrees)
    : 180 + (eastward ? -angleDegrees : angleDegrees)
  return normalizeDegrees(azimuth)
}
