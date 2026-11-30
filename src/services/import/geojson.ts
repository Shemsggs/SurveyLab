import { z } from 'zod'

const longitude = z.number().min(-180).max(180)
const latitude = z.number().min(-90).max(90)
const position = z.union([z.tuple([longitude, latitude]), z.tuple([longitude, latitude, z.number()])])
const line = z.array(position).min(2).max(100_000)
const ring = z.array(position).min(4).max(100_000).refine((points) => {
  const first = points[0]
  const last = points.at(-1)
  return !!first && !!last && first[0] === last[0] && first[1] === last[1]
}, 'A GeoJSON ring must be closed.')
const polygon = z.array(ring).min(1).max(1000)
const geometry = z.discriminatedUnion('type', [
  z.object({ type: z.literal('Point'), coordinates: position }),
  z.object({ type: z.literal('MultiPoint'), coordinates: z.array(position).min(1).max(100_000) }),
  z.object({ type: z.literal('LineString'), coordinates: line }),
  z.object({ type: z.literal('MultiLineString'), coordinates: z.array(line).min(1).max(1000) }),
  z.object({ type: z.literal('Polygon'), coordinates: polygon }),
  z.object({ type: z.literal('MultiPolygon'), coordinates: z.array(polygon).min(1).max(1000) }),
])

const feature = z.object({
  type: z.literal('Feature'), geometry, crs: z.never().optional(),
  properties: z.object({ name: z.string().max(1000).optional(), description: z.string().max(500).optional(),
    group: z.string().max(80).optional() }).nullable().optional(),
})
const collection = z.object({
  type: z.literal('FeatureCollection'), features: z.array(feature).min(1).max(25_000), crs: z.never().optional(),
})

export function parseGeoJson(text: string) {
  const parsed: unknown = JSON.parse(text)
  const single = feature.safeParse(parsed)
  return single.success ? { type: 'FeatureCollection' as const, features: [single.data] } : collection.parse(parsed)
}
