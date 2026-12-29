// Multi-sheet PDF export: every sheet is rendered in a hidden map at the common layout zoom
// and added to one PDF, in sheet order.
import type { StyleSpecification } from "@maplibre/maplibre-gl-style-spec";
import { m } from "../paraglide/messages.js";
import type { UrbanKeep } from "../placement/collect";
import type { Obstacle } from "../placement/displace";
import type { VectorTileZoomMode } from "../style/sources";
import { tileZoomHistogram } from "../tiles";
import { getLocale } from "../paraglide/runtime.js";
import { gridInfo, gridSpacing, gridZone, type GridSettings, sheetGrid } from "./grid";
import { MAX_SHEETS, type SheetLayout } from "./layout";
import { type Orientation, printableArea, type SizeMm } from "./paper";
import {
  addSheetPage,
  createPdf,
  finishPdf,
  IMAGE_FORMAT,
  type PdfMetadata,
  type PdfPageInput,
  type PdfPageResult,
} from "./pdf";
import { renderMapImage } from "./render";
import { formatDistance, formatScale } from "./scale";

export interface ExportOptions {
  style: StyleSpecification;
  dpi: number;
  /** Source credits for the sheet margin (credits.ts `line`). */
  credits: string;
  vectorTileZoom?: VectorTileZoomMode;
  /**
   * Waymark boxes and the kept urban set (restaurants/cafés, toilets, hotels) of the whole layout (waymarks/index.ts): the same for
   * every sheet, so the overlaps of neighbouring sheets agree. The signs are in `style`.
   */
  waymarkObstacles?: readonly Obstacle[];
  urban?: UrbanKeep;
  /** Largest settlement in the area (print/place.ts): in the PDF title, if there is one. */
  place?: string;
  /** UTM grid on every sheet, if enabled. */
  grid?: GridSettings;
  /** Checked before each sheet; the running sheet is finished first. */
  signal?: AbortSignal;
  /** Called before each sheet is rendered (1-based). */
  onProgress?: (number: number, total: number) => void;
}

export interface PageMeta {
  number: number;
  col: number;
  row: number;
  center: [number, number];
  imagePx: [number, number];
  actualCanvasPx: [number, number];
  effectiveDpi: number;
  reduced: boolean;
  /** Vector tile requests by zoom while this sheet rendered. */
  tileZooms: Record<number, number>;
  renderMs: number;
  /** DEM / contour tiles that failed to load (offline, timeout): this sheet has incomplete relief. */
  reliefErrors: number;
}

export interface ExportMeta {
  scale: number;
  zoom: number;
  orientation: Orientation;
  dpi: number;
  cols: number;
  rows: number;
  pageCount: number;
  pageMm: SizeMm;
  imageMm: PdfPageResult["imageMm"];
  /** Summed over all sheets. */
  reliefErrors: number;
  /** True if the browser reduced the resolution of any sheet. */
  reduced: boolean;
  /** Smallest effective dpi of all sheets. */
  effectiveDpi: number;
  totalMs: number;
  imageFormat: string;
  pages: PageMeta[];
}

export interface ExportResult {
  blob: Blob;
  meta: ExportMeta;
}

/** Title and language of the PDF, in the language of the interface. */
export function pdfMetadata(
  layout: Pick<SheetLayout, "scale" | "count">,
  place?: string,
  locale = getLocale(),
): PdfMetadata {
  const scale = formatScale(layout.scale, locale);
  const base = place
    ? m.pdf_title({ place, scale }, { locale })
    : m.pdf_title_no_place({ scale }, { locale });
  return {
    title:
      layout.count > 1
        ? m.pdf_title_pages_suffix({ title: base, count: layout.count }, { locale })
        : base,
    language: locale === "de" ? "de-DE" : "en-US",
  };
}

function abortError(): DOMException {
  return new DOMException(m.app_status_cancelled(), "AbortError");
}

export function isAbortError(err: unknown): boolean {
  return err instanceof DOMException && err.name === "AbortError";
}

export async function exportLayout(
  layout: SheetLayout,
  opts: ExportOptions,
): Promise<ExportResult> {
  if (layout.tooLarge) {
    throw new Error(m.app_area_too_large({ count: layout.count, max: MAX_SHEETS }));
  }
  const t0 = performance.now();
  const total = layout.sheets.length;
  const sizeMm = printableArea(layout.orientation);
  const doc = createPdf(layout.orientation, pdfMetadata(layout, opts.place));
  const pages: PageMeta[] = [];
  let pdfPage: PdfPageResult | undefined;
  const grid = opts.grid?.enabled ? opts.grid : undefined;
  const zone = grid && gridZone(grid.zone, layout.center);

  for (const sheet of layout.sheets) {
    if (opts.signal?.aborted) throw abortError();
    opts.onProgress?.(sheet.number, total);
    const tPage = performance.now();
    const render = await renderMapImage({
      style: opts.style,
      center: sheet.center,
      zoom: layout.zoom,
      sizeMm,
      dpi: opts.dpi,
      vectorTileZoom: opts.vectorTileZoom,
      waymarkObstacles: opts.waymarkObstacles,
      urban: opts.urban,
    });
    const tileZooms = tileZoomHistogram(tPage);
    let utm: PdfPageInput["utm"];
    if (grid && zone) {
      const info = gridInfo(layout, sheet.center, zone, grid);
      utm = {
        grid: sheetGrid({ sheet, zoom: layout.zoom, scale: layout.scale, zone, settings: grid }),
        settings: grid,
        origin: [sheet.printMm.minX, sheet.printMm.minY],
        info: grid.info
          ? m.pdf_grid_info({
              zone: info.zone,
              square: info.square,
              spacing: formatDistance(info.spacing),
              datum: info.datum,
              epsg: String(info.epsg),
              example: info.example,
            })
          : undefined,
      };
    }
    pdfPage = addSheetPage(
      doc,
      {
        image: render.canvas,
        orientation: layout.orientation,
        scale: layout.scale,
        credits: opts.credits,
        utm,
        sheet:
          total > 1
            ? {
                number: sheet.number,
                total,
                col: sheet.col,
                row: sheet.row,
                cols: layout.cols,
                rows: layout.rows,
                neighbours: sheet.neighbours,
              }
            : undefined,
      },
      sheet.number === 1,
    );
    const imagePx: [number, number] = [render.canvas.width, render.canvas.height];
    // Release the pixels now: several A4 canvases at 300 dpi add up quickly.
    render.canvas.width = render.canvas.height = 0;
    pages.push({
      number: sheet.number,
      col: sheet.col,
      row: sheet.row,
      center: sheet.center,
      imagePx,
      actualCanvasPx: render.actualCanvasPx,
      effectiveDpi: render.effectiveDpi,
      reduced: render.reduced,
      tileZooms,
      renderMs: render.renderMs,
      reliefErrors: render.reliefErrors,
    });
  }
  if (!pdfPage) throw new Error(m.app_error_no_pages());

  return {
    blob: finishPdf(doc),
    meta: {
      scale: layout.scale,
      zoom: layout.zoom,
      orientation: layout.orientation,
      dpi: opts.dpi,
      cols: layout.cols,
      rows: layout.rows,
      pageCount: total,
      pageMm: pdfPage.pageMm,
      imageMm: pdfPage.imageMm,
      reliefErrors: pages.reduce((n, p) => n + p.reliefErrors, 0),
      reduced: pages.some((p) => p.reduced),
      effectiveDpi: Math.min(...pages.map((p) => p.effectiveDpi)),
      totalMs: performance.now() - t0,
      imageFormat: IMAGE_FORMAT,
      pages,
    },
  };
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
