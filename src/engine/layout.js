// The building's fixed measurements, in metres. x runs along the street,
// y is up, z points at the viewer (0 = the facade, negative = into the building).
export const FLOORS = 8;
export const APT = { w: 5.2, h: 2.9, d: 4.4 };
export const FLOOR_H = 3.3;
export const LOBBY_H = 4.2;
export const STAIR_W = 3.4;
export const WALL = 0.3;
export const CORRIDOR_Z = -(APT.d + 1.0);

// Left to right as seen from the street. The stairwell has a tall window,
// so anyone changing floors can be seen doing it.
export const COLUMNS = ['A', 'B', 'stairs', 'C', 'D', 'E'];

const widths = COLUMNS.map((c) => (c === 'stairs' ? STAIR_W : APT.w));
export const WIDTH = widths.reduce((a, b) => a + b, 0) + WALL * (COLUMNS.length + 1);

const centres = {};
let cursor = -WIDTH / 2 + WALL;
COLUMNS.forEach((c, i) => {
  centres[c] = cursor + widths[i] / 2;
  cursor += widths[i] + WALL;
});
export const columnX = (c) => centres[c];

// Floor 0 is the lobby, 1-8 are apartments, 9 is the roof, -1 the basement.
export const floorY = (f) =>
  f < 0 ? -3.2 : f === 0 ? 0 : LOBBY_H + (f - 1) * FLOOR_H;
export const ROOF = FLOORS + 1;

export const APARTMENTS = [];
for (let f = 1; f <= FLOORS; f++)
  for (const c of COLUMNS) if (c !== 'stairs') APARTMENTS.push(`${f}${c}`);

export function parseApt(id) {
  const m = /^([1-8])([A-E])$/.exec(id);
  if (!m) throw new Error(`Unknown apartment "${id}"`);
  return { floor: +m[1], column: m[2] };
}

// Apartment-local origin: centre of the floor, on the facade line.
export function aptOrigin(id) {
  const { floor, column } = parseApt(id);
  return [columnX(column), floorY(floor), 0];
}
