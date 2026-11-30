"""Mbledhësi: niset çdo minutë nga Windows Task Scheduler.
Numëruesit e trafikut pyeten vetëm çdo 15 min (aq shpesh botojnë); burimet e tjera sipas ritmit të tyre.

Për çdo sensor në databazë merr matjet e 2 orëve të fundit, shton të rejat,
përditëson statusin (aktiv / pa sinjal) dhe lë një gjurmë te trafiku.mbledhjet.

    .venv\\Scripts\\python src\\mbledhesi.py
"""

import datetime as dt

import api
import db
from konfig import CFG, logger

log = logger("mbledhesi")


def main() -> None:
    import mbledhesi_qyteti as mq
    nga = dt.datetime.now(dt.timezone.utc) - dt.timedelta(hours=CFG["mbledhesi"]["dritarja_oreve"])
    te_reja = gabime = 0
    with db.lidhu() as conn:
        conn.execute(mq.ORARI_DDL); conn.commit()
        if not mq.eshte_koha(conn, "numeruesit", CFG["mbledhesi"].get("cdo_min", 15)):
            return
        sensoret = db.lista_e_sensoreve(conn)
        if not sensoret:
            log.error("Nuk ka sensorë në databazë. Nis njëherë ngarko_historine.py.")
            return
        for ds_id in sensoret:
            try:
                te_reja += db.ruaj_matjet(conn, ds_id, api.matjet(ds_id, nga))
            except Exception as e:
                gabime += 1
                log.warning(f"sensori {ds_id}: {e}")
        aktive = db.perditeso_statusin(conn, dt.timedelta(hours=CFG["mbledhesi"]["pa_sinjal_pas_oreve"]))
        db.regjistro_mbledhjen(conn, te_reja, aktive, len(sensoret), gabime)
        mq.shenjo(conn, "numeruesit", te_reja > 0)
    log.info(f"+{te_reja} matje të reja | {aktive}/{len(sensoret)} sensorë aktivë"
             + (f" | {gabime} gabime" if gabime else ""))


if __name__ == "__main__":
    try:
        main()
    except Exception:
        log.exception("Mbledhja e trafikut dështoi")
    # Faza 6: burimet e tjera të qytetit (karikimi, StadtRAD, fluksi, moti, Elba)
    try:
        import mbledhesi_qyteti
        mbledhesi_qyteti.main()
    except Exception:
        log.exception("Mbledhja e burimeve të qytetit dështoi")
