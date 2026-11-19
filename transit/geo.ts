// Gemeinsame Geometrie-Helfer fuer busstops.ts (GTFS) und osmstops.ts (OSM). Siehe transit/README.md.

export const M_PER_DEG = 111320;
const cmp = <T>(a: T, b: T) => (a < b ? -1 : a > b ? 1 : 0);
export { cmp };

type Pos = [number, number];
/** Gebiet aus (Multi-)Polygon-Ringen mit Streifenindex: Punkt-im-Polygon (gerade-ungerade) ohne alle Kanten zu pruefen. */
export class Area {
  minLon = 999; maxLon = -999; minLat = 99; maxLat = -99;
  private edges: Float64Array; // x1 y1 x2 y2 je Kante
  private strips: Int32Array[] = [];
  private h: number;
  constructor(geometry: { type: string; coordinates: any }) {
    const rings: Pos[][] = [];
    if (geometry.type === "Polygon") rings.push(...(geometry.coordinates as Pos[][]));
    else if (geometry.type === "MultiPolygon") for (const p of geometry.coordinates as Pos[][][]) rings.push(...p);
    else throw new Error(`Geometrie ${geometry.type} ist kein Gebiet`);
    let n = 0;
    for (const r of rings) {
      n += r.length - 1;
      for (const [x, y] of r) { this.minLon = Math.min(this.minLon, x); this.maxLon = Math.max(this.maxLon, x); this.minLat = Math.min(this.minLat, y); this.maxLat = Math.max(this.maxLat, y); }
    }
    this.edges = new Float64Array(n * 4);
    const N = 1024;
    this.h = (this.maxLat - this.minLat) / N || 1;
    const lists: number[][] = Array.from({ length: N }, () => []);
    let e = 0;
    for (const r of rings) {
      for (let i = 0; i + 1 < r.length; i++, e++) {
        const [x1, y1] = r[i]!, [x2, y2] = r[i + 1]!;
        this.edges.set([x1, y1, x2, y2], e * 4);
        const a = Math.max(0, Math.min(N - 1, Math.floor((Math.min(y1, y2) - this.minLat) / this.h)));
        const b = Math.max(0, Math.min(N - 1, Math.floor((Math.max(y1, y2) - this.minLat) / this.h)));
        for (let s = a; s <= b; s++) lists[s]!.push(e);
      }
    }
    this.strips = lists.map((l) => Int32Array.from(l));
  }
  contains(lon: number, lat: number): boolean {
    if (lon < this.minLon || lon > this.maxLon || lat < this.minLat || lat > this.maxLat) return false;
    const s = Math.min(this.strips.length - 1, Math.floor((lat - this.minLat) / this.h));
    let inside = false;
    const E = this.edges;
    for (const e of this.strips[s]!) {
      const x1 = E[e * 4]!, y1 = E[e * 4 + 1]!, x2 = E[e * 4 + 2]!, y2 = E[e * 4 + 3]!;
      if ((y1 > lat) !== (y2 > lat) && lon < x1 + ((lat - y1) * (x2 - x1)) / (y2 - y1)) inside = !inside;
    }
    return inside;
  }
}

/** Leader-Zusammenfassung (rein, deterministisch): `order` ist die Rangfolge; der Beste nimmt alle freien im Umkreis von SICH SELBST (keine Ketten). */
export function mergeNearby<T extends { lat: number; lon: number }>(list: readonly T[], radiusM: number, order: (a: T, b: T) => number): { kept: T[]; largest: { count: number; lead: T | undefined } } {
  const sorted = [...list].sort(order);
  if (radiusM <= 0) return { kept: sorted, largest: { count: 1, lead: sorted[0] } };
  const cell = radiusM / M_PER_DEG; // Zellgroesse in Grad (Breite); Laenge grosszuegig (cos >= 0.56 in Europa bis 56 Grad)
  const cellLon = cell * 1.8;
  const grid = new Map<string, number[]>();
  sorted.forEach((s, i) => {
    const k = `${Math.floor(s.lon / cellLon)},${Math.floor(s.lat / cell)}`;
    let a = grid.get(k);
    if (!a) grid.set(k, (a = []));
    a.push(i);
  });
  const geoDist = (a: T, b: T) => {
    const dy = (a.lat - b.lat) * M_PER_DEG;
    const dx = (a.lon - b.lon) * M_PER_DEG * Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180);
    return Math.hypot(dx, dy);
  };
  const taken = new Array<boolean>(sorted.length).fill(false);
  const kept: T[] = [];
  let largest: { count: number; lead: T | undefined } = { count: 0, lead: undefined };
  for (let i = 0; i < sorted.length; i++) {
    if (taken[i]) continue;
    taken[i] = true;
    const lead = sorted[i]!;
    let count = 1;
    const cx = Math.floor(lead.lon / cellLon), cy = Math.floor(lead.lat / cell);
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      for (const j of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
        if (!taken[j] && geoDist(lead, sorted[j]!) <= radiusM) { taken[j] = true; count++; }
      }
    }
    if (count > largest.count) largest = { count, lead };
    kept.push(lead);
  }
  return { kept, largest };
}
