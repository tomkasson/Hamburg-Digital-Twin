# Hamburg-Twin 🛰️

Binjak dixhital i trafikut në Hamburg, një projekt mësimor.
Sensorët realë të numërimit (makina, kamionë, biçikleta) lexohen çdo 15 minuta nga
**Urban Data Platform Hamburg** (OGC SensorThings API), ruhen në **PostgreSQL/PostGIS**
dhe shfaqen në **QGIS** (dhe më vonë në web/3D).

```
Realiteti (sensorët në rrugë)
   │  SensorThings API  (iot.hamburg.de)
   ▼
src/mbledhesi.py  ── çdo 5 min (Task Scheduler)
   │
   ▼
PostGIS: databaza hamburg_twin, skema trafiku
   │  views: v_matjet · v_gjendja_tani · v_profili_orar
   ▼
QGIS (Temporal Controller) · Web (Faza 4) · 3D (Faza 5)
```

## Struktura

| Dosja / skedari | Çfarë ka |
|---|---|
| `config.toml` | Cilësimet (API, sa sensorë, sa histori, lidhja me DB) |
| `.env` | Fjalëkalimi i databazës. **Nuk shkon në Git.** |
| `db/schema.sql` | Tabelat dhe views |
| `src/konfig.py` | Lexon cilësimet + logging |
| `src/api.py` | Klienti i SensorThings API |
| `src/db.py` | Gjithë puna me PostGIS |
| `src/ngre_databazen.py` | Krijon databazën dhe skemën (një herë) |
| `src/ngarko_historine.py` | Ngarkon historinë e sensorëve aktivë |
| `src/mbledhesi.py` | Mbledhja e rregullt çdo 5 min |
| `src/mbledhesi_qyteti.py` | Burimet e tjera të qytetit (niset nga mbledhesi.py) → skema `qyteti` |
| `src/analiza.py` | Raporti HTML (profili, pikët, cilësia) → `raporte/` |
| `src/ngarko_rruget.py` | Rrugët nga OSM (Overpass) + map-matching me sensorët |
| `src/server.py` | Serveri i hartës web (API nga PostGIS) |
| `src/oaf.py` | Klienti për OGC API Features (api.hamburg.de) |
| `web/index.html` | **Aplikacioni**: një faqe, pamja 2D/3D, paneli i përmbajtjes, kartat, shiriti i kohës |
| `web/js/app.js` | Lidh gjithçka: shtresat aktive, kalimi 2D ↔ 3D, numëruesit |
| `web/js/shtresat.js` | Regjistri i shtresave: grupet, ngjyrat, legjenda, popup-et |
| `web/js/te-dhenat.js` | Merr shtresat nga API-ja dhe i rifreskon çdo 5 min |
| `web/js/harta2d.js` · `harta3d.js` | Pamja 2D (MapLibre) dhe 3D (CesiumJS + LoD2), me të njëjtën ndërfaqe |
| `web/js/ikonat.js` | Piktogramet e shtresave (canvas): P, rrufe, biçikletë, trekëndësh, kon |
| `web/js/ajri.js` | Cilësia e ajrit si sipërfaqe (interpolim IDW mes stacioneve) |
| `web/js/kushtet.js` | Kartat: moti (DWD, parashikim, paralajmërime) dhe Elba (matës + kurba e baticës) |
| `web/js/kontrolli.js` | Shiriti i kohës për numëruesit (periudha, hapi, film, Live) |
| `scripts/setup.ps1` | Konfigurimi i parë, gjithçka me një komandë |
| `scripts/regjistro_detyren.ps1` | Regjistron mbledhësin në Task Scheduler |
| `qgis/` | Projektet QGIS |
| `web/` | Harta web dhe 3D (më vonë) |
| `logs/` | Log-et e çdo skripti |

## Modeli i të dhënave (skema `trafiku`)

- **sensoret**: një rresht për çdo Datastream, me `geom` (Point, EPSG:4326), `lloji`, `statusi`
- **matjet**: seria kohore (`datastream_id`, `fillimi`, `fundi`, `vlera`), pa dublikata
- **mbledhjet**: gjurma e çdo nisjeje të mbledhësit
- **v_matjet**: matjet me gjeometrinë, për Temporal Controller në QGIS
- **v_gjendja_tani**: matja më e fundit e çdo sensori
- **v_profili_orar**: mesatarja sipas orës së ditës

Skema `qyteti` (Faza 6): **objektet** (stacione, segmente, njoftime; `aktiv` = ende në burim) + **matjet**
(numër, tekst ose JSON). Gjendja e trafikut ruhet vetëm kur ndryshon. Views: `v_trafiku_tani`, `v_parkimi_tani`,
`v_karikimi_tani`, `v_stadtrad_tani`, `v_ajri_tani`, `v_policia_tani`, `v_kantieret_tani`, `v_konteksti_tani`.

## Nisja

```powershell
cd $HOME\Hamburg-Twin
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1            # një herë
powershell -ExecutionPolicy Bypass -File scripts\regjistro_detyren.ps1 # mbledhja automatike
.venv\Scripts\python src\analiza.py        # raporti → raporte\raporti_fundit.html
.venv\Scripts\python src\ngarko_rruget.py  # rrugët OSM (një herë, ose kur shtohen sensorë)
.venv\Scripts\python src\server.py         # harta → http://localhost:8000
```

**Ngarkesa** = automjete tani ÷ percentili 95 i asaj pike. Sensorët numërojnë automjete,
nuk matin shpejtësi: ngjyra tregon sa e ngarkuar është rruga, jo bllokimin.

Kërkesat: Python 3.11+, PostgreSQL 18 me PostGIS (Stack Builder).

## QGIS

*Browser → PostgreSQL → New Connection*: host `localhost`, port `5432`,
database `hamburg_twin`, user `postgres`. Pastaj tërhiq `trafiku.v_matjet`
(çelësi: `id`) dhe aktivizo Temporal me `fillimi` / `fundi`.

## Plani

- [x] Faza 0: prototipi (GeoPackage, film në QGIS)
- [x] Faza 1: mbledhësi + PostGIS
- [x] Faza 2: QGIS mbi PostGIS (heatmap + Temporal, gjendja tani)
- [x] Faza 3: analiza (profili javor, pikët, cilësia) + raporti HTML
- [x] Faza 4: harta web, rrugët me ngjyra sipas trafikut (MapLibre)
- [x] Faza 5a: 3D në hartën web (ndërtesat OSM + kolonat e trafikut)
- [x] Faza 5b: qyteti 3D me ndërtesat zyrtare LoD2 (basemap.de 3D Tiles, CesiumJS) → `web/3d.html`
- [x] Faza 6: më shumë burime + aplikacion i unifikuar 2D/3D:
  🚦 gjendja reale e trafikut (Verkehrslage, ~24 000 segmente) · 🚓 njoftimet e Policisë · 🚧 kantieret ·
  🅿️ parkingjet & P+R · ⚡ karikimi · 🚲 StadtRAD · 🌫 cilësia e ajrit (HaLm) · 🌧 radari (DWD) ·
  🌡 moti me parashikim e paralajmërime · 🌊 Elba me vlerat e baticës
- [ ] Faza 7: paralajmërime (cikli në dy drejtime)

Burimet: Freie und Hansestadt Hamburg, Urban Data Platform (iot.hamburg.de, api.hamburg.de) · DWD (Bright Sky, radari WMS) ·
WSV PEGELONLINE · © OpenStreetMap contributors ·
ndërtesat 3D © basemap.de / BKG, GeoBasis-DE.
