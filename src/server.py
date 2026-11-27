"""Faza 4: serveri i hartës web. Lidh shfletuesin me PostGIS.

    .venv\\Scripts\\python src\\server.py
    -> hap http://localhost:8000

API:
  /api/rruget    GeoJSON i rrugëve (me sensorin që i përfaqëson)
  /api/sensoret  GeoJSON i sensorëve të makinave
  /api/seria     ngarkesa e çdo sensori për çdo 15 min (ditët e fundit)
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


def seria(conn, dite: int) -> dict:
    rreshtat = conn.execute("""
        SELECT m.datastream_id, m.fillimi, m.vlera, ref.piku_normal
        FROM trafiku.matjet m
        JOIN trafiku.sensoret s USING (datastream_id)
        JOIN trafiku.v_reference ref USING (datastream_id)
        WHERE s.lloji = 'Kfz' AND m.fillimi >= now() - make_interval(days => %s)
        ORDER BY m.fillimi""", (dite,)).fetchall()
    kohet = sorted({r[1] for r in rreshtat})
    indeksi = {k: i for i, k in enumerate(kohet)}
    vlera, ngarkesa = {}, {}
    for ds, koha, v, piku in rreshtat:
        i = indeksi[koha]
        vlera.setdefault(ds, [None] * len(kohet))[i] = v
        ngarkesa.setdefault(ds, [None] * len(kohet))[i] = round(v / piku, 2)
    return {"kohet": [k.isoformat() for k in kohet], "vlera": vlera, "ngarkesa": ngarkesa}


class Handler(SimpleHTTPRequestHandler):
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
                    dite = int(parse_qs(url.query).get("dite", [CFG["server"]["dite"]])[0])
                    data = seria(conn, min(max(dite, 1), 31))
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
