// UTM grid as vectors in the PDF.
import type { jsPDF } from "jspdf";
import { type GridLabel, type GridSettings, type Point, type SheetGrid } from "./grid";

const PT_MM = 25.4 / 72;
/** Prefix and suffix relative to the main digits. */
export const SMALL_FACTOR = 0.7;

export function dashPattern(dash: GridSettings["dash"], widthMm: number): number[] {
  if (dash === "dashed") return [2, 1.2];
  if (dash === "dotted") return [widthMm, widthMm * 4];
  return [];
}

function drawLabel(
  doc: jsPDF,
  label: GridLabel,
  s: GridSettings,
  toPage: (p: Point) => Point,
): void {
  const style = s.bold ? "bold" : "normal";
  doc.setFont("helvetica", style);
  const parts = [
    { text: label.prefix, size: s.fontSize * SMALL_FACTOR },
    { text: label.main, size: s.fontSize },
    { text: label.suffix, size: s.fontSize * SMALL_FACTOR },
  ].map((p) => {
    doc.setFontSize(p.size);
    return { ...p, width: doc.getTextWidth(p.text) };
  });
  const width = parts.reduce((w, p) => w + p.width, 0);
  const height = s.fontSize * PT_MM;
  const [cx, cy] = toPage([label.x, label.y]);
  let x = cx - width / 2;
  if (s.halo) {
    doc.setFillColor(255, 255, 255);
    doc.rect(x - 0.4, cy - height / 2 - 0.1, width + 0.8, height + 0.2, "F");
  }
  doc.setTextColor(s.labelColor);
  // Cap height is about 0.72 of the font size: this centres the digits on the point.
  const baseline = cy + 0.36 * height;
  for (const p of parts) {
    if (!p.text) continue;
    doc.setFontSize(p.size);
    doc.text(p.text, x, baseline);
    x += p.width;
  }
}

/** `toPage` maps global paper mm to page mm. */
export function drawGrid(
  doc: jsPDF,
  grid: SheetGrid,
  s: GridSettings,
  toPage: (p: Point) => Point,
): void {
  doc.saveGraphicsState();
  doc.setGState(doc.GState({ opacity: s.opacity / 100, "stroke-opacity": s.opacity / 100 }));
  doc.setDrawColor(s.color);
  for (const line of grid.lines) {
    doc.setLineWidth(line.widthMm);
    doc.setLineDashPattern(line.solid ? [] : dashPattern(s.dash, line.widthMm), 0);
    const points = line.points.map(toPage);
    doc.moveTo(points[0]![0], points[0]![1]);
    for (const [x, y] of points.slice(1)) doc.lineTo(x, y);
    doc.stroke();
  }
  doc.setLineDashPattern([], 0);
  doc.restoreGraphicsState();
  // Labels stay opaque, so they are readable over faint lines.
  for (const label of grid.labels) drawLabel(doc, label, s, toPage);
  doc.setTextColor(0);
  doc.setDrawColor(0);
}
