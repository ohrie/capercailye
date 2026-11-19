# Laenderprofil Oesterreich fuer build.sh: Bushaltestellen aus OSM (osmstops.ts), kein GTFS.
# OSM_PBF: OSM-Extrakt, der Oesterreich enthaelt (z. B. Geofabrik DACH), muss per Env gesetzt sein.
SUFFIX="-at"
ATTR="© OpenStreetMap-Mitwirkende"
OSM_ISO="AT"              # Land: Relation ISO3166-1:alpha2 = AT (admin_level 2) ist der Landesfilter
OSM_REGION_LEVEL="4"      # Bundeslaender: ISO3166-2 AT-1 .. AT-9, admin_level 4
# Bundeslaender mit GTFS-Feed (ISO3166-2-Codes, z. B. (AT-9) fuer Wien): dort kommen die Haltestellen aus GTFS, sonst aus OSM.
# Leer = ganz Oesterreich aus OSM. Mit Eintraegen zusaetzlich noetig: GTFS_URL, PREFIX, feed_stamp (wie de.sh) und countries/at.ts (wie de.ts).
GTFS_REGIONS=()
