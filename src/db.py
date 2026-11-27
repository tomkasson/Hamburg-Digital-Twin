"""Gjithë puna me databazën PostGIS kalon nga këtu."""

import datetime as dt

import psycopg

from konfig import RRENJA, dsn


def lidhu(databaza: str | None = None) -> psycopg.Connection:
    return psycopg.connect(dsn(databaza))


def ngre_skemen(conn: psycopg.Connection) -> None:
    for sql in ("schema.sql", "analiza.sql", "rruget.sql", "qyteti.sql"):            # renditja ka rëndësi
        conn.execute((RRENJA / "db" / sql).read_text(encoding="utf-8"))
    conn.commit()


def ruaj_sensoret(conn: psycopg.Connection, sensoret: list[dict]) -> None:
    """Shton sensorë të rinj ose përditëson emrin/vendndodhjen e atyre ekzistues."""
    with conn.cursor() as cur:
        cur.executemany("""
            INSERT INTO trafiku.sensoret (datastream_id, zaehlstelle, emri, lloji, geom)
            VALUES (%(datastream_id)s, %(zaehlstelle)s, %(emri)s, %(lloji)s,
                    ST_SetSRID(ST_MakePoint(%(lon)s, %(lat)s), 4326))
            ON CONFLICT (datastream_id) DO UPDATE
               SET emri = EXCLUDED.emri, zaehlstelle = EXCLUDED.zaehlstelle,
                   lloji = EXCLUDED.lloji, geom = EXCLUDED.geom""", sensoret)
    conn.commit()


def lista_e_sensoreve(conn: psycopg.Connection) -> list[int]:
    return [r[0] for r in conn.execute(
        "SELECT datastream_id FROM trafiku.sensoret ORDER BY datastream_id")]


def ruaj_matjet(conn: psycopg.Connection, datastream_id: int, matjet: list[tuple]) -> int:
    """Shton matjet; dublikatat injorohen. Kthen sa rreshta të rinj u shtuan."""
    if not matjet:
        return 0
    with conn.cursor() as cur:
        cur.execute("SELECT count(*) FROM trafiku.matjet WHERE datastream_id = %s", (datastream_id,))
        para = cur.fetchone()[0]
        cur.executemany("""
            INSERT INTO trafiku.matjet (datastream_id, fillimi, fundi, vlera)
            VALUES (%s, %s, %s, %s)
            ON CONFLICT (datastream_id, fillimi) DO NOTHING""",
            [(datastream_id, *m) for m in matjet])
        cur.execute("SELECT count(*) FROM trafiku.matjet WHERE datastream_id = %s", (datastream_id,))
        pas = cur.fetchone()[0]
    conn.commit()
    return pas - para


def perditeso_statusin(conn: psycopg.Connection, pa_sinjal_pas: dt.timedelta) -> int:
    """Vendos matja_fundit + statusi për çdo sensor. Kthen numrin e sensorëve aktivë."""
    conn.execute("""
        UPDATE trafiku.sensoret s
           SET matja_fundit = m.fundit,
               statusi = CASE WHEN m.fundit > now() - %s THEN 'aktiv' ELSE 'pa sinjal' END
          FROM (SELECT s2.datastream_id, max(m2.fundi) AS fundit
                  FROM trafiku.sensoret s2
                  LEFT JOIN trafiku.matjet m2 USING (datastream_id)
                 GROUP BY s2.datastream_id) m
         WHERE s.datastream_id = m.datastream_id""", (pa_sinjal_pas,))
    aktive = conn.execute(
        "SELECT count(*) FROM trafiku.sensoret WHERE statusi = 'aktiv'").fetchone()[0]
    conn.commit()
    return aktive


def regjistro_mbledhjen(conn, te_reja: int, aktive: int, gjithsej: int, gabime: int) -> None:
    conn.execute("""INSERT INTO trafiku.mbledhjet
                    (matje_te_reja, sensore_aktive, sensore_gjithsej, gabime)
                    VALUES (%s, %s, %s, %s)""", (te_reja, aktive, gjithsej, gabime))
    conn.commit()
