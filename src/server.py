"""Faza 4: serveri i hartës web. Lidh shfletuesin me PostGIS.

    .venv\\Scripts\\python src\\server.py
    -> hap http://localhost:8000

API:
  /api/rruget    GeoJSON i rrugëve (me sensorin që i përfaqëson)
  /api/sensoret  GeoJSON i sensorëve të makinave
  /api/seria     ngarkesa e çdo sensori: ?nga=2026-11-26T00:00&deri=2026-11-27T00:00&hapi=15|60
  /api/qyteti/karikimi | stadtrad | fluksi   GeoJSON, gjendja tani
  /api/konteksti moti + niveli i Elbës (tani + 48 orë)
"""

import json
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import db
from konfig import CFG, RRENJA, logger

log = logger("server")
WEB = RRENJA / "web"


def rruget(conn) -> dict:
    return conn.execute("""
        SELECT json_build_object('type', 'FeatureCollection', 'features', coalesce(json_agg(
            json_build_object('type', 'Feature', 'id', osm_id,
                'geometry', ST_AsGeoJSON(ST_SimplifyPreserveTopology(geom, 0.00002), 6)::json,
                'properties', json_build_object('emri', coalesce(emri, ref), 'klasa',
                                                replace(highway, '_link', ''), 'ds', datastream_id))), '[]'))
        FROM trafiku.rruget""").fetchone()[0]


def sensoret(conn) -> dict:
    return conn.execute("""
        SELECT json_build_object('type', 'FeatureCollection', 'features', coalesce(json_agg(
            json_build_object('type', 'Feature', 'id', datastream_id,
                'geometry', ST_AsGeoJSON(geom, 6)::json,
                'properties', json_build_object('ds', datastream_id, 'zaehlstelle', zaehlstelle,
                                                'rruga', emri_rruges, 'statusi', statusi))), '[]'))
        FROM trafiku.sensoret WHERE lloji = 'Kfz'""").fetchone()[0]


def seria(conn, nga: str | None, deri: str | None, hapi: int) -> dict:
    """Ngarkesa e sensorëve të makinave mes 'nga' dhe 'deri' (ora e Hamburgut),
    në hapa 15 ose 60 minutëshe. Pa nga/deri: ditët e fundit sipas config."""
    rreshtat = conn.execute("""
        WITH kufijte AS (
            SELECT coalesce(%(nga)s::timestamp AT TIME ZONE 'Europe/Berlin',
                            now() - make_interval(days => %(dite)s)) AS nga,
                   coalesce(%(deri)s::timestamp AT TIME ZONE 'Europe/Berlin', now()) AS deri)
        SELECT m.datastream_id,
               date_bin(make_interval(mins => %(hapi)s), m.fillimi, timestamptz '2000-01-01 00:00+00') AS koha,
               sum(m.vlera)  AS vlera,
               avg(m.vlera) / ref.piku_normal AS ngarkesa
        FROM trafiku.matjet m
        JOIN trafiku.sensoret s USING (datastream_id)
        JOIN trafiku.v_reference ref USING (datastream_id)
        CROSS JOIN kufijte k
        WHERE s.lloji = 'Kfz' AND m.fillimi >= k.nga AND m.fillimi < k.deri
        GROUP BY m.datastream_id, koha, ref.piku_normal
        ORDER BY koha""", {"nga": nga, "deri": deri, "hapi": hapi, "dite": CFG["server"]["dite"]}).fetchall()
    kohet = sorted({r[1] for r in rreshtat})
    indeksi = {k: i for i, k in enumerate(kohet)}
    vlera, ngarkesa = {}, {}
    for ds, koha, v, n in rreshtat:
        i = indeksi[koha]
        vlera.setdefault(ds, [None] * len(kohet))[i] = int(v)
        ngarkesa.setdefault(ds, [None] * len(kohet))[i] = round(float(n), 2)
    return {"kohet": [k.isoformat() for k in kohet], "hapi": hapi,
            "ne_ore": 60 // hapi,               # sa herë shumëzohet vlera për automjete/orë
            "vlera": vlera, "ngarkesa": ngarkesa}


# --- Faza 6: shtresat e qytetit (gjendja tani) ---------------------------------
SHTRESAT = {
    "karikimi": ("qyteti.v_karikimi_tani", "stacioni, operatori, pika, te_lira, ne_perdorim, jashte_pune, koha_fundit"),
    "stadtrad": ("qyteti.v_stadtrad_tani", "stacioni, emri, bicikleta, bicikleta_transporti, koha_fundit"),
    "fluksi":   ("qyteti.v_fluksi_tani",   "id, klasa, klasa_rruges, koha_fundit"),
}


def shtresa(conn, emri: str) -> dict:
    view, fushat = SHTRESAT[emri]
    return conn.execute(f"""
        SELECT json_build_object('type', 'FeatureCollection', 'features', coalesce(json_agg(
            json_build_object('type', 'Feature', 'geometry', ST_AsGeoJSON(geom, 6)::json,
                              'properties', to_jsonb(t) - 'geom')), '[]'))
        FROM (SELECT {fushat}, geom FROM {view} WHERE geom IS NOT NULL) t""").fetchone()[0]


def konteksti(conn) -> dict:
    tani = {b: {"emri": e, "koha": k.isoformat(), "vlera": v, "tekst": t, "te_dhena": d}
            for b, e, k, v, t, d in conn.execute(
                "SELECT burimi, emri, koha, vlera_num, vlera_tekst, te_dhena FROM qyteti.v_konteksti_tani")}
    seri = {}
    for burimi, koha, vlera in conn.execute("""
            SELECT o.burimi, m.koha, m.vlera_num FROM qyteti.matjet m JOIN qyteti.objektet o ON o.id = m.objekt_id
            WHERE o.burimi IN ('moti', 'elba') AND m.koha >= now() - interval '48 hours' ORDER BY m.koha"""):
        seri.setdefault(burimi, []).append([koha.isoformat(), vlera])
    return {"tani": tani, "seri": seri}


class Handler(SimpleHTTPRequestHandler):
    # Windows ndonjëherë i jep .js tipin "text/plain" nga regjistri -> modulet ES nuk ngarkohen
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript", ".mjs": "text/javascript",
                      ".css": "text/css", ".json": "application/json", ".html": "text/html"}

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(WEB), **kw)

    def do_GET(self):
        url = urlparse(self.path)
        if not url.path.startswith("/api/"):
            return super().do_GET()
        try:
            with db.lidhu() as conn:
                if url.path == "/api/rruget":
                    data = rruget(conn)
                elif url.path == "/api/sensoret":
                    data = sensoret(conn)
                elif url.path == "/api/seria":
                    q = {k: v[0] for k, v in parse_qs(url.query).items()}
                    hapi = 60 if q.get("hapi") == "60" else 15
                    data = seria(conn, q.get("nga") or None, q.get("deri") or None, hapi)
                elif url.path.startswith("/api/qyteti/") and url.path.split("/")[-1] in SHTRESAT:
                    data = shtresa(conn, url.path.split("/")[-1])
                elif url.path == "/api/konteksti":
                    data = konteksti(conn)
                else:
                    return self.send_error(404)
            trupi = json.dumps(data, separators=(",", ":")).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json; charset=utf-8")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Content-Length", str(len(trupi)))
            self.end_headers()
            self.wfile.write(trupi)
        except Exception as e:
            log.exception(f"Gabim te {url.path}")
            self.send_error(500, str(e))

    def log_message(self, fmt, *args):      # pa zhurmë në konsolë për çdo skedar
        if "/api/" in (args[0] if args else ""):
            log.info(fmt % args)


if __name__ == "__main__":
    port = CFG["server"]["port"]
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    log.info(f"Harta: http://localhost:{port}   (Ctrl+C për ta ndalur)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        log.info("Serveri u ndal.")
