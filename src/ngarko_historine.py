"""Hapi 2: gjen sensorët aktivë dhe ngarkon historinë e tyre (si parazgjedhje 7 ditë).

    .venv\\Scripts\\python src\\ngarko_historine.py
    .venv\\Scripts\\python src\\ngarko_historine.py --oret 24
"""

import argparse
import datetime as dt

import api
import db
from konfig import CFG, logger

log = logger("ngarko_historine")

p = argparse.ArgumentParser()
p.add_argument("--oret", type=int, default=CFG["historia"]["oret"], help="sa orë histori")
args = p.parse_args()

log.info("Po kërkoj sensorët aktivë...")
sensoret = api.sensoret_aktive(CFG["sensoret"]["max_sensore"],
                               dt.timedelta(hours=CFG["sensoret"]["aktiv_brenda_oreve"]))
log.info(f"U gjetën {len(sensoret)} sensorë aktivë.")

nga = dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=args.oret)
gjithsej = 0
with db.lidhu() as conn:
    db.ruaj_sensoret(conn, sensoret)
    for i, s in enumerate(sensoret, 1):
        try:
            n = db.ruaj_matjet(conn, s["datastream_id"], api.matjet(s["datastream_id"], nga))
        except Exception as e:
            log.warning(f"[{i}/{len(sensoret)}] {s['datastream_id']}: {e}")
            continue
        gjithsej += n
        log.info(f"[{i}/{len(sensoret)}] {s['lloji']:14} {s['zaehlstelle']}  +{n} matje")
    aktive = db.perditeso_statusin(conn, dt.timedelta(hours=CFG["mbledhesi"]["pa_sinjal_pas_oreve"]))

log.info(f"Gati: +{gjithsej} matje për {args.oret} orë | {aktive}/{len(sensoret)} sensorë aktivë.")
