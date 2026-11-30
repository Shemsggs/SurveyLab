import type { LinearUnit } from '../engine/units'

export const dxfUnitCode: Readonly<Record<LinearUnit, number>> = {
  mm: 4, cm: 5, m: 6, km: 7, ft: 2, 'us-survey-ft': 21,
}
