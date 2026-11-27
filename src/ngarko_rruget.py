"""Faza 4: shkarkon rrugët kryesore të Hamburgut nga OpenStreetMap (Overpass API)
dhe i lidh me sensorët e makinave.

    .venv\\Scripts\\python src\\ngarko_rruget.py
"""

import json
import urllib.parse
import urllib.request

import db
from konfig import CFG, RRENJA, logger

log = logger("ngarko_rruget")
R = CFG["rruget"]


def kufijte(conn) -> tuple[float, float, float, float]:
    """Zona në rendin e Overpass: (jug, perëndim, veri, lindje).
    Nga config [rruget].bbox, ose bbox i sensorëve + buffer."""
    if "bbox" in R:
        return tuple(R["bbox"])
    xmin, ymin, xmax, ymax = conn.execute("""
        SELECT ST_XMin(e), ST_YMin(e), ST_XMax(e), ST_YMax(e)
        FROM (SELECT ST_Expand(ST_Extent(geom)::geometry, %s) AS e FROM trafiku.sensoret) x""",
        (R["buffer_grade"],)).fetchone()
    return ymin, xmin, ymax, xmax


def sql_urdhrat(path) -> list[str]:
    """Ndan një skedar SQL në urdhra (psycopg nuk pranon disa urdhra me parametra njëherësh)."""
    pa_komente = "\n".join(r for r in path.read_text(encoding="utf-8").splitlines()
                           if not r.strip().startswith("--"))
    return [u.strip() for u in pa_komente.split(";") if u.strip()]


def overpass(bbox) -> list[dict]:
    llojet = "|".join(R["llojet"])
    query = f"""[out:json][timeout:300];
way["highway"~"^({llojet})(_link)?$"]({bbox[0]},{bbox[1]},{bbox[2]},{bbox[3]});
out tags geom;"""
    kerkesa = urllib.request.Request(
        R["overpass_url"], data=urllib.parse.urlencode({"data": query}).encode(),
        headers={"User-Agent": "Hamburg-Twin/0.4 (projekt mesimor)"})
    with urllib.request.urlopen(kerkesa, timeout=360) as r:
        return json.loads(r.read().decode("utf-8"))["elements"]


def main() -> None:
    with db.lidhu() as conn:
        conn.execute((RRENJA / "db" / "rruget.sql").read_text(encoding="utf-8"))
        conn.commit()

        bbox = kufijte(conn)
        log.info(f"Po shkarkoj rrugët nga OSM për bbox {tuple(round(v, 3) for v in bbox)}...")
        ways = overpass(bbox)
        rreshta = []
        for w in ways:
            pikat = w.get("geometry") or []
            if len(pikat) < 2:
                continue
            wkt = "LINESTRING(" + ",".join(f"{p['lon']} {p['lat']}" for p in pikat) + ")"
            t = w.get("tags", {})
            rreshta.append((w["id"], t.get("name"), t.get("ref"), t["highway"], wkt))
        log.info(f"U shkarkuan {len(rreshta)} segmente rrugësh.")

        with conn.cursor() as cur:
            cur.execute("TRUNCATE trafiku.rruget")
            cur.executemany("""INSERT INTO trafiku.rruget (osm_id, emri, ref, highway, geom)
                               VALUES (%s, %s, %s, %s, ST_GeomFromText(%s, 4326))
                               ON CONFLICT (osm_id) DO NOTHING""", rreshta)
            parametrat = {"kapja_m": R["kapja_m"], "rrezja_m": R["rrezja_m"]}
            for urdher in sql_urdhrat(RRENJA / "db" / "rruget_lidhja.sql"):
                cur.execute(urdher, parametrat if "%(" in urdher else None)
        conn.commit()

        me_rruge, kfz = conn.execute("""SELECT count(*) FILTER (WHERE emri_rruges IS NOT NULL), count(*)
                                        FROM trafiku.sensoret WHERE lloji = 'Kfz'""").fetchone()
        segmente = conn.execute("SELECT count(*) FROM trafiku.rruget WHERE datastream_id IS NOT NULL").fetchone()[0]
        km = conn.execute("""SELECT round(sum(ST_Length(geom::geography)) / 1000)
                             FROM trafiku.rruget WHERE datastream_id IS NOT NULL""").fetchone()[0]
    log.info(f"Map-matching: {me_rruge}/{kfz} sensorë makinash u gjetën në rrugë | "
             f"{segmente} segmente ({km} km) marrin të dhëna live.")


if __name__ == "__main__":
    main()
