// Application-wide constants.
import type { Locale } from "./i18n";
import { m } from "./paraglide/messages.js";

/** Initial view: Dahn in the Palatinate Forest (Rhineland-Palatinate). BW: Veringenstadt [9.2103, 48.1836]. */
export const INITIAL_CENTER: [number, number] = [7.7765, 49.1505];
export const INITIAL_ZOOM = 13;

/**
 * PMTiles file, relative to the app base (`APP_BASE`). Set `VITE_PMTILES_PATH` at build time to override it
 * (e.g. `data/capercailye-de.pmtiles`). The dev server serves `data/` from $CAPERCAILYE_DATA
 * (default ~/.local/share/capercailye). `import.meta.env` is undefined under `bun test`.
 */
export const PMTILES_PATH: string =
  import.meta.env?.VITE_PMTILES_PATH ?? "data/capercailye-rp.pmtiles";

/**
 * Bus stop files exist per country (transit/build.sh, layer `bus_stop`, zoom 10-14): GTFS for
 * de and ch, OSM for at (no `sat`/`sun`/`min`, `src` = "osm"). All are optional: a missing file is
 * left out and the app runs without it (SPEC.md 5).
 */
export type BusstopsCountry = "de" | "ch" | "at";

/** PMTiles file of each country, relative to the app base. */
export const BUSSTOPS_FILES: Record<BusstopsCountry, string> = {
  de: "data/capercailye-busstops.pmtiles",
  ch: "data/capercailye-busstops-ch.pmtiles",
  at: "data/capercailye-busstops-at.pmtiles",
};

/**
 * Countries whose bus stop files belong to a map area (key = `<area>` of `capercailye-<area>.pmtiles`).
 * Areas not listed use `BUSSTOPS_DEFAULT_COUNTRIES`. A new country: file above, entry here, credit in
 * `busstopsCredits`.
 */
export const BUSSTOPS_AREAS: Record<string, BusstopsCountry[]> = {
  dach: ["de", "ch", "at"],
};
/** Areas without an entry (de, bw, rp ...): the German file only. */
export const BUSSTOPS_DEFAULT_COUNTRIES: BusstopsCountry[] = ["de"];

/** Countries whose bus stop files the app tries to load for `area`. */
export function busstopsCountriesFor(area: string): BusstopsCountry[] {
  return BUSSTOPS_AREAS[area] ?? BUSSTOPS_DEFAULT_COUNTRIES;
}

/**
 * Default of the credits when no list is passed. The app passes the countries of the files it
 * actually loaded: the credit must not name data that is not shown.
 */
export const BUSSTOPS_COUNTRIES: BusstopsCountry[] = BUSSTOPS_DEFAULT_COUNTRIES;

/** Mapterhorn terrain tiles (Terrarium-encoded WebP, 512 px). */
export const DEM_TILES = "https://tiles.mapterhorn.com/{z}/{x}/{y}.webp";
/** Highest DEM zoom requested; finer levels would add requests without visible gain in a subtle hillshade. */
export const DEM_MAXZOOM = 14;

/**
 * Fetch timeout per DEM tile (maplibre-contour DemSource, shared by hillshade and contour lines).
 * After it the tile is `errored`, which MapLibre counts as finished, so `idle` still comes and the
 * export does not hang on a stalled connection.
 */
export const RELIEF_TIMEOUT_MS = 15_000;

/**
 * Source credits. Pattern per source: `<name> (<licence>, as of <date>)`; the date part is added
 * by src/credits.ts (OSM and GTFS: read from the data files, relief: static, see below).
 * The credits are part of the licence compliance (SPEC.md 4.8): where the licence asks for it
 * the name says that the data was changed ("modified", "analysed"), and the full references
 * (licence texts and URIs, per-state producers) are on the sources page `SOURCES_PATH`.
 */
export interface SourceCredit {
  name: string;
  license?: string;
  /** Static data date (relief only); the others are read at runtime. */
  stand?: string;
  /** Link target of the name on screen (map attribution, sidebar). */
  href?: string;
  /**
   * Wording on the PDF sheet margin (no date, no link); default: name and licence. Kept short: the
   * licence references are behind the pointer to the sources page at the end of the line.
   */
  print?: string;
}

/** The sources and licences page of the site (German only), root-absolute like the legal pages. */
export const SOURCES_PATH = "/quellen/";
/** The OSM copyright page the OSM credit links to (OSMF attribution guidelines). */
export const OSM_COPYRIGHT_URL = "https://www.openstreetmap.org/copyright";

/** OSM credit; the OSMF guidelines want the copyright URL printed where the map is printed. */
export function osmCredit(locale?: Locale): SourceCredit {
  return {
    name: m.credit_osm_name({}, { locale }),
    license: "ODbL",
    href: OSM_COPYRIGHT_URL,
    print: m.credit_osm_print({}, { locale }),
  };
}

/**
 * Bus stop credits per country. Only stops with at least 4 departures on Saturday and Sunday are
 * kept (transit/README.md), hence "analysed" where the licence asks for a note on changes (de: CC BY).
 * ch: the terms of use of opentransportdata.swiss only ask for the source URL. at: OSM data, the
 * OSM credit of the map already stands on the PDF margin, so `print` is empty there.
 */
export function busstopsCredits(locale?: Locale): Record<BusstopsCountry, SourceCredit> {
  return {
    de: {
      name: m.credit_busstops_name({}, { locale }),
      license: "CC BY 4.0",
      href: SOURCES_PATH,
      print: m.credit_busstops_print({}, { locale }),
    },
    ch: {
      name: m.credit_busstops_ch_name({}, { locale }),
      href: SOURCES_PATH,
      print: m.credit_busstops_ch_print({}, { locale }),
    },
    at: {
      name: m.credit_busstops_at_name({}, { locale }),
      license: "ODbL",
      href: OSM_COPYRIGHT_URL,
      print: "",
    },
  };
}

/** The German bus stop credit (the default file). */
export function busstopsCredit(locale?: Locale): SourceCredit {
  return busstopsCredits(locale).de;
}

/**
 * Elevation sources inside the Mapterhorn tiles, per area (key = `<area>` of
 * `capercailye-<area>.pmtiles`). Mapterhorn offers no queryable data date (the TileJSON has none,
 * the tiles' Last-Modified is the tile build, download.mapterhorn.com/attribution.json has no
 * CORS), so the date is static: `access_year` of the producers in attribution.json (retrieved
 * 2026-11-14): derlp 2025 (rp); debw 2025 and debw025 (DGM ALS_3) 2026 (bw). Producer texts as
 * given there; both licensed dl-de/by-2-0.
 *
 * `de` (all of Germany): attribution.json lists 17 German producers (all 16 states; Baden-Württemberg
 * has two): access_year 2025 for all but `dehessen` and `debw025`, which have 2026, hence
 * "2025/2026". The licences differ per state: dl-de/by-2-0 (BW, BB, HH, RP, SL, SN, ST, TH),
 * CC BY 4.0 (BY, HB, MV, NI, SH) and dl-de/zero-2-0 (BE, HE, NW). The credit therefore names the
 * three licences and credits the state surveying administrations in general; the per-state
 * producer texts, licence names and URIs are on the sources page (src/pages/quellen/, from
 * attribution.json, retrieved 2026-11-15), which also points to mapterhorn.com/attribution.
 *
 * All names say that the data was modified (German "bearbeitet"): hillshade and contour lines are
 * computed from the elevation model (dl-de/by-2-0 section 2 and CC BY 4.0 section 3(a) ask for an
 * indication of changes). The producer names and licence names are the same in every language.
 */
export function reliefCredits(locale?: Locale): Record<string, SourceCredit> {
  return {
    bw: {
      name: m.credit_relief_bw_name({}, { locale }),
      license: "dl-de/by-2-0",
      stand: "2025/2026",
      href: SOURCES_PATH,
      print: m.credit_relief_bw_print({}, { locale }),
    },
    rp: {
      name: m.credit_relief_rp_name({}, { locale }),
      license: "dl-de/by-2-0",
      stand: "2025",
      href: SOURCES_PATH,
      print: m.credit_relief_rp_print({}, { locale }),
    },
    de: {
      name: m.credit_relief_de_name({}, { locale }),
      license: m.credit_relief_de_license({}, { locale }),
      stand: "2025/2026",
      href: SOURCES_PATH,
      print: m.credit_relief_de_print({}, { locale }),
    },
  };
}

/** Area key of the loaded PMTiles file, e.g. "rp" for data/capercailye-rp.pmtiles. */
export const AREA = /capercailye-([^/]+)\.pmtiles$/.exec(PMTILES_PATH)?.[1] ?? "";

/** Bus stop countries to load for the loaded area. */
export const BUSSTOPS_AREA_COUNTRIES = busstopsCountriesFor(AREA);

/** Relief credit for the loaded area; unknown areas point to Mapterhorn's full source list, no date. */
export function reliefCredit(locale?: Locale): SourceCredit {
  return (
    reliefCredits(locale)[AREA] ?? {
      name: m.credit_relief_unknown_name({}, { locale }),
      href: SOURCES_PATH,
    }
  );
}

/** Place search; named in the sidebar footer only (the sheet margin lists what is printed on it). */
export function searchAttribution(locale?: Locale): string {
  return m.credit_search({}, { locale });
}

/** URL prefix of the app page; its fonts and data (`fonts/`, `data/`) live below it. */
export const APP_BASE = "/app/";

/** Absolute URL relative to the app base (MapLibre needs absolute URLs for glyphs and pmtiles). */
export function appUrl(path: string): string {
  return new URL(APP_BASE + path, window.location.origin).href;
}
