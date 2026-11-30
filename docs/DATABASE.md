# Proposed logical schema
UUID PKs; project-scoped tables include project_id, revision, timestamps and tombstones as appropriate. Double precision coordinates, distances and areas; original coordinate text retained; JSONB snapshots; TIMESTAMPTZ; BIGINT server sequence; SHA-256 file checksums. CRS metadata includes units, axis order, horizontal/vertical datum, epoch where applicable. Enforce same-project composite foreign keys, unique (project_id,point_number), ordered vertex/leg uniqueness, indexes on project, foreign keys and server sequence. Spatial indexes only for georeferenced geometries with explicit SRID.
| Table | Core fields |
|---|---|
| profiles | id, display_name, preferences |
| projects | id, owner_id, name, description, survey_type, crs_id, units, status |
| project_members | project_id, user_id, role |
| coordinate_systems | id, authority, epsg_code, definition, axis_order, units, datum |
| survey_points | id, project_id, point_number, easting, northing, elevation, description, source, accuracy, fix_status, observed_at |
| observations | id, project_id, station_id, target_id, horizontal_angle, vertical_angle, slope_distance, raw_payload |
| point_groups | id, project_id, name, color |
| point_group_members | group_id, point_id |
| layers | id, project_id, name, type, visibility, style |
| features | id, project_id, layer_id, geometry_type, properties |
| feature_vertices | feature_id, point_id, ring_index, vertex_order |
| lots | id, project_id, feature_id, lot_number, parent_lot_id |
| traverses | id, project_id, name, traverse_type, start_point_id, end_point_id |
| traverse_legs | id, traverse_id, sequence, from_point_id, to_point_id, distance, azimuth |
| adjustment_runs | id, traverse_id, method, input_snapshot, closure_error, precision |
| adjusted_points | id, adjustment_run_id, original_point_id, easting, northing, elevation |
| calculation_runs | id, project_id, method, inputs, outputs, engine_version, warnings |
| import_batches | id, project_id, filename, format, mapping, source_crs, status |
| attachments | id, project_id, storage_path, file_type, checksum |
| reports | id, project_id, report_type, input_revision, settings |
| validation_issues | id, project_id, entity_id, severity, issue_code |
| change_log | id, project_id, server_sequence, entity_type, entity_id, operation |
| applied_mutations | mutation_id, user_id, applied_revision |
Local Dexie mirrors core entities plus sync_outbox, sync_state, sync_conflicts, local_settings, local_files, undo_history, device_metadata. Define versioned migrations before implementation. Geographic data requires explicit longitude/latitude representation; do not store degrees as projected meters. Canonical vertices and derived geometry must stay consistent. Schema is logical, not executable SQL.

## Implemented local storage

Dexie schema versions 1–5 retain appearance settings, local projects, canonical working points, immutable original point submissions, layers and shapes, undo history, immutable traverse runs, original import files, and account-scoped cloud drafts and outbox entries. Existing projects use a local grid. New project records can store an explicit supported projected EPSG code and use metres. The CRS and units are locked after saving coordinates, raw observations, or a traverse. Geographic imports retain source longitude and latitude separately from the working eastings and northings. Plot vertices may reference an existing point or carry draft coordinates.

Point edits check a revision token, enforce unique point IDs within the project, and validate affected draft shapes in the same transaction. Undo and redo update working records and keep raw submissions and imported files. Source file and row data commit atomically. Restore creates a new project and remaps its references. Guest and shared cloud projects use separate storage paths.
