// UTM <-> WGS84 (ETRS89 is the same within the accuracy of a printed map). Transverse Mercator
// with the Krüger series to third order in n: better than 1 mm inside a zone. Pure maths.

const A = 6378137;
const F = 1 / 298.257223563;
const K0 = 0.9996;
const FALSE_EASTING = 500000;
const FALSE_NORTHING_SOUTH = 10000000;

const N = F / (2 - F);
const RECT_A = (A / (1 + N)) * (1 + N ** 2 / 4 + N ** 4 / 64);
const ALPHA = [
  N / 2 - (2 / 3) * N ** 2 + (5 / 16) * N ** 3,
  (13 / 48) * N ** 2 - (3 / 5) * N ** 3,
  (61 / 240) * N ** 3,
] as const;
const BETA = [
  N / 2 - (2 / 3) * N ** 2 + (37 / 96) * N ** 3,
  (1 / 48) * N ** 2 + (1 / 15) * N ** 3,
  (17 / 480) * N ** 3,
] as const;
const DELTA = [
  2 * N - (2 / 3) * N ** 2 - 2 * N ** 3,
  (7 / 3) * N ** 2 - (8 / 5) * N ** 3,
  (56 / 15) * N ** 3,
] as const;
const E = (2 * Math.sqrt(N)) / (1 + N);

const rad = (deg: number) => (deg * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export interface UtmZone {
  zone: number;
  south: boolean;
}

export function zoneFor(lng: number): number {
  return Math.min(60, Math.max(1, Math.floor((lng + 180) / 6) + 1));
}

export function centralMeridian(zone: number): number {
  return zone * 6 - 183;
}

export function lngLatToUtm(lng: number, lat: number, z: UtmZone): [number, number] {
  const phi = rad(lat);
  const lambda = rad(lng - centralMeridian(z.zone));
  const t = Math.sinh(Math.atanh(Math.sin(phi)) - E * Math.atanh(E * Math.sin(phi)));
  const xi = Math.atan2(t, Math.cos(lambda));
  const eta = Math.atanh(Math.sin(lambda) / Math.sqrt(1 + t * t));
  let x = xi;
  let y = eta;
  ALPHA.forEach((a, i) => {
    const k = 2 * (i + 1);
    x += a * Math.sin(k * xi) * Math.cosh(k * eta);
    y += a * Math.cos(k * xi) * Math.sinh(k * eta);
  });
  return [FALSE_EASTING + K0 * RECT_A * y, (z.south ? FALSE_NORTHING_SOUTH : 0) + K0 * RECT_A * x];
}

export function utmToLngLat(easting: number, northing: number, z: UtmZone): [number, number] {
  const xi = (northing - (z.south ? FALSE_NORTHING_SOUTH : 0)) / (K0 * RECT_A);
  const eta = (easting - FALSE_EASTING) / (K0 * RECT_A);
  let x = xi;
  let y = eta;
  BETA.forEach((b, i) => {
    const k = 2 * (i + 1);
    x -= b * Math.sin(k * xi) * Math.cosh(k * eta);
    y -= b * Math.cos(k * xi) * Math.sinh(k * eta);
  });
  const chi = Math.asin(Math.sin(x) / Math.cosh(y));
  let phi = chi;
  DELTA.forEach((d, i) => {
    phi += d * Math.sin(2 * (i + 1) * chi);
  });
  return [centralMeridian(z.zone) + deg(Math.atan2(Math.sinh(y), Math.cos(x))), deg(phi)];
}

const BANDS = "CDEFGHJKLMNPQRSTUVWX";
const COLUMNS = ["STUVWXYZ", "ABCDEFGH", "JKLMNPQR"];
const ROWS = "ABCDEFGHJKLMNPQRSTUV";

/** Latitude band letter of the military grid (C..X, 8° each). */
export function latitudeBand(lat: number): string {
  return BANDS[Math.min(BANDS.length - 1, Math.max(0, Math.floor((lat + 80) / 8)))]!;
}

/** Letters of the 100 km square (UTMREF / MGRS). */
export function squareId(easting: number, northing: number, zone: number): string {
  const column = COLUMNS[zone % 3]![Math.floor(easting / 100000) - 1] ?? "?";
  const row = ROWS[(Math.floor(northing / 100000) + (zone % 2 === 0 ? 5 : 0)) % 20]!;
  return column + row;
}

/** UTMREF of a point with `digits` per axis (3 = 100 m, 4 = 10 m), e.g. "32U MU 140 172". */
export function utmRef(lng: number, lat: number, z: UtmZone, digits = 3): string {
  const [e, n] = lngLatToUtm(lng, lat, z);
  const part = (v: number) =>
    String(Math.floor((v % 100000) / 10 ** (5 - digits))).padStart(digits, "0");
  return `${z.zone}${latitudeBand(lat)} ${squareId(e, n, z.zone)} ${part(e)} ${part(n)}`;
}
