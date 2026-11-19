// Laenderprofil Deutschland (gtfs.de, Feed de_full). Schnittstelle: siehe transit/README.md, Abschnitt "Laenderprofile".
import type { Profile } from "./profile.ts";

// Bedarfsverkehr (Rufbus, AST, ALT, ...): der Feed fuehrt ihn als route_type 3 und kennzeichnet ihn nur im Linienamen.
const ON_DEMAND = /(?<![a-zäöüß])(ast|alt|alf|alfa|alita|ruf[a-zäöüß]*|anruf[a-zäöüß]*|[a-zäöüß]*taxi[a-zäöüß]*|bedarf[a-zäöüß]*|on-?demand|flex[a-zäöüß]*)(?![a-zäöüß])/i;
// Schienenersatzverkehr (Busse unter route_type 3 mit Bahn-Liniennamen):
//  - SEV..., RB/RE/IRE/MEX/REX/RS/IC/ICE/EC + Ziffer, Namensteil "EV" (z. B. 3EV, S5EV), "Schienenersatz"
//  - S<Ziffer>/U<Ziffer>, wenn dieser Liniennamen im Feed auch als Bahn-/S-/U-Bahn-Linie (route_type 0-2) vorkommt
const RAIL_REPLACEMENT = /^(SEV|(RB|RE|IRE|MEX|REX|RS|IC|ICE|EC)\s*\d)|^\s*\d*\s*EV\b|\d\s*EV\b|schienenersatz/i;

const profile: Profile = {
  // Neujahr, 1. Mai, 3. Oktober, 25./26. Dezember; Ostern: Karfreitag .. Pfingstmontag (50 = Pfingstsonntag)
  holidays: { fixed: [[1, 1], [5, 1], [10, 3], [12, 25], [12, 26]], easterOffsets: [-2, 0, 1, 39, 50, 51] },
  isBusType: (t) => t === 3 || (t >= 700 && t <= 799),
  isOnDemand: (r) => r.type === 715 || ON_DEMAND.test(`${r.short} ${r.long}`),
  isRailReplacement: (r, railNames) => r.type === 3 && (RAIL_REPLACEMENT.test(`${r.short} ${r.long}`) || (/^[SU]\s*\d/i.test(r.short) && railNames.has(r.short))),
  isDomesticStop: () => true,
};
export default profile;
