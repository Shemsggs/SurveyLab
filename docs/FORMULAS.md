# Survey mathematics specification
Easting X, northing Y, azimuth clockwise from north. Radians internally, normalized degrees in UI. Preserve input precision, round display only. Planar formulas require compatible projected/local linear units; never use geographic degrees directly. Distinguish grid, ground, true and magnetic directions.
- dE=E2-E1; dN=N2-N1; D=hypot(dE,dN); Az=(atan2(dE,dN)*180/pi+360)%360. Zero distance has undefined azimuth. Quadrant bearings: NE=Az, SE=180-Az, SW=Az-180, NW=360-Az; cardinal directions separately.
- Forward: E2=E1+D*sin(Az); N2=N1+D*cos(Az), using radians. Midpoint=(P1+P2)/2.
- Shoelace area=abs(sum(Ei*Nnext-Enext*Ni))/2; close ring, validate topology, subtract holes, translate near origin before summation. Perimeter=sum leg lengths.
- Simple closed interior-angle traverse: expected sum=(n-2)*180 degrees; angular misclosure=observed-expected; equal-weight correction=-misclosure/n. Other observation conventions need explicit models.
- Leg latitude=dN=D*cos(Az), departure=dE=D*sin(Az). fE=sum(dE)-(Eend-Estart), fN analogous. Linear closure=hypot(fE,fN); relative precision=1:(sum D/closure), zero closure handled separately. Uncontrolled open traverses have no independently verified closure.
- Bowditch: CE=-fE*Di/sum(D), CN=-fN*Di/sum(D); adjusted components=observed+correction. Transit: CE=-fE*abs(dEi)/sum(abs(dE)), CN analogous. Reject zero denominators if correction required. Preserve raw observations; do not conceal unacceptable errors.
- Slope: S=hypot(Dh,dZ), grade=100*dZ/Dh, angle=atan2(dZ,Dh). Zenith angle Z: Dh=S*sin(Z), V=S*cos(Z); RL2=RL1+HI+V-HT. Handle zero run.
- Leveling: HI=RL+BS; next RL=HI-FS; sum BS-sum FS=last RL-first RL.
- Intersection via parametric vectors, distinguish parallel/coincident/segment cases; offsets via perpendicular unit vectors. Resection requires documented observation model and degeneracy checks.
- Earthwork linear triangular element: V=A*(h1+h2+h3)/3; split zero-crossing elements for separate cut/fill. Surface differences require compatible terrain and vertical datums. Contours via triangle edge interpolation; subdivision via robust clipping and area solving; reject invalid topology.
- Geographic distance/area: validated ellipsoidal inverse and polygon algorithms. Weighted least squares later, not a substitute for field checks.

## Phase 2 planar engine

The caller declares one local grid or supported projected CRS and its linear unit for all input points. Coordinates use easting and northing. Distances, offsets and perimeter are in the grid unit, and areas are in its square. Geographic coordinates use a separate calculation path.

- Length conversion supports millimetres, centimetres, metres, kilometres, international feet and legacy U.S. survey feet. Area conversion supports square metres, square kilometres, hectares, squares of both types of foot, and the international acre. The [NIST conversion factors](https://www.nist.gov/pml/us-surveyfoot/revised-unit-conversion-factors) distinguish the two feet.
- Azimuths are degrees clockwise from grid north, normalized to the interval from 0° inclusive to 360° exclusive. Coincident points return a null azimuth. DMS uses a separate sign, including for negative angles smaller than one degree. Bearings use either a cardinal direction or a quadrant angle strictly between 0° and 90°.
- Intersections distinguish infinite-line parallelism or coincidence, finite-segment disjointness or overlap, and a unique point. Overlap endpoints follow the first segment's direction. The solver rejects an estimated intersection if the absolute sine of the angle between the lines is below `1e-12`. Exact endpoint contacts can be returned directly. Chainage is signed from the first point along the baseline and positive offsets lie to its right. Offsets use the full baseline and can extend past either endpoint.
- Polygon rings may include a closing copy of their first vertex. The engine validates vertex and edge topology, rejects touching or nested holes, subtracts hole area and includes hole edges in total perimeter. Topology uses adaptive orientation predicates and pairwise edge checks. Large-ring performance remains unbenchmarked.
- Coordinates must be finite. For the floating-point predicates, every nonzero input coordinate must have magnitude between `1e-100` and `1e100`, inclusive. The engine returns unrounded double-precision values. The intersection threshold is a conditioning check. Test tolerances are numerical regression thresholds and carry no surveying accuracy guarantee.

## Traverse and advanced methods

- Traverse runs keep original input text and separate raw and adjusted coordinates. The closed interior-angle model reports an equal-weight correction independently of the input leg azimuths. Bowditch and Transit adjust grid components with endpoint control. Open traverses report unavailable closure.
- Draft subdivision supports convex exterior rings with parallel north–south or east–west cuts. Adjacent lots share computed cut endpoints. The engine checks individual and total area within `1e-8` relative tolerance. An optional minimum frontage applies to one selected parent edge. The proposal is rejected when any proposed lot misses that condition. Concave lot subdivision and holes remain open.
- Terrain preview triangulates elevated positions and rejects duplicate locations and collinear control. Users can select a boundary and breaklines when their segments are existing mesh edges. Boundary clipping keeps only the enclosed triangles. Cut and fill supports a horizontal plane or a second surface with identical horizontal controls. Confirm consistent units and vertical reference. General constrained edge insertion, unmatched surface controls and 3D remain open.
