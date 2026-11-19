# Laenderprofil Schweiz fuer build.sh (opentransportdata.swiss, Fahrplan GTFS2020, alle Verkehrsmittel).
PREFIX="ch"
SUFFIX="-ch"
ATTR="Fahrplandaten: opentransportdata.swiss"
# Permalink leitet auf die aktuelle ZIP des Fahrplanjahres weiter (zum Fahrplanwechsel auf das neue Jahr umstellen, z. B. timetable-2027-gtfs2020)
GTFS_URL="${GTFS_URL:-https://data.opentransportdata.swiss/de/dataset/timetable-2026-gtfs2020/permalink}"
# Datum steht im Dateinamen der Weiterleitung (gtfs_fp2026_YYYYMMDD.zip); der Speicher dahinter beantwortet HEAD nicht
feed_stamp() { printf '%s' "$1" | grep -oE 'gtfs_fp[0-9]{4}_[0-9]{8}' | head -n1 | grep -oE '[0-9]{8}$'; }
