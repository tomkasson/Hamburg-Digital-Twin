"""Klienti për OGC API – Features të Hamburgut (api.hamburg.de/datasets/v1)."""

from api import get

BASE = "https://api.hamburg.de/datasets/v1"


def objektet(dataset: str, collection: str, faqja: int = 1000):
    """Kalon nëpër të gjitha faqet e një koleksioni (lidhjet rel=next)."""
    url = f"{BASE}/{dataset}/collections/{collection}/items"
    params = {"f": "json", "limit": faqja}
    while url:
        data = get(url, params)
        params = None
        yield from data.get("features", [])
        url = next((l["href"] for l in data.get("links", []) if l.get("rel") == "next"), None)
