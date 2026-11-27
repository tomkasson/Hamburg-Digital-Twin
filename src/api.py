"""Klienti për OGC SensorThings API të Hamburgut (iot.hamburg.de)."""

import datetime as dt
import json
import urllib.parse
import urllib.request

from konfig import CFG

BASE = CFG["api"]["base_url"]
TIMEOUT = CFG["api"]["timeout_sekonda"]
LLOJET = ("Schwerverkehr", "Fahrrad", "Kfz")


def get(url: str, params: dict | None = None) -> dict:
    if params:
        url += "?" + urllib.parse.urlencode(params, quote_via=urllib.parse.quote)
    with urllib.request.urlopen(url, timeout=TIMEOUT) as r:
        return json.loads(r.read().decode("utf-8"))


def faqet(url: str, params: dict | None = None):
    """Kalon nëpër të gjitha faqet (@iot.nextLink)."""
    while url:
        data = get(url, params)
        params = None
        yield from data.get("value", [])
        url = data.get("@iot.nextLink")


def koha(t: str) -> dt.datetime:
    """'2026-11-27T08:00:00Z' -> datetime me zonë UTC."""
    return dt.datetime.fromisoformat(t.replace("Z", "+00:00"))


def intervali(phenomenon_time: str) -> tuple[dt.datetime, dt.datetime]:
    pjeset = phenomenon_time.split("/")
    return koha(pjeset[0]), koha(pjeset[-1])


def lloji(emri: str) -> str:
    return next((l for l in LLOJET if emri.startswith(l)), "tjeter")


def zaehlstelle(emri: str) -> str | None:
    """'Kfz-Aufkommen an Verkehrszählstelle 0252921 im ...' -> '0252921'."""
    for fjala in emri.split():
        if fjala.isdigit() and len(fjala) >= 6:
            return fjala
    return None


def koordinatat(thing: dict) -> tuple[float, float] | None:
    for loc in thing.get("Locations", []):
        g = loc.get("location", {})
        if g.get("type") == "Feature":
            g = g.get("geometry", {})
        if g.get("type") == "Point":
            return tuple(g["coordinates"][:2])
    return None


def sensoret_aktive(max_sensore: int, aktiv_brenda: dt.timedelta) -> list[dict]:
    """Datastreams e numërimit 15-min që kanë dërguar të dhëna së fundi."""
    params = {"$filter": f"substringof('{CFG['api']['layer_filter']}', properties/layerName)",
              "$expand": "Thing($expand=Locations)", "$top": 200}
    tani = dt.datetime.now(dt.timezone.utc)
    gjetur = []
    for ds in faqet(f"{BASE}/Datastreams", params):
        if "veraltet" in ds.get("name", "") or not ds.get("phenomenonTime"):
            continue
        if tani - intervali(ds["phenomenonTime"])[1] > aktiv_brenda:
            continue
        xy = koordinatat(ds.get("Thing", {}))
        if not xy:
            continue
        gjetur.append({"datastream_id": ds["@iot.id"], "emri": ds["name"],
                       "lloji": lloji(ds["name"]), "zaehlstelle": zaehlstelle(ds["name"]),
                       "lon": xy[0], "lat": xy[1]})
        if len(gjetur) >= max_sensore:
            break
    return gjetur


def matjet(datastream_id: int, nga: dt.datetime) -> list[tuple]:
    """Matjet që nga 'nga' -> [(fillimi, fundi, vlera), ...]"""
    params = {"$filter": f"phenomenonTime ge {nga.strftime('%Y-%m-%dT%H:%M:%SZ')}",
              "$orderby": "phenomenonTime asc", "$top": 1000,
              "$select": "phenomenonTime,result"}
    rezultati = []
    for o in faqet(f"{BASE}/Datastreams({datastream_id})/Observations", params):
        fillimi, fundi = intervali(o["phenomenonTime"])
        rezultati.append((fillimi, fundi, int(o["result"])))
    return rezultati
