"""Faza 6: mbledhësi i burimeve të tjera të qytetit.

- SensorThings (iot.hamburg.de): pikat e karikimit, StadtRAD
- OGC API Features (api.hamburg.de): gjendja e trafikut, parkimi, ajri, Policia, kantieret
- Moti: DWD përmes Bright Sky (vëzhgimet, parashikimi 24 orë, paralajmërimet)
- Niveli i Elbës: PEGELONLINE (WSV), me vlerat karakteristike të baticës

Niset vetë nga mbledhesi.py çdo 15 min. Me dorë:
    .venv\\Scripts\\python src\\mbledhesi_qyteti.py
    .venv\\Scripts\\python src\\mbledhesi_qyteti.py --histori   # + 7 ditë histori për motin dhe Elbën
"""

import argparse
import datetime as dt
import json

import psycopg
from psycopg.types.json import Jsonb

import api
import db
import oaf
from konfig import CFG, RRENJA, logger

log = logger("mbledhesi_qyteti")
Q = CFG["qyteti"]


# --------------------------------------------------------------------------- DB
def objekti(cur, burimi, jashtem_id, emri, pershkrimi, atribute, geojson) -> int:
    cur.execute("""
        INSERT INTO qyteti.objektet (burimi, jashtem_id, emri, pershkrimi, atribute, geom)
        VALUES (%s, %s, %s, %s, %s, ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326))
        ON CONFLICT (burimi, jashtem_id) DO UPDATE
           SET emri = EXCLUDED.emri, pershkrimi = EXCLUDED.pershkrimi,
               atribute = EXCLUDED.atribute, geom = EXCLUDED.geom
        RETURNING id""",
        (burimi, str(jashtem_id), emri, pershkrimi, Jsonb(atribute or {}),
         json.dumps(geojson) if geojson else None))
    return cur.fetchone()[0]


def matja(cur, objekt_id, koha, num=None, tekst=None, te_dhena=None) -> int:
    """Shton matjen (dublikatat injorohen) dhe përditëson 'vlerën e fundit'. Kthen 1 nëse ishte e re."""
    cur.execute("""INSERT INTO qyteti.matjet (objekt_id, koha, vlera_num, vlera_tekst, te_dhena)
                   VALUES (%s, %s, %s, %s, %s) ON CONFLICT DO NOTHING""",
                (objekt_id, koha, num, tekst, Jsonb(te_dhena) if te_dhena else None))
    e_re = cur.rowcount
    cur.execute("""UPDATE qyteti.objektet SET koha_fundit = %s, vlera_fundit_num = %s, vlera_fundit_tekst = %s
                   WHERE id = %s AND (koha_fundit IS NULL OR koha_fundit <= %s)""",
                (koha, num, tekst, objekt_id, koha))
    return e_re


# ----------------------------------------------------------------- SensorThings
def gjeometria(thing: dict) -> dict | None:
    for loc in thing.get("Locations", []):
        g = loc.get("location", {})
        if g.get("type") == "Feature":
            g = g.get("geometry", {})
        if g.get("type") in ("Point", "LineString", "MultiLineString", "Polygon"):
            return g
    return None


def mblidh_sta(conn, burim: dict) -> tuple[int, int]:
    """Gjendja e fundit e çdo Datastream-i të një shtrese, me një kërkesë për çdo 200."""
    params = {"$filter": f"properties/layerName eq '{burim['layer']}'",
              "$select": "id,name,description",
              "$expand": ("Thing($select=name,description,properties;$expand=Locations($select=location)),"
                          "Observations($top=1;$orderby=phenomenonTime desc;$select=phenomenonTime,result)"),
              "$top": 200}
    objekte = te_reja = 0
    with conn.cursor() as cur:
        for ds in api.faqet(f"{api.BASE}/Datastreams", params):
            thing = ds.get("Thing", {})
            oid = objekti(cur, burim["kodi"], ds["@iot.id"], ds.get("name"), thing.get("description"),
                          thing.get("properties"), gjeometria(thing))
            objekte += 1
            for o in ds.get("Observations", []):
                koha = api.intervali(o["phenomenonTime"])[0]
                r = o.get("result")
                if burim["tipi"] == "numer":
                    te_reja += matja(cur, oid, koha, num=float(r) if r is not None else None)
                else:
                    te_reja += matja(cur, oid, koha, tekst=None if r is None else str(r))
    conn.commit()
    return objekte, te_reja


# ------------------------------------------------------- OGC API Features (OAF)
def koha_nga(props: dict, fushat: list[str] | None, tani: dt.datetime) -> dt.datetime:
    """Koha e matjes nga fusha(t) e burimit. Pa zonë kohore = ora lokale e kompjuterit (Hamburg)."""
    if not fushat:
        return tani
    teksti = " ".join(str(props.get(f) or "") for f in fushat).strip()
    try:
        k = dt.datetime.fromisoformat(" ".join(teksti.replace("Z", "+00:00").split()))
        return k if k.tzinfo else k.astimezone()
    except ValueError:
        return tani


def mblidh_oaf(conn, b: dict) -> tuple[int, int]:
    """Një koleksion OAF me disa urdhra 'bulk' (për mijëra objekte, p.sh. 24 000 segmente)."""
    tani = dt.datetime.now(dt.timezone.utc)
    rreshta = []
    for f in oaf.objektet(b["dataset"], b["collection"]):
        p = f.get("properties") or {}
        celesi = p.get(b["celesi"]) if b.get("celesi") else f.get("id")
        if celesi is None or not f.get("geometry"):
            continue
        rreshta.append((str(celesi), p, f["geometry"]))

    with conn.cursor() as cur:
        cur.executemany("""
            INSERT INTO qyteti.objektet (burimi, jashtem_id, emri, atribute, geom, aktiv, pare_se_fundi)
            VALUES (%s, %s, %s, %s, ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326), true, %s)
            ON CONFLICT (burimi, jashtem_id) DO UPDATE
               SET emri = EXCLUDED.emri, atribute = EXCLUDED.atribute, aktiv = true,
                   pare_se_fundi = EXCLUDED.pare_se_fundi,
                   geom = CASE WHEN %s THEN EXCLUDED.geom ELSE coalesce(qyteti.objektet.geom, EXCLUDED.geom) END""",
            [(b["kodi"], k, p.get("name") or p.get("titel") or p.get("status"), Jsonb(p), json.dumps(g), tani,
              b["lloji"] != "tekst") for k, p, g in rreshta])
        # ato që nuk u panë këtë herë: jo më aktive (njoftimi u mbyll, kantieri përfundoi)
        cur.execute("""UPDATE qyteti.objektet SET aktiv = false
                       WHERE burimi = %s AND aktiv AND (pare_se_fundi IS NULL OR pare_se_fundi < %s)""",
                    (b["kodi"], tani))
        if b["lloji"] == "njoftim":
            conn.commit()
            return len(rreshta), 0

        ids = {j: (i, t) for j, i, t in cur.execute(
            "SELECT jashtem_id, id, vlera_fundit_tekst FROM qyteti.objektet WHERE burimi = %s", (b["kodi"],))}
        matjet = []
        for k, p, _ in rreshta:
            v = p.get(b["vlera"])
            if v in (None, ""):
                continue
            oid, e_fundit = ids[k]
            num = float(v) if b["lloji"] == "numer" else None
            tekst = None if b["lloji"] == "numer" else str(v)
            if b.get("ndryshime") and tekst == e_fundit:
                continue                                    # e njëjta gjendje: s'ka matje të re
            matjet.append((oid, koha_nga(p, b.get("koha"), tani), num, tekst))
        cur.executemany("""INSERT INTO qyteti.matjet (objekt_id, koha, vlera_num, vlera_tekst)
                           VALUES (%s, %s, %s, %s) ON CONFLICT DO NOTHING""", matjet)
        cur.executemany("""UPDATE qyteti.objektet
                              SET koha_fundit = %s, vlera_fundit_num = %s, vlera_fundit_tekst = %s
                            WHERE id = %s""", [(k, n, t, oid) for oid, k, n, t in matjet])
    conn.commit()
    return len(rreshta), len(matjet)


# ------------------------------------------------------------------------- Moti
def mblidh_motin(conn, histori: bool) -> int:
    m = Q["moti"]
    pika = {"type": "Point", "coordinates": [m["lon"], m["lat"]]}
    te_reja = 0
    with conn.cursor() as cur:
        oid = objekti(cur, "moti", m["stacioni"], m["emri"], "DWD përmes Bright Sky", {}, pika)
        regjistrat = []
        if histori:
            sot = dt.date.today()
            data = api.get(f"{m['url']}/weather", {"lat": m["lat"], "lon": m["lon"],
                           "date": (sot - dt.timedelta(days=7)).isoformat(), "last_date": sot.isoformat()})
            regjistrat += [w for w in data.get("weather", []) if w.get("temperature") is not None]
        tani = api.get(f"{m['url']}/current_weather", {"lat": m["lat"], "lon": m["lon"]}).get("weather")
        if tani:
            regjistrat.append(tani)
        # parashikimi për 24 orët e ardhshme + paralajmërimet zyrtare të DWD (ruhen te objekti)
        sot = dt.date.today()
        tani_utc = dt.datetime.now(dt.timezone.utc)
        parashikimi = [w for w in api.get(f"{m['url']}/weather", {
                           "lat": m["lat"], "lon": m["lon"], "date": sot.isoformat(),
                           "last_date": (sot + dt.timedelta(days=2)).isoformat()}).get("weather", [])
                       if dt.datetime.fromisoformat(w["timestamp"]) >= tani_utc][:24]
        alarmet = api.get(f"{m['url']}/alerts", {"lat": m["lat"], "lon": m["lon"]}).get("alerts", [])
        cur.execute("""UPDATE qyteti.objektet SET atribute = atribute || %s WHERE id = %s""", (Jsonb({
            "parashikimi": [{"koha": w["timestamp"], "temp": w.get("temperature"), "ikona": w.get("icon"),
                             "reshjet": w.get("precipitation"), "gjasat": w.get("precipitation_probability")}
                            for w in parashikimi],
            "paralajmerimet": [{"ngjarja": a.get("event_de"), "titulli": a.get("headline_de"),
                                "pershkrimi": a.get("description_de"), "rrezikshmeria": a.get("severity"),
                                "nga": a.get("onset") or a.get("effective"), "deri": a.get("expires")}
                               for a in alarmet]}), oid))
        for w in regjistrat:
            reshjet = w.get("precipitation_60", w.get("precipitation"))
            te_dhena = {"temperatura": w.get("temperature"), "reshjet_mm_ore": reshjet,
                        "era_kmh": w.get("wind_speed_10", w.get("wind_speed")),
                        "era_drejtimi": w.get("wind_direction_10", w.get("wind_direction")),
                        "retë_%": w.get("cloud_cover"), "ikona": w.get("icon"), "gjendja": w.get("condition")}
            te_reja += matja(cur, oid, dt.datetime.fromisoformat(w["timestamp"]),
                             num=w.get("temperature"), tekst=w.get("icon") or w.get("condition"), te_dhena=te_dhena)
    conn.commit()
    return te_reja


# ------------------------------------------------------------------------- Elba
def mblidh_elben(conn, histori: bool) -> int:
    e = Q["elba"]
    baza = f"{e['url']}/stations/{e['uuid']}"
    stacioni = api.get(f"{baza}.json", {"includeTimeseries": "true", "includeCharacteristicValues": "true"})
    seria_w = next((t for t in stacioni.get("timeseries", []) if t.get("shortname") == "W"), {})
    karakteristike = {c["shortname"]: c["value"] for c in seria_w.get("characteristicValues", [])}
    pika = {"type": "Point", "coordinates": [stacioni["longitude"], stacioni["latitude"]]}
    te_reja = 0
    with conn.cursor() as cur:
        oid = objekti(cur, "elba", e["uuid"], stacioni.get("longname"), "PEGELONLINE (WSV), niveli i ujit në cm",
                      {"lumi": stacioni.get("water", {}).get("longname"), "karakteristike": karakteristike}, pika)
        # fillimisht matja aktuale (me trendin dhe gjendjen), pastaj seria: dublikatat injorohen
        tani = api.get(f"{baza}/W/currentmeasurement.json")
        te_reja += matja(cur, oid, dt.datetime.fromisoformat(tani["timestamp"]), num=tani["value"],
                         te_dhena={k: tani.get(k) for k in ("stateMnwMhw", "stateNswHsw", "trend")})
        for m in api.get(f"{baza}/W/measurements.json", {"start": "P7D" if histori else "PT3H"}):
            te_reja += matja(cur, oid, dt.datetime.fromisoformat(m["timestamp"]), num=m["value"])
    conn.commit()
    return te_reja


# ------------------------------------------------------------------------- main
def main(histori: bool = False) -> None:
    with db.lidhu() as conn:
        conn.execute((RRENJA / "db" / "qyteti.sql").read_text(encoding="utf-8"))
        conn.commit()
        permbledhje = []
        for burim in Q["sta"]:
            try:
                n, reja = mblidh_sta(conn, burim)
                permbledhje.append(f"{burim['kodi']} {n} obj/+{reja}")
            except Exception as e:
                conn.rollback(); log.warning(f"{burim['kodi']}: {e}")
        for burim in Q.get("oaf", []):
            try:
                n, reja = mblidh_oaf(conn, burim)
                permbledhje.append(f"{burim['kodi']} {n} obj/+{reja}")
            except Exception as e:
                conn.rollback(); log.warning(f"{burim['kodi']}: {e}")
        for emri, fn in (("moti", mblidh_motin), ("elba", mblidh_elben)):
            try:
                permbledhje.append(f"{emri} +{fn(conn, histori)}")
            except Exception as e:
                conn.rollback(); log.warning(f"{emri}: {e}")
    log.info(" | ".join(permbledhje))


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--histori", action="store_true", help="ngarko edhe 7 ditë histori për motin dhe Elbën")
    main(p.parse_args().histori)
