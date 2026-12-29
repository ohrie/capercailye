import { describe, expect, test } from "bun:test";
import { latitudeBand, lngLatToUtm, squareId, utmRef, utmToLngLat, zoneFor } from "./utm";

const north = (zone: number) => ({ zone, south: false });

describe("utm", () => {
  test("zone of a longitude", () => {
    expect([zoneFor(5.9), zoneFor(6), zoneFor(11.9), zoneFor(12), zoneFor(-180)]).toEqual([
      31, 32, 32, 33, 1,
    ]);
  });

  test("on the central meridian: false easting and scaled meridian arc", () => {
    const [e, n] = lngLatToUtm(9, 45, north(32));
    expect(e).toBeCloseTo(500000, 6);
    // Meridian arc to 45° on WGS 84 (4 984 944.378 m) times 0.9996.
    expect(n).toBeCloseTo(4984944.378 * 0.9996, 2);
  });

  test("known value 3° east of the central meridian on the equator", () => {
    const [e, n] = lngLatToUtm(12, 0, north(32));
    expect(e).toBeCloseTo(833978.556, 2);
    expect(n).toBeCloseTo(0, 6);
  });

  test("round trip over the covered countries, also in a forced neighbour zone", () => {
    for (const zone of [31, 32, 33]) {
      for (const lng of [6, 9, 13.4]) {
        for (const lat of [46, 50, 55]) {
          const [e, n] = lngLatToUtm(lng, lat, north(zone));
          const [lng2, lat2] = utmToLngLat(e, n, north(zone));
          expect(lng2).toBeCloseTo(lng, 7);
          expect(lat2).toBeCloseTo(lat, 7);
        }
      }
    }
  });

  test("band, 100 km square and reference", () => {
    expect([latitudeBand(47.9), latitudeBand(48)]).toEqual(["T", "U"]);
    // Freiburg lies in 32U MU.
    const [e, n] = lngLatToUtm(7.85, 48.0, north(32));
    expect(squareId(e, n, 32)).toBe("MU");
    expect(utmRef(7.85, 48.0, north(32))).toMatch(/^32U MU \d{3} \d{3}$/);
  });
});
