const metres = {
  mm: 0.001,
  cm: 0.01,
  m: 1,
  km: 1000,
  ft: 0.3048,
  'us-survey-ft': 1200 / 3937,
} as const

const squareMetres = {
  m2: 1,
  ha: 10_000,
  km2: 1_000_000,
  ft2: metres.ft ** 2,
  'us-survey-ft2': metres['us-survey-ft'] ** 2,
  acre: 4046.8564224,
} as const

export type LinearUnit = keyof typeof metres
export type AreaUnit = keyof typeof squareMetres

export function isLinearUnit(unit: unknown): unit is LinearUnit {
  return typeof unit === 'string' && Object.hasOwn(metres, unit)
}

export function requireFinite(value: number, label: string): number {
  if (!Number.isFinite(value)) throw new RangeError(`${label} must be finite.`)
  return value
}

function convert<Unit extends string>(value: number, from: Unit, to: Unit, factors: Record<Unit, number>) {
  requireFinite(value, 'Input measurement')
  if (typeof from !== 'string' || typeof to !== 'string' || !Object.hasOwn(factors, from) || !Object.hasOwn(factors, to)) {
    throw new RangeError('Unsupported measurement unit.')
  }

  const result = requireFinite(value * (factors[from] / factors[to]), 'Converted measurement')
  if (value !== 0 && result === 0) throw new RangeError('Converted measurement is too small to represent.')
  return result
}

export function convertLength(value: number, from: LinearUnit, to: LinearUnit): number {
  return convert(value, from, to, metres)
}

export function convertArea(value: number, from: AreaUnit, to: AreaUnit): number {
  return convert(value, from, to, squareMetres)
}
