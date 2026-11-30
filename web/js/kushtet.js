// =============================================================================
// Hamburg-Twin · kartat "Kushtet tani": moti (DWD) dhe niveli i Elbës (PEGELONLINE)
// =============================================================================
import { merr } from "./te-dhenat.js";

export const IKONAT = { "clear-day": "☀️", "clear-night": "🌙", "partly-cloudy-day": "⛅", "partly-cloudy-night": "☁️",
  cloudy: "☁️", fog: "🌫️", wind: "💨", rain: "🌧️", sleet: "🌨️", snow: "❄️", hail: "🌨️", thunderstorm: "⛈️" };
export const PERSHKRIMI = { "clear-day": "Klar", "clear-night": "Klare Nacht", "partly-cloudy-day": "Teils bewölkt",
  "partly-cloudy-night": "Teils bewölkt", cloudy: "Bewölkt", fog: "Nebel", wind: "Windig", rain: "Regen",
  sleet: "Schneeregen", snow: "Schnee", hail: "Hagel", thunderstorm: "Gewitter" };
const RREZIKU = { minor: ["#f1c40f", "leicht"], moderate: ["#e67e22", "markant"], severe: ["#e74c3c", "Unwetter"],
                  extreme: ["#8e44ad", "extrem"] };
const ora = k => new Date(k).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
const nr = (v, d = 0) => v == null ? "–" : Number(v).toLocaleString("de-DE", { maximumFractionDigits: d, minimumFractionDigits: d });

// ------------------------------------------------------------------------ Moti
function karta_motit(m) {
  const d = m.te_dhena ?? {}, a = m.atribute ?? {};
  const alarmet = (a.paralajmerimet ?? []).map(p => {
    const [ngj, emri] = RREZIKU[p.rrezikshmeria] ?? ["#e67e22", ""];
    return `<details class="alarm" style="--c:${ngj}"><summary>⚠️ ${p.ngjarja ?? "Warnung"} <span class="sub">${emri} · bis ${p.deri ? ora(p.deri) : "?"}</span></summary>
      <p>${p.pershkrimi ?? p.titulli ?? ""}</p></details>`;
  }).join("");
  const orat = (a.parashikimi ?? []).filter((_, k) => k % 3 === 0).slice(0, 8).map(p => `
    <div class="ora-p"><span class="sub">${ora(p.koha).slice(0, 2)}</span><span class="ik">${IKONAT[p.ikona] ?? "·"}</span>
      <b>${nr(p.temp)}°</b><span class="sub">${p.gjasat ? p.gjasat + "%" : "&nbsp;"}</span></div>`).join("");
  return `
    <div class="karta-koka"><span>Wetter · ${m.emri ?? "Hamburg"}</span><span class="sub">${ora(m.koha)}</span></div>
    <div class="moti-tani">
      <span class="moti-ikona">${IKONAT[m.tekst] ?? "🌡️"}</span>
      <div><div class="moti-temp">${nr(m.vlera, 1)}°</div><div class="sub">${PERSHKRIMI[m.tekst] ?? ""}</div></div>
      <div class="moti-detaje">
        <span>💧 ${nr(d.reshjet_mm_ore, 1)} mm/h</span><span>💨 ${nr(d.era_kmh)} km/h</span><span>☁️ ${nr(d["retë_%"])} %</span>
      </div>
    </div>
    ${alarmet}
    <div class="parashikimi">${orat}</div>
    <div class="burimi">DWD · Bright Sky</div>`;
}

// ------------------------------------------------------------------------ Elba
// Kufijtë e stuhisë (BSH): stuhi ≥ MThw + 1,5 m · e rëndë ≥ + 2,5 m · shumë e rëndë ≥ + 3,5 m
function karta_elbes(e) {
  const k = e.atribute?.karakteristike ?? {}, v = e.vlera;
  const MThw = k.MThw ?? 711, MTnw = k.MTnw ?? 347, HThw = k.HThw ?? 1065, NTnw = k.NTnw ?? 192;
  const stuhia = MThw + 150;
  const trendi = e.te_dhena?.trend, shigjeta = trendi === 1 ? "↗ steigend" : trendi === -1 ? "↘ fallend" : "→ gleichbleibend";
  let gjendja = "zwischen mittlerem Hoch- und Niedrigwasser", ngjyra = "#4aa3df";
  if (v >= stuhia) { gjendja = "⚠️ Sturmflut-Niveau"; ngjyra = "#e74c3c"; }
  else if (v >= MThw) { gjendja = "über mittlerem Hochwasser"; ngjyra = "#f39c12"; }
  else if (v <= MTnw) { gjendja = "unter mittlerem Niedrigwasser"; ngjyra = "#9b59b6"; }

  // matësi vertikal (SVG)
  const H = 150, y = x => 6 + (1 - (x - NTnw) / (HThw - NTnw)) * (H - 12);
  const vija = (x, t, c, dash = "") => `<line x1="8" x2="38" y1="${y(x)}" y2="${y(x)}" stroke="${c}" ${dash}/>
    <text x="42" y="${y(x) + 3}" class="sv">${t}</text>`;
  const matesi = `<svg viewBox="0 0 96 ${H}" class="matesi">
    <rect x="14" y="6" width="18" height="${H - 12}" rx="4" fill="#1f2633" stroke="#2a3140"/>
    <rect x="14" y="${y(Math.max(NTnw, Math.min(v, HThw)))}" width="18" height="${H - 6 - y(Math.max(NTnw, Math.min(v, HThw)))}" rx="4" fill="${ngjyra}" opacity=".85"/>
    ${vija(HThw, `Rekord ${HThw}`, "#8b95a7", 'stroke-dasharray="2 2"')}
    ${vija(stuhia, `Sturm ${stuhia}`, "#e74c3c", 'stroke-dasharray="4 2"')}
    ${vija(MThw, `MThw ${MThw}`, "#f39c12")}
    ${vija(MTnw, `MTnw ${MTnw}`, "#9b59b6")}
  </svg>`;

  // kurba e 36 orëve (SVG)
  const s = e.seria ?? [];
  let kurba = "";
  if (s.length > 2) {
    const W = 260, Hk = 64, t0 = Date.parse(s[0][0]), t1 = Date.parse(s.at(-1)[0]);
    const lo = Math.min(MTnw - 40, ...s.map(p => p[1])), hi = Math.max(MThw + 40, ...s.map(p => p[1]));
    const X = t => (Date.parse(t) - t0) / Math.max(t1 - t0, 1) * W, Y = val => 4 + (1 - (val - lo) / (hi - lo)) * (Hk - 8);
    const d = s.map((p, i) => `${i ? "L" : "M"}${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join("");
    kurba = `<svg viewBox="0 0 ${W} ${Hk}" class="kurba" preserveAspectRatio="none">
      <line x1="0" x2="${W}" y1="${Y(MThw)}" y2="${Y(MThw)}" stroke="#f39c12" stroke-dasharray="3 3" opacity=".7"/>
      <line x1="0" x2="${W}" y1="${Y(MTnw)}" y2="${Y(MTnw)}" stroke="#9b59b6" stroke-dasharray="3 3" opacity=".7"/>
      <path d="${d} L${W},${Hk} L0,${Hk} Z" fill="rgba(74,163,223,.15)"/>
      <path d="${d}" fill="none" stroke="#4aa3df" stroke-width="1.6"/>
      <circle cx="${X(s.at(-1)[0])}" cy="${Y(s.at(-1)[1])}" r="3.5" fill="#fff"/>
    </svg><div class="kurba-etiketa sub"><span>${ora(s[0][0])}</span><span>letzte 36 Std.</span><span>jetzt</span></div>`;
  }
  return `
    <div class="karta-koka"><span>Elbe · ${(e.emri ?? "St. Pauli").replace("HAMBURG ", "")}</span><span class="sub">${ora(e.koha)}</span></div>
    <div class="elba-tani">
      ${matesi}
      <div>
        <div class="elba-vlera" style="color:${ngjyra}">${nr(v)} <small>cm</small></div>
        <div>${shigjeta}</div>
        <div class="sub">${gjendja}</div>
        <div class="sub" style="margin-top:6px">${nr(v - MThw)} cm zum mittl. Hochwasser</div>
      </div>
    </div>
    ${kurba}
    <div class="burimi">PEGELONLINE (WSV) · Wasserstand über Pegelnull</div>`;
}

export async function nis_kushtet(elMoti, elElba) {
  async function rifresko() {
    const [m, e] = await Promise.allSettled([merr("/api/moti"), merr("/api/elba")]);
    if (m.value) elMoti.innerHTML = karta_motit(m.value);
    if (e.value) elElba.innerHTML = karta_elbes(e.value);
    const btn = document.getElementById("kushtet-btn");            // knopi për tablet/telefon
    if (btn && (m.value || e.value))
      btn.textContent = [m.value && `${IKONAT[m.value.tekst] ?? "🌡️"} ${nr(m.value.vlera)}°`,
                         e.value && `🌊 ${nr(e.value.vlera)} cm`].filter(Boolean).join("  ·  ");
  }
  await rifresko();
  setInterval(rifresko, 5 * 60 * 1000);          // rezervë; zakonisht rifreskohet nga njoftimet live
  return rifresko;
}
