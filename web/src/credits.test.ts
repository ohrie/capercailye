import { describe, expect, test } from "bun:test";
import { busstopsCredit, busstopsCredits, osmCredit, reliefCredit, reliefCredits } from "./config";
import {
  buildCredits,
  creditHtml,
  creditPrint,
  creditText,
  formatStand,
  gtfsStand,
  osmStand,
  partText,
} from "./credits";

const de = "de";
const OSM_CREDIT = osmCredit(de);
const RELIEF_CREDIT = reliefCredit(de);

describe("credits (de)", () => {
  test("formatStand takes the UTC date part", () => {
    expect(formatStand("2026-11-12T21:23:05Z", de)).toBe("12.11.2026");
    expect(formatStand("2026-08-02", de)).toBe("02.08.2026");
    expect(formatStand("gestern", de)).toBeUndefined();
  });

  test("osmStand reads the Planetiler key", () => {
    expect(osmStand({ "planetiler:osm:osmosisreplicationtime": "2026-11-12T21:23:05Z" }, de)).toBe(
      "12.11.2026",
    );
    expect(osmStand({ name: "x" }, de)).toBeUndefined();
    expect(osmStand(undefined, de)).toBeUndefined();
    expect(osmStand({ "planetiler:osm:osmosisreplicationtime": 5 }, de)).toBeUndefined();
  });

  test("gtfsStand reads feed_date from the description", () => {
    expect(gtfsStand({ description: "capercailye bus stops; feed_date=2026-11-07" }, de)).toBe(
      "07.11.2026",
    );
    expect(gtfsStand({ description: "capercailye bus stops" }, de)).toBeUndefined();
    expect(gtfsStand({}, de)).toBeUndefined();
    expect(gtfsStand(null, de)).toBeUndefined();
  });

  test("pattern: name (licence, Stand date); without a date only the Stand drops out", () => {
    expect(creditText(OSM_CREDIT, "12.11.2026", de)).toBe(
      "© OpenStreetMap-Mitwirkende (ODbL, Stand 12.11.2026)",
    );
    expect(creditText(OSM_CREDIT, undefined, de)).toBe("© OpenStreetMap-Mitwirkende (ODbL)");
    expect(creditText({ name: "Quelle" }, undefined, de)).toBe("Quelle");
  });

  test("creditHtml links the name and escapes everything", () => {
    expect(creditHtml(OSM_CREDIT, "12.11.2026", de)).toBe(
      '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">' +
        "© OpenStreetMap-Mitwirkende</a> (ODbL, Stand 12.11.2026)",
    );
    expect(creditHtml({ name: "A & <b>", license: '"x"' }, undefined, de)).toBe(
      "A &amp; &lt;b&gt; (&quot;x&quot;)",
    );
  });

  test("the website texts carry the dates; OSM links to its copyright page, the rest to /quellen/", () => {
    const c = buildCredits({ osm: "12.11.2026", gtfs: "07.11.2026", locale: de });
    expect(c.osm).toContain('href="https://www.openstreetmap.org/copyright"');
    expect(c.osm).toContain("(ODbL, Stand 12.11.2026)");
    expect(c.busstops).toContain('href="/quellen/"');
    expect(c.busstops).toContain("Fahrplandaten: DELFI e.V. / gtfs.de, ausgewertet</a>");
    expect(c.busstops).toContain("(CC BY 4.0, Stand 07.11.2026)");
    expect(c.relief).toContain('href="/quellen/"');
    expect(c.relief).toContain("bearbeitet</a>");
    if (RELIEF_CREDIT.stand) expect(c.relief).toContain(`Stand ${RELIEF_CREDIT.stand}`);
    const text = c.sidebar.map(partText);
    expect(text[0]).toBe("© OpenStreetMap-Mitwirkende (ODbL, Stand 12.11.2026)");
    expect(text[2]).toBe(
      "Fahrplandaten: DELFI e.V. / gtfs.de, ausgewertet (CC BY 4.0, Stand 07.11.2026)",
    );
    expect(text.at(-1)).toBe("Suche: Photon (komoot)");
    expect(c.sidebar.map((p) => p.href)).toEqual([
      "https://www.openstreetmap.org/copyright",
      "/quellen/",
      "/quellen/",
      undefined,
    ]);
  });

  test("every relief credit says it is modified and links to the sources page", () => {
    for (const [area, credit] of Object.entries(reliefCredits(de))) {
      expect(credit.name, area).toContain("bearbeitet");
      expect(credit.href, area).toBe("/quellen/");
      expect(credit.print, area).toContain("bearbeitet");
    }
    expect(RELIEF_CREDIT.name).toContain("bearbeitet");
  });

  test("the PDF line never has a data date and names OSM URL, modification and sources page", () => {
    const withDates = buildCredits({
      osm: "12.11.2026",
      gtfs: "07.11.2026",
      host: "example.org",
      locale: de,
    });
    const without = buildCredits({ host: "example.org", locale: de });
    expect(withDates.line).toBe(without.line);
    expect(withDates.line).not.toContain("Stand");
    expect(withDates.line).toBe(
      [
        "© OpenStreetMap-Mitwirkende (ODbL), openstreetmap.org/copyright",
        creditPrint(RELIEF_CREDIT),
        "Fahrplandaten: DELFI/gtfs.de, ausgewertet (CC BY 4.0)",
        "Lizenzen: example.org/quellen",
      ].join(" · "),
    );
    expect(withDates.line).toContain("bearbeitet");
  });

  test("bus stop credits follow the countries of the loaded files", () => {
    // Default: only the German file is loaded; no CH or AT credit.
    const base = buildCredits({ host: "example.org", locale: de });
    expect(base.busstops).not.toContain("opentransportdata");
    expect(base.line).not.toContain("opentransportdata");

    const all = buildCredits({
      gtfs: "07.11.2026",
      busstopsStands: { ch: "18.11.2026", at: "18.11.2026" },
      busstopsCountries: ["de", "ch", "at"],
      host: "example.org",
      locale: de,
    });
    expect(all.sidebar.map(partText)).toEqual([
      "© OpenStreetMap-Mitwirkende (ODbL)",
      partText(all.sidebar[1]!),
      "Fahrplandaten: DELFI e.V. / gtfs.de, ausgewertet (CC BY 4.0, Stand 07.11.2026)",
      "Fahrplandaten: opentransportdata.swiss, ausgewertet (Stand 18.11.2026)",
      "Haltestellen Österreich: © OpenStreetMap-Mitwirkende (ODbL, Stand 18.11.2026)",
      "Suche: Photon (komoot)",
    ]);
    expect(all.busstops).toContain("Fahrplandaten: opentransportdata.swiss, ausgewertet</a>");
    expect(all.busstops).toContain('href="https://www.openstreetmap.org/copyright"');
    // PDF: CH short form with the source URL and the change note; AT is covered by the OSM text.
    expect(all.line).toBe(
      [
        "© OpenStreetMap-Mitwirkende (ODbL), openstreetmap.org/copyright",
        creditPrint(RELIEF_CREDIT),
        "Fahrplandaten: DELFI/gtfs.de, ausgewertet (CC BY 4.0)",
        "Fahrplandaten: opentransportdata.swiss, ausgewertet",
        "Lizenzen: example.org/quellen",
      ].join(" · "),
    );
    expect(busstopsCredits(de).at.license).toBe("ODbL");
    // Only Austria: no empty entry on the PDF margin.
    const at = buildCredits({ busstopsCountries: ["at"], locale: de });
    expect(at.line).not.toContain(" ·  · ");
    expect(at.line.endsWith(" · ")).toBe(false);
  });

  test("without a host the pointer to the sources page is left out", () => {
    expect(buildCredits({ locale: de }).line).not.toContain("Lizenzen:");
  });

  test("without dates and without the bus stop file", () => {
    const c = buildCredits({ busstopsAvailable: false, relief: { name: "Relief: X" }, locale: de });
    expect(c.line).toBe(
      "© OpenStreetMap-Mitwirkende (ODbL), openstreetmap.org/copyright · Relief: X",
    );
    expect(c.sidebar.map(partText)).toEqual([
      "© OpenStreetMap-Mitwirkende (ODbL)",
      "Relief: X",
      "Suche: Photon (komoot)",
    ]);
  });
});

describe("credits (en)", () => {
  const en = "en";
  const osm = osmCredit(en);

  test("date and pattern in English", () => {
    expect(formatStand("2026-11-12T21:23:05Z", en)).toBe("Nov 12, 2026");
    expect(creditText(osm, formatStand("2026-11-12", en), en)).toBe(
      "© OpenStreetMap contributors (ODbL, as of Nov 12, 2026)",
    );
    expect(creditText(osm, undefined, en)).toBe("© OpenStreetMap contributors (ODbL)");
  });

  test("the sidebar and the PDF line are English and keep the modification notices", () => {
    const c = buildCredits({
      osm: "Nov 12, 2026",
      gtfs: "Nov 7, 2026",
      host: "example.org",
      locale: en,
    });
    expect(c.sidebar.map(partText)).toEqual([
      "© OpenStreetMap contributors (ODbL, as of Nov 12, 2026)",
      partText(c.sidebar[1]!),
      "Timetable data: DELFI e.V. / gtfs.de, analysed (CC BY 4.0, as of Nov 7, 2026)",
      "Search: Photon (komoot)",
    ]);
    expect(c.sidebar[1]!.name).toContain("modified");
    expect(c.line).toBe(
      [
        "© OpenStreetMap contributors (ODbL), openstreetmap.org/copyright",
        creditPrint(reliefCredit(en), en),
        "Timetable data: DELFI/gtfs.de, analysed (CC BY 4.0)",
        "Licences: example.org/quellen",
      ].join(" · "),
    );
    expect(c.line).toContain("analysed");
    expect(c.line).not.toContain("as of");
    // Licence names and publisher names stay the same in both languages.
    expect(busstopsCredit(en).license).toBe(busstopsCredit(de).license);
    expect(reliefCredit(en).href).toBe("/quellen/");
  });

  test("every relief credit says it is modified in both languages", () => {
    for (const locale of ["en", "de"] as const) {
      const word = locale === "en" ? "modified" : "bearbeitet";
      for (const [area, credit] of Object.entries(reliefCredits(locale))) {
        expect(credit.name, `${locale} ${area}`).toContain(word);
        expect(credit.print, `${locale} ${area}`).toContain(word);
      }
    }
  });
});
