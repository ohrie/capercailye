# Laenderprofil Schweiz fuer build.sh (opentransportdata.swiss, Fahrplan GTFS2020, alle Verkehrsmittel).
PREFIX="ch"
SUFFIX="-ch"
ATTR="Fahrplandaten: opentransportdata.swiss"
# Permalink leitet auf die aktuelle ZIP des Fahrplanjahres weiter. Das Fahrplanjahr wechselt wie die GTFS-Regel des Updaters
# am 15. Dezember (ab dann timetable-<Jahr+1>-gtfs2020); GTFS_URL (Env) übersteuert. Ist der neue Datensatz noch nicht
# veröffentlicht, schlägt der Lauf fehl und die alte Datei bleibt stehen (der Updater versucht es wöchentlich neu).
CH_YEAR=$(( $(date +%Y) + (10#$(date +%m%d) >= 1215 ? 1 : 0) ))
GTFS_URL="${GTFS_URL:-https://data.opentransportdata.swiss/de/dataset/timetable-$CH_YEAR-gtfs2020/permalink}"
# Datum steht im Dateinamen der Weiterleitung (gtfs_fp2026_YYYYMMDD.zip); der Speicher dahinter beantwortet HEAD nicht
feed_stamp() { printf '%s' "$1" | grep -oE 'gtfs_fp[0-9]{4}_[0-9]{8}' | head -n1 | grep -oE '[0-9]{8}$'; }
