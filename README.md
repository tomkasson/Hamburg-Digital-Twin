# Hamburg-Twin 🛰️

Binjak dixhital i trafikut në Hamburg, një projekt mësimor.
Sensorët realë të numërimit (makina, kamionë, biçikleta) lexohen çdo 15 minuta nga
**Urban Data Platform Hamburg** (OGC SensorThings API), ruhen në **PostgreSQL/PostGIS**
dhe shfaqen në **QGIS** (dhe më vonë në web/3D).

```
Realiteti (sensorët në rrugë)
   │  SensorThings API  (iot.hamburg.de)
   ▼
src/mbledhesi.py  ── çdo 15 min (Task Scheduler)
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
| `src/mbledhesi.py` | Mbledhja e rregullt çdo 15 min |
| `src/mbledhesi_qyteti.py` | Burimet e tjera të qytetit (niset nga mbledhesi.py) → skema `qyteti` |
| `src/analiza.py` | Raporti HTML (profili, pikët, cilësia) → `raporte/` |
| `src/ngarko_rruget.py` | Rrugët nga OSM (Overpass) + map-matching me sensorët |
| `src/server.py` | Serveri i hartës web (API nga PostGIS) |
| `web/index.html` | Harta 2D: rrugët me ngjyra, periudha, film, Live, 3D i shpejtë |
| `web/3d.html` | Qyteti 3D: ndërtesat LoD2 (basemap.de) + rrugët + kolonat e trafikut |
| `web/js/kontrolli.js` | Kontrollet e kohës, të përbashkëta për 2D dhe 3D |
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

Skema `qyteti` (Faza 6): **objektet** (stacione, pika karikimi, segmente) + **matjet** (numër, tekst ose JSON),
me views `v_karikimi_tani`, `v_stadtrad_tani`, `v_fluksi_tani`, `v_konteksti_tani`.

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
- [x] Faza 6: më shumë burime: ⚡ karikimi elektrik, 🚲 StadtRAD, 🚦 fluksi (parashikim LSBG), 🌡 moti (DWD/Bright Sky), 🌊 Elba (PEGELONLINE)
- [ ] Faza 7: paralajmërime (cikli në dy drejtime)

Burimet: Freie und Hansestadt Hamburg, Urban Data Platform (iot.hamburg.de) · DWD përmes Bright Sky ·
WSV PEGELONLINE · © OpenStreetMap contributors ·
ndërtesat 3D © basemap.de / BKG, GeoBasis-DE.
