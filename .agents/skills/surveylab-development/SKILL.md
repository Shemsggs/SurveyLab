---
name: surveylab-development
description: Implement, review, test and maintain SurveyLab, an offline-first React TypeScript surveying PWA. Use for repository tasks involving survey mathematics, CRS transformations, GIS, geometry, file interoperability, local persistence, cloud sync, UI, security and deployment.
---
# SurveyLab development rules

Read the repository blueprint, existing code, migrations, tests and lockfile before editing. If the blueprint is missing, request it or flag the gap; never invent a datum or surveying standard. Implement only the requested phase. Do not start implementation when the request is planning-only.

## Architecture
- Use React, TypeScript strict mode, Vite, pnpm, Tailwind, Dexie, OpenLayers, Konva and optional Supabase. Keep the survey engine pure and independent of UI and storage. Use Web Workers for expensive work.
- Keep original observations immutable; store corrections and derived results separately. Record inputs, units, CRS, algorithm version and warnings. Never round stored coordinates to display precision.
- Use easting/northing for projected coordinates and explicitly named longitude/latitude for geographic coordinates. Measure azimuth clockwise from north. Convert degrees to radians at math boundaries. Reject undefined bearings and invalid geometry.
- Validate CRS definitions, area of use, datum operation, axis order, units, vertical datum and epoch as applicable. Do not silently guess source CRS, transform local grids without control, or use Web Mercator for survey computations. Validate against independent PROJ/QGIS reference cases. Block unsupported transformations.
- Keep local projects usable without login or network. Use transactionally persisted outbox mutations, idempotency keys, server revisions and explicit conflict resolution. Never silently overwrite conflicting survey measurements. Keep account data isolated on shared devices.

## Implementation workflow
1. Inspect current phase and acceptance criteria; identify affected modules and migration risks.
2. Write reference fixtures and edge-case tests before changing survey computations. Use independently calculated expected values, not the same implementation as the oracle.
3. Implement a small vertical slice with typed interfaces, Zod validation and accessible UI; preserve existing behavior.
4. Run relevant tests, typecheck, lint and build. Add E2E tests for user-facing workflows and RLS integration tests for cloud changes.
5. Report files changed, tests actually executed, failures, limitations, assumptions and next steps. Do not claim unrun tests passed.

## Data and security
- Enforce project membership and role authorization in server-side RLS and mutation functions. Never ship service-role credentials. Validate cross-project foreign keys and storage paths. Use least privilege, safe content rendering and bounded file imports.
- Preview import mappings, require CRS and units, preserve original records, provide row errors and commit atomically. Prevent spreadsheet formula injection and XML external entity processing; constrain ZIP expansion and file sizes.
- Keep map requests optional; respect attribution and provider policies. Do not prefetch public OSM tiles for offline use. Never send private survey data to third parties without permission.
- Keep zero-budget deployment possible: static hosting and optional free cloud tier. No mandatory paid APIs or services. Include backup/restore independent of cloud.

## Release gates
- Test planar inverse/forward, polygon topology, traverse closure/adjustment, geodesic and CRS fixtures, malformed imports, migrations, offline reload, interrupted sync and access control. Use documented tolerances per method, not arbitrary legal accuracy claims.
- Mark reports and subdivision proposals as draft pending professional verification. Distinguish grid/ground distances and height systems. Never claim regulatory compliance or instrument compatibility without evidence.
- Stop and flag any unresolved issue that would silently corrupt coordinates, expose private data or lose observations. Keep advanced unvalidated features experimental or disabled.
