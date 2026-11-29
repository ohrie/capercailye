#!/usr/bin/env bash
# Wöchentlicher Neuaufbau: OSM-Auszug (DACH) laden, Kacheln und Bushaltestellen je Land bauen, prüfen, in live/ tauschen.
# Die Dateien in live/ bleiben unberührt, solange nicht alles gebaut und geprüft ist.
#
# Aufruf: update.sh            (Zeitplan: crontab; von Hand: siehe deploy/README.md)
# Env (alle optional):
#   ROOT            Datenverzeichnis mit live/ und work/            (/srv/capercailye)
#   PBF_URL         OSM-Auszug; Geofabrik liefert <URL>.md5 mit      (…/europe/dach-latest.osm.pbf)
#   AREA            Gebietskürzel im Dateinamen capercailye-<AREA>.pmtiles   (dach)
#   JAVA_XMX        Java-Heap für Planetiler                         (3g)
#   THREADS         Planetiler-Threads                               (nproc)
#   MIN_FREE_GB     Abbruch, wenn auf ROOT weniger frei ist          (80)
#   BUSSTOPS        1 = Bushaltestellen mitbauen, 0 = überspringen   (1)
#   BUSSTOPS_COUNTRIES  Länder der Haltestellen, je ein Profil transit/countries/<land>.sh   ("de ch at")
#   GTFS_REFRESH    auto = Feed nur laden, wenn keiner da ist oder ein neuer Fahrplan begonnen hat (s. u.),
#                   1 = immer neu laden, 0 = nie laden (vorhandenen nutzen)   (auto)
#   TODAY           YYYYMMDD, "heute" für die Regel unten (nur zum Testen)
#   TILES_DIR, TRANSIT_DIR  Skripte tiles/ und transit/              (/opt/capercailye/…)
#
# Bushaltestellen je Land (Profil transit/countries/<land>.sh; Datei capercailye-busstops[-<land>].pmtiles, de ohne Suffix):
#  - GTFS-Länder (de, ch): Der Feed wird nur geladen, wenn in work/gtfs noch keiner mit dem Präfix des Landes liegt
#    (de_full, ch) oder der neueste älter ist als der letzte Fahrplanwechsel (15. Dezember). Die Haltestellen-PMTiles
#    werden nur neu gebaut, wenn so ein Feed geladen wird oder die Datei in live/ fehlt. Das Datum des Feeds steht
#    im Verzeichnisnamen work/gtfs/<Präfix>-YYYYMMDD (setzt transit/build.sh).
#  - OSM-Länder (at): kein Feed; gebaut wird aus dem OSM-Auszug (OSM_PBF = work/<PBF>), wenn der Auszug neuer ist als
#    die Datei in live/ oder diese fehlt.
#  - Ein Fehler bei einem Land lässt dessen alte Datei in live/ stehen; die anderen Länder laufen weiter.
set -euo pipefail
umask 022

ROOT="${ROOT:-/srv/capercailye}"
PBF_URL="${PBF_URL:-https://download.geofabrik.de/europe/dach-latest.osm.pbf}"
AREA="${AREA:-dach}"
JAVA_XMX="${JAVA_XMX:-3g}"
THREADS="${THREADS:-$(nproc)}"
MIN_FREE_GB="${MIN_FREE_GB:-80}"
BUSSTOPS="${BUSSTOPS:-1}"
BUSSTOPS_COUNTRIES="${BUSSTOPS_COUNTRIES:-de ch at}"
GTFS_REFRESH="${GTFS_REFRESH:-auto}"
TODAY="${TODAY:-$(date +%Y%m%d)}"
TILES_DIR="${TILES_DIR:-/opt/capercailye/tiles}"
TRANSIT_DIR="${TRANSIT_DIR:-/opt/capercailye/transit}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

LIVE="$ROOT/live"
WORK="$ROOT/work"
BUILD="$WORK/build"
PREV="$WORK/prev"
LOGS="$WORK/logs"
GTFS="$WORK/gtfs"
PBF="$WORK/$(basename "$PBF_URL")"
UA=capercailye-updater

mkdir -p "$LIVE" "$BUILD" "$PREV" "$LOGS" "$GTFS"

# Nur ein Lauf gleichzeitig (Zeitplan und Handlauf)
exec 9>"$WORK/update.lock"
if ! flock -n 9; then
  echo "update.sh: es läuft schon ein Update (Sperre $WORK/update.lock), abgebrochen." >&2
  exit 1
fi

# Ausgabe in die Konsole und in work/logs/ (die neuesten 8 bleiben)
LOG="$LOGS/update-$(date +%Y%m%d-%H%M).log"
exec > >(tee -a "$LOG") 2>&1
ls -1t "$LOGS"/update-*.log 2>/dev/null | tail -n +9 | xargs -r rm -f -- || true

log() { printf '%s %s\n' "$(date '+%F %T')" "$*"; }

# --- Zeitmessung je Schritt, Speicher-Spitze über /usr/bin/time, falls vorhanden --------------
STEPS=()
T0=$SECONDS
HAVE_TIME=0
[[ -x /usr/bin/time ]] && HAVE_TIME=1

# timed <name> <befehl…>: führt aus, merkt Dauer und (falls möglich) größten RSS; gibt den Status des Befehls zurück
timed() {
  local name="$1" start=$SECONDS rc=0 tf="$WORK/.time-$1" rss=""
  shift
  if [[ $HAVE_TIME -eq 1 ]]; then
    /usr/bin/time -v -o "$tf" "$@" || rc=$?
    rss="$(awk -F': ' '/Maximum resident set size/{printf "%.1f GB RSS", $2/1048576}' "$tf" 2>/dev/null || true)"
    rm -f "$tf"
  else
    "$@" || rc=$?
  fi
  STEPS+=("$(printf '%-12s %5d s  %s%s' "$name" $((SECONDS - start)) "$rss" "$([[ $rc -ne 0 ]] && echo ' (fehlgeschlagen)')")")
  return "$rc"
}

# kleine Schritte ohne Speichermessung
mark() { STEPS+=("$(printf '%-12s %5d s' "$1" $((SECONDS - $2)))"); }

on_exit() {
  local rc=$?
  trap - EXIT
  rm -rf "$BUILD/tmp"
  echo
  log "Zusammenfassung ($((SECONDS - T0)) s gesamt):"
  (( ${#STEPS[@]} == 0 )) || printf '  %s\n' "${STEPS[@]}"
  if [[ $rc -eq 0 ]]; then
    for f in "$LIVE"/*.pmtiles; do [[ -e "$f" ]] && printf '  live: %s  %s\n' "$(du -h "$f" | cut -f1)" "$(basename "$f")"; done
    log "Update fertig."
  else
    log "FEHLER: Update abgebrochen (Status $rc), live/ ist unverändert. Log: $LOG"
  fi
  exit "$rc"
}
trap on_exit EXIT

# --- GTFS: wann ist ein neuer Feed fällig? -------------------------------------------------------
# gtfs_decide <gtfs-dir> <heute YYYYMMDD> <auto|1|0> [<Präfix>]: Status 0 = Feed neu laden, 1 = nicht;
# GTFS_WHY enthält die Begründung. Grenze = letzter 15. Dezember (Fahrplanwechsel). Präfix = Verzeichnisname
# des Feeds vor dem Datum (Profil PREFIX; Standard de_full).
gtfs_decide() {
  local dir="$1" today="$2" mode="$3" prefix="${4:-de_full}" year newest feed cutoff
  case "$mode" in
    1) GTFS_WHY="GTFS_REFRESH=1 erzwingt neuen Feed"; return 0 ;;
    0) GTFS_WHY="GTFS_REFRESH=0: kein neuer Feed"; return 1 ;;
  esac
  newest="$(ls -d "$dir/$prefix"-* 2>/dev/null | sort | tail -n1 || true)"
  year="${today:0:4}"
  (( 10#${today:4:4} >= 1215 )) || year=$((year - 1))
  cutoff="${year}1215"
  if [[ -z "$newest" ]]; then
    GTFS_WHY="noch kein Feed vorhanden"; return 0
  fi
  feed="$(basename "$newest")"; feed="${feed#"$prefix"-}"
  if [[ ! "$feed" =~ ^[0-9]{8}$ ]]; then
    GTFS_WHY="Feed-Datum aus '$newest' nicht lesbar"; return 0
  fi
  if (( feed < cutoff )); then
    GTFS_WHY="neuester Feed $feed ist älter als der letzte Fahrplanwechsel $cutoff"; return 0
  fi
  GTFS_WHY="neuester Feed $feed ist nicht älter als der letzte Fahrplanwechsel $cutoff"; return 1
}
# --- Ende gtfs_decide ---

log "Start: ROOT=$ROOT AREA=$AREA PBF_URL=$PBF_URL JAVA_XMX=$JAVA_XMX THREADS=$THREADS BUSSTOPS=$BUSSTOPS BUSSTOPS_COUNTRIES="$BUSSTOPS_COUNTRIES" GTFS_REFRESH=$GTFS_REFRESH TODAY=$TODAY"

# --- 1. Plattenplatz; Reste früherer Läufe wegräumen ------------------------------------------
rm -rf "$BUILD/tmp" "$WORK/.time-"* "$PBF.part"
rm -f "$BUILD"/capercailye-*
avail_kb="$(df -Pk "$ROOT" | awk 'NR==2{print $4}')"
if (( avail_kb < MIN_FREE_GB * 1048576 )); then
  log "zu wenig Plattenplatz: $((avail_kb / 1048576)) GB frei, gebraucht werden $MIN_FREE_GB GB (MIN_FREE_GB)"
  exit 1
fi
log "Plattenplatz: $((avail_kb / 1048576)) GB frei"

# --- 2. OSM-Auszug laden (nur wenn neuer) und mit der .md5 des Servers prüfen -------------------
step_start=$SECONDS
curl_args=(-fsSL --retry 3 -A "$UA" -R -o "$PBF.part")
[[ -f "$PBF" ]] && curl_args+=(-z "$PBF")
log "Download: $PBF_URL"
# Geofabrik leitet "-latest" auf einen Spiegel um; die .md5 liegt neben der Datei auf dem Spiegel.
final_url="$(curl "${curl_args[@]}" -w '%{url_effective}' "$PBF_URL")"
if [[ -s "$PBF.part" ]]; then
  log "neuer Auszug geladen ($(du -h "$PBF.part" | cut -f1)) von $final_url, prüfe md5"
  expected=""
  for md5_url in "$final_url.md5" "$PBF_URL.md5"; do
    expected="$(curl -fsSL --retry 3 -A "$UA" "$md5_url" 2>/dev/null | awk '{print $1; exit}' || true)"
    [[ -n "$expected" ]] && break
  done
  actual="$(md5sum "$PBF.part" | awk '{print $1}')"
  if [[ -z "$expected" || "$expected" != "$actual" ]]; then
    rm -f "$PBF.part"
    log "md5 stimmt nicht (erwartet '${expected:-?}', berechnet $actual)"
    exit 1
  fi
  mv -f "$PBF.part" "$PBF"
else
  rm -f "$PBF.part"
  log "Auszug unverändert (nicht neuer als $PBF), keine neue Datei geladen"
fi
mark download "$step_start"

# --- 3. Kacheln -----------------------------------------------------------------------------
log "Kacheln bauen (Planetiler, Heap $JAVA_XMX)"
JAVA_XMX="$JAVA_XMX" CAPERCAILYE_DATA="$BUILD" \
  timed tiles nice -n 10 "$TILES_DIR/build.sh" "$PBF" "$AREA" -- --threads="$THREADS"
rm -rf "$BUILD/tmp"   # Planetiler-Zwischendateien (viele GB) vor den Bushaltestellen freigeben
FILES=("capercailye-$AREA.pmtiles")

# --- 4. Bushaltestellen je Land (Fehler bei einem Land lassen dessen alte Datei in live/ stehen) ---------
# country_info <land>: liest das Profil in einer Subshell; setzt C_PREFIX, C_SUFFIX, C_OSM (1 = Haltestellen aus OSM),
# C_GTFS (1 = GTFS-Feed). Gleiche Regel wie transit/build.sh.
country_info() {
  local out
  out="$(
    set -euo pipefail
    GTFS_REGIONS=()
    # shellcheck source=/dev/null
    source "$TRANSIT_DIR/countries/$1.sh"
    osm=0; [[ -n "${OSM_ISO:-}" ]] && osm=1
    gtfs=0; [[ -n "${GTFS_URL:-}" && ( $osm -eq 0 || ${#GTFS_REGIONS[@]} -gt 0 ) ]] && gtfs=1
    printf '%s|%s|%s|%s' "${PREFIX:-}" "${SUFFIX:-}" "$osm" "$gtfs"
  )" || return 1
  IFS='|' read -r C_PREFIX C_SUFFIX C_OSM C_GTFS <<<"$out"
}

if [[ "$BUSSTOPS" == "1" ]]; then
  for country in $BUSSTOPS_COUNTRIES; do
    if [[ ! "$country" =~ ^[a-z]{2}$ ]] || ! country_info "$country"; then
      log "Warnung: Haltestellen $country: kein lesbares Länderprofil (transit/countries/$country.sh), übersprungen"
      continue
    fi
    f="capercailye-busstops$C_SUFFIX.pmtiles"
    build_busstops=0
    refresh=()
    why=""
    GTFS_WHY=""
    if [[ "$C_GTFS" == "1" ]] && gtfs_decide "$GTFS" "$TODAY" "$GTFS_REFRESH" "$C_PREFIX"; then
      refresh=(--refresh)
      build_busstops=1
      why="neuer Feed wird geladen ($GTFS_WHY)"
    elif [[ "$C_OSM" == "1" && ! -e "$LIVE/$f" ]]; then
      build_busstops=1
      why="es gibt noch keine Datei in live/, baue aus dem OSM-Auszug"
    elif [[ "$C_OSM" == "1" && "$PBF" -nt "$LIVE/$f" ]]; then
      build_busstops=1
      why="OSM-Auszug ist neuer als die Datei in live/"
    elif [[ ! -e "$LIVE/$f" ]]; then
      build_busstops=1
      why="${GTFS_WHY:-keine Datei}; es gibt aber noch keine Datei in live/, baue aus dem vorhandenen Feed"
    elif [[ "$C_GTFS" == "1" ]]; then
      why="kein neuer Fahrplan ($GTFS_WHY)"
    else
      why="OSM-Auszug nicht neuer als die Datei in live/"
    fi
    if [[ $build_busstops -eq 0 ]]; then
      log "Haltestellen $country: $why, übersprungen"
      continue
    fi
    log "Haltestellen $country bauen: $why"
    if GTFS_DIR="$GTFS" OSM_PBF="$PBF" CAPERCAILYE_DATA="$BUILD" timed "busstops-$country" \
        "$TRANSIT_DIR/build.sh" "$country" "${refresh[@]}"; then
      FILES+=("$f")
      if [[ "$C_GTFS" == "1" ]]; then
        # nur den neuesten Feed des Landes behalten (rm -rf auf einen Symlink entfernt nur den Link)
        mapfile -t feeds < <(ls -d "$GTFS/$C_PREFIX"-* 2>/dev/null | sort)
        if (( ${#feeds[@]} > 1 )); then
          for old in "${feeds[@]:0:${#feeds[@]}-1}"; do
            log "alter GTFS-Feed entfernt: $old"
            rm -rf -- "$old"
          done
        fi
      fi
    else
      log "Warnung: Haltestellen $country fehlgeschlagen, die alte Datei bleibt in live/"
      rm -f "$BUILD/$f"
    fi
    rm -rf "$BUILD/tmp"
    rm -f "$BUILD/capercailye-busstops$C_SUFFIX.geojsonl"
  done
else
  log "Bushaltestellen übersprungen (BUSSTOPS=$BUSSTOPS)"
fi
rm -rf "$BUILD/tmp"

# --- 5. Prüfen (alles, bevor etwas getauscht wird) ---------------------------------------------
step_start=$SECONDS
for f in "${FILES[@]}"; do
  live_arg=()
  [[ -e "$LIVE/$f" ]] && live_arg=("$LIVE/$f")
  bun "$SCRIPT_DIR/check.ts" "$BUILD/$f" "${live_arg[@]}"
done
mark check "$step_start"

# --- 6. Tauschen: alte Datei als harter Link nach prev/ (Rollback), neue per rename() nach live/ -------
for f in "${FILES[@]}"; do
  [[ -e "$LIVE/$f" ]] && ln -f "$LIVE/$f" "$PREV/$f"
  mv -f "$BUILD/$f" "$LIVE/$f"
  log "getauscht: $f ($(du -h "$LIVE/$f" | cut -f1))"
done
