# transit/ – Bushaltestellen aus GTFS und OSM

Erzeugt aus dem gesamtdeutschen GTFS-Fahrplan eine kleine PMTiles-Datei mit allen Bushaltestellen, die an
einem Samstag **und** an einem Sonntag mindestens 4 Abfahrten haben (SPEC.md, Abschnitt 5).

## Aufruf

`transit/build.sh [land] [--refresh] [-- <Optionen>]`; `land` ist `de` (Standard, alle bisherigen Aufrufe bleiben gleich), `ch` oder `at` (nur OSM, siehe unten).

```sh
transit/build.sh                                  # nutzt den zuletzt geladenen Feed (lädt beim ersten Mal)
transit/build.sh --refresh                        # aktuellen Feed neu laden
transit/build.sh -- --min 6                       # Schwelle ändern (Standard 4)
transit/build.sh -- --bbox 7.5,47.5,10.5,49.8     # nur ein Ausschnitt (minLon,minLat,maxLon,maxLat)
transit/build.sh -- --saturday 2026-11-28         # andere Woche erzwingen
```

Benötigt `bun`, `curl`, `unzip`, `tippecanoe`. Laufzeit rund 45 s (Zählen ca. 30 s, tippecanoe ca. 15 s), Speicher
einige hundert MB (stop_times.txt mit 2,1 GB wird gestreamt). Plattenplatz für den Feed: Zip 263 MiB + entpackt 2,1 GB.

Ausgabe (im Verzeichnis `CAPERCAILYE_DATA`):

- `$CAPERCAILYE_DATA/capercailye-busstops.pmtiles` (rund 24 MB für ganz Deutschland, 124 265 Haltestellen)
- `$CAPERCAILYE_DATA/capercailye-busstops.geojsonl` (Zwischendatei, GeoJSON Lines)
- `$CAPERCAILYE_DATA/tmp/busstops-stats.json` (Zahlen des Laufs)

Zusätzliche Optionen von `transit/busstops.ts` (nach `--`): `--cluster-m 150`, `--merge-m 75` (Regel 9, `0` schaltet das
Zusammenfassen ab), `--include-on-demand`,
`--include-rail-replacement`, `--all <datei.geojsonl>` (alle Haltestellen mit Abfahrten, auch unter der Schwelle, zur Diagnose).

## Länderprofile

Gemeinsamer Kern: `busstops.ts` (GTFS lesen, Betriebstage, Abfahrten zählen, Zusammenfassen, Auswahl, GeoJSONL) und
`build.sh` (Download, tippecanoe). Je Land zwei kleine Dateien in `transit/countries/`:

- `<land>.sh` (von `build.sh` eingelesen): `GTFS_URL` (per Env überschreibbar), `PREFIX` (Feedverzeichnis `<PREFIX>-YYYYMMDD`),
  `SUFFIX` (Ausgabe `capercailye-busstops<SUFFIX>.pmtiles`, `.geojsonl`, `tmp/busstops-stats<SUFFIX>.json`), `ATTR`
  (Quellenangabe in den PMTiles-Metadaten), `feed_stamp` (Stand des Feeds aus den HTTP-Köpfen).
- `<land>.ts` (Typ `Profile` in `profile.ts`): Feiertage (feste Tage und Tage relativ zu Ostern), Bus-`route_type`,
  Erkennung von Bedarfs- und Schienenersatzverkehr, Landesfilter für Masten (`isDomesticStop`).

Neues GTFS-Land: beide Dateien anlegen, `transit/build.sh <land>`. Neues OSM-Land: siehe „Neues Land hinzufügen“. Der Kern kennt derzeit **einen Feed je Land**;
mehrere Feeds (etwa Österreich je Verbund) bräuchten eine Liste in `<land>.sh` und im Kern das Einlesen mehrerer
GTFS-Verzeichnisse mit getrennten Stop-ID-Räumen (noch nicht umgesetzt).

## Schema der Tiles (fest)

Ein Layer `bus_stop`, Punkte, Zoom 10–14, keine Ausdünnung (`-r1`, `--no-feature-limit`, `--no-tile-size-limit`).
Attribute: `name` (string), `sat` (int, Abfahrten Samstag), `sun` (int, Abfahrten Sonntag), `min` (int, `min(sat, sun)`).
Nur Länder mit OSM-Quelle (`at`): `src` = `osm` bzw. `gtfs` (Herkunft); OSM-Haltestellen haben **kein** `sat`/`sun`/`min` und
gegebenenfalls kein `name`. Die Dateien für `de` und `ch` enthalten `src` nicht (unverändert).

## Quelle, Lizenz, Quellenangabe

- Quelle: <https://gtfs.de/de/feeds/de_full/> – Feed „de_full“ (Deutschland gesamt, alle Verkehrsmittel inkl. Bus),
  kostenlose Basisversion `https://download.gtfs.de/germany/free/latest.zip`, ohne Registrierung. Datenbasis ist der
  NeTEx-Datensatz von DELFI e.V., den gtfs.de täglich nach GTFS konvertiert.
- Gültigkeit der kostenlosen Version: nur die nächsten 30 Tage (Stand 2026-11-07: 7.11.–7.12.2026). Die Haltestellenkarte
  gibt also einen Schnappschuss wieder und sollte mit `--refresh` aufgefrischt werden. Die erweiterten (kostenpflichtigen)
  Feeds mit voller Fahrplanperiode werden nicht verwendet.
- Lizenz: Creative Commons Namensnennung 4.0 (CC BY 4.0), <https://creativecommons.org/licenses/by/4.0/>. gtfs.de nennt
  keinen verbindlichen Wortlaut; `attributions.txt` im Feed nennt DELFI e.V. und GTFS.de als Hersteller.
- Vorschlag für den Blattrand: **Bushaltestellen: Fahrplandaten DELFI e.V., aufbereitet von gtfs.de (CC BY 4.0), von capercailye
  ausgewertet**. In der App steht `Fahrplandaten: DELFI e.V. / gtfs.de, ausgewertet (CC BY 4.0, Stand …)`, im PDF die Kurzform
  `Fahrplandaten: DELFI/gtfs.de, ausgewertet (CC BY 4.0)`; Lizenz-URL und Änderungsvermerk stehen auf `/quellen/`. (Die Auswahl ist eine Bearbeitung, das
  ist bei CC BY zu kennzeichnen; der Zusatz „ausgewertet“ erfüllt das.)

## Stand des Feeds in den Tiles

`build.sh` leitet das Datum des Feeds aus dem Verzeichnisnamen `de_full-YYYYMMDD` ab (das Datum kommt
aus `Last-Modified` des Downloads) und schreibt es als `feed_date=YYYY-MM-DD` in die
PMTiles-Beschreibung (`tippecanoe -N "capercailye bus stops; feed_date=…"`, Feld `description`). Die
Web-App zeigt daraus „Stand TT.MM.JJJJ“ in Seitenleiste und Karten-Attribution (nicht im PDF). Passt der
Verzeichnisname nicht zum Muster, entfällt `-N` und damit der Stand. Prüfen: in der App
`__capercailye.credits.busstops`.

## Regeln

1. **Nur Bus:** `route_type` 3 sowie 700–799. Im Feed kommt nur Typ 3 vor (23 124 Linien); 7xx gibt es nicht
   (Typ 715 wäre als Bedarfsverkehr ausgeschlossen).
2. **Bedarfsverkehr ausgeschlossen** (352 Linien): Der Feed führt Rufbusse, Anruf-Sammeltaxis usw. als Typ 3 und
   kennzeichnet sie nur im Linien­namen. Erkannt werden Namen mit Rufbus, AST, ALT, ALF, ALFA, ALiTa, Anruf…, …taxi…, Bedarf…,
   On-Demand, Flex… (Muster `ON_DEMAND` in `busstops.ts`). Begründung: Sie fahren nur nach Anmeldung und sind keine
   Abfahrten, auf die man sich am Mast verlassen kann. Bürgerbusse mit festem Fahrplan bleiben drin.
3. **Schienenersatzverkehr ausgeschlossen** (554 Linien): Ersatzbusse stehen unter Typ 3 mit Bahn-Liniennamen
   (RB…, RE…, SEV…, …EV, S/U-Linien, deren Name im Feed auch als Bahnlinie vorkommt). Sie sind vorübergehend und würden
   Bahnhöfe zu Bushaltestellen machen.
4. **Normale Woche:** Standard ist der Samstag nächst der Mitte des Gültigkeitszeitraums, dessen Woche (Mo–So) komplett
   im Zeitraum liegt und keinen bundesweiten Feiertag enthält (Neujahr, Karfreitag, Ostern, 1. Mai, Himmelfahrt,
   Pfingsten, 3. Oktober, 25./26. Dezember). Für den Feed vom 2026-11-07 ist das **Samstag 21.11.2026 und Sonntag 22.11.2026**.
   Landesfeiertage und Schulferien werden nicht berücksichtigt.
5. **Betriebstage:** `calendar.txt` (Wochentag, Zeitraum) plus `calendar_dates.txt` (Typ 1 = hinzu, Typ 2 = entfällt);
   Dienste, die nur in `calendar_dates` stehen, werden ebenfalls erfasst. Fahrten mit Zeiten ≥ 24:00 zählen zum Betriebstag.
6. **Abfahrt** = ein `stop_time` mit `pickup_type != 1`, der nicht der letzte Halt (höchste `stop_sequence`) der Fahrt ist.
   Samstag und Sonntag werden getrennt gezählt. (`pickup_type` 2 = „nach Anruf“ zählt wie verlangt mit; im Feed 277 251 solcher
   Halte, 2 % aller gezählten Zeilen.)
7. **Eine Haltestelle je Ort:** Masten (`location_type` 0) werden zuerst über `parent_station` zusammengefasst, danach
   Einheiten mit gleichem `stop_name` (ohne Beachtung von Groß-/Kleinschreibung) und höchstens 150 m Abstand
   (Einfachverknüpfung). Der zweite Schritt fängt gegenüberliegende Masten ab, die an verschiedenen Elternstationen hängen oder
   keine haben; 150 m deckt Kreuzungen ab, und gleichnamige Haltestellen verschiedener Orte werden nicht vermischt, weil die Namen
   meist den Ort enthalten. Abfahrten der Masten werden addiert, die Position ist der Mittelpunkt der Masten mit Abfahrten.
   Größte beobachtete Ausdehnung einer zusammengefassten Haltestelle: 226 m.
8. **Auswahl:** `min(sat, sun) >= Schwelle` (Standard 4), je Haltestelle (nach Regel 7).
9. **Benachbarte Haltestellen zusammenfassen** (`--merge-m 75`): ausgewählte Haltestellen, die höchstens
   75 m auseinanderliegen, werden zu **einem** Symbol (Leader-Verfahren wie bei den Picknickplätzen im Tile-Profil,
   deterministisch). Sortierung: `min` absteigend, dann `sat + sun` absteigend, dann Name (Code-Einheiten-Vergleich),
   dann Länge und Breite. Die beste noch freie Haltestelle wird Repräsentant und nimmt alle freien innerhalb 75 m
   **von sich selbst** (keine Ketten). Position, Name und Abfahrten (`sat`, `sun`, `min`) sind die des Repräsentanten,
   es wird nichts addiert. Begründung: (a) benachbarte, verschieden benannte Haltestellen werden oft von denselben
   Fahrten nacheinander bedient, Addieren würde Fahrten doppelt zählen und schwache Haltestellen (2 + 2) über die
   Schwelle heben, deshalb wird erst ausgewählt und dann zusammengefasst; (b) es ist eine reine Darstellungsmaßnahme auf
   bereits gefilterten Kandidaten und ändert nicht, welche Orte eine brauchbare Verbindung haben. Gerechnet wird über
   alle ausgewählten Haltestellen, `--bbox` filtert erst danach (Ausschnitt-Läufe liefern dieselben Punkte wie der
   Gesamtlauf). `--all` bleibt unzusammengefasst. Feed 2026-11-07: 125 665 ausgewählt → 124 265 Symbole (1 400
   Zusammenfassungen), größte Gruppe 5 Haltestellen („BNA, Bahnhof 05“); `busstops-stats.json` enthält `mergeM`,
   `selectedBeforeMerge`, `selectedAfterMerge` und `largestMergedGroup`.

## Bekannte Eigenheiten der Daten

- Haltestellennamen stammen unbereinigt aus dem Feed; je nach Verbund mit oder ohne Komma nach dem Ort
  („Aachen, Marienhospital“ gegenüber „Veringenstadt Bahnhof“), gelegentlich mit doppeltem Ort („Rottweil Rottweil Obere Bahnhofstraße“).
- Elternstationen von Bahnhöfen enthalten oft auch Bahnsteige; gezählt werden nur Bus-Fahrten, die Position ist die der Busmasten.
- Ob Linien am Wochenende „wirklich“ fahren, hängt an der Qualität der Daten der Verkehrsunternehmen.

## Schweiz (`transit/build.sh ch`)

- Quelle: Fahrplan 2026 (GTFS2020) von opentransportdata.swiss, <https://data.opentransportdata.swiss/de/dataset/timetable-2026-gtfs2020>,
  ohne Registrierung. Download über den Permalink `…/timetable-2026-gtfs2020/permalink`, der auf die jeweils neueste
  `gtfs_fp2026_YYYYMMDD.zip` weiterleitet (Datum daraus = Stand; Stand 2026-11-18, 278 MiB, entpackt 4,5 GB). Zum
  Fahrplanwechsel (Dezember) auf `timetable-2027-gtfs2020` umstellen (`GTFS_URL`). Gültig 2025-12-14 bis 2026-12-12,
  also das ganze Fahrplanjahr, nicht nur 30 Tage.
- Nutzungsbedingungen (<https://opentransportdata.swiss/de/terms-of-use/>, Abschnitt 5): Pflicht ist die Angabe der URL
  `opentransportdata.swiss` als Bezugsort der Rohdaten; Veröffentlichung unter dem eigenen Namen. Vorschlag für den Blattrand:
  **Fahrplandaten: opentransportdata.swiss, von capercailye ausgewertet**. Keine weitere Lizenz.
- Regeln wie oben, abweichend: Bus = `route_type` 3 und 700–799 (700 Bus, 702 Express, 705 Nachtbus, 710, 715). Bedarf =
  Typ 715 („RUB“, 79 Linien; Namensmuster greifen nicht). Schienenersatz = Typ 714 oder `route_desc` „EV“ (324 Linien,
  Typ 700). Nachtbusse (705) zählen mit. Ausgeschlossen als Nicht-Bus: Tram (900), Schiff (1000), Seilbahn/Standseilbahn
  (13xx/14xx), Taxi (1500), Fernbus (202). `frequencies.txt` betrifft nur Seilbahnen und Schiffe, nicht Busse.
- Feiertage: Neujahr, Karfreitag, Ostern, Ostermontag, Auffahrt, Pfingsten, 1. August, 25./26. Dezember. Stichtage
  **Samstag 13.6. und Sonntag 14.6.2026** (Mitte der Gültigkeit). Kantonale Feiertage und Ferien bleiben unberücksichtigt;
  saisonale Linien (z. B. Passbusse im Hochsommer) zählen nur, wenn sie in dieser Woche fahren (`--saturday` wählt eine andere).
- Landesfilter: nur Masten mit `didok` 85… (UIC-Länderkennung Schweiz, einschließlich Liechtenstein). Der Feed enthält
  11 226 Auslandsmasten (Deutschland, Frankreich, Italien, Österreich), teils mit `ch:1:sloid:`-Ids und didok 11–14; eine
  Bounding-Box hätte sie nicht getrennt. Auslandshalte bleiben als Platzhalter in der Fahrt, damit der letzte Schweizer Halt
  einer Fahrt ins Ausland als Abfahrt zählt (140 026 Zeilen).
- Zahlen (Lauf ca. 70 s): 3742 Linien mit Bus-Typ, 3339 nach Ausschluss; 179 092 Bus-Fahrten am Wochenende, 2 810 688
  Abfahrten; 20 896 Haltestellen mit Abfahrten (Elternstationen fassen die Masten schon zusammen), 19 237 mit
  `min(sat, sun)` ≥ 4, 19 108 nach Zusammenfassen (75 m); Datei rund 3,2 MB (`capercailye-busstops-ch.pmtiles`).
  Verteilung `min`: 4–5: 284, 6–9: 871, 10–19: 3244, 20–49: 6857, 50–99: 4400, ≥ 100: 3452.
- Besonderheiten: Namen mit Ort und Komma („Zürich, Bellevue“), teils zweisprachig oder ohne Leerzeichen; Liechtenstein
  (Vaduz, Schaan) ist enthalten; Haltestellen von Bahnhöfen erscheinen nur mit ihren Bus-Abfahrten.

## OSM-Haltestellen (`transit/build.sh at`, Österreich)

Für Länder ohne frei nutzbaren Gesamtfeed kommen die Haltestellen aus OSM (`osmstops.ts`, gesteuert vom Profil). Das Profil
(`transit/countries/<land>.sh`) deklariert die Quelle:

- `OSM_ISO` (z. B. `AT`): schaltet OSM ein. Landesfilter ist das **Grenzpolygon** der Relation `ISO3166-1:alpha2` + `admin_level=2` aus
  dem PBF (kein Bounding-Box-Filter; Haltestellen in Nachbarländern und Liechtenstein/Südtirol-Randlagen fallen heraus).
- `OSM_REGION_LEVEL` (Standard 4): Regionen sind die Relationen mit `ISO3166-2` = `<ISO>-*` und diesem `admin_level` (Österreich:
  AT-1 … AT-9). Sie dienen der Statistik je Region und dem gemischten Betrieb.
- `GTFS_REGIONS=()`: Regionen (ISO3166-2) **mit** GTFS-Feed, z. B. `(AT-9)` für Wien. Leer (heute Standard) = alles aus OSM, kein
  Feed wird geladen. Mit Einträgen gilt je Region genau eine Quelle: Haltestellen in diesen Regionen nur aus GTFS (`busstops.ts --regions
  <gebiete.geojson> --src gtfs`, Masten außerhalb der Gebiete zählen nicht), alle anderen nur aus OSM, keine Doppelung. Dafür
  zusätzlich `GTFS_URL`, `PREFIX`, `feed_stamp` (wie `de.sh`) und `<land>.ts` (wie `de.ts`). **Dieser gemischte Weg ist nicht getestet**
  (es lag kein Feed vor); getestet sind nur der reine OSM-Lauf (`at`) und die unveränderten Läufe `de`/`ch` (GeoJSONL byte-gleich).
- Eingabe: `OSM_PBF` (Env) = OSM-Extrakt, der das Land enthält. Österreich: der DACH-Extrakt (6,3 GB) genügt, ein Zuschnitt ist
  unnötig, weil das Grenzpolygon filtert. Für große Länder (z. B. Frankreich) das Länder-PBF nehmen, nicht DACH.
- `ATTR`: Quellenangabe in den PMTiles-Metadaten.

Ablauf: `osmium tags-filter` (Grenzrelationen und Haltestellen, zwei Durchläufe über das PBF, ca. 80 s für DACH) → `osmium export`
nach GeoJSON/GeoJSONSeq (Arbeitsdateien in `$CAPERCAILYE_DATA/tmp/osm-busstops<SUFFIX>/`, rund 400 MB) → `osmstops.ts`. Gesamtlaufzeit
für Österreich rund 1,5 min; Ausgabe `capercailye-busstops-at.pmtiles` (5,4 MB, 36 619 Haltestellen), `.geojsonl` und
`tmp/busstops-stats-at.json` (Schlüssel `osm`: Zahlen und Haltestellen je Bundesland).

Regeln für OSM-Haltestellen:

1. **Alle Bushaltestellen:** `highway=bus_stop` oder `public_transport=platform|stop_position` mit `bus=yes`; Knoten, Wege (Mittelpunkt
   der Bounding-Box) und Flächen. Keine weiteren Filter (keine Mindestabfahrten; OSM kennt sie nicht).
2. **Ausgeschlossen:** `bus=no`; Lifecycle-Schlüssel (`disused…`, `abandoned…`, `razed…`, `removed…`, `demolished…`, `was…`,
   `proposed…`, `construction…`, `not…`, als Präfix `x:` oder `x=yes`); `platform`/`stop_position` ohne `bus=yes` (Bahn/Tram); außerhalb
   des Landespolygons; in Regionen mit GTFS. Haltestellen **ohne Namen bleiben** (Name aus `name`, sonst `official_name`; sonst fehlt
   `name`): Es sind echte Haltestellen, in Österreich nur 259 von 36 619 (0,7 %).
3. **Eine Haltestelle je Ort (Dedupe):** Mast, Bahnsteig und Halteposition derselben Haltestelle werden zusammengefasst, wenn der Name
   gleich ist (ohne Beachtung der Schreibweise) und der Abstand höchstens 50 m beträgt (bei beiden ohne Namen 20 m; Einfachverknüpfung).
   Es bleibt das Objekt mit der höchsten Art (Mast `highway=bus_stop` vor Bahnsteig vor Halteposition) und seiner Position.
4. **Zusammenfassen** benachbarter Haltestellen auf 75 m mit demselben Verfahren wie Regel 9 oben (`geo.ts`); Rangfolge: mit Name,
   Art, Name, Lage.

Zahlen Österreich (DACH-Extrakt vom 2026-11-19): 1 007 961 gelesene OSM-Objekte der DACH-Region, 222 114 im Umring des Landes; 103 314
Kandidaten; ausgeschlossen: 93 055 außerhalb des Landespolygons, 18 688 Bahnsteige/Haltepositionen ohne `bus=yes`, 487 Lifecycle,
5 `bus=no`; nach Dedupe 43 307, nach Zusammenfassen 36 619. Je Bundesland: Steiermark 8 081, Niederösterreich 8 222,
Oberösterreich 5 726, Tirol 3 621, Kärnten 3 078, Salzburg 2 670, Wien 2 090, Vorarlberg 1 805, Burgenland 1 326 (Summe 36 619, keine
Haltestelle ohne Region, keine Lücke oder Doppelung an den Landesgrenzen, auch nicht Wien/Niederösterreich).

Quelle und Quellenangabe: OpenStreetMap, ODbL; Pflicht ist nur die Namensnennung. Vorschlag für den Blattrand: **© OpenStreetMap-Mitwirkende**
(steht ohnehin als Kartengrundlage dort).

Stand: `build.sh` setzt für OSM-Profile ohne GTFS `feed_date=YYYY-MM-DD` in die Beschreibung aus `osmosis_replication_timestamp` im
PBF-Kopf (`osmium fileinfo -g header.option.osmosis_replication_timestamp`): der Datenstand des Auszugs, nicht das Downloaddatum (die
Datei kann später geladen oder umkopiert sein). Fehlt der Zeitstempel, entfällt `-N` wie bei GTFS. Gemischte Profile behalten den
GTFS-Stand. Österreich (DACH-Extrakt vom 2026-11-19): `feed_date=2026-11-18`.

## Neues Land hinzufügen

- **OSM-only (z. B. `fr`):** nur `transit/countries/fr.sh` (ohne Kernänderung): `SUFFIX="-fr"`, `ATTR`, `OSM_ISO="FR"`,
  `OSM_REGION_LEVEL` (Regionen = Relationen `ISO3166-2` = `FR-*` dieser Ebene, falls Statistik je Region gewünscht), `GTFS_REGIONS=()`.
  Aufruf `OSM_PBF=<frankreich>.osm.pbf transit/build.sh fr`. Frankreich ist nicht gebaut; es braucht das Länder-PBF (nicht DACH).
  Überseegebiete haben eigene `ISO3166-1`-Relationen und fehlen im Landespolygon (nur Mutterland im PBF-Ausschnitt relevant).
- **GTFS-only:** `<land>.sh` mit `GTFS_URL`, `PREFIX`, `SUFFIX`, `ATTR`, `feed_stamp` und `<land>.ts` (wie `de`/`ch`).
- **Gemischt:** beides, dazu `OSM_ISO` und `GTFS_REGIONS` (siehe oben).
