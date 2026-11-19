// Schnittstelle eines Laenderprofils fuer busstops.ts (transit/countries/<land>.ts, Standardexport).
export type Route = { id: string; type: number; short: string; long: string; desc: string };
export type Profile = {
  /** Feiertage, die eine Woche als "nicht normal" ausschliessen: feste (Monat, Tag) und Offsets in Tagen zu Ostersonntag. */
  holidays: { fixed: [number, number][]; easterOffsets: number[] };
  /** Gehoert der route_type zum Bus (Basis fuer alle weiteren Ausschluesse)? */
  isBusType: (routeType: number) => boolean;
  /** Bedarfsverkehr (wird ausgeschlossen, ausser --include-on-demand). */
  isOnDemand: (r: Route) => boolean;
  /** Schienenersatzverkehr (wird ausgeschlossen, ausser --include-rail-replacement); railNames = Kurznamen der Bahnlinien (route_type 0-2). */
  isRailReplacement: (r: Route, railNames: Set<string>) => boolean;
  /** Mast (Zeile aus stops.txt, Spaltenzugriff) liegt im Land? Auslandshalte zaehlen nicht. */
  isDomesticStop: (get: (col: string) => string) => boolean;
};
