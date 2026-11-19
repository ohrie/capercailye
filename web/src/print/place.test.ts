import { describe, expect, test } from "bun:test";
import type { Area } from "./layout";
import { type PlaceCandidate, pickPlace } from "./place";

const area: Area = { west: 7.0, south: 49.0, east: 8.0, north: 50.0 };
const p = (name: string, kind: string, lng: number, lat: number, population?: number) =>
  ({ name, kind, lng, lat, population }) satisfies PlaceCandidate;

describe("pickPlace", () => {
  test("highest population wins", () => {
    expect(
      pickPlace([p("A", "town", 7.5, 49.5, 5000), p("B", "town", 7.1, 49.1, 20000)], area),
    ).toBe("B");
  });

  test("equal population: city before town before village", () => {
    expect(pickPlace([p("V", "village", 7.5, 49.5), p("T", "town", 7.1, 49.1)], area)).toBe("T");
    expect(pickPlace([p("T", "town", 7.5, 49.5), p("C", "city", 7.1, 49.1)], area)).toBe("C");
  });

  test("same ranking: the place nearest to the centre wins", () => {
    expect(pickPlace([p("far", "town", 7.1, 49.1), p("near", "town", 7.45, 49.55)], area)).toBe(
      "near",
    );
  });

  test("ignores places outside the area, hamlets and unnamed ones", () => {
    expect(
      pickPlace(
        [
          p("out", "city", 9, 49.5, 1e6),
          p("hamlet", "hamlet", 7.5, 49.5, 90),
          p("", "town", 7.5, 49.5),
          p("in", "village", 7.2, 49.2),
        ],
        area,
      ),
    ).toBe("in");
  });

  test("nothing in the area", () => {
    expect(pickPlace([p("out", "city", 9, 49.5)], area)).toBeUndefined();
    expect(pickPlace([], area)).toBeUndefined();
  });
});
