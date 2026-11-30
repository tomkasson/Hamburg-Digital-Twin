"""Faza 4: serveri i hartës web. Lidh shfletuesin me PostGIS.

    .venv\\Scripts\\python src\\server.py
    -> hap http://localhost:8000

API:
  /api/rruget    GeoJSON i rrugëve (me sensorin që i përfaqëson)
  /api/sensoret  GeoJSON i sensorëve të makinave
  /api/seria     ngarkesa e çdo sensori: ?nga=2026-11-26T00:00&deri=2026-11-27T00:00&hapi=15|60
  /api/shtresa/<emri>  GeoJSON, gjendja tani: trafiku · parkimi · karikimi · stadtrad · ajri · policia · kantieret
  /api/live      Server-Sent Events: emri i shtresës sapo ndryshon (shih live.py)
  /api/permbledhja  pulsi i qytetit (numrat kryesorë, për kokën e aplikacionit)
  /api/moti      moti tani + parashikimi 24 orë + paralajmërimet DWD + 24 orë histori
  /api/elba      niveli i Elbës tani + vlerat karakteristike + 36 orë histori
"""

import json
import time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

import db
import live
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
#   emri: (view, fushat, thjeshtimi i gjeometrisë në gradë)
SHTRESAT = {
    "trafiku":   ("qyteti.v_trafiku_tani",   "klasa, klasa_rruges, koha_fundit", 0.00002),
    "parkimi":   ("qyteti.v_parkimi_tani",   "emri, lloji, te_lira, gjithsej, linja, koha_fundit", 0),
    "karikimi":  ("qyteti.v_karikimi_tani",  "stacioni, operatori, pika, te_lira, ne_perdorim, jashte_pune, koha_fundit", 0),
    "stadtrad":  ("qyteti.v_stadtrad_tani",  "stacioni, emri, bicikleta, bicikleta_transporti, koha_fundit", 0),
    "ajri":      ("qyteti.v_ajri_tani",      "emri, lloji, indeksi, no2, pm10, so2, koha_fundit", 0),
    "policia":   ("qyteti.v_policia_tani",   "statusi, pershkrimi, lloji, nga, deri", 0),
    "kantieret": ("qyteti.v_kantieret_tani", "titulli, organizata, arsyeja, pershkrimi, nga, deri, linku", 0),
}


def shtresa(conn, emri: str) -> dict:
    view, fushat, thjeshto = SHTRESAT[emri]
    geom = f"ST_SimplifyPreserveTopology(geom, {thjeshto})" if thjeshto else "geom"
    return conn.execute(f"""
        SELECT json_build_object('type', 'FeatureCollection', 'features', coalesce(json_agg(
            json_build_object('type', 'Feature', 'geometry', ST_AsGeoJSON(g, 5)::json,
                              'properties', to_jsonb(t) - 'g')), '[]'))
        FROM (SELECT {fushat}, {geom} AS g FROM {view} WHERE geom IS NOT NULL) t""").fetchone()[0]


def objekti_konteksti(conn, burimi: str, ore: int) -> dict | None:
    rr = conn.execute("""SELECT o.id, o.emri, o.atribute, k.koha, k.vlera_num, k.vlera_tekst, k.te_dhena
                         FROM qyteti.objektet o JOIN qyteti.v_konteksti_tani k USING (burimi)
                         WHERE o.burimi = %s LIMIT 1""", (burimi,)).fetchone()
    if not rr:
        return None
    oid, emri, atribute, koha, vlera, tekst, te_dhena = rr
    seria = [[k.isoformat(), v] for k, v in conn.execute(
        """SELECT koha, vlera_num FROM qyteti.matjet WHERE objekt_id = %s
           AND koha >= now() - make_interval(hours => %s) ORDER BY koha""", (oid, ore))]
    return {"emri": emri, "atribute": atribute, "koha": koha.isoformat(), "vlera": vlera,
            "tekst": tekst, "te_dhena": te_dhena, "seria": seria}


def permbledhja(conn) -> dict:
    """Pulsi i qytetit: disa numra që ndryshojnë gjatë gjithë kohës."""
    return conn.execute("""
        SELECT json_build_object(
          'trafiku',   (SELECT json_object_agg(klasa, n) FROM (SELECT klasa, count(*) n FROM qyteti.v_trafiku_tani GROUP BY 1) t),
          'policia',   (SELECT count(*) FROM qyteti.v_policia_tani),
          'bllokime',  (SELECT count(*) FROM qyteti.v_policia_tani WHERE statusi IN ('STAU', 'SPERRUNG', 'UNFALL')),
          'kantieret', (SELECT count(*) FROM qyteti.v_kantieret_tani),
          'parkimi',   (SELECT sum(te_lira) FROM qyteti.v_parkimi_tani),
          'karikimi',  (SELECT json_build_object('te_lira', sum(te_lira), 'gjithsej', sum(pika)) FROM qyteti.v_karikimi_tani),
          'bicikleta', (SELECT sum(bicikleta) FROM qyteti.v_stadtrad_tani),
          'ajri',      (SELECT round(avg(indeksi), 1) FROM qyteti.v_ajri_tani),
          'ajri_ndotur', (SELECT count(*) FROM qyteti.v_ajri_tani WHERE indeksi >= 4),
          'koha',      coalesce((SELECT max(kontrolli) FROM qyteti.orari WHERE burimi = 'trafiku'),
                                greatest((SELECT max(koha) FROM trafiku.mbledhjet), (SELECT max(koha_fundit) FROM qyteti.objektet)))
        )""").fetchone()[0]


class Handler(SimpleHTTPRequestHandler):
    # Windows ndonjëherë i jep .js tipin "text/plain" nga regjistri -> modulet ES nuk ngarkohen
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript", ".mjs": "text/javascript",
                      ".css": "text/css", ".json": "application/json", ".html": "text/html"}

    def __init__(self, *a, **kw):
        super().__init__(*a, directory=str(WEB), **kw)

    def end_headers(self):
        # skedarët e faqes: shfletuesi (sidomos në telefon) duhet të pyesë çdo herë nëse ka version të ri,
        # përndryshe mban CSS/JS të vjetër pas çdo ndryshimi (përgjigjja 304 e bën këtë të shpejtë)
        if not self.path.startswith("/api/"):
            self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def do_GET(self):
        url = urlparse(self.path)
        if not url.path.startswith("/api/"):
            return super().do_GET()
        if url.path == "/api/live":
            return self.live()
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
                elif url.path.startswith("/api/shtresa/") and url.path.split("/")[-1] in SHTRESAT:
                    data = shtresa(conn, url.path.split("/")[-1])
                elif url.path == "/api/permbledhja":
                    data = permbledhja(conn)
                elif url.path == "/api/moti":
                    data = objekti_konteksti(conn, "moti", 24)
                elif url.path == "/api/elba":
                    data = objekti_konteksti(conn, "elba", 36)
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

    def live(self):
        """Server-Sent Events: lidhja mbetet e hapur; kur ndryshon një shtresë, dërgohet emri i saj."""
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        nr = live.LAJMET.nr
        try:
            self.wfile.write(b"retry: 5000\n\n"); self.wfile.flush()
            while True:
                nr_ri, shtresat = live.LAJMET.prit(nr, 25)
                if shtresat:                            # mblidh për 1,5 s ndryshimet që vijnë njëra pas tjetrës
                    time.sleep(1.5)
                    nr_ri, shtresat = live.LAJMET.prit(nr, 0)
                nr = nr_ri
                mesazhi = f"data: {json.dumps(shtresat)}\n\n" if shtresat else ": ping\n\n"
                self.wfile.write(mesazhi.encode("utf-8")); self.wfile.flush()
        except (BrokenPipeError, ConnectionResetError, ConnectionAbortedError):
            pass                                        # shfletuesi u mbyll

    def log_message(self, fmt, *args):      # log vetëm gabimet (jo çdo kërkesë)
        if len(args) > 1 and str(args[1])[:1] in "45":
            log.warning(fmt % args)


if __name__ == "__main__":
    port = CFG["server"]["port"]
    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    live.nis()                              # vëzhguesi + MQTT, në sfond
    log.info(f"Harta: http://localhost:{port}   (Ctrl+C për ta ndalur)")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        log.info("Serveri u ndal.")
