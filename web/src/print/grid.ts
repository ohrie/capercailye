// UTM grid of one sheet: settings and geometry in global paper mm (placement/geo.ts). Pure; the
// PDF (grid-pdf.ts) and the preview (grid-overlay.ts) draw the same result.
import { lngLatToMm, mmToLngLat, type RectMm } from "../placement/geo";
import type { Sheet, SheetLayout } from "./layout";
import {
  latitudeBand,
  lngLatToUtm,
  squareId,
  utmRef,
  utmToLngLat,
  type UtmZone,
  zoneFor,
} from "./utm";

export const GRID_CHOICES = {
  zone: ["auto", "31", "32", "33", "34"],
  spacing: ["auto", "100", "200", "500", "1000", "2000", "5000", "10000"],
  style: ["lines", "crosses", "edges"],
  dash: ["solid", "dashed", "dotted"],
  ticks: ["0", "100", "200", "500"],
  format: ["map", "km", "m"],
  placement: ["inside", "outside"],
} as const;

export const GRID_RANGES = {
  width: { min: 0.05, max: 1, step: 0.05 },
  opacity: { min: 10, max: 100, step: 5 },
  fontSize: { min: 4, max: 14, step: 0.5 },
  crossSize: { min: 1, max: 10, step: 0.5 },
} as const;

type Choice<K extends keyof typeof GRID_CHOICES> = (typeof GRID_CHOICES)[K][number];

export interface GridSettings {
  enabled: boolean;
  zone: Choice<"zone">;
  spacing: Choice<"spacing">;
  style: Choice<"style">;
  color: string;
  /** Line width in mm. */
  width: number;
  /** Percent. */
  opacity: number;
  dash: Choice<"dash">;
  /** Arm length of the crosses in mm (style "crosses"). */
  crossSize: number;
  /** Full 10 km lines twice as wide. */
  boldTenKm: boolean;
  /** Subdivision marks on the frame, metres ("0" = none). */
  ticks: Choice<"ticks">;
  labels: boolean;
  format: Choice<"format">;
  placement: Choice<"placement">;
  labelTop: boolean;
  labelBottom: boolean;
  labelLeft: boolean;
  labelRight: boolean;
  /** Extra labels along the lines inside the map. */
  labelInterior: boolean;
  /** "E" / "N" behind the numbers. */
  axisLetters: boolean;
  /** Font size in pt. */
  fontSize: number;
  bold: boolean;
  labelColor: string;
  halo: boolean;
  /** Zone, 100 km square, datum, EPSG code and a reading example in the top margin. */
  info: boolean;
}

export const DEFAULT_GRID: GridSettings = {
  enabled: false,
  zone: "auto",
  spacing: "auto",
  style: "lines",
  color: "#1a4fa0",
  width: 0.15,
  opacity: 80,
  dash: "solid",
  crossSize: 4,
  boldTenKm: true,
  ticks: "100",
  labels: true,
  format: "map",
  placement: "inside",
  labelTop: true,
  labelBottom: true,
  labelLeft: true,
  labelRight: true,
  labelInterior: false,
  axisLetters: false,
  fontSize: 7,
  bold: true,
  labelColor: "#1a4fa0",
  halo: true,
  info: true,
};

/** Takes over only known keys with valid values (for stored settings). */
export function sanitizeGrid(input: unknown): GridSettings {
  const out: Record<string, unknown> = { ...DEFAULT_GRID };
  if (typeof input !== "object" || input === null) return out as unknown as GridSettings;
  for (const [key, fallback] of Object.entries(DEFAULT_GRID)) {
    const v = (input as Record<string, unknown>)[key];
    if (typeof v !== typeof fallback) continue;
    if (key in GRID_CHOICES) {
      const choices: readonly string[] = GRID_CHOICES[key as keyof typeof GRID_CHOICES];
      if (!choices.includes(v as string)) continue;
    } else if (key in GRID_RANGES) {
      const { min, max } = GRID_RANGES[key as keyof typeof GRID_RANGES];
      if (!((v as number) >= min && (v as number) <= max)) continue;
    } else if (typeof v === "string" && !/^#[0-9a-f]{6}$/i.test(v)) {
      continue;
    }
    out[key] = v;
  }
  return out as unknown as GridSettings;
}

/** Closer lines than this on paper are not drawn; the next spacing is used. */
export const MIN_LINE_DISTANCE_MM = 4;
const SPACINGS_M = [100, 200, 500, 1000, 2000, 5000, 10000];
/** Lines are polylines with a point at least every so many mm (they curve slightly). */
const SEGMENT_MM = 10;

/** Grid spacing in metres. "auto": 1 km, as on topographic maps up to 1:50 000. */
export function gridSpacing(setting: GridSettings["spacing"], scale: number): number {
  const wanted = setting === "auto" ? 1000 : Number(setting);
  const min = (MIN_LINE_DISTANCE_MM * scale) / 1000;
  return wanted >= min ? wanted : (SPACINGS_M.find((s) => s >= min) ?? 10000);
}

/** One zone for the whole layout, taken at its centre unless forced. */
export function gridZone(
  setting: GridSettings["zone"],
  center: readonly [number, number],
): UtmZone {
  return { zone: setting === "auto" ? zoneFor(center[0]) : Number(setting), south: center[1] < 0 };
}

/**
 * EPSG code of a UTM zone: ETRS89 (258xx) where it is defined, the zones 28 to 38 of the northern
 * hemisphere, otherwise WGS 84 (326xx / 327xx). On a printed map both are the same.
 */
export function epsgCode({ zone, south }: UtmZone): { code: number; datum: "ETRS89" | "WGS 84" } {
  if (!south && zone >= 28 && zone <= 38) return { code: 25800 + zone, datum: "ETRS89" };
  return { code: (south ? 32700 : 32600) + zone, datum: "WGS 84" };
}

export type Point = [number, number];

export type Side = "top" | "bottom" | "left" | "right";

export interface LabelText {
  /** Small leading digits (format "map": hundreds of kilometres). */
  prefix: string;
  main: string;
  suffix: string;
}

export interface GridLabel extends LabelText {
  /** Centre of the label. */
  x: number;
  y: number;
  side: Side | "interior";
}

export interface GridLine {
  points: Point[];
  widthMm: number;
  /** Frame ticks and crosses are always solid. */
  solid: boolean;
}

export interface SheetGrid {
  lines: GridLine[];
  labels: GridLabel[];
}

/** "412000" in the chosen format. */
export function formatGridValue(
  value: number,
  format: GridSettings["format"],
  spacing: number,
): Omit<LabelText, "suffix"> {
  const v = Math.round(value);
  if (format === "m") return { prefix: "", main: String(v) };
  const km = v / 1000;
  const digits = spacing < 1000 ? 1 : 0;
  if (format === "km") return { prefix: "", main: km.toFixed(digits) };
  const hundreds = Math.floor(km / 100);
  const rest = km - hundreds * 100;
  return {
    prefix: String(hundreds),
    main: rest.toFixed(digits).padStart(digits ? 4 : 2, "0"),
  };
}

/** Part of the segment a-b inside the rectangle (Liang-Barsky), or null. */
export function clipSegment(a: Point, b: Point, r: RectMm): [Point, Point] | null {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  let t0 = 0;
  let t1 = 1;
  for (const [p, q] of [
    [-dx, a[0] - r.minX],
    [dx, r.maxX - a[0]],
    [-dy, a[1] - r.minY],
    [dy, r.maxY - a[1]],
  ] as const) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 > t1) return null;
  }
  return [
    [a[0] + t0 * dx, a[1] + t0 * dy],
    [a[0] + t1 * dx, a[1] + t1 * dy],
  ];
}

function clipLine(points: readonly Point[], r: RectMm): Point[] {
  const out: Point[] = [];
  for (let i = 1; i < points.length; i++) {
    const c = clipSegment(points[i - 1]!, points[i]!, r);
    if (!c) continue;
    if (out.length === 0) out.push(c[0]);
    out.push(c[1]);
  }
  return out;
}

interface Range {
  minE: number;
  maxE: number;
  minN: number;
  maxN: number;
}

function utmRange(r: RectMm, zoom: number, zone: UtmZone): Range {
  const range: Range = { minE: Infinity, maxE: -Infinity, minN: Infinity, maxN: -Infinity };
  for (let i = 0; i <= 8; i++) {
    const x = r.minX + ((r.maxX - r.minX) * i) / 8;
    const y = r.minY + ((r.maxY - r.minY) * i) / 8;
    for (const [px, py] of [
      [x, r.minY],
      [x, r.maxY],
      [r.minX, y],
      [r.maxX, y],
    ] as const) {
      const [e, n] = lngLatToUtm(...mmToLngLat(px, py, zoom), zone);
      range.minE = Math.min(range.minE, e);
      range.maxE = Math.max(range.maxE, e);
      range.minN = Math.min(range.minN, n);
      range.maxN = Math.max(range.maxN, n);
    }
  }
  return range;
}

function multiples(min: number, max: number, step: number): number[] {
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max; v += step) out.push(v);
  return out;
}

/** Tick length on the frame in mm. */
const TICK_MM = 1.5;
/** Distance of labels from the frame, mm. */
const LABEL_GAP_MM = 0.8;
/** Outside labels keep this distance from an edge centre with a neighbour marker. */
const NEIGHBOUR_CLEAR_MM = 6;
const PT_MM = 25.4 / 72;

export interface GridRequest {
  sheet: Pick<Sheet, "fieldMm" | "printMm" | "neighbours">;
  zoom: number;
  scale: number;
  zone: UtmZone;
  settings: GridSettings;
}

export function sheetGrid({ sheet, zoom, scale, zone, settings }: GridRequest): SheetGrid {
  const field = sheet.fieldMm;
  const spacing = gridSpacing(settings.spacing, scale);
  const range = utmRange(field, zoom, zone);
  const project = (e: number, n: number): Point => lngLatToMm(...utmToLngLat(e, n, zone), zoom);

  const lines: GridLine[] = [];
  const labels: GridLabel[] = [];
  const textMm = settings.fontSize * PT_MM;

  const addLabel = (
    axis: "e" | "n",
    value: number,
    x: number,
    y: number,
    side: Side | "interior",
  ) =>
    labels.push({
      ...formatGridValue(value, settings.format, spacing),
      suffix: settings.axisLetters ? (axis === "e" ? " E" : " N") : "",
      x,
      y,
      side,
    });

  /** Label where a line leaves the field at `p` on `side`. */
  const edgeLabel = (axis: "e" | "n", value: number, p: Point, side: Side) => {
    const enabled = {
      top: settings.labelTop,
      bottom: settings.labelBottom,
      left: settings.labelLeft,
      right: settings.labelRight,
    }[side];
    if (!settings.labels || !enabled) return;
    const horizontal = side === "top" || side === "bottom";
    const chars = settings.format === "m" ? 7 : 4;
    const halfWidth = (textMm * 0.6 * (chars + (settings.axisLetters ? 2 : 0))) / 2;
    const half = horizontal ? halfWidth : textMm / 2;
    const along = horizontal ? p[0] : p[1];
    const lo = horizontal ? field.minX : field.minY;
    const hi = horizontal ? field.maxX : field.maxY;
    const outside = settings.placement === "outside";
    // Inside labels stay clear of the corner, where the labels of the other axis sit.
    const corner = outside ? half : horizontal ? halfWidth * 2 + 1 : textMm + 2;
    if (along - lo < corner || hi - along < corner) return;
    if (
      outside &&
      sheet.neighbours[side] !== undefined &&
      Math.abs(along - (lo + hi) / 2) < NEIGHBOUR_CLEAR_MM + half
    ) {
      return;
    }
    const dy = textMm / 2 + LABEL_GAP_MM;
    const dx = halfWidth + LABEL_GAP_MM;
    // Outside, "bottom" is below the legend strip.
    const [x, y] = {
      top: [p[0], field.minY + (outside ? -dy : dy)],
      bottom: [p[0], outside ? sheet.printMm.maxY + dy : field.maxY - dy],
      left: [field.minX + (outside ? -dx : dx), p[1]],
      right: [field.maxX + (outside ? dx : -dx), p[1]],
    }[side] as Point;
    // The side margins are only 8 mm: shift outside labels so they stay close to the frame.
    const room = 7;
    const cx =
      outside && !horizontal
        ? Math.min(field.maxX + room - halfWidth, Math.max(field.minX - room + halfWidth, x))
        : x;
    addLabel(axis, value, cx, y, side);
  };

  const axis = (
    kind: "e" | "n",
    values: number[],
    at: (value: number, other: number) => Point,
    from: number,
    to: number,
  ) => {
    const steps = Math.max(2, Math.ceil(((to - from) * 1000) / scale / SEGMENT_MM));
    for (const value of values) {
      const pad = (to - from) / steps;
      const raw: Point[] = [];
      for (let i = -1; i <= steps + 1; i++) raw.push(at(value, from + pad * i));
      const points = clipLine(raw, field);
      if (points.length < 2) continue;
      const bold = settings.boldTenKm && value % 10000 === 0;
      const widthMm = settings.width * (bold ? 2 : 1);
      if (settings.style === "lines") lines.push({ points, widthMm, solid: false });

      const first = points[0]!;
      const last = points.at(-1)!;
      // Easting lines run from south to north, northing lines from west to east.
      const ends: [Point, Side, number][] =
        kind === "e"
          ? [
              [first, "bottom", field.maxY],
              [last, "top", field.minY],
            ]
          : [
              [first, "left", field.minX],
              [last, "right", field.maxX],
            ];
      for (const [p, side, edge] of ends) {
        if (Math.abs(p[kind === "e" ? 1 : 0] - edge) > 0.01) continue;
        edgeLabel(kind, value, p, side);
        if (settings.style === "edges") {
          const inward = side === "bottom" || side === "right" ? -TICK_MM * 2 : TICK_MM * 2;
          const end: Point = kind === "e" ? [p[0], p[1] + inward] : [p[0] + inward, p[1]];
          lines.push({ points: [p, end], widthMm, solid: true });
        }
      }
    }
  };

  const eastings = multiples(range.minE, range.maxE, spacing);
  const northings = multiples(range.minN, range.maxN, spacing);
  const margin = spacing / 2;
  axis("e", eastings, (e, n) => project(e, n), range.minN - margin, range.maxN + margin);
  axis("n", northings, (n, e) => project(e, n), range.minE - margin, range.maxE + margin);

  if (settings.style === "crosses") {
    const arm = (settings.crossSize / 2) * (scale / 1000);
    for (const e of eastings) {
      for (const n of northings) {
        for (const [a, b] of [
          [project(e - arm, n), project(e + arm, n)],
          [project(e, n - arm), project(e, n + arm)],
        ] as const) {
          const points = clipSegment(a, b, field);
          if (points) lines.push({ points, widthMm: settings.width, solid: true });
        }
      }
    }
  }

  const tickStep = Number(settings.ticks);
  if (tickStep > 0 && tickStep < spacing && (tickStep * 1000) / scale >= 1) {
    const tick = (value: number, at: (v: number, other: number) => Point, others: number[]) => {
      for (const [other, sign] of [
        [others[0]!, 1],
        [others[1]!, -1],
      ] as const) {
        const p = at(value, other);
        const q = at(value, other + sign * ((TICK_MM * scale) / 1000));
        const points = clipSegment(p, q, field);
        if (points) lines.push({ points, widthMm: settings.width, solid: true });
      }
    };
    // Where the frame lies in UTM, at the middle of each edge.
    const mid = (x: number, y: number) => lngLatToUtm(...mmToLngLat(x, y, zoom), zone);
    const cx = (field.minX + field.maxX) / 2;
    const cy = (field.minY + field.maxY) / 2;
    const south = mid(cx, field.maxY)[1];
    const north = mid(cx, field.minY)[1];
    const west = mid(field.minX, cy)[0];
    const east = mid(field.maxX, cy)[0];
    for (const e of multiples(range.minE, range.maxE, tickStep)) {
      if (e % spacing !== 0) tick(e, (v, n) => project(v, n), [south, north]);
    }
    for (const n of multiples(range.minN, range.maxN, tickStep)) {
      if (n % spacing !== 0) tick(n, (v, e) => project(e, v), [west, east]);
    }
  }

  if (settings.labels && settings.labelInterior) {
    // Each line is labelled once, halfway between two crossing lines near the middle of the sheet.
    const centre = lngLatToUtm(
      ...mmToLngLat((field.minX + field.maxX) / 2, (field.minY + field.maxY) / 2, zoom),
      zone,
    );
    const between = (v: number) => (Math.floor(v / spacing) + 0.5) * spacing;
    const inner: RectMm = {
      minX: field.minX + 8,
      minY: field.minY + 8,
      maxX: field.maxX - 8,
      maxY: field.maxY - 8,
    };
    const add = (kind: "e" | "n", value: number, p: Point) => {
      if (p[0] > inner.minX && p[0] < inner.maxX && p[1] > inner.minY && p[1] < inner.maxY) {
        addLabel(kind, value, p[0], p[1], "interior");
      }
    };
    for (const e of eastings) add("e", e, project(e, between(centre[1])));
    for (const n of northings) add("n", n, project(between(centre[0]), n));
  }

  return { lines, labels };
}

/** The margin line of a sheet: reference system and a reading example at its centre (100 m). */
export function gridInfo(
  layout: Pick<SheetLayout, "scale">,
  center: readonly [number, number],
  zone: UtmZone,
  settings: GridSettings,
): {
  zone: string;
  square: string;
  spacing: number;
  epsg: number;
  datum: string;
  example: string;
} {
  const [e, n] = lngLatToUtm(center[0], center[1], zone);
  const { code, datum } = epsgCode(zone);
  return {
    zone: `${zone.zone}${latitudeBand(center[1])}`,
    square: squareId(e, n, zone.zone),
    spacing: gridSpacing(settings.spacing, layout.scale),
    epsg: code,
    datum,
    example: utmRef(center[0], center[1], zone),
  };
}
