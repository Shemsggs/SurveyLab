import type { PlanarGrid, PlanarPoint } from '../engine/coordinates'
import { subdivideConvexLot, type FrontageConstraint } from '../engine/subdivision'
import { buildTerrain, constrainTerrain, cutAndFill, cutAndFillBetweenSurfaces, sampleProfile, terrainContour, type TerrainPoint } from '../engine/terrain'

export type GeometryRequest =
  | { kind: 'subdivision'; grid: PlanarGrid; boundary: PlanarPoint[]; axis: 'easting' | 'northing'; areas: number | number[];
      frontage?: FrontageConstraint }
  | { kind: 'terrain'; grid: PlanarGrid; observations: TerrainPoint[]; contour: number; reference: number | TerrainPoint[];
      boundary?: PlanarPoint[]; breaklines?: PlanarPoint[][]; profile?: [PlanarPoint, PlanarPoint] }
export type GeometryResult =
  | { kind: 'subdivision'; plots: ReturnType<typeof subdivideConvexLot> }
  | { kind: 'terrain'; mesh: ReturnType<typeof buildTerrain>; segments: ReturnType<typeof terrainContour>;
      samples: ReturnType<typeof sampleProfile>; volumes: ReturnType<typeof cutAndFill>; comparison: 'plane' | 'surface' }

self.onmessage = ({ data }: MessageEvent<GeometryRequest>) => {
  try {
    let result: GeometryResult
    if (data.kind === 'subdivision') {
      result = { kind: data.kind, plots: subdivideConvexLot(data.grid, data.boundary, data.axis, data.areas, data.frontage) }
    } else {
      const mesh = constrainTerrain(buildTerrain(data.grid, data.observations), data.boundary, data.breaklines)
      const volumes = typeof data.reference === 'number' ? cutAndFill(mesh, data.reference) : cutAndFillBetweenSurfaces(mesh, data.reference)
      result = { kind: data.kind, mesh, segments: terrainContour(mesh, data.contour), volumes,
        comparison: typeof data.reference === 'number' ? 'plane' : 'surface',
        samples: data.profile ? sampleProfile(mesh, data.profile[0], data.profile[1], 21) : [] }
    }
    self.postMessage({ result })
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'The geometry calculation failed.' })
  }
}
