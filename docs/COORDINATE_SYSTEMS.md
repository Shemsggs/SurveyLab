# CRS specification
Candidate definitions to verify against official EPSG registry before implementation: PRS92 geographic EPSG:4683; Philippines zones I-V EPSG:3121-3125; Luzon 1911 geographic EPSG:4253; WGS84 4326 (2D), 4979 (3D), UTM north 32601-32660 and south 32701-32760; Web Mercator 3857 display only. Local engineering grids and validated custom CRS. No automatic assumption of datum or zone.
Record source/target CRS, axis order, units, area of use, datum operation, epoch, vertical datum and expected accuracy. Reject unsupported operations and missing grids. Proj4js is not a universal datum engine; consider validated PROJ WASM later. Independent PROJ/QGIS fixtures must test selected operations, not just round trips. Local georeferencing needs known control, documented model and residual checks. Ellipsoidal vs orthometric height requires appropriate geoid model; grid vs ground requires appropriate scale corrections. No legal accuracy claim without independent professional review.

## Supported horizontal operations

- WGS 84 geographic coordinates and WGS 84 UTM north and south conversions use longitude/latitude and easting/northing, respectively. The converter checks the selected zone and hemisphere bounds.
- PRS92 geographic coordinates and Philippines zones I–V support conversions within PRS92. The registry recognizes Luzon 1911 geographic coordinates for validation. The converter blocks changes between WGS 84, PRS92 and Luzon 1911.
- The OpenLayers map uses Web Mercator for display and accepts local WGS 84 overlay previews. An optional OpenStreetMap basemap fetches tiles only after the user turns it on. [Tile policy](https://operations.osmfoundation.org/policies/tiles/)
- Guest projects can use a local grid or select a supported WGS 84 UTM or PRS92 Philippine zone. Project points in a projected CRS use easting and northing in metres. The project CRS and unit become fixed once coordinate records exist. WGS 84 UTM project points appear in the geographic map, and PRS92 project points appear in a native projected view.
- GeoJSON Point imports into WGS 84 UTM projects retain the source longitude, latitude and original file. Conversion is horizontal. Geographic heights remain in the source file.
- Transforming local points needs georeferencing control. Vertical and epoch transformations and custom CRS definitions remain open.

Eight reference locations came from the EPSG database and PROJ 9.8.1 through pyproj with the longitude/easting axis first. Tests use 1 mm per projected component and `1e-8` degrees per geographic component against those fixtures. [CRS tests](../tests/unit/crs.test.ts) · [PROJ projections](https://proj.org/en/stable/operations/projections/)
