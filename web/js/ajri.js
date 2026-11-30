// =============================================================================
// Hamburg-Twin · ajri i ndotur si SMOG SIPËRFAQËSOR (pa pika, pa tym nga stacionet)
//
// 1. maska: interpolim IDW mes 14 stacioneve HaLm → ku dhe sa i dendur është smogu
//    (ajri i mirë, indeksi 1–2, mbetet plotësisht transparent)
// 2. zhurma: një teksturë mjegulle që përsëritet pa tegela
// 3. çdo kuadër: dy shtresa mjegulle zhvendosen me erën dhe priten nga maska
//    → retë e smogut rrëshqasin mbi qytet, në vend që të dalin nga një pikë
// =============================================================================
import { ngjyra_tymit, I_NDOTUR } from "./shtresat.js";

export const ZONA = [9.72, 53.39, 10.34, 53.75];      // perëndim, jug, lindje, veri
export const ZONA_KOORD = [[9.72, 53.75], [10.34, 53.75], [10.34, 53.39], [9.72, 53.39]];
const W = 240, H = 140, FUQIA = 2, RREZJA_KM = 6;     // rrjeta, fuqia IDW, sa larg shtrihet smogu i një zone
// dendësia (alfa 0–255) sipas indeksit: 3 = vel i hollë, 4–6 = gjithnjë më i trashë
const DENDESIA = { 2: 0, 3: 70, 4: 135, 5: 175, 6: 215 };

/** maska e smogut si canvas W×H (ngjyrë + alfa); null kur askund nuk ka ndotje */
export function maska(fc) {
  const st = fc.features.filter(f => f.properties.indeksi != null).map(f => ({
    x: f.geometry.coordinates[0], y: f.geometry.coordinates[1], v: f.properties.indeksi }));
  if (!st.some(p => p.v >= I_NDOTUR)) return null;
  const [w, s, e, n] = ZONA, kx = 111.32 * Math.cos(53.55 * Math.PI / 180), ky = 110.57;   // km për gradë
  const c = Object.assign(document.createElement("canvas"), { width: W, height: H });
  const g = c.getContext("2d"), img = g.createImageData(W, H);
  for (let j = 0; j < H; j++) {
    const lat = n - (j + 0.5) / H * (n - s);
    for (let i = 0; i < W; i++) {
      const lon = w + (i + 0.5) / W * (e - w);
      let sh = 0, sp = 0, dmin = Infinity;
      for (const p of st) {
        const d = Math.hypot((lon - p.x) * kx, (lat - p.y) * ky) + 0.05;
        dmin = Math.min(dmin, d);
        const pesha = 1 / d ** FUQIA; sh += pesha * p.v; sp += pesha;
      }
      const v = Math.min(sh / sp, 6);
      if (v <= 2) continue;                                       // ajër i mirë → transparent
      const k = Math.floor(v), dendesia = DENDESIA[k] + ((DENDESIA[k + 1] ?? 215) - DENDESIA[k]) * (v - k);
      const zbehja = Math.max(0, 1 - dmin / RREZJA_KM);           // jashtë rrjetit të stacioneve s'dimë gjë
      const [r, gg, b] = ngjyra_tymit(v);
      img.data.set([r, gg, b, Math.round(dendesia * zbehja)], (j * W + i) * 4);
    }
  }
  g.putImageData(img, 0, 0);
  return c;
}

/** tekstura e mjegullës: zhurmë vlerash me 4 oktava, që përsëritet pa tegela (256×256, e bardhë + alfa) */
let _zhurma;
export function zhurma() {
  if (_zhurma) return _zhurma;
  const N = 256, c = Object.assign(document.createElement("canvas"), { width: N, height: N });
  const g = c.getContext("2d"), img = g.createImageData(N, N), vl = new Float32Array(N * N);
  let fara = 7;
  const rast = () => (fara = (fara * 16807) % 2147483647) / 2147483647;
  for (const [qeliza, pesha] of [[4, 0.5], [8, 0.25], [16, 0.15], [32, 0.1]]) {
    const rr = Array.from({ length: qeliza * qeliza }, rast);
    const at = (x, y) => rr[((y + qeliza) % qeliza) * qeliza + ((x + qeliza) % qeliza)];
    const hap = N / qeliza, bute = t => t * t * (3 - 2 * t);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const gx = x / hap, gy = y / hap, x0 = Math.floor(gx), y0 = Math.floor(gy), tx = bute(gx - x0), ty = bute(gy - y0);
      const a = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx;
      const b = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
      vl[y * N + x] += (a + (b - a) * ty) * pesha;
    }
  }
  for (let k = 0; k < N * N; k++) {
    const t = Math.min(1, Math.max(0, (vl[k] - 0.3) / 0.45));      // kontrast: re të buta me boshllëqe
    img.data.set([255, 255, 255, Math.round(255 * t * t * (3 - 2 * t))], k * 4);
  }
  g.putImageData(img, 0, 0);
  return (_zhurma = c);
}

/** drejtimi nga shkon smogu (gradë, 0 = veri) dhe sa shpejt, nga era e fundit e DWD */
export async function era() {
  try {
    const m = await (await fetch("/api/moti")).json();
    const d = m?.te_dhena ?? {};
    return { drejtimi: ((d.era_drejtimi ?? 250) + 180) % 360,           // era vjen NGA → smogu shkon NË të kundërtën
             forca: Math.max(0.35, Math.min((d.era_kmh ?? 12) / 20, 1.6)) };
  } catch { return { drejtimi: 70, forca: 0.6 }; }
}

/** canvas i animuar: dy shtresa mjegulle që lëvizin me erën, të prera nga maska (për 2D) */
export class SmoguAnimuar {
  constructor(gjeresia = 600, lartesia = 350) {
    this.canvas = Object.assign(document.createElement("canvas"), { width: gjeresia, height: lartesia });
    this.g = this.canvas.getContext("2d");
    this.maska = null; this.era = { drejtimi: 70, forca: 0.6 };
  }
  vizato(t) {
    const { canvas: c, g, maska: m } = this;
    g.globalCompositeOperation = "source-over"; g.globalAlpha = 1;
    g.clearRect(0, 0, c.width, c.height);
    if (!m) return;
    const z = zhurma(), rad = this.era.drejtimi * Math.PI / 180, v = this.era.forca;
    const dx = Math.sin(rad), dy = -Math.cos(rad);
    // dy shtresa me madhësi e shpejtësi të ndryshme → retë "ziejnë" ndërsa rrëshqasin
    for (const [shk, shpejt, alfa] of [[1.6, 0.010, 1], [0.9, 0.017, 0.75]]) {
      const N = z.width * shk, ox = ((dx * t * shpejt * v) % N + N) % N, oy = ((dy * t * shpejt * v) % N + N) % N;
      g.globalAlpha = alfa;
      for (let x = ox - N; x < c.width; x += N) for (let y = oy - N; y < c.height; y += N) g.drawImage(z, x, y, N, N);
    }
    g.globalAlpha = 1; g.globalCompositeOperation = "source-in";     // mbaj vetëm ku ka smog, me ngjyrën e maskës
    g.imageSmoothingQuality = "high";
    g.drawImage(m, 0, 0, c.width, c.height);
  }
}
