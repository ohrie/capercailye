#!/usr/bin/env bash
# Bushaltestellen aus dem gesamtdeutschen GTFS-Feed (gtfs.de, de_full) nach PMTiles.
#
# Aufruf: transit/build.sh [land] [--refresh] [-- <Optionen fuer busstops.ts>]
#   z. B.  transit/build.sh
#          transit/build.sh -- --min 6 --bbox 7.5,47.5,10.5,49.8
#          transit/build.sh --refresh        # Feed neu laden (sonst wird der zuletzt geladene benutzt)
#          transit/build.sh ch               # Schweiz (Profil transit/countries/ch.sh + ch.ts)
# land:    Standard de; je Land transit/countries/<land>.sh (Download, Praefix, Dateinamen, Quellenangabe)
#          und <land>.ts (Feiertage, Bus-Typen, Bedarfs-/Ersatzverkehr, Landesfilter)
# Ausgabe: $CAPERCAILYE_DATA/capercailye-busstops[-<land>].pmtiles (+ .geojsonl, + Statistik in tmp/); de ohne Suffix
#          transit/build.sh at               # Oesterreich (nur OSM, Profil transit/countries/at.sh; OSM_PBF muss gesetzt sein)
# OSM:     Profile mit OSM_ISO bekommen ihre Haltestellen aus OSM (osmstops.ts), gemischt mit GTFS fuer die Regionen aus GTFS_REGIONS
# Env:     GTFS_URL (ueberschreibt die URL des Profils), CAPERCAILYE_DATA, GTFS_DIR, OSM_PBF (OSM-Extrakt, das das Land enthaelt)
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DATA_DIR="${CAPERCAILYE_DATA:-$HOME/.local/share/capercailye}"
GTFS_ROOT="${GTFS_DIR:-$DATA_DIR/gtfs}"
COUNTRY=de
GTFS_REGIONS=()
[[ "${1:-}" =~ ^[a-z]{2}$ ]] && { COUNTRY="$1"; shift; }
[[ -f "$SCRIPT_DIR/countries/$COUNTRY.sh" ]] || { echo "kein Laenderprofil: countries/$COUNTRY.sh" >&2; exit 2; }
# shellcheck source=/dev/null
source "$SCRIPT_DIR/countries/$COUNTRY.sh"   # setzt SUFFIX, ATTR, GTFS_URL, PREFIX, feed_stamp; OSM: OSM_ISO, OSM_REGION_LEVEL, GTFS_REGIONS
OSM_ISO="${OSM_ISO:-}"; GTFS_URL="${GTFS_URL:-}"
USE_OSM=0; [[ -n "$OSM_ISO" ]] && USE_OSM=1
# GTFS: Profil mit GTFS_URL; bei OSM-Profilen nur, wenn GTFS_REGIONS Regionen nennt (Rest kommt aus OSM)
USE_GTFS=0; [[ -n "$GTFS_URL" && ( $USE_OSM -eq 0 || ${#GTFS_REGIONS[@]} -gt 0 ) ]] && USE_GTFS=1
REFRESH=0
[[ "${1:-}" == "--refresh" ]] && { REFRESH=1; shift; }
[[ "${1:-}" == "--" ]] && shift

mkdir -p "$DATA_DIR/tmp" "$GTFS_ROOT"

if [[ $USE_GTFS -eq 1 ]]; then
  # Neuester bereits geladener Feed (Verzeichnis <PREFIX>-YYYYMMDD mit entpacktem data/).
  latest_dir() { ls -d "$GTFS_ROOT"/"$PREFIX"-[0-9]*/ 2>/dev/null | sort | tail -n1 | sed 's:/$::'; }
  FEED_DIR="$(latest_dir || true)"

  if [[ $REFRESH -eq 1 || -z "$FEED_DIR" ]]; then
    # Stand des Feeds aus dem HTTP-Kopf (Last-Modified), Groesse vorab ausgeben
    hdr="$(curl -sIL "$GTFS_URL")"
    size="$(printf '%s' "$hdr" | tr -d '\r' | awk -F': ' 'tolower($1)=="content-length"{v=$2} END{print v}')"
    stamp="$(feed_stamp "$hdr")"
    [[ -n "$stamp" ]] || { echo "Stand des Feeds nicht ermittelbar" >&2; exit 1; }
    FEED_DIR="$GTFS_ROOT/$PREFIX-$stamp"
    echo "GTFS: $GTFS_URL (${size:-?} Bytes, Stand $stamp)" >&2
    if [[ ! -d "$FEED_DIR/data" ]]; then
      avail_kb="$(df -Pk "$GTFS_ROOT" | awk 'NR==2{print $4}')"
      (( avail_kb > 8 * 1048576 )) || { echo "zu wenig Plattenplatz (< 8 GiB frei)" >&2; exit 1; }
      mkdir -p "$FEED_DIR"
      curl -fL --retry 3 -o "$FEED_DIR/gtfs-$PREFIX.zip" "$GTFS_URL"
      unzip -q -o "$FEED_DIR/gtfs-$PREFIX.zip" -d "$FEED_DIR/data"
    fi
  fi
  echo "GTFS-Verzeichnis: $FEED_DIR/data" >&2

  # Stand des Feeds (Datum aus dem Verzeichnisnamen <PREFIX>-YYYYMMDD) fuer die Quellenangabe der App;
  # fehlt das Muster, bleibt FEED_DATE leer und der Stand entfaellt.
  FEED_DATE=""
  if [[ "$(basename "$FEED_DIR")" =~ ^$PREFIX-([0-9]{4})([0-9]{2})([0-9]{2})$ ]]; then
    FEED_DATE="${BASH_REMATCH[1]}-${BASH_REMATCH[2]}-${BASH_REMATCH[3]}"
  fi
fi

GEOJSONL="$DATA_DIR/capercailye-busstops$SUFFIX.geojsonl"
OUT="$DATA_DIR/capercailye-busstops$SUFFIX.pmtiles"

STATS="$DATA_DIR/tmp/busstops-stats$SUFFIX.json"
FEED_DATE="${FEED_DATE:-}"
GTFS_ARGS=()
if [[ $USE_OSM -eq 1 ]]; then
  # OSM-Haltestellen: Grenzen (ISO3166-1/-2-Relationen) und Haltestellen aus dem PBF mit osmium, dann osmstops.ts
  [[ -n "${OSM_PBF:-}" && -f "$OSM_PBF" ]] || { echo "OSM_PBF (OSM-Extrakt mit dem Land) nicht gesetzt oder nicht vorhanden" >&2; exit 2; }
  T="$DATA_DIR/tmp/osm-busstops$SUFFIX"
  mkdir -p "$T"
  osmium tags-filter "$OSM_PBF" -o "$T/raw.osm.pbf" --overwrite \
    r/ISO3166-1:alpha2 r/ISO3166-2 nwr/highway=bus_stop nwr/public_transport=platform,stop_position >&2
  osmium tags-filter "$T/raw.osm.pbf" -o "$T/bound.osm.pbf" --overwrite r/ISO3166-1:alpha2 r/ISO3166-2 >&2
  osmium export "$T/bound.osm.pbf" -f geojson --geometry-types=polygon --overwrite -o "$T/boundaries.geojson" >&2
  osmium tags-filter "$T/raw.osm.pbf" -o "$T/stops.osm.pbf" --overwrite nwr/highway=bus_stop nwr/public_transport=platform,stop_position >&2
  osmium export "$T/stops.osm.pbf" -f geojsonseq --geometry-types=point,linestring,polygon --add-unique-id=type_id --overwrite -o "$T/stops.geojsonseq" >&2
  # Stand des OSM-Auszugs (Replikationszeitstempel im PBF-Kopf, also Datenstand und nicht Downloaddatum) fuer die Quellenangabe;
  # bei gemischten Profilen gilt der GTFS-Stand (FEED_DATE schon gesetzt). Fehlt der Zeitstempel, entfaellt der Stand.
  if [[ -z "$FEED_DATE" ]]; then
    osm_ts="$(osmium fileinfo -g header.option.osmosis_replication_timestamp "$OSM_PBF" 2>/dev/null || true)"
    [[ "$osm_ts" =~ ^([0-9]{4}-[0-9]{2}-[0-9]{2})T ]] && FEED_DATE="${BASH_REMATCH[1]}"
  fi
  OSM_ARGS=(--boundaries "$T/boundaries.geojson" --stops "$T/stops.geojsonseq" --iso "$OSM_ISO" --region-level "${OSM_REGION_LEVEL:-4}")
  if [[ $USE_GTFS -eq 1 ]]; then
    bun "$SCRIPT_DIR/osmstops.ts" "${OSM_ARGS[@]}" --gtfs-regions "$(IFS=,; echo "${GTFS_REGIONS[*]}")" \
      --regions-out "$T/gtfs-regions.geojson" --out "$T/osm.geojsonl" --stats "$T/osm-stats.json"
    GTFS_ARGS=(--regions "$T/gtfs-regions.geojson" --src gtfs)
  else
    bun "$SCRIPT_DIR/osmstops.ts" "${OSM_ARGS[@]}" --out "$GEOJSONL" --stats "$STATS"
  fi
fi

if [[ $USE_GTFS -eq 1 ]]; then
  bun "$SCRIPT_DIR/busstops.ts" --gtfs "$FEED_DIR/data" --out "$GEOJSONL" --country "$COUNTRY" \
    --stats "$STATS" "${GTFS_ARGS[@]}" "$@"
  if [[ $USE_OSM -eq 1 ]]; then   # gemischt: OSM-Teil anhaengen, Zahlen zusammenfuehren
    cat "$T/osm.geojsonl" >> "$GEOJSONL"
    bun -e 'const [a,b]=process.argv.slice(1);const fs=require("fs");fs.writeFileSync(a,JSON.stringify({...JSON.parse(fs.readFileSync(a,"utf8")),...JSON.parse(fs.readFileSync(b,"utf8"))},null,2)+"\n")' "$STATS" "$T/osm-stats.json"
  fi
fi

# Beschreibung (tippecanoe -N) mit dem Stand (GTFS: Feed, OSM: Replikationszeitstempel des Auszugs); die App liest `feed_date=YYYY-MM-DD` daraus.
DESC_ARGS=()
[[ -n "$FEED_DATE" ]] && DESC_ARGS=(-N "capercailye bus stops; feed_date=$FEED_DATE")

# Schema (fest, mit dem Stil abgestimmt): Layer bus_stop, Punkte, z10-14, keine Ausduennung.
tippecanoe -q --force -o "$OUT" -l bus_stop -Z10 -z14 -r1 \
  --no-feature-limit --no-tile-size-limit \
  -n "capercailye bus stops" "${DESC_ARGS[@]}" \
  -A "$ATTR" \
  "$GEOJSONL" >&2
ls -l "$OUT" >&2
