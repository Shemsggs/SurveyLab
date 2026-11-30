import { z } from 'zod'
import { validatePoint } from '../../engine/coordinates'
import { projectedCode } from '../../engine/crs-codes'

export const linearUnits = ['m', 'ft', 'us-survey-ft', 'km', 'cm', 'mm'] as const

export const projectInputSchema = z.object({
  name: z.string().trim().min(1, 'Enter a project name.').max(120),
  notes: z.string().max(4000),
  unit: z.enum(linearUnits),
  crsCode: z.string().refine(projectedCode, 'Select a supported projected CRS.').optional(),
})

const decimalText = z.string().max(100).refine((input) => /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(input.trim()) &&
  Number.isFinite(Number(input)) && (Number(input) !== 0 || !/[1-9]/.test(input.split(/e/i)[0] ?? '')),
  'Enter a finite, representable decimal number.')

export const pointInputSchema = z.object({
  number: z.string().trim().min(1, 'Enter a point ID.').max(64),
  easting: decimalText,
  northing: decimalText,
  elevation: z.union([z.literal(''), decimalText]),
  description: z.string().max(500),
  group: z.string().trim().max(80),
  fix: z.enum(['unspecified', 'fixed', 'float', 'autonomous']),
  accuracy: z.union([z.literal(''), decimalText.refine((value) => Number(value) >= 0, 'Accuracy must be nonnegative.')]),
})

export const draftVertexSchema = z.union([
  z.strictObject({ pointId: z.uuid() }),
  z.strictObject({ easting: z.number(), northing: z.number() }),
])

export const plotInputSchema = z.object({
  kind: z.enum(['point', 'line', 'polyline', 'polygon', 'circle']),
  label: z.string().trim().max(80),
  layerId: z.uuid(),
  vertices: z.array(draftVertexSchema).min(1).max(2000),
})

export const layerColors = ['#0d9068', '#2563eb', '#b45309', '#9333ea', '#d14343'] as const
export const layerInputSchema = z.object({
  name: z.string().trim().min(1, 'Enter a layer name.').max(80),
  color: z.enum(layerColors),
  visible: z.boolean(),
})

export type ProjectInput = z.infer<typeof projectInputSchema>
export type PointInput = z.infer<typeof pointInputSchema>
export type PlotInput = z.infer<typeof plotInputSchema>
export type DraftVertex = z.infer<typeof draftVertexSchema>
export type LayerInput = z.infer<typeof layerInputSchema>

export const geographicSourceSchema = z.strictObject({ crs: z.literal('EPSG:4326'), longitude: z.number(), latitude: z.number() })
export type GeographicSource = z.infer<typeof geographicSourceSchema>

export function validateProjectInput(input: ProjectInput) {
  const project = projectInputSchema.parse(input)
  if (project.crsCode && project.unit !== 'm') throw new Error('This projected CRS requires metres.')
  return project
}

export function readPoint(input: PointInput) {
  const fields = pointInputSchema.parse(input)
  const position = { easting: Number(fields.easting), northing: Number(fields.northing) }
  validatePoint(position)
  return {
    ...position,
    number: fields.number,
    elevation: fields.elevation === '' ? null : Number(fields.elevation),
    description: fields.description,
    group: fields.group,
    fix: fields.fix,
    accuracy: fields.accuracy === '' ? null : Number(fields.accuracy),
  }
}
