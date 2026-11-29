import { describe, expect, test } from "bun:test";
import { BUSSTOPS_AREAS, BUSSTOPS_FILES, busstopsCountriesFor } from "./config";

describe("bus stop files per area", () => {
  test("dach loads de, ch and at; every other area only de", () => {
    expect(busstopsCountriesFor("dach")).toEqual(["de", "ch", "at"]);
    for (const area of ["de", "bw", "rp", "", "unknown"]) {
      expect(busstopsCountriesFor(area)).toEqual(["de"]);
    }
  });

  test("every country of an area has a file named capercailye-busstops[-<country>].pmtiles", () => {
    expect(BUSSTOPS_FILES.de).toBe("data/capercailye-busstops.pmtiles");
    expect(BUSSTOPS_FILES.ch).toBe("data/capercailye-busstops-ch.pmtiles");
    expect(BUSSTOPS_FILES.at).toBe("data/capercailye-busstops-at.pmtiles");
    for (const countries of Object.values(BUSSTOPS_AREAS)) {
      for (const c of countries) expect(BUSSTOPS_FILES[c]).toBeDefined();
    }
  });
});
