#!/usr/bin/env bun
/**
 * OSM -> Bushaltestellen (GeoJSON Lines) fuer capercailye; generische OSM-Quelle fuer Laenderprofile ohne (oder mit nur
 * regionalem) GTFS. Regeln: siehe transit/README.md, Abschnitt "OSM-Haltestellen".
 *
 * Aufruf (build.sh bereitet die beiden GeoJSON-Dateien mit osmium vor):
 *   bun transit/osmstops.ts --boundaries <grenzen.geojson> --stops <haltestellen.geojsonseq> --iso AT --out <datei.geojsonl>
 *       [--region-level 4] [--gtfs-regions AT-9,AT-1] [--regions-out <gebiete.geojson>] [--merge-m 75] [--stats <datei.json>]
 *
 * --boundaries: Grenzrelationen mit ISO3166-1:alpha2 bzw. ISO3166-2 (Polygone); das Landespolygon (ISO3166-1:alpha2 = --iso)
 *   ist der Landesfilter, Regionen sind die Relationen mit ISO3166-2 <iso>-* und admin_level = --region-level.
 * --gtfs-regions: Regionen (ISO3166-2), die per GTFS bedient werden; dort entfallen OSM-Haltestellen. --regions-out schreibt deren
 *   Gebiete (GeoJSON) fuer busstops.ts --regions.
 */
import { createWriteStream, writeFileSync } from "node:fs";
import { Area, M_PER_DEG, cmp, mergeNearby } from "./geo.ts";

const args = new Map<string, string>();
for (let i = 2; i < process.argv.length; i += 2) args.set(process.argv[i]!.replace(/^--/, ""), process.argv[i + 1] ?? "");
const need = (k: string) => args.get(k) || (() => { throw new Error(`--${k} fehlt`); })();
const ISO = need("iso");
const REGION_LEVEL = args.get("region-level") ?? "4";
const GTFS_REGIONS = new Set((args.get("gtfs-regions") ?? "").split(",").filter(Boolean));
const MERGE_M = Number(args.get("merge-m") ?? 75);
const DEDUP_M = 50; // gleicher Name (oder beide ohne Namen: 20 m) innerhalb dieser Meter = dieselbe Haltestelle
const out = args.get("out");
if (!out && !args.get("stats")) throw new Error("--out fehlt");

// ---------------------------------------------------------------- Grenzen
const boundaries = (await Bun.file(need("boundaries")).json()).features as { properties: Record<string, string>; geometry: any }[];
const countryF = boundaries.find((f) => f.properties["ISO3166-1:alpha2"] === ISO && f.properties.admin_level === "2");
if (!countryF) throw new Error(`keine Landesgrenze (ISO3166-1:alpha2=${ISO}, admin_level=2) in den Grenzen`);
const country = new Area(countryF.geometry);
const regionFs = boundaries.filter((f) => (f.properties["ISO3166-2"] ?? "").startsWith(`${ISO}-`) && f.properties.admin_level === REGION_LEVEL);
const regions = regionFs.map((f) => ({ iso: f.properties["ISO3166-2"]!, name: f.properties.name ?? "", area: new Area(f.geometry) }));
for (const g of GTFS_REGIONS) if (!regions.some((r) => r.iso === g)) throw new Error(`--gtfs-regions: Region ${g} nicht gefunden`);
if (args.get("regions-out")) {
  const feats = regionFs.filter((f) => GTFS_REGIONS.has(f.properties["ISO3166-2"]!));
  writeFileSync(args.get("regions-out")!, JSON.stringify({ type: "FeatureCollection", features: feats }));
}
const regionOf = (lon: number, lat: number) => regions.find((r) => r.area.contains(lon, lat))?.iso ?? "";

// ---------------------------------------------------------------- Haltestellen lesen
type Item = { lat: number; lon: number; name: string; prio: number; region: string; id: string };
const items: Item[] = [];
const ex = { noBusTag: 0, busNo: 0, lifecycle: 0, outsideCountry: 0, inGtfsRegion: 0 };
let read = 0, inCountryBbox = 0;
const LIFECYCLE = /^(disused|abandoned|razed|removed|demolished|was|proposed|construction|not)(:|$)/;
const nodesOf = (c: any): [number, number][] => (typeof c[0] === "number" ? [c as [number, number]] : (c as any[]).flatMap(nodesOf));
const dec = new TextDecoder();
async function* records(path: string): AsyncGenerator<any> {
  let rest = "";
  for await (const chunk of Bun.file(path).stream()) {
    rest += dec.decode(chunk, { stream: true });
    let start = 0;
    for (;;) {
      const nl = rest.indexOf("\n", start);
      if (nl < 0) break;
      const l = rest.slice(start, nl).replace(/^\x1e/, "");
      start = nl + 1;
      if (l) yield JSON.parse(l);
    }
    rest = rest.slice(start);
  }
  if (rest.trim()) yield JSON.parse(rest.replace(/^\x1e/, ""));
}
for await (const f of records(need("stops"))) {
  read++;
  const p = f.properties as Record<string, string>;
  const pts = nodesOf(f.geometry.coordinates);
  let minLon = 999, maxLon = -999, minLat = 99, maxLat = -99;
  for (const [x, y] of pts) { minLon = Math.min(minLon, x); maxLon = Math.max(maxLon, x); minLat = Math.min(minLat, y); maxLat = Math.max(maxLat, y); }
  const lon = (minLon + maxLon) / 2, lat = (minLat + maxLat) / 2;
  if (lon < country.minLon || lon > country.maxLon || lat < country.minLat || lat > country.maxLat) continue; // billiger Vorfilter fuer andere Laender in der PBF
  inCountryBbox++;
  // Bushaltestelle: highway=bus_stop, oder public_transport=platform|stop_position mit bus=yes
  const isStop = p.highway === "bus_stop";
  const isPt = (p.public_transport === "platform" || p.public_transport === "stop_position") && p.bus === "yes";
  if (!isStop && !isPt) { if (p.public_transport === "platform" || p.public_transport === "stop_position") ex.noBusTag++; continue; }
  if (p.bus === "no") { ex.busNo++; continue; }
  if (p.disused === "yes" || p.abandoned === "yes" || Object.keys(p).some((k) => LIFECYCLE.test(k))) { ex.lifecycle++; continue; }
  if (!country.contains(lon, lat)) { ex.outsideCountry++; continue; }
  const region = regionOf(lon, lat);
  if (GTFS_REGIONS.has(region)) { ex.inGtfsRegion++; continue; }
  items.push({ lat, lon, name: (p.name || p.official_name || "").trim(), prio: isStop ? (p.public_transport === "stop_position" ? 2 : 3) : p.public_transport === "platform" ? 2 : 1, region, id: String(f.id ?? "") });
}
console.error(`OSM-Objekte gelesen: ${read}, im Landes-Umring: ${inCountryBbox}; Haltestellen-Kandidaten: ${items.length}; ausgeschlossen: ${JSON.stringify(ex)}`);

// ---------------------------------------------------------------- Deduplizieren (Mast, Bahnsteig, Halteposition derselben Haltestelle)
const par = items.map((_, i) => i);
const find = (i: number): number => { while (par[i] !== i) { par[i] = par[par[i]!]!; i = par[i]!; } return i; };
const cell = 0.0006; // ~ 67 m in Breite; Laenge grosszuegig
const grid = new Map<string, number[]>();
const dist = (a: Item, b: Item) => Math.hypot((a.lat - b.lat) * M_PER_DEG, (a.lon - b.lon) * M_PER_DEG * Math.cos(((a.lat + b.lat) / 2) * Math.PI / 180));
items.forEach((it, i) => {
  const cx = Math.floor(it.lon / (cell * 1.8)), cy = Math.floor(it.lat / cell);
  const nm = it.name.toLowerCase();
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    for (const j of grid.get(`${cx + dx},${cy + dy}`) ?? []) {
      const o = items[j]!;
      if (o.name.toLowerCase() !== nm) continue;
      if (dist(it, o) <= (nm ? DEDUP_M : 20)) par[find(i)] = find(j);
    }
  }
  const k = `${cx},${cy}`;
  const a = grid.get(k);
  if (a) a.push(i); else grid.set(k, [i]);
});
const best = new Map<number, Item>();
const order = (a: Item, b: Item) => b.prio - a.prio || cmp(!!b.name, !!a.name) || cmp(a.name, b.name) || cmp(a.lon, b.lon) || cmp(a.lat, b.lat) || cmp(a.id, b.id);
items.forEach((it, i) => {
  const r = find(i);
  const cur = best.get(r);
  if (!cur || order(it, cur) < 0) best.set(r, it);
});
const deduped = [...best.values()];
console.error(`nach Zusammenfassen von Mast/Bahnsteig/Halteposition (gleicher Name <= ${DEDUP_M} m): ${deduped.length}`);

// ---------------------------------------------------------------- Benachbarte Haltestellen zusammenfassen (wie busstops.ts, Regel 9)
// Rangfolge: Name vorhanden vor ohne, dann Art (Mast vor Bahnsteig vor Halteposition), Name, Lage.
const rank = (a: Item, b: Item) => cmp(!!b.name, !!a.name) || b.prio - a.prio || cmp(a.name, b.name) || cmp(a.lon, b.lon) || cmp(a.lat, b.lat) || cmp(a.id, b.id);
const merged = mergeNearby(deduped, MERGE_M, rank);
console.error(`zusammengefasst (<= ${MERGE_M} m): ${deduped.length} -> ${merged.kept.length}; groesste Gruppe ${merged.largest.count} (${merged.largest.lead?.name})`);

if (out) {
  const w = createWriteStream(out);
  for (const s of merged.kept) {
    w.write(JSON.stringify({ type: "Feature", properties: { ...(s.name ? { name: s.name } : {}), src: "osm" }, geometry: { type: "Point", coordinates: [+s.lon.toFixed(6), +s.lat.toFixed(6)] } }) + "\n");
  }
  await new Promise<void>((r) => w.end(r));
}

const perRegion: Record<string, { name: string; stops: number; unnamed: number }> = {};
for (const r of regions) perRegion[r.iso] = { name: r.name, stops: 0, unnamed: 0 };
perRegion[""] = { name: "(keine Region)", stops: 0, unnamed: 0 };
for (const s of merged.kept) { const e = perRegion[s.region]!; e.stops++; if (!s.name) e.unnamed++; }
if (!perRegion[""]!.stops) delete perRegion[""];
const stats = {
  country: ISO, region_level: REGION_LEVEL, gtfsRegions: [...GTFS_REGIONS], mergeM: MERGE_M, dedupM: DEDUP_M,
  osmObjectsRead: read, osmObjectsInCountryBbox: inCountryBbox, excluded: ex,
  candidates: items.length, afterDedup: deduped.length, selectedAfterMerge: merged.kept.length, largestMergedGroup: { count: merged.largest.count, name: merged.largest.lead?.name ?? "" },
  unnamed: merged.kept.filter((s) => !s.name).length, perRegion,
};
if (args.get("stats")) writeFileSync(args.get("stats")!, JSON.stringify({ osm: stats }, null, 2) + "\n");
