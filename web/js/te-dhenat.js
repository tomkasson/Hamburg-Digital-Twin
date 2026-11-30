// =============================================================================
// Hamburg-Twin · të dhënat: merr shtresat nga API-ja dhe i rifreskon sapo ndryshojnë
// Serveri njofton me Server-Sent Events (/api/live) cila shtresë ndryshoi → rifreskohet vetëm ajo.
// =============================================================================
import { stilo } from "./shtresat.js";

export async function merr(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}

/** Ruan GeoJSON-in e shtresave të hapura; i rifreskon kur serveri thotë që ndryshuan. */
export class TeDhenat {
  constructor(neNdryshim) {
    this.cache = {};
    this.neNdryshim = neNdryshim;       // (id, geojson) => void
    this.neLive = null;                 // (shtresat[]) => void  — për pulsin, motin, Elbën
    this.neLidhje = null;               // (true|false) => void — a jemi live
    this.koha = null;
    setInterval(() => this.rifresko(), 5 * 60 * 1000);    // rezervë, nëse lidhja live bie
    this.#live();
  }
  #live() {
    const es = new EventSource("/api/live");               // rilidhet vetë nëse bie
    es.onopen = () => this.neLidhje?.(true);
    es.onerror = () => this.neLidhje?.(false);
    es.onmessage = e => {
      const shtresat = JSON.parse(e.data);
      for (const id of shtresat) if (this.cache[id]) this.ngarko(id).catch(console.error);
      this.neLive?.(shtresat);
    };
  }
  async merr(id) {
    if (!this.cache[id]) await this.ngarko(id);
    return this.cache[id];
  }
  async ngarko(id) {
    this.cache[id] = stilo(id, await merr("/api/shtresa/" + id));
    this.koha = new Date();
    this.neNdryshim(id, this.cache[id]);
    return this.cache[id];
  }
  async rifresko() {
    await Promise.allSettled(Object.keys(this.cache).map(id => this.ngarko(id)));
  }
}
