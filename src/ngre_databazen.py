"""Hapi 1 (një herë): krijon databazën hamburg_twin dhe tabelat.

    .venv\\Scripts\\python src\\ngre_databazen.py
"""

import psycopg

import db
from konfig import CFG, logger

log = logger("ngre_databazen")
EMRI = CFG["databaza"]["emri"]

# CREATE DATABASE nuk lejohet brenda transaksioni -> autocommit
with db.lidhu("postgres") as conn:
    conn.autocommit = True
    ekziston = conn.execute("SELECT 1 FROM pg_database WHERE datname = %s", (EMRI,)).fetchone()
    if ekziston:
        log.info(f"Databaza '{EMRI}' ekziston tashmë.")
    else:
        conn.execute(f'CREATE DATABASE "{EMRI}"')
        log.info(f"U krijua databaza '{EMRI}'.")

with db.lidhu() as conn:
    db.ngre_skemen(conn)
    versioni = conn.execute("SELECT postgis_lib_version()").fetchone()[0]
    log.info(f"Skema 'trafiku' gati. PostGIS {versioni}")
