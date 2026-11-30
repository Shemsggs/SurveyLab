# SurveyLab development blueprint
## Approved requirements
Advanced scope; light/dark/system theme; offline-first with optional cloud sync; Philippine and international surveying; installable PWA; no required paid domain, API or service. Guest mode without account. Desktop CAD-style workspace and mobile field-oriented UI. Target audience: survey students, field personnel and licensed professionals. Draft computation tool, not a certified survey instrument.
## Functional modules
- Projects: create, duplicate, archive, search, project CRS/units, notes, backup and restore.
- Points: unique identifiers, E/N/Z, descriptions, groups, source, timestamp, fix status and optional accuracy; virtualized editable table, bulk editing, undo/redo.
- Plotting: point/line/polyline/polygon/circle, layers, labels, snapping, pan/zoom, measurements, coordinate grid, selection, draft plot export. Display geometry must not alter source coordinates.
- Calculators: inverse/forward, bearing, distance, area, midpoint, intersections, offsets, resection, leveling, slope, units, earthwork.
- Traverse: open, closed and connecting, angular and coordinate closure, Bowditch and Transit corrections, separate adjusted points.
- Lots: boundary topology, perimeter, area, draft technical descriptions, proposed equal/target-area subdivision, frontage and direction constraints, overlap/gap checking.
- GIS: OpenLayers basemap, geographic overlays, CRS conversion, layers, user-imported maps, optional device GPS explicitly non-survey-grade.
- Terrain: Delaunay/TIN, contours, profiles, slope, cut/fill, optional 3D; constrain breaklines and boundary, flag interpolation limits.
- Import/export: CSV/TXT/XLSX/JSON/GeoJSON/KML/KMZ/GPX, DXF limited import and export, PDF/SVG/PNG export, versioned .surveylab backup. SHP later; DWG excluded. Instrument integration deferred pending sample files and protocol validation.
- Validation: row errors, duplicates, missing CRS, topology, closure, accuracy and datum warnings. Configurable tolerances, not legal standards.
- Cloud: optional email auth, owner/editor/viewer sharing, synchronization and explicit conflicts. Core calculations always local.
## UI
Sidebar, toolbar, canvas/map, inspector, coordinate table, status bar (CRS, units, sync). Mobile quick point entry, tools and previews. Inter / JetBrains Mono; emerald #10B981, blue #3B82F6, amber #F59E0B, dark #0B1120, light #F8FAFC. Keyboard shortcuts for save, undo/redo, import/export, selection and pan; avoid hijacking typing/browser controls.
Routes: /, /login, /register, /dashboard, /projects, /projects/:id, /projects/:id/{points,plot,map,traverse,lots,subdivision,terrain,reports}, /calculators, /converter, /import, /settings, /sync, /help.
## Nonfunctional targets
Responsive 10k points; benchmark 100k imports; accessible WCAG 2.2 AA target; modern browsers; atomic saves, exportable backups, offline reload after installation, workers for heavy tasks. Installation and persistence vary by browser. No guaranteed accuracy or performance before tests.
## Specifications
See ARCHITECTURE.md, DATABASE.md, FORMULAS.md, COORDINATE_SYSTEMS.md, FILE_FORMATS.md, SECURITY.md, TESTING.md, ROADMAP.md and PROGRESS.md in this directory.
