import { makePoint, forward, samePoint, validatePlanarGrid, validatePoint, type PlanarGrid, type PlanarPoint } from './coordinates'

export interface TraverseLeg {
  readonly distance: number
  readonly azimuth: number
}

export type TraverseInput = {
  readonly start: PlanarPoint
  readonly legs: readonly TraverseLeg[]
  readonly method: 'none' | 'bowditch' | 'transit'
} & (
  | { readonly kind: 'closed'; readonly interiorAngles?: readonly number[] }
  | { readonly kind: 'connecting'; readonly control: PlanarPoint }
  | { readonly kind: 'open' }
)

function sum(values: readonly number[]) {
  let total = 0
  let remainder = 0
  for (const value of values) {
    const corrected = value - remainder
    const next = total + corrected
    remainder = (next - total) - corrected
    total = next
  }
  return total
}

function angularClosure(input: TraverseInput) {
  if (input.kind !== 'closed' || !input.interiorAngles) return null
  const values = input.interiorAngles
  if (values.length !== input.legs.length || values.some((value) => !Number.isFinite(value) || value <= 0 || value >= 360)) {
    throw new RangeError('Provide one interior angle per leg, strictly between 0° and 360°.')
  }
  const expected = (values.length - 2) * 180
  const observed = sum(values)
  const misclosure = observed - expected
  return { expected, observed, misclosure, correctionPerAngle: misclosure === 0 ? 0 : -misclosure / values.length }
}

export function computeTraverse(grid: PlanarGrid, input: TraverseInput) {
  validatePlanarGrid(grid)
  validatePoint(input.start)
  if (!input.legs.length || (input.kind === 'closed' && input.legs.length < 3)) {
    throw new RangeError('A closed traverse needs at least three legs. Other traverses need at least one.')
  }
  if (input.kind === 'open' && input.method !== 'none') throw new RangeError('Adjustment needs independent endpoint control.')
  if (input.kind === 'connecting') {
    validatePoint(input.control)
    if (samePoint(input.start, input.control)) throw new RangeError('A connecting traverse needs distinct endpoint control.')
  }
  if (input.method !== 'none' && input.method !== 'bowditch' && input.method !== 'transit') {
    throw new RangeError('Unsupported traverse adjustment method.')
  }
  const control = input.kind === 'open' ? null : input.kind === 'closed' ? input.start : input.control
  const vectors = input.legs.map((leg) => {
    if (!(leg.distance > 0)) throw new RangeError('Each traverse leg needs a strictly positive distance.')
    const { easting: deltaEasting, northing: deltaNorthing } = forward(grid, { easting: 0, northing: 0 }, leg.azimuth, leg.distance)
    return { ...leg, deltaEasting, deltaNorthing }
  })
  const totalDistance = sum(input.legs.map((leg) => leg.distance))
  const angular = angularClosure(input)
  const totalEasting = sum(vectors.map((leg) => leg.deltaEasting))
  const totalNorthing = sum(vectors.map((leg) => leg.deltaNorthing))
  const closure = control && (() => {
    const deltaEasting = totalEasting - (control.easting - input.start.easting)
    const deltaNorthing = totalNorthing - (control.northing - input.start.northing)
    const distance = Math.hypot(deltaEasting, deltaNorthing)
    return { deltaEasting, deltaNorthing, distance, precisionRatio: distance === 0 ? null : totalDistance / distance }
  })()

  let east = 0, north = 0, adjustedEast = 0, adjustedNorth = 0
  const position = (easting: number, northing: number) =>
    makePoint(input.start.easting + easting, input.start.northing + northing)
  const raw = vectors.map((leg) => {
    east += leg.deltaEasting
    north += leg.deltaNorthing
    return { ...leg, end: position(east, north) }
  })
  const adjusted = closure && input.method !== 'none' ? (() => {
    const departure = sum(vectors.map((leg) => Math.abs(leg.deltaEasting)))
    const latitude = sum(vectors.map((leg) => Math.abs(leg.deltaNorthing)))
    if (input.method === 'transit') {
      if (!departure && closure.deltaEasting) throw new RangeError('Transit correction requires a nonzero easting total.')
      if (!latitude && closure.deltaNorthing) throw new RangeError('Transit correction requires a nonzero northing total.')
    }
    return vectors.map((leg) => {
      const weightEast = input.method === 'bowditch' ? leg.distance / totalDistance : departure ? Math.abs(leg.deltaEasting) / departure : 0
      const weightNorth = input.method === 'bowditch' ? leg.distance / totalDistance : latitude ? Math.abs(leg.deltaNorthing) / latitude : 0
      const correctionEasting = -closure.deltaEasting * weightEast || 0
      const correctionNorthing = -closure.deltaNorthing * weightNorth || 0
      adjustedEast += leg.deltaEasting + correctionEasting
      adjustedNorth += leg.deltaNorthing + correctionNorthing
      return { correctionEasting, correctionNorthing, end: position(adjustedEast, adjustedNorth) }
    })
  })() : null

  return { totalDistance, angular, closure, raw, adjusted }
}
