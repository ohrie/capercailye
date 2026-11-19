# Laenderprofil Deutschland fuer build.sh (gtfs.de, Feed de_full, kostenlose Basisversion).
PREFIX="de_full"          # Verzeichnis $GTFS_DIR/<PREFIX>-YYYYMMDD
SUFFIX=""                 # Ausgabe capercailye-busstops<SUFFIX>.pmtiles
ATTR="Fahrplandaten: DELFI e.V. / gtfs.de, CC BY 4.0"
GTFS_URL="${GTFS_URL:-https://download.gtfs.de/germany/free/latest.zip}"
# Stand des Feeds (YYYYMMDD) aus den HTTP-Koepfen ($1) der Download-URL: Last-Modified
feed_stamp() { date -u -d "$(printf '%s' "$1" | tr -d '\r' | awk -F': ' 'tolower($1)=="last-modified"{sub(/^[^:]*: /,"");v=$0} END{print v}')" +%Y%m%d; }
