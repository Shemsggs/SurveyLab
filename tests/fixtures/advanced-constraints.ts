// A 30 × 40 rectangle cut into three equal strips has 10 units of frontage
// per strip along its 30-unit south edge.
export const frontageFixture = {
  boundary: [
    { easting: 0, northing: 0 }, { easting: 30, northing: 0 },
    { easting: 30, northing: 40 }, { easting: 0, northing: 40 },
  ],
  edge: 0,
  count: 3,
  expectedLengths: [10, 10, 10],
}

// z = x over the triangle x >= 0, y >= 0, x + y <= 10.
// Above the comparison plane z = 5, the triangular area is 25/2 and
// mean excess height is 5/3. Total signed volume is -250/3.
export const constrainedVolumeFixture = {
  surface: [
    { easting: 0, northing: 0, elevation: 0 }, { easting: 10, northing: 0, elevation: 10 },
    { easting: 0, northing: 10, elevation: 0 },
  ],
  planeElevation: 5,
  cut: 125 / 6,
  fill: 625 / 6,
}
