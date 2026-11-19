// Laenderprofil Schweiz (opentransportdata.swiss, Fahrplan GTFS2020). Siehe transit/README.md.
import type { Profile } from "./profile.ts";

// Feed: route_type erweitert (700 Bus, 702 Express, 705 Nachtbus, 715 Rufbus/Bedarf, 714 Schienenersatz);
// Ersatzverkehr steht als route_type 700 mit route_desc "EV", Bedarfsverkehr nur als route_type 715 (kein Namensmuster noetig).
const profile: Profile = {
  // Neujahr, 1. August, 25./26. Dezember; Ostern: Karfreitag .. Pfingstmontag (50 = Pfingstsonntag, 39 = Auffahrt)
  holidays: { fixed: [[1, 1], [8, 1], [12, 25], [12, 26]], easterOffsets: [-2, 0, 1, 39, 50, 51] },
  isBusType: (t) => t === 3 || (t >= 700 && t <= 799),
  isOnDemand: (r) => r.type === 715,
  isRailReplacement: (r) => r.type === 714 || r.desc === "EV",
  // stops.txt.didok ist die UIC-Nummer; 85xxxxx = Schweiz (inkl. Liechtenstein). Auslandshalte (Deutschland 80, Frankreich 87,
  // Oesterreich/Italien, aber auch ch:1:sloid-Halte mit didok 11-14) fallen heraus.
  isDomesticStop: (get) => get("didok").startsWith("85"),
};
export default profile;
