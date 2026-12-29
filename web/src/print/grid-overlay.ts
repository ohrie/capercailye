// Preview of the UTM grid over the map, per sheet and in paper proportions (same geometry as the
// PDF, see grid.ts). Sits below the print frame.
import type { Map as MapLibreMap } from "maplibre-gl";
import { mmToLngLat } from "../placement/geo";
import { currentLayout, getState } from "../state";
import { gridZone, type Point, sheetGrid } from "./grid";
import { dashPattern, SMALL_FACTOR } from "./grid-pdf";

const SVG_NS = "http://www.w3.org/2000/svg";
const PT_MM = 25.4 / 72;

function node(tag: string, attributes: Record<string, string | number>): SVGElement {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, String(v));
  return el;
}

export class GridOverlay {
  private readonly svg = node("svg", { class: "print-grid" });
  private frame = 0;

  constructor(private readonly map: MapLibreMap) {
    // Above the map canvas, before the frame's SVG: sheet outlines and handles stay on top.
    map.getContainer().querySelector(".print-frame")!.before(this.svg);
    map.on("move", () => this.update());
    map.on("resize", () => this.update());
  }

  /** Redraws on the next frame (several events per frame collapse into one). */
  update(): void {
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0;
      this.draw();
    });
  }

  private draw(): void {
    const { grid: s, mode } = getState();
    const layout = s.enabled && mode === "sheets" ? currentLayout() : null;
    const children: SVGElement[] = [];
    const container = this.map.getContainer();
    this.svg.setAttribute("width", String(container.clientWidth));
    this.svg.setAttribute("height", String(container.clientHeight));
    if (layout && !layout.tooLarge) {
      const zone = gridZone(s.zone, layout.center);
      const project = ([x, y]: Point): Point => {
        const p = this.map.project(mmToLngLat(x, y, layout.zoom));
        return [p.x, p.y];
      };
      // Screen px per paper mm.
      const origin: Point = [layout.gridMm.minX, layout.gridMm.minY];
      const k = (project([origin[0] + 100, origin[1]])[0] - project(origin)[0]) / 100;
      for (const sheet of layout.sheets) {
        const grid = sheetGrid({
          sheet,
          zoom: layout.zoom,
          scale: layout.scale,
          zone,
          settings: s,
        });
        for (const line of grid.lines) {
          const dash = line.solid ? [] : dashPattern(s.dash, line.widthMm);
          children.push(
            node("polyline", {
              points: line.points.map((p) => project(p).join(",")).join(" "),
              fill: "none",
              stroke: s.color,
              "stroke-opacity": s.opacity / 100,
              "stroke-width": line.widthMm * k,
              "stroke-dasharray": dash.map((d) => d * k).join(" "),
            }),
          );
        }
        const size = s.fontSize * PT_MM * k;
        for (const label of grid.labels) {
          const [x, y] = project([label.x, label.y]);
          const text = node("text", {
            x,
            y: y + 0.36 * size,
            "text-anchor": "middle",
            "font-size": size,
            "font-weight": s.bold ? 700 : 400,
            fill: s.labelColor,
            ...(s.halo
              ? { stroke: "#fff", "stroke-width": size * 0.25, "paint-order": "stroke" }
              : {}),
          });
          for (const [part, factor] of [
            [label.prefix, SMALL_FACTOR],
            [label.main, 1],
            [label.suffix, SMALL_FACTOR],
          ] as const) {
            if (!part) continue;
            const span = node("tspan", { "font-size": size * factor });
            span.textContent = part;
            text.append(span);
          }
          children.push(text);
        }
      }
    }
    this.svg.replaceChildren(...children);
  }
}
