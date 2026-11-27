// =============================================================================
// Hamburg-Twin · ajri i ndotur si mjegull/smog mbi qytet (interpolim IDW mes stacioneve HaLm)
// Ku ajri është i pastër (indeksi ≤ 3) imazhi mbetet plotësisht transparent.
// Rezultati është një imazh (PNG) mbi zonën e Hamburgut, për MapLibre dhe Cesium.
// =============================================================================
import { ngjyra_tymit, I_NDOTUR } from "./shtresat.js";

export const ZONA = [9.72, 53.39, 10.34, 53.75];      // perëndim, jug, lindje, veri
const W = 240, H = 140, FUQIA = 2, RREZJA_KM = 4;     // madhësia e rrjetës, fuqia IDW, deri ku arrin një stacion

/** kthen null kur asnjë stacion nuk ka ajër të ndotur */
export function siperfaqja(fc) {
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
      const v = sh / sp;
      if (v < I_NDOTUR - 0.5) continue;                         // ajër i pastër → transparent
      const [r, gg, b] = ngjyra_tymit(v);
      const forca = Math.min(1, (v - (I_NDOTUR - 0.5)) / 2.5);  // sa më i ndotur, aq më i dendur
      const alfa = Math.max(0, 1 - dmin / RREZJA_KM) ** 1.5;    // zbehet larg stacioneve
      img.data.set([r, gg, b, Math.round(170 * forca * alfa)], (j * W + i) * 4);
    }
  }
  g.putImageData(img, 0, 0);
  return { url: c.toDataURL("image/png"), zona: ZONA,
           koordinatat: [[w, n], [e, n], [e, s], [w, s]] };
}

/** stacionet me ajër të ndotur, me nivelin 4–6 */
export const te_ndotura = fc => fc.features.filter(f =>
  f.geometry?.type === "Point" && (f.properties.indeksi ?? 0) >= I_NDOTUR);

/** drejtimi nga shkon tymi (gradë, 0 = veri) dhe sa shpejt, nga era e fundit e DWD */
export async function era() {
  try {
    const m = await (await fetch("/api/moti")).json();
    const d = m?.te_dhena ?? {};
    return { drejtimi: ((d.era_drejtimi ?? 250) + 180) % 360,           // era vjen NGA → tymi shkon NË të kundërtën
             forca: Math.max(0.35, Math.min((d.era_kmh ?? 12) / 20, 1.6)) };
  } catch { return { drejtimi: 70, forca: 0.6 }; }
}
