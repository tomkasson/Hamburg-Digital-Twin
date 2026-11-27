// =============================================================================
// Hamburg-Twin · të dhënat: merr shtresat nga API-ja dhe i rifreskon çdo 5 min
// =============================================================================
import { stilo } from "./shtresat.js";

export async function merr(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}

/** Ruan GeoJSON-in e shtresave të hapura dhe i rifreskon çdo minutë. */
export class TeDhenat {
  constructor(neNdryshim) {
    this.cache = {};
    this.neNdryshim = neNdryshim;       // (id, geojson) => void
    this.koha = null;
    setInterval(() => this.rifresko(), 60 * 1000);        // binjaku rifreskohet çdo minutë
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
