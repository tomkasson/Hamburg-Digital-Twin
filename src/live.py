"""Binjaku live: njofton hartën sapo ndryshon diçka, pa rifreskime të kota.

Dy rrugë që të dhënat e reja të arrijnë në hartë menjëherë:
1. MQTT (push nga qyteti): karikuesit dhe StadtRAD. Serveri i qytetit (iot.hamburg.de) na dërgon
   çdo matje të re në çast. Ruhet vetëm nëse vlera ndryshoi.
2. Vëzhguesi: lexon qyteti.orari çdo 5 s. Kur mbledhësi (Task Scheduler) shënon që një burim
   ndryshoi, njoftohet harta.

Harta e merr njoftimin me Server-Sent Events (/api/live) dhe rifreskon VETËM shtresën që ndryshoi.
Niset vetë nga server.py. MQTT kërkon paketën paho-mqtt (requirements.txt); pa të, punon vetëm vëzhguesi.
"""

import json
import threading
import time

import api
import db
import mbledhesi_qyteti as mq
from konfig import CFG, logger

log = logger("live")

# burimi në bazë → shtresa në hartë
SHTRESA = {"trafiku": "trafiku", "parkimi": "parkimi", "parkimi_pr": "parkimi", "ajri": "ajri",
           "policia": "policia", "kantieret": "kantieret", "ladepunktet": "karikimi",
           "stadtrad": "stadtrad", "stadtrad_cargo": "stadtrad", "moti": "moti", "elba": "elba",
           "numeruesit": "numeruesit"}


class Lajmet:
    """Tabela e njoftimeve: kush publikon një ndryshim, zgjon të gjithë shfletuesit që presin."""

    def __init__(self):
        self.kushti = threading.Condition()
        self.nr = 0
        self.shtresat: dict[str, int] = {}

    def publiko(self, *shtresat: str) -> None:
        with self.kushti:
            self.nr += 1
            for s in shtresat:
                self.shtresat[s] = self.nr
            self.kushti.notify_all()

    def prit(self, pas: int, sekonda: float) -> tuple[int, list[str]]:
        """Pret derisa të ketë diçka të re pas numrit 'pas' (ose mbaron koha)."""
        with self.kushti:
            self.kushti.wait_for(lambda: self.nr > pas, sekonda)
            return self.nr, [s for s, n in self.shtresat.items() if n > pas]


LAJMET = Lajmet()


# ------------------------------------------------------------------ vëzhguesi
def vezhguesi() -> None:
    """Çdo 5 s: a ka shënuar mbledhësi ndonjë ndryshim të ri te qyteti.orari?"""
    para: dict[str, object] | None = None                 # None = leximi i parë (vetëm mbaj mend)
    while True:
        try:
            with db.lidhu() as conn:
                conn.execute(mq.ORARI_DDL); conn.commit()
                while True:
                    tani = dict(conn.execute("SELECT burimi, ndryshuar FROM qyteti.orari").fetchall())
                    if para is not None:
                        ndryshuan = {SHTRESA.get(b, b) for b, n in tani.items() if n and para.get(b) != n}
                        if ndryshuan:
                            LAJMET.publiko(*ndryshuan)
                    para = tani
                    conn.commit()                       # mbyll transaksionin, që leximi tjetër të shohë të rejat
                    time.sleep(5)
        except Exception as e:
            log.warning(f"vëzhguesi: {e}")
            time.sleep(15)


# ---------------------------------------------------------------------- MQTT
def mqtt_live() -> None:
    try:
        import paho.mqtt.client as mqtt
    except ImportError:
        log.warning("paho-mqtt mungon: pa MQTT live (instalo: .venv\\Scripts\\python -m pip install -r requirements.txt)")
        return

    burimet = {b["kodi"]: b for b in CFG["qyteti"]["sta"]}
    conn = db.lidhu()
    with conn.cursor() as cur:
        rreshta = cur.execute("""SELECT jashtem_id, id, burimi FROM qyteti.objektet
                                 WHERE burimi = ANY(%s) AND jashtem_id ~ '^[0-9]+$'""",
                              (list(burimet),)).fetchall()
    conn.commit()
    datastreams = {int(j): (oid, burimi) for j, oid, burimi in rreshta}
    if not datastreams:
        log.warning("MQTT: s'ka ende karikues/StadtRAD në bazë (nis njëherë mbledhësin)")
        return
    statistika = {"mesazhe": 0, "te_reja": 0}

    def ne_lidhje(client, _u, _f, kodi, _p):
        if kodi.is_failure:
            log.warning(f"MQTT: lidhja dështoi ({kodi})")
            return
        temat = [(f"v1.1/Datastreams({i})/Observations", 0) for i in datastreams]
        for k in range(0, len(temat), 200):              # abonohu me grupe
            client.subscribe(temat[k:k + 200])
        log.info(f"MQTT: i lidhur, {len(temat)} sensorë live (karikues + StadtRAD)")

    def ne_mesazh(_c, _u, msg):
        try:
            ds = int(msg.topic.split("(")[1].split(")")[0])
            oid, burimi = datastreams[ds]
            o = json.loads(msg.payload)
            koha, r = api.intervali(o["phenomenonTime"])[0], o.get("result")
            numer = burimet[burimi]["tipi"] == "numer"
            with conn.cursor() as cur:
                e_re = mq.matja(cur, oid, koha, num=float(r) if numer and r is not None else None,
                                tekst=None if numer or r is None else str(r), ndryshime=True)
            conn.commit()
            statistika["mesazhe"] += 1
            if e_re:
                statistika["te_reja"] += 1
                LAJMET.publiko(SHTRESA[burimi])
        except Exception as e:
            conn.rollback()
            log.warning(f"MQTT mesazh: {e}")

    klienti = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=f"hamburg-twin-{int(time.time())}")
    klienti.on_connect, klienti.on_message = ne_lidhje, ne_mesazh
    klienti.reconnect_delay_set(min_delay=5, max_delay=300)
    klienti.connect_async("iot.hamburg.de", 1883, keepalive=60)
    klienti.loop_start()
    while True:                                          # një rresht në log çdo orë, sa për të ditur që punon
        time.sleep(3600)
        log.info(f"MQTT: {statistika['mesazhe']} mesazhe në orën e fundit, {statistika['te_reja']} ndryshime të ruajtura")
        statistika.update(mesazhe=0, te_reja=0)


def nis() -> None:
    for fn in (vezhguesi, mqtt_live):
        threading.Thread(target=fn, daemon=True, name=fn.__name__).start()
