// =============================================================================
// Hamburg-Twin · regjistri i shtresave: çfarë ka, si ngjyroset, çfarë shfaq popup-i
// I njëjti për hartën 2D (MapLibre) dhe 3D (Cesium): secila shtresë merr fushat
// _ngjyra, _madhesia (px) dhe _gjeresia (px), që i përdorin të dy motorët.
// =============================================================================

const ora = k => k ? new Date(k).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) : "";
const data = k => k ? new Date(k.replace(" ", "T")).toLocaleDateString("de-DE") : "";
const pa = s => (s ?? "").toString().replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

export const KLASAT_E_TRAFIKUT = {
  fliessend: ["#2ecc71", "rrjedh"], dicht: ["#f1c40f", "e dendur"],
  "zäh": ["#e67e22", "e ngadaltë"], stau: ["#e74c3c", "bllokim"]
};
// shkalla e Agjencisë Evropiane të Mjedisit (EEA AQI), e lexueshme mbi hartë të errët
const AJRI = ["#50f0e6", "#50ccaa", "#f0e641", "#ff5050", "#960032", "#7d2181"];
const AJRI_TEKST = ["shumë mirë", "mirë", "e kënaqshme", "mjaftueshëm", "keq", "shumë keq"];
// ajri i pastër (indeksi 1–3) nuk vizatohet fare; ku ndotet (4–6) del tym, gjithnjë e më i errët
const TYMI = { 4: "#cfc9c2", 5: "#a39788", 6: "#76695d" };
const I_NDOTUR = 4;
const POLICIA = { STAU: ["#e74c3c", "Bllokim"], SPERRUNG: ["#c0392b", "Mbyllje"], BAUSTELLE: ["#e67e22", "Kantier"],
                  WARTUNG: ["#f39c12", "Mirëmbajtje"], UNFALL: ["#ff006e", "Aksident"] };
const GJERESIA_RRUGES = { Autobahn: 3.2, "Hauptverkehrsstraße": 2.6, "Verbindungsstraße": 2, "Anliegerstraße": 1.1 };

/** grupet dhe shtresat, në rendin e panelit të përmbajtjes */
export const GRUPET = [
  { emri: "Trafiku", shtresat: [
    { id: "trafiku", ikona: "🚦", emri: "Gjendja e trafikut", info: "Verkehrslage · live", aktiv: true, lloji: "linja",
      legjenda: Object.values(KLASAT_E_TRAFIKUT) },
    { id: "numeruesit", ikona: "🔢", emri: "Numëruesit & historia", info: "80 sensorë · film 7 ditë", lloji: "koha",
      legjenda: [["#2c7bb6", "e qetë"], ["#ffd60a", "normale"], ["#d62828", "piku"]] },
    { id: "policia", ikona: "🚓", emri: "Njoftimet e Policisë", info: "bllokime · mbyllje", lloji: "pika",
      legjenda: Object.values(POLICIA).slice(0, 4) },
    { id: "kantieret", ikona: "🚧", emri: "Kantieret", info: "punime në rrugë", lloji: "pika",
      legjenda: [["#ff9f1c", "kantier"]] },
  ]},
  { emri: "Parkimi & mobiliteti", shtresat: [
    { id: "parkimi", ikona: "🅿️", emri: "Parkingjet & P+R", info: "vende të lira live", lloji: "pika",
      legjenda: [["#2ecc71", "> 30 % të lira"], ["#f1c40f", "10–30 %"], ["#e74c3c", "< 10 %"]] },
    { id: "karikimi", ikona: "⚡", emri: "Karikimi elektrik", info: "statusi i çdo pike", lloji: "pika",
      legjenda: [["#2ecc71", "të lira"], ["#f1c40f", "pjesërisht"], ["#e74c3c", "të zëna"], ["#7f8c8d", "jashtë pune"]] },
    { id: "stadtrad", ikona: "🚲", emri: "StadtRAD", info: "biçikleta të lira", lloji: "pika",
      legjenda: [["#1abc9c", "ka biçikleta"], ["#e74c3c", "bosh"]] },
  ]},
  { emri: "Mjedisi", shtresat: [
    { id: "ajri", ikona: "🌫️", emri: "Ajri i ndotur", info: "tym vetëm ku ajri ndotet · HaLm", lloji: "pika",
      legjenda: [[TYMI[4], "tym i lehtë · mjaftueshëm"], [TYMI[5], "tym · keq"], [TYMI[6], "tym i dendur · shumë keq"]] },
    { id: "radari", ikona: "🌧️", emri: "Radari i reshjeve", info: "DWD · çdo 5 min", lloji: "raster" },
  ]},
  { emri: "3D", vetem3d: true, shtresat: [
    { id: "ndertesat", ikona: "🏛️", emri: "Ndërtesat LoD2", info: "basemap.de · zyrtare", aktiv: true, lloji: "3d" },
    { id: "ngjyrat_lod2", ikona: "🎨", emri: "Ngjyrat origjinale", info: "çati të kuqe, mure gri", lloji: "3d" },
  ]},
];
/** si vizatohet çdo shtresë me pika: forma e distinktivit + piktogrami */
export const SIMBOLET = {
  parkimi:   { forma: "katror", simboli: "P", klaster: "#2c6fbb" },
  karikimi:  { forma: "rreth", simboli: "rrufe", klaster: "#3a7d44" },
  stadtrad:  { forma: "rreth", simboli: "bicikleta", klaster: "#178f7a" },
  policia:   { forma: "trekendesh", simboli: "pikecuditje", klaster: "#c0392b" },
  kantieret: { forma: "katror", simboli: "koni", klaster: "#d9822b" },
};
export const ME_KLASTER = Object.keys(SIMBOLET);

export const SHTRESAT = Object.fromEntries(GRUPET.flatMap(g => g.shtresat.map(s => [s.id, { ...s, grupi: g.emri }])));
export const ME_TE_DHENA = ["trafiku", "policia", "kantieret", "parkimi", "karikimi", "stadtrad", "ajri"];

/** shton _ngjyra / _madhesia / _gjeresia te çdo objekt, sipas shtresës */
export function stilo(id, fc) {
  for (const f of fc.features) {
    const p = f.properties;
    let ngjyra = "#7f8c8d", madhesia = 6, gjeresia = 2;
    if (id === "trafiku") {
      ngjyra = KLASAT_E_TRAFIKUT[p.klasa]?.[0] ?? "#7f8c8d";
      gjeresia = GJERESIA_RRUGES[p.klasa_rruges] ?? 1.4;
    } else if (id === "policia") {
      ngjyra = POLICIA[p.statusi]?.[0] ?? "#95a5a6"; madhesia = 7;
    } else if (id === "kantieret") {
      ngjyra = "#ff9f1c"; madhesia = 6;
    } else if (id === "parkimi") {
      const pjesa = p.gjithsej ? p.te_lira / p.gjithsej : null;
      ngjyra = pjesa == null ? "#7f8c8d" : pjesa > 0.3 ? "#2ecc71" : pjesa > 0.1 ? "#f1c40f" : "#e74c3c";
      madhesia = 5 + Math.min(Math.sqrt(p.gjithsej || 0) / 3, 8);
    } else if (id === "karikimi") {
      ngjyra = p.te_lira === p.pika ? "#2ecc71" : p.te_lira > 0 ? "#f1c40f" : p.ne_perdorim > 0 ? "#e74c3c" : "#7f8c8d";
      madhesia = 3 + 1.5 * Math.sqrt(p.pika);
    } else if (id === "stadtrad") {
      ngjyra = (p.bicikleta ?? 0) > 0 ? "#1abc9c" : "#e74c3c";
      madhesia = 3 + Math.min(Math.sqrt(p.bicikleta ?? 0) * 1.6, 8);
    } else if (id === "ajri") {
      ngjyra = TYMI[Math.min(p.indeksi ?? 0, 6)] ?? null; madhesia = 0;      // null = ajër i pastër, s'vizatohet
    }
    let etiketa = "";
    if (id === "parkimi" && p.te_lira != null) etiketa = String(p.te_lira);
    if (id === "karikimi") etiketa = `${p.te_lira}/${p.pika}`;
    if (id === "stadtrad") etiketa = String(p.bicikleta ?? 0);
    Object.assign(p, { _ngjyra: ngjyra, _madhesia: madhesia, _gjeresia: gjeresia, _etiketa: etiketa,
                       _ikona: `${id}|${ngjyra}` });
  }
  return fc;
}

/** teksti i popup-it për një objekt */
export function pershkrimi(id, p) {
  const t = {
    trafiku: () => `<b>🚦 ${KLASAT_E_TRAFIKUT[p.klasa]?.[1] ?? "pa të dhëna"}</b><br>
      <span class="sub">${pa(p.klasa_rruges)} · ${ora(p.koha_fundit)}</span>`,
    policia: () => `<b>🚓 ${POLICIA[p.statusi]?.[1] ?? pa(p.statusi)}</b><br>${pa(p.pershkrimi).replace(/\n/g, "<br>")}
      <br><span class="sub">${data(p.nga)} – ${data(p.deri)}</span>`,
    kantieret: () => `<b>🚧 ${pa(p.titulli)}</b><br>${pa(p.arsyeja)}<br><span class="sub">${pa(p.organizata)} ·
      ${data(p.nga)} – ${data(p.deri)}</span>${p.pershkrimi ? `<br><small>${pa(p.pershkrimi).slice(0, 260)}</small>` : ""}`,
    parkimi: () => `<b>🅿️ ${pa(p.emri)}</b> <span class="sub">${pa(p.lloji)}${p.linja ? " · " + pa(p.linja) : ""}</span><br>
      <b>${p.te_lira ?? "?"}</b> të lira nga ${p.gjithsej ?? "?"}<br><span class="sub">${ora(p.koha_fundit)}</span>`,
    karikimi: () => `<b>⚡ ${pa(p.stacioni)}</b><br>${pa(p.operatori)}<br>${p.te_lira} të lira · ${p.ne_perdorim} në përdorim
      ${p.jashte_pune ? ` · ${p.jashte_pune} jashtë pune` : ""}<br><span class="sub">${ora(p.koha_fundit)}</span>`,
    stadtrad: () => `<b>🚲 ${pa(p.emri)}</b><br>${p.bicikleta ?? 0} biçikleta
      ${p.bicikleta_transporti != null ? ` · ${p.bicikleta_transporti} transporti` : ""}<br><span class="sub">${ora(p.koha_fundit)}</span>`,
    ajri: () => `<b>🌫️ ${pa(p.emri)}</b> <span class="sub">${pa(p.lloji)}</span><br>
      Indeksi <b>${p.indeksi}</b> · ${AJRI_TEKST[(p.indeksi ?? 1) - 1] ?? ""}<br>
      <span class="sub">NO₂ ${p.no2 ?? "–"} · PM10 ${p.pm10 ?? "–"} · SO₂ ${p.so2 ?? "–"} · ${ora(p.koha_fundit)}</span>`,
  };
  return t[id]?.() ?? "";
}

/** ngjyra e tymit për një indeks të interpoluar (4–6) */
export function ngjyra_tymit(v) {
  const n = Math.max(4, Math.min(v, 6)), k = Math.min(Math.floor(n), 5), t = n - k;
  const h = x => [1, 3, 5].map(i => parseInt(x.slice(i, i + 2), 16)), a = h(TYMI[k]), b = h(TYMI[k + 1]);
  return a.map((x, i) => Math.round(x + (b[i] - x) * t));
}
export { AJRI, AJRI_TEKST, TYMI, I_NDOTUR };

export const RADARI_WMS = {
  url: "https://maps.dwd.de/geoserver/dwd/wms",
  shtresa: "dwd:Niederschlagsradar",
};
