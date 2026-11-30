"""Lexon config.toml dhe .env – një vend i vetëm për cilësimet."""

import logging
from logging.handlers import RotatingFileHandler
import os
import sys
import tomllib
from pathlib import Path

RRENJA = Path(__file__).resolve().parent.parent      # dosja Hamburg-Twin
LOGS = RRENJA / "logs"


def _lexo_env(path: Path) -> None:
    """.env i thjeshtë: RRESHTI=vlera. Nuk mbishkruan variablat ekzistuese."""
    if not path.exists():
        return
    for rreshti in path.read_text(encoding="utf-8-sig").splitlines():
        rreshti = rreshti.strip()
        if not rreshti or rreshti.startswith("#") or "=" not in rreshti:
            continue
        celesi, vlera = rreshti.split("=", 1)
        os.environ.setdefault(celesi.strip(), vlera.strip().strip('"').strip("'"))


_lexo_env(RRENJA / ".env")
with open(RRENJA / "config.toml", "rb") as f:
    CFG = tomllib.load(f)


def dsn(databaza: str | None = None) -> str:
    """String lidhjeje për psycopg. Fjalëkalimi vjen nga PGPASSWORD (.env)."""
    db = CFG["databaza"]
    return (f"host={db['host']} port={db['port']} "
            f"dbname={databaza or db['emri']} user={db['perdoruesi']}")


def logger(emri: str) -> logging.Logger:
    """Log në ekran dhe në logs/<emri>.log."""
    LOGS.mkdir(exist_ok=True)
    log = logging.getLogger(emri)
    if not log.handlers:
        log.setLevel(logging.INFO)
        fmt = logging.Formatter("%(asctime)s  %(levelname)-7s %(message)s", "%Y-%m-%d %H:%M:%S")
        handlers = [RotatingFileHandler(LOGS / f"{emri}.log", maxBytes=1_000_000, backupCount=3, encoding="utf-8")]
        if sys.stderr:                       # pythonw (Task Scheduler) nuk ka konsolë
            handlers.append(logging.StreamHandler())
        for h in handlers:
            h.setFormatter(fmt)
            log.addHandler(h)
    return log
