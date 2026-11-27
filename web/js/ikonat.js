// =============================================================================
// Hamburg-Twin · piktogramet e shtresave si SVG (vektor)
// Çdo ikonë shkruhet si SVG dhe rasterizohet nga shfletuesi saktësisht me densitetin e
// ekranit (devicePixelRatio). Kështu harta e vizaton 1 piksel = 1 piksel, pa zmadhim
// e pa zvogëlim → skajet dalin të mprehta, si te fontet.
// Përdoren si nga MapLibre (map.addImage) ashtu edhe nga Cesium (billboard.image).
// =============================================================================

export const DPR = Math.max(1, window.devicePixelRatio || 1);
const HIJE = 3;                    // hapësira për hijen (px logjikë)

// piktogramet në një rrjetë 24×24 (si ikonat Material / Lucide)
const PIKTOGRAMET = {
  P: `<path fill="#fff" fill-rule="evenodd" d="M8.4 5.6h4.9a4.2 4.2 0 0 1 0 8.4H11v4.4H8.4z M11 8v3.6h2.2a1.8 1.8 0 0 0 0-3.6z"/>`,
  rrufe: `<path fill="#fff" stroke="#fff" stroke-width=".6" stroke-linejoin="round" d="M13.4 3.6 6.8 13.2h4.5l-1.2 7.2 7.1-10h-4.6z"/>`,
  bicikleta: `<g fill="none" stroke="#fff" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
      <circle cx="6.6" cy="15.4" r="3.4"/><circle cx="17.4" cy="15.4" r="3.4"/>
      <path d="M6.6 15.4 9.6 9.6h5.6l2.2 5.8M9.6 9.6l2.6 5.8 3-5.8M8.4 7.6h2.6M14.4 7.4l.8 2.2"/></g>`,
  pikecuditje: `<g fill="#fff"><rect x="10.9" y="8.6" width="2.2" height="6.8" rx="1.1"/><circle cx="12" cy="18" r="1.35"/></g>`,
  koni: `<path fill="#fff" d="M10.4 5h3.2l3.9 12.2h-11z"/><path fill="#d9822b" d="M9.2 9.6h5.6l.9 2.6H8.3z"/>
      <rect fill="#fff" x="5.2" y="17.2" width="13.6" height="2.4" rx="1.1"/>`,
};

/** forma e distinktivit si SVG: rreth / katror me qoshe të buta / trekëndësh me kulme të rrumbullakëta */
function forma(lloji, m, ngjyra) {
  const p = HIJE, k = m - 2 * p, c = m / 2;
  const stil = (gj = 1.8) => `fill="${ngjyra}" stroke="#fff" stroke-width="${gj}" stroke-linejoin="round" filter="url(#h)"`;
  if (lloji === "katror") return `<rect x="${p + 0.9}" y="${p + 0.9}" width="${k - 1.8}" height="${k - 1.8}" rx="6" ${stil()}/>`;
  if (lloji === "trekendesh") {
    const lart = p + 1.4, posht = m - p - 1.8, gj = (posht - lart) / 0.866 / 2;
    return `<path d="M${c} ${lart} L${c + gj} ${posht} L${c - gj} ${posht} Z" ${stil(2.2)}/>`;
  }
  return `<circle cx="${c}" cy="${c}" r="${k / 2 - 0.9}" ${stil()}/>`;
}

/** teksti SVG i një ikone (madhësia në piksel logjikë, pa hijen) */
export function svg({ forma: f = "rreth", simboli, ngjyra, madhesia = 24 }) {
  const m = madhesia + 2 * HIJE;
  // piktogrami 24×24 shkallëzohet që të zërë ~70 % të formës; te trekëndëshi zbret pak poshtë
  const s = madhesia * 0.72 / 24, dx = (m - 24 * s) / 2, dy = dx + (f === "trekendesh" ? madhesia * 0.08 : 0);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.round(m * DPR)}" height="${Math.round(m * DPR)}" viewBox="0 0 ${m} ${m}">
    <defs><filter id="h" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="0.8" stdDeviation="1.1" flood-color="#000" flood-opacity=".5"/></filter></defs>
    ${forma(f, m, ngjyra)}
    <g transform="translate(${dx} ${dy}) scale(${s})">${PIKTOGRAMET[simboli] ?? ""}</g></svg>`;
}

/** SVG → canvas me madhësinë e saktë të ekranit (async, sepse shfletuesi e lexon SVG-në si imazh) */
async function rasterizo(teksti) {
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(teksti);
  await img.decode();
  const c = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height });
  c.getContext("2d").drawImage(img, 0, 0);
  return c;
}

const cache = new Map();
/** ikona si canvas (madhësia në piksel ekrani = madhësia logjike × DPR); ruhet në cache */
export function ikona(opsionet) {
  const t = svg(opsionet);
  if (!cache.has(t)) cache.set(t, rasterizo(t));
  return cache.get(t);
}

/** sprite tymi: re e butë gri, me disa "shtëllunga" të mbivendosura (përdoret nga 2D dhe 3D) */
export function tymi(ngjyra = "#9a9a9a", madhesia = 96) {
  const n = Math.round(madhesia * DPR), c = Object.assign(document.createElement("canvas"), { width: n, height: n });
  const g = c.getContext("2d");
  const shtellungat = [[0.5, 0.52, 0.34], [0.36, 0.56, 0.24], [0.64, 0.58, 0.25], [0.48, 0.38, 0.24], [0.58, 0.44, 0.2]];
  for (const [x, y, r] of shtellungat) {
    const gr = g.createRadialGradient(x * n, y * n, 0, x * n, y * n, r * n);
    gr.addColorStop(0, ngjyra + "aa"); gr.addColorStop(0.55, ngjyra + "55"); gr.addColorStop(1, ngjyra + "00");
    g.fillStyle = gr; g.beginPath(); g.arc(x * n, y * n, r * n, 0, 2 * Math.PI); g.fill();
  }
  return c;
}
