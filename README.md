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

## Nisja

```powershell
cd $HOME\Hamburg-Twin
powershell -ExecutionPolicy Bypass -File scripts\setup.ps1            # një herë
powershell -ExecutionPolicy Bypass -File scripts\regjistro_detyren.ps1 # mbledhja automatike
```

Kërkesat: Python 3.11+, PostgreSQL 18 me PostGIS (Stack Builder).

## QGIS

*Browser → PostgreSQL → New Connection*: host `localhost`, port `5432`,
database `hamburg_twin`, user `postgres`. Pastaj tërhiq `trafiku.v_matjet`
(çelësi: `id`) dhe aktivizo Temporal me `fillimi` / `fundi`.

## Plani

- [x] Faza 0: prototipi (GeoPackage, film në QGIS)
- [x] Faza 1: mbledhësi + PostGIS
- [x] Faza 2: QGIS mbi PostGIS (heatmap + Temporal, gjendja tani)
- [ ] Faza 3: analiza (profili orar, sensorët me defekt)
- [ ] Faza 4: harta web, rrugët me ngjyra sipas trafikut
- [ ] Faza 5: qyteti 3D (CityGML LoD2 → 3D Tiles, CesiumJS)
- [ ] Faza 6: paralajmërime (cikli në dy drejtime)

Burimi i të dhënave: Freie und Hansestadt Hamburg, Urban Data Platform (iot.hamburg.de).
