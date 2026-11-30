// =============================================================================
// Hamburg-Twin · kontrollet e kohës, të përbashkëta për hartën 2D dhe qytetin 3D
// (periudha, hapi kohor, grafiku i qytetit, rrëshqitësi, filmi, Live)
// =============================================================================

export const DITET = ["Sonntag", "Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag", "Samstag"];

// shkalla e ngarkesës: 0 = rrugë e qetë … 1 = piku normal … 1.2 = mbi pikun
const NGJYRAT = [[0, "#2c7bb6"], [0.3, "#00a6ca"], [0.55, "#ffd60a"], [0.75, "#f77f00"], [0.95, "#d62828"], [1.2, "#ff006e"]];
const rgb = h => [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16));

export function ngjyra_rgb(v) {
  const n = Math.max(0, Math.min(v, 1.2));
  for (let k = 1; k < NGJYRAT.length; k++) {
    const [v1, c1] = NGJYRAT[k - 1], [v2, c2] = NGJYRAT[k];
    if (n <= v2) {
      const t = (n - v1) / (v2 - v1), a = rgb(c1), b = rgb(c2);
      return a.map((x, j) => Math.round(x + (b[j] - x) * t));
    }
  }
  return rgb(NGJYRAT.at(-1)[1]);
}
export const ngjyra_css = v => `rgb(${ngjyra_rgb(v).join(",")})`;

export async function merr(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url}: ${r.status}`);
  return r.json();
}

// shiriti i kohës (poshtë, si te një video player)
const PANELI = (titulli, nentitulli, butonat) => `
  <div class="koha-butonat">
    <button id="luaj" title="Abspielen / Pause">▶</button>
    <select id="shpejtesia" title="Geschwindigkeit">
      <option value="250">1×</option><option value="120" selected>2×</option><option value="50">5×</option>
    </select>
    <button id="live" title="Zur neuesten Messung springen und automatisch aktualisieren">● Live</button>
  </div>
  <div class="koha-ora"><div id="ora">--:--</div><div id="dita" class="sub">–</div></div>
  <div class="koha-rreshqitesi">
    <canvas id="qyteti"></canvas>
    <input id="rreshqitesi" type="range" min="0" max="0" value="0">
  </div>
  <div class="koha-periudha">
    <select id="periudha" title="Zeitraum">
      <option value="24h" selected>Letzte 24 Stunden</option>
      <option value="sot">Heute</option>
      <option value="dje">Gestern</option>
      <option value="7d">Letzte 7 Tage</option>
      <option value="dita">Ein Tag…</option>
      <option value="lire">Freier Zeitraum…</option>
    </select>
    <select id="hapi" title="Zeitschritt"><option value="15" selected>15 Min.</option><option value="60">1 Std.</option></select>
    <span id="zgjedh-diten" hidden><input type="date" id="dita-input"></span>
    <span id="zgjedh-lire" hidden>
      <input type="datetime-local" id="nga-input" step="900">–<input type="datetime-local" id="deri-input" step="900">
      <button id="shfaq">Anzeigen</button>
    </span>
    ${butonat}
  </div>`;

/**
 * Vendos panelin e kohës në `panel` dhe e lidh me API-në.
 * `neKuader(S, i)` thirret sa herë ndryshon kuadri (S = seria nga /api/seria, i = indeksi).
 * Kthen objektin K: K.S, K.i, K.ngarko().
 */
export function krijoKontrollin({ panel, titulli, nentitulli, butonat = "", neKuader }) {
  panel.innerHTML = PANELI(titulli, nentitulli, butonat);
  const $ = id => panel.querySelector("#" + id);
  const K = { S: null, i: 0 };
  let timer = null, liveTimer = null, totali = [];

  // --- periudha -> URL ------------------------------------------------------
  const lokale = d => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  const mesnata = (diteParapa = 0) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - diteParapa); return d; };

  function url_e_serise() {
    const p = $("periudha").value, q = new URLSearchParams({ hapi: $("hapi").value });
    const vendos = (nga, deri) => { q.set("nga", lokale(nga)); if (deri) q.set("deri", lokale(deri)); };
    if (p === "24h") vendos(new Date(Date.now() - 864e5));
    if (p === "sot") vendos(mesnata(0));
    if (p === "dje") vendos(mesnata(1), mesnata(0));
    if (p === "7d")  vendos(new Date(Date.now() - 7 * 864e5));
    if (p === "dita" && $("dita-input").value) {
      const d = new Date($("dita-input").value + "T00:00"); vendos(d, new Date(d.getTime() + 864e5));
    }
    if (p === "lire" && $("nga-input").value && $("deri-input").value) {
      q.set("nga", $("nga-input").value); q.set("deri", $("deri-input").value);
    }
    return "/api/seria?" + q;
  }

  async function ngarko(neFund = false) {
    ndalo();
    K.S = await merr(url_e_serise());
    if (!K.S.kohet.length) {
      totali = []; $("ora").textContent = "--:--";
      $("dita").textContent = "Keine Daten für diesen Zeitraum."; $("rreshqitesi").max = 0;
      vizato_kursorin(); return;
    }
    $("rreshqitesi").max = K.S.kohet.length - 1;
    totali = K.S.kohet.map((_, k) => Object.values(K.S.vlera).reduce((s, seri) => s + (seri[k] ?? 0), 0));
    shko(neFund || $("periudha").value === "24h" ? K.S.kohet.length - 1 : 0);
  }
  K.ngarko = ngarko;

  // --- një kuadër -----------------------------------------------------------
  function shko(k) {
    const S = K.S;
    K.i = Math.max(0, Math.min(k, S.kohet.length - 1));
    neKuader(S, K.i);
    const d = new Date(S.kohet[K.i]);
    const ora = x => x.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
    $("ora").textContent = S.hapi === 60 ? `${ora(d)}–${ora(new Date(d.getTime() + 36e5))}` : ora(d);
    const dita = new Date(d.toLocaleString("en-US", { timeZone: "Europe/Berlin" })).getDay();
    $("dita").textContent = `${DITET[dita]}, ${d.toLocaleDateString("de-DE", { timeZone: "Europe/Berlin" })}`;
    $("rreshqitesi").value = K.i;
    vizato_kursorin();
  }

  // --- grafiku i vogël: totali i qytetit -------------------------------------
  function vizato_kursorin() {
    const c = $("qyteti"), dpr = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
    c.width = w * dpr; c.height = h * dpr;
    const g = c.getContext("2d"); g.scale(dpr, dpr);
    if (!totali.length) return;
    const max = Math.max(...totali, 1), x = k => k / Math.max(totali.length - 1, 1) * w, y = v => h - 4 - v / max * (h - 8);
    g.beginPath(); totali.forEach((v, k) => k ? g.lineTo(x(k), y(v)) : g.moveTo(x(k), y(v)));
    g.strokeStyle = "#f77f00"; g.lineWidth = 1.2; g.stroke();
    g.lineTo(w, h); g.lineTo(0, h); g.closePath(); g.fillStyle = "rgba(247,127,0,.12)"; g.fill();
    g.fillStyle = "#fff"; g.fillRect(x(K.i) - 1, 0, 2, h);
  }

  // --- filmi dhe Live ---------------------------------------------------------
  function luaj() {
    if (!K.S?.kohet.length) return;
    ndal_live();
    if (K.i >= K.S.kohet.length - 1) shko(0);
    $("luaj").textContent = "⏸";
    timer = setInterval(() => K.i < K.S.kohet.length - 1 ? shko(K.i + 1) : ndalo(), +$("shpejtesia").value);
  }
  function ndalo() { clearInterval(timer); timer = null; $("luaj").textContent = "▶"; }
  function nis_live() {
    ndalo(); $("periudha").value = "24h"; $("hapi").value = "15";
    $("zgjedh-diten").hidden = $("zgjedh-lire").hidden = true;
    $("live").classList.add("aktiv"); ngarko(true);
    liveTimer = setInterval(() => ngarko(true), 5 * 60 * 1000);
  }
  function ndal_live() { clearInterval(liveTimer); liveTimer = null; $("live").classList.remove("aktiv"); }

  // --- ngjarjet -------------------------------------------------------------
  $("periudha").addEventListener("change", () => {
    const p = $("periudha").value;
    $("zgjedh-diten").hidden = p !== "dita";
    $("zgjedh-lire").hidden = p !== "lire";
    if (p === "dita" && !$("dita-input").value) $("dita-input").value = lokale(mesnata(1)).slice(0, 10);
    if (p === "lire" && !$("nga-input").value) {
      $("nga-input").value = lokale(mesnata(1)); $("deri-input").value = lokale(mesnata(0));
    }
    ndal_live(); ngarko();
  });
  $("hapi").addEventListener("change", () => ngarko());
  $("dita-input").addEventListener("change", () => ngarko());
  $("shfaq").addEventListener("click", () => ngarko());
  $("rreshqitesi").addEventListener("input", e => { ndal_live(); shko(+e.target.value); });
  $("luaj").addEventListener("click", () => timer ? ndalo() : luaj());
  $("shpejtesia").addEventListener("change", () => { if (timer) { ndalo(); luaj(); } });
  $("live").addEventListener("click", () => liveTimer ? ndal_live() : nis_live());

  return K;
}
