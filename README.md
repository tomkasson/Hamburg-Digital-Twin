# Hamburg-Twin 🛰️

**Prototyp eines Urban Digital Twin für Hamburg** (Verkehr & Umwelt) – ein privates Lernprojekt.

Offene Echtzeitdaten der Stadt Hamburg und weiterer Behörden werden automatisch erfasst, in
**PostgreSQL/PostGIS** mit Zeitbezug gespeichert und in einer Web-App in **2D (MapLibre)** und
**3D (CesiumJS + amtliche LoD2-Gebäude)** dargestellt. Analysen laufen zusätzlich in **QGIS**.
Ladesäulen und StadtRAD kommen per **MQTT** in Echtzeit; die Karte aktualisiert sich per
Server-Sent Events, sobald sich etwas ändert.

> Hinweis: Die Bezeichner im Code (Dateien, Funktionen, Tabellen) sind auf Albanisch –
> die Benutzeroberfläche ist vollständig auf Deutsch.

## Architektur

```
Datenquellen   Urban Data Platform Hamburg (OGC SensorThings API, OGC API Features)
               DWD (Bright Sky, Radar-WMS) · WSV PEGELONLINE · OpenStreetMap · basemap.de LoD2
     │  Abruf je Quelle im eigenen Takt (1–60 Min.) + MQTT-Push
     ▼
Sammler        src/mbledhesi.py → src/mbledhesi_qyteti.py   (Task Scheduler, jede Minute)
               src/live.py                                  (MQTT, im Server)
     │  nur Änderungen werden gespeichert
     ▼
Datenbank      PostgreSQL + PostGIS: Schemas trafiku (Zählstellen) und qyteti (Stadt)
     │  Views „jetzt“: v_parkimi_tani, v_trafiku_tani, …
     ▼
Server         src/server.py  → GeoJSON-API + /api/live (Server-Sent Events)
     ▼
Web-App        web/  → 2D/3D-Karte, Inhaltsverzeichnis, Wetter- und Elbe-Karte, Zeitleiste
               QGIS (qgis/) liest dieselbe Datenbank
```

## Datenquellen und Aktualität

| Ebene | Quelle | Aktualität (ca.) |
|---|---|---|
| Verkehrslage (~24.000 Abschnitte) | Urban Data Platform, OGC API Features | 5–6 Min. |
| Verkehrszählstellen | Urban Data Platform, SensorThings | 15-Min.-Intervalle |
| Polizeimeldungen, Baustellen | Urban Data Platform | 2 Min. / 60 Min. |
| Parkhäuser, P+R | Urban Data Platform | 2–5 Min. |
| E-Ladesäulen, StadtRAD | Urban Data Platform, SensorThings + **MQTT** | Echtzeit |
| Luftqualität (LQI, 14 Stationen) | Hamburger Luftmessnetz | stündlich |
| Wetter, Vorhersage, Warnungen | DWD über Bright Sky | 10–60 Min. |
| Wasserstand Elbe (St. Pauli) | WSV PEGELONLINE | 5 Min. |
| Niederschlagsradar | DWD WMS | 5 Min. |
| 3D-Gebäude LoD2 | basemap.de (BKG) | statisch |

**Sparsam mit Daten:** Jede Quelle wird nur in ihrem eigenen Takt abgefragt. Bei der Verkehrslage
wird zuerst nur 1 Objekt geprüft – nur wenn die Quelle einen neuen Zeitstempel hat, werden alle
24.000 Abschnitte geladen. Messwerte werden nur gespeichert, wenn sich der Wert ändert.

## Dateien

| Datei | Aufgabe |
|---|---|
| `config.toml` | Einstellungen: Quellen, Abruftakt (`cdo_min`), Gebiet, Port |
| `.env` | Datenbank-Passwort. **Nicht in Git.** |
| `src/konfig.py` | Liest Einstellungen, Logging (rotierend) |
| `src/api.py` · `src/oaf.py` | Clients für SensorThings API bzw. OGC API Features |
| `src/mbledhesi.py` | Sammler, wird jede Minute gestartet (Zählstellen alle 15 Min.) |
| `src/mbledhesi_qyteti.py` | Sammler für alle übrigen Stadtdaten, speichert nur Änderungen |
| `src/live.py` | MQTT-Echtzeit und Benachrichtigung der Karte |
| `src/server.py` | Webserver + GeoJSON-API + Live-Kanal |
| `src/db.py` | Datenbankzugriff |
| `src/ngre_databazen.py` · `ngarko_historine.py` · `ngarko_rruget.py` | Einmalig: Datenbank, Historie, OSM-Straßen |
| `src/analiza.py` | HTML-Bericht → `raporte/` |
| `db/*.sql` | Tabellen und Views (`schema.sql`, `qyteti.sql`, `rruget.sql`, `analiza.sql`) |
| `web/index.html` · `web/css/paneli.css` | Web-App |
| `web/js/app.js` | Steuerung: Ebenen, 2D ↔ 3D, Live-Puls |
| `web/js/shtresat.js` | Ebenenkatalog: Farben, Legenden, Popups |
| `web/js/harta2d.js` · `harta3d.js` | 2D-Karte (MapLibre) und 3D-Stadt (CesiumJS) |
| `web/js/te-dhenat.js` | Lädt Ebenen, aktualisiert sie bei Live-Ereignissen |
| `web/js/ikonat.js` · `ajri.js` · `kushtet.js` · `kontrolli.js` | SVG-Symbole · Smog-Fläche · Wetter/Elbe · Zeitleiste |
| `scripts/setup.ps1` · `regjistro_detyren.ps1` | Ersteinrichtung · Aufgabenplanung (Task Scheduler) |
| `qgis/ngarko_projektin.py` | Erstellt das QGIS-Projekt |

## Start

```powershell
cd $HOME\Hamburg-Twin
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1             # einmalig
.venv\Scripts\python -m pip install -r requirements.txt                 # Pakete (inkl. MQTT)
powershell -ExecutionPolicy Bypass -File scripts\regjistro_detyren.ps1  # automatische Erfassung
scripts\nis.cmd                                                          # Server (neu) starten + Karte öffnen
```

**Bedienung im Alltag:** Der Server läuft unsichtbar im Hintergrund und startet automatisch mit Windows.
Nach Code-Änderungen genügt ein Doppelklick auf `scripts\nis.cmd` (Neustart, Pakete werden bei Bedarf
aktualisiert). Zum Teilen: Doppelklick auf `scripts\ndaj_linkun.cmd` → öffentlicher Link (Cloudflare Quick Tunnel),
gültig, solange das Fenster offen ist. Server-Log: `logs\server.log`.

Voraussetzungen: Python 3.11+, PostgreSQL 18 mit PostGIS.

## QGIS

*Browser → PostgreSQL → New Connection*: Host `localhost`, Port `5432`, Datenbank `hamburg_twin`,
Benutzer `postgres`. Dann z. B. `trafiku.v_matjet` laden (Schlüssel `id`) und den Temporal
Controller mit `fillimi` / `fundi` aktivieren.

## Stand

- [x] Prototyp, Sammler, PostGIS, QGIS-Analyse, HTML-Bericht
- [x] Web-Karte 2D/3D mit LoD2, Verkehrslage, Polizei, Baustellen, Parken, Laden, StadtRAD, Luft, Radar, Wetter, Elbe
- [x] Echtzeit (MQTT + Server-Sent Events), datensparsame Erfassung
- [ ] Prognose (z. B. Verkehrslage in 1 Stunde) und „Was-wäre-wenn“-Szenarien

Quellen: Freie und Hansestadt Hamburg, Urban Data Platform (iot.hamburg.de, api.hamburg.de) ·
DWD (Bright Sky, Radar-WMS) · WSV PEGELONLINE · © OpenStreetMap contributors ·
3D-Gebäude © basemap.de / BKG, GeoBasis-DE.
