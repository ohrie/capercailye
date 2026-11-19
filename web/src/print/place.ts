// Name of the largest settlement inside the drawn area, for the PDF file name and title.
//
// Read straight from the `place` layer of the z12 tiles (like waymarks/tiles.ts), independent of
// what MapLibre has loaded: the same area always gives the same name.
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import { archive } from "../waymarks/tiles";
import { type Area, areaCenter } from "./layout";

const TILE_ZOOM = 12;
/** An area that needs more tiles is not looked up (no name in the file). */
const MAX_TILES = 400;

export interface PlaceCandidate {
  name: string;
  kind: string;
  population?: number;
  lng: number;
  lat: number;
}

/** Only these count: hamlets, farms and field names never name a map. */
const KIND_RANK: Readonly<Record<string, number>> = { city: 3, town: 2, village: 1 };

function tileOf(lng: number, lat: number): [number, number] {
  const n = 2 ** TILE_ZOOM;
  const rad = (lat * Math.PI) / 180;
  const x = Math.floor(((lng + 180) / 360) * n);
  const y = Math.floor(((1 - Math.asinh(Math.tan(rad)) / Math.PI) / 2) * n);
  return [Math.min(n - 1, Math.max(0, x)), Math.min(n - 1, Math.max(0, y))];
}

/**
 * The best place inside `area`: highest population (unknown counts as 0), then city > town >
 * village, then the one nearest to the centre of the area. `undefined` if there is none.
 */
export function pickPlace(candidates: readonly PlaceCandidate[], area: Area): string | undefined {
  const [cx, cy] = areaCenter(area);
  const k = Math.cos((cy * Math.PI) / 180);
  const dist = (c: PlaceCandidate) => Math.hypot((c.lng - cx) * k, c.lat - cy);
  const inside = candidates.filter(
    (c) =>
      c.name !== "" &&
      c.kind in KIND_RANK &&
      c.lng >= area.west &&
      c.lng <= area.east &&
      c.lat >= area.south &&
      c.lat <= area.north,
  );
  inside.sort(
    (a, b) =>
      (b.population ?? 0) - (a.population ?? 0) ||
      (KIND_RANK[b.kind] ?? 0) - (KIND_RANK[a.kind] ?? 0) ||
      dist(a) - dist(b),
  );
  return inside[0]?.name;
}

/** Decodes the `place` points of one z12 tile. */
export function decodePlaces(
  data: ArrayBuffer | Uint8Array,
  tx: number,
  ty: number,
): PlaceCandidate[] {
  const layer = new VectorTile(new PbfReader(data)).layers["place"];
  const out: PlaceCandidate[] = [];
  if (!layer) return out;
  for (let i = 0; i < layer.length; i++) {
    const f = layer.feature(i);
    if (f.type !== 1) continue;
    const g = f.toGeoJSON(tx, ty, TILE_ZOOM).geometry;
    if (g.type !== "Point") continue;
    const population = Number(f.properties["population"]);
    out.push({
      name: String(f.properties["name"] ?? ""),
      kind: String(f.properties["kind"] ?? ""),
      population: Number.isFinite(population) ? population : undefined,
      lng: g.coordinates[0]!,
      lat: g.coordinates[1]!,
    });
  }
  return out;
}

/** Name of the largest settlement inside `area`; `undefined` if none or on any failure. */
export async function largestPlaceIn(pmtilesUrl: string, area: Area): Promise<string | undefined> {
  try {
    const [x0, y0] = tileOf(area.west, area.north);
    const [x1, y1] = tileOf(area.east, area.south);
    if ((x1 - x0 + 1) * (y1 - y0 + 1) > MAX_TILES) return undefined;
    const pm = archive(pmtilesUrl);
    const jobs: Promise<PlaceCandidate[]>[] = [];
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        jobs.push(
          pm.getZxy(TILE_ZOOM, tx, ty).then((res) => (res ? decodePlaces(res.data, tx, ty) : [])),
        );
      }
    }
    return pickPlace((await Promise.all(jobs)).flat(), area);
  } catch {
    return undefined;
  }
}
