import { describe, expect, test } from "bun:test";
import { mmToLngLat } from "../placement/geo";
import {
  clipSegment,
  DEFAULT_GRID,
  epsgCode,
  gridInfo,
  formatGridValue,
  gridSpacing,
  type GridSettings,
  gridZone,
  sanitizeGrid,
  sheetGrid,
} from "./grid";
import { computeLayout, defaultArea } from "./layout";
import { lngLatToUtm } from "./utm";

const layout = computeLayout({
  mode: "scale",
  scale: 25000,
  pages: 1,
  orientation: "portrait",
  area: defaultArea([7.85, 48.0], "portrait", 25000),
});
const sheet = layout.sheets[0]!;
const zone = gridZone("auto", layout.center);
const build = (patch: Partial<GridSettings> = {}) =>
  sheetGrid({
    sheet,
    zoom: layout.zoom,
    scale: layout.scale,
    zone,
    settings: { ...DEFAULT_GRID, enabled: true, ...patch },
  });
const inField = ([x, y]: [number, number]) => {
  const f = sheet.fieldMm;
  return x >= f.minX - 1e-6 && x <= f.maxX + 1e-6 && y >= f.minY - 1e-6 && y <= f.maxY + 1e-6;
};

describe("grid settings", () => {
  test("spacing: automatic is 1 km, too dense is widened", () => {
    expect(gridSpacing("auto", 25000)).toBe(1000);
    expect(gridSpacing("100", 15000)).toBe(100);
    expect(gridSpacing("100", 50000)).toBe(200);
  });

  test("stored settings: unknown keys and invalid values fall back", () => {
    const s = sanitizeGrid({ color: "red", width: 99, spacing: "7", opacity: 50, x: 1 });
    expect(s).toEqual({ ...DEFAULT_GRID, opacity: 50 });
    expect(sanitizeGrid(null)).toEqual(DEFAULT_GRID);
  });

  test("number formats", () => {
    expect(formatGridValue(412000, "map", 1000)).toEqual({ prefix: "4", main: "12" });
    expect(formatGridValue(5316500, "map", 500)).toEqual({ prefix: "53", main: "16.5" });
    expect(formatGridValue(412000, "km", 1000)).toEqual({ prefix: "", main: "412" });
    expect(formatGridValue(412000, "m", 1000)).toEqual({ prefix: "", main: "412000" });
  });

  test("EPSG code and margin line", () => {
    expect(epsgCode({ zone: 32, south: false })).toEqual({ code: 25832, datum: "ETRS89" });
    expect(epsgCode({ zone: 60, south: false })).toEqual({ code: 32660, datum: "WGS 84" });
    expect(epsgCode({ zone: 33, south: true })).toEqual({ code: 32733, datum: "WGS 84" });
    const info = gridInfo(layout, sheet.center, zone, DEFAULT_GRID);
    expect(info).toMatchObject({ square: "MU", spacing: 1000, epsg: 25832 });
    expect(info.example).toMatch(/^32[TU] MU \d{3} \d{3}$/);
  });

  test("clipping", () => {
    const r = { minX: 0, minY: 0, maxX: 10, maxY: 10 };
    expect(clipSegment([-5, 5], [15, 5], r)).toEqual([
      [0, 5],
      [10, 5],
    ]);
    expect(clipSegment([-5, -5], [-1, 20], r)).toBeNull();
  });
});

describe("sheetGrid", () => {
  test("every line lies in the field and on a full kilometre", () => {
    const { lines } = build({ boldTenKm: false, ticks: "0" });
    // 194 × 270 mm at 1:25 000 are about 4.9 × 6.7 km.
    expect(lines.length).toBeGreaterThanOrEqual(10);
    expect(lines.length).toBeLessThanOrEqual(13);
    for (const line of lines) {
      expect(line.points.every(inField)).toBe(true);
      const utm = line.points.map((p) => lngLatToUtm(...mmToLngLat(...p, layout.zoom), zone));
      const off = (axis: 0 | 1) =>
        Math.max(...utm.map((p) => Math.abs(p[axis] - Math.round(p[axis] / 1000) * 1000)));
      expect(Math.min(off(0), off(1))).toBeLessThan(0.5);
    }
  });

  test("labels: sides can be switched off, outside labels leave the field", () => {
    expect(build({ labels: false }).labels).toEqual([]);
    const top = build({ labelBottom: false, labelLeft: false, labelRight: false }).labels;
    expect(top.length).toBeGreaterThan(2);
    expect(top.every((l) => l.side === "top" && l.y > sheet.fieldMm.minY)).toBe(true);
    const outside = build({ placement: "outside" }).labels;
    expect(outside.filter((l) => l.side === "top").every((l) => l.y < sheet.fieldMm.minY)).toBe(
      true,
    );
    expect(outside.filter((l) => l.side === "bottom").every((l) => l.y > sheet.printMm.maxY)).toBe(
      true,
    );
  });

  test("crosses, frame marks and ticks stay in the field", () => {
    for (const patch of [{ style: "crosses" }, { style: "edges" }, { ticks: "100" }] as const) {
      const { lines } = build(patch);
      expect(lines.length).toBeGreaterThan(8);
      expect(lines.every((l) => l.points.every(inField))).toBe(true);
    }
    expect(build({ labelInterior: true }).labels.some((l) => l.side === "interior")).toBe(true);
  });
});
