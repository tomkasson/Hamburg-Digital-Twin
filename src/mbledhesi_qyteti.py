"""Faza 6: mbledhësi i burimeve të tjera të qytetit.

- SensorThings (iot.hamburg.de): pikat e karikimit, StadtRAD
- OGC API Features (api.hamburg.de): gjendja e trafikut, parkimi, ajri, Policia, kantieret
- Moti: DWD përmes Bright Sky (vëzhgimet, parashikimi 24 orë, paralajmërimet)
- Niveli i Elbës: PEGELONLINE (WSV), me vlerat karakteristike të baticës

Niset vetë nga mbledhesi.py çdo minutë, por çdo burim pyetet vetëm sipas ritmit të vet
(`cdo_min` te config.toml) dhe ruhet VETËM kur diçka ndryshon:
- `prova = true`: pyet fillimisht 1 objekt; nëse koha e burimit s'ka ndryshuar, s'shkarkohet asgjë
- objektet përditësohen vetëm kur ndryshojnë atributet (jo çdo herë)
- matjet ruhen vetëm kur vlera ndryshon (seri "me shkallë")
Karikuesit dhe StadtRAD vijnë edhe live me MQTT (shih live.py), ky është vetëm rezerva.

Me dorë:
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


# ------------------------------------------------------------------- orari
ORARI_DDL = """CREATE TABLE IF NOT EXISTS qyteti.orari (burimi text PRIMARY KEY, kontrolli timestamptz,
                                                      versioni text, ndryshuar timestamptz)"""

# qyteti.orari mban për çdo burim: kur u pyet, çfarë "versioni" kishte dhe kur ndryshoi realisht.
# Serveri e lexon 'ndryshuar' për t'i thënë hartës live cilën shtresë të rifreskojë.
def eshte_koha(conn, burimi: str, cdo_min: float) -> bool:
    r = conn.execute("SELECT kontrolli FROM qyteti.orari WHERE burimi = %s", (burimi,)).fetchone()
    return not r or r[0] is None or \
        dt.datetime.now(dt.timezone.utc) - r[0] >= dt.timedelta(minutes=cdo_min, seconds=-20)


def versioni(conn, burimi: str) -> str | None:
    r = conn.execute("SELECT versioni FROM qyteti.orari WHERE burimi = %s", (burimi,)).fetchone()
    return r[0] if r else None


def shenjo(conn, burimi: str, ndryshoi: bool, ver: str | None = None) -> None:
    conn.execute("""
        INSERT INTO qyteti.orari (burimi, kontrolli, versioni, ndryshuar)
        VALUES (%s, now(), %s, CASE WHEN %s THEN now() END)
        ON CONFLICT (burimi) DO UPDATE
           SET kontrolli = now(), versioni = coalesce(EXCLUDED.versioni, qyteti.orari.versioni),
               ndryshuar = CASE WHEN %s THEN now() ELSE qyteti.orari.ndryshuar END""",
        (burimi, ver, ndryshoi, ndryshoi))
    conn.commit()


# --------------------------------------------------------------------------- DB
def objekti(cur, burimi, jashtem_id, emri, pershkrimi, atribute, geojson) -> int:
    """Shton objektin ose e përditëson VETËM nëse ka ndryshuar diçka (pa rreshta të vdekur kot)."""
    cur.execute("""
        INSERT INTO qyteti.objektet (burimi, jashtem_id, emri, pershkrimi, atribute, geom)
        VALUES (%s, %s, %s, %s, %s, ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326))
        ON CONFLICT (burimi, jashtem_id) DO UPDATE
           SET emri = EXCLUDED.emri, pershkrimi = EXCLUDED.pershkrimi,
               atribute = EXCLUDED.atribute, geom = EXCLUDED.geom
         WHERE (qyteti.objektet.emri, qyteti.objektet.pershkrimi, qyteti.objektet.atribute, qyteti.objektet.geom)
               IS DISTINCT FROM (EXCLUDED.emri, EXCLUDED.pershkrimi, EXCLUDED.atribute, EXCLUDED.geom)
        RETURNING id""",
        (burimi, str(jashtem_id), emri, pershkrimi, Jsonb(atribute or {}),
         json.dumps(geojson) if geojson else None))
    r = cur.fetchone() or cur.execute("SELECT id FROM qyteti.objektet WHERE burimi = %s AND jashtem_id = %s",
                                      (burimi, str(jashtem_id))).fetchone()
    return r[0]


def matja(cur, objekt_id, koha, num=None, tekst=None, te_dhena=None, ndryshime=False) -> int:
    """Shton matjen dhe përditëson 'vlerën e fundit'. Kthen 1 nëse u ruajt diçka e re.
    ndryshime=True: ruan vetëm kur vlera ndryshon nga e fundit (p.sh. statusi i një karikuesi)."""
    if ndryshime:
        r = cur.execute("SELECT koha_fundit, vlera_fundit_num, vlera_fundit_tekst FROM qyteti.objektet WHERE id = %s",
                        (objekt_id,)).fetchone()
        if r and r[0] is not None and (koha <= r[0] or (r[1], r[2]) == (num, tekst)):
            return 0                                        # e vjetër ose e njëjta vlerë: asgjë për të ruajtur
    cur.execute("""INSERT INTO qyteti.matjet (objekt_id, koha, vlera_num, vlera_tekst, te_dhena)
                   VALUES (%s, %s, %s, %s, %s) ON CONFLICT DO NOTHING""",
                (objekt_id, koha, num, tekst, Jsonb(te_dhena) if te_dhena else None))
    e_re = cur.rowcount
    if e_re:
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
                    te_reja += matja(cur, oid, koha, num=float(r) if r is not None else None, ndryshime=True)
                else:
                    te_reja += matja(cur, oid, koha, tekst=None if r is None else str(r), ndryshime=True)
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


def mblidh_oaf(conn, b: dict) -> tuple[int, int, bool, str | None]:
    """Një koleksion OAF me disa urdhra 'bulk' (për mijëra objekte, p.sh. 24 000 segmente).
    Kthen (objekte, matje të reja, a ndryshoi diçka, versioni i burimit)."""
    tani = dt.datetime.now(dt.timezone.utc)
    fushat_e_kohes = b.get("koha") or []

    # 1) prova: a ka botuar burimi diçka të re? (1 objekt në vend të 24 000)
    ver = None
    if b.get("prova") and fushat_e_kohes:
        p0 = (oaf.i_pari(b["dataset"], b["collection"]) or {}).get("properties") or {}
        ver = " ".join(str(p0.get(f) or "") for f in fushat_e_kohes).strip() or None
        if ver and ver == versioni(conn, b["kodi"]):
            return 0, 0, False, ver

    rreshta = []
    for f in oaf.objektet(b["dataset"], b["collection"]):
        p = f.get("properties") or {}
        celesi = p.get(b["celesi"]) if b.get("celesi") else f.get("id")
        if celesi is None or not f.get("geometry"):
            continue
        rreshta.append((str(celesi), p, f["geometry"]))
    if not rreshta:                                         # burimi ktheu bosh: mos i çaktivizo të gjitha
        return 0, 0, False, None

    with conn.cursor() as cur:
        # 2) objektet: të rejat shtohen; të vjetrat përditësohen vetëm kur ndryshojnë atributet
        #    (pa fushat e kohës, që ndryshojnë çdo herë edhe kur gjithçka tjetër është njësoj)
        cur.executemany("""
            INSERT INTO qyteti.objektet (burimi, jashtem_id, emri, atribute, geom, aktiv, pare_se_fundi)
            VALUES (%s, %s, %s, %s, ST_SetSRID(ST_GeomFromGeoJSON(%s), 4326), true, %s)
            ON CONFLICT (burimi, jashtem_id) DO UPDATE
               SET emri = EXCLUDED.emri, atribute = EXCLUDED.atribute, aktiv = true,
                   pare_se_fundi = EXCLUDED.pare_se_fundi,
                   geom = CASE WHEN %s THEN EXCLUDED.geom ELSE coalesce(qyteti.objektet.geom, EXCLUDED.geom) END
             WHERE NOT qyteti.objektet.aktiv
                OR (qyteti.objektet.atribute - %s::text[]) IS DISTINCT FROM (EXCLUDED.atribute - %s::text[])""",
            [(b["kodi"], k, p.get("name") or p.get("titel") or p.get("status"), Jsonb(p), json.dumps(g), tani,
              b["lloji"] != "tekst", fushat_e_kohes, fushat_e_kohes) for k, p, g in rreshta])
        ndryshuan = cur.rowcount
        # ato që nuk u panë këtë herë: jo më aktive (njoftimi u mbyll, kantieri përfundoi)
        cur.execute("""UPDATE qyteti.objektet SET aktiv = false
                       WHERE burimi = %s AND aktiv AND NOT (jashtem_id = ANY(%s))""",
                    (b["kodi"], [k for k, _, _ in rreshta]))
        ndryshuan += cur.rowcount
        if b["lloji"] == "njoftim":
            conn.commit()
            return len(rreshta), 0, ndryshuan > 0, ver

        # 3) matjet: vetëm kur vlera ndryshon nga e fundit
        ids = {j: (i, n, t) for j, i, n, t in cur.execute(
            """SELECT jashtem_id, id, vlera_fundit_num, vlera_fundit_tekst
               FROM qyteti.objektet WHERE burimi = %s""", (b["kodi"],))}
        matjet = []
        for k, p, _ in rreshta:
            v = p.get(b["vlera"])
            if v in (None, ""):
                continue
            oid, num0, tekst0 = ids[k]
            num = float(v) if b["lloji"] == "numer" else None
            tekst = None if b["lloji"] == "numer" else str(v)
            if (num, tekst) == (num0, tekst0):
                continue                                    # e njëjta gjendje: s'ka matje të re
            matjet.append((oid, koha_nga(p, fushat_e_kohes, tani), num, tekst))
        cur.executemany("""INSERT INTO qyteti.matjet (objekt_id, koha, vlera_num, vlera_tekst)
                           VALUES (%s, %s, %s, %s) ON CONFLICT DO NOTHING""", matjet)
        cur.executemany("""UPDATE qyteti.objektet
                              SET koha_fundit = %s, vlera_fundit_num = %s, vlera_fundit_tekst = %s
                            WHERE id = %s""", [(k, n, t, oid) for oid, k, n, t in matjet])
    conn.commit()
    return len(rreshta), len(matjet), bool(matjet) or ndryshuan > 0, ver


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

        def nis(kodi: str, cdo_min: float, fn) -> None:
            """Nis një burim vetëm kur i ka ardhur radha; shënon nëse ndryshoi diçka."""
            if not histori and not eshte_koha(conn, kodi, cdo_min):
                return
            try:
                teksti, ndryshoi, *ver = fn()
                shenjo(conn, kodi, ndryshoi, ver[0] if ver else None)
                if teksti:
                    permbledhje.append(f"{kodi} {teksti}")
            except Exception as e:
                conn.rollback(); log.warning(f"{kodi}: {e}")

        for b in Q["sta"]:
            def sta(b=b):
                n, reja = mblidh_sta(conn, b)
                return f"{n} obj/+{reja}", reja > 0
            nis(b["kodi"], b.get("cdo_min", 10), sta)
        for b in Q.get("oaf", []):
            def oaf_(b=b):
                n, reja, ndryshoi, ver = mblidh_oaf(conn, b)
                return (f"{n} obj/+{reja}" if n else ""), ndryshoi, ver
            nis(b["kodi"], b.get("cdo_min", 5), oaf_)
        for emri, fn in (("moti", mblidh_motin), ("elba", mblidh_elben)):
            def kont(fn=fn):
                reja = fn(conn, histori)
                return f"+{reja}", reja > 0
            nis(emri, Q[emri].get("cdo_min", 10), kont)
    if permbledhje:                                         # log vetëm kur u mblodh diçka
        log.info(" | ".join(permbledhje))


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--histori", action="store_true", help="ngarko edhe 7 ditë histori për motin dhe Elbën")
    main(p.parse_args().histori)
