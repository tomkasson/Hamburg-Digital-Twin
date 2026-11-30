// =============================================================================
// Hamburg-Twin · aplikacioni: lidh panelin e përmbajtjes, të dhënat, kartat,
// shiritin e kohës dhe dy pamjet (2D MapLibre · 3D Cesium)
// =============================================================================
import { GRUPET, SHTRESAT, ME_TE_DHENA } from "./shtresat.js";
import { TeDhenat, merr } from "./te-dhenat.js";
import { krijoKontrollin } from "./kontrolli.js";
import { nis_kushtet } from "./kushtet.js";
import { Harta2D } from "./harta2d.js";

const $ = id => document.getElementById(id);
const ruajtur = (() => { try { return JSON.parse(localStorage.getItem("ht-shtresat")); } catch { return null; } })();
const aktive = new Set(ruajtur ?? Object.values(SHTRESAT).filter(s => s.aktiv).map(s => s.id));
// shtresat e reja që janë aktive si parazgjedhje ndizen edhe për ata që kanë një gjendje të ruajtur
const njohura = (() => { try { return JSON.parse(localStorage.getItem("ht-shtresat-njohura")); } catch { return null; } })();
if (ruajtur && njohura) for (const s of Object.values(SHTRESAT)) if (s.aktiv && !njohura.includes(s.id)) aktive.add(s.id);
const ruaj = () => { try {
  localStorage.setItem("ht-shtresat", JSON.stringify([...aktive]));
  localStorage.setItem("ht-shtresat-njohura", JSON.stringify(Object.keys(SHTRESAT)));
} catch {} };
if (ruajtur && !njohura) { for (const id of ["efektet", "etiketat"]) aktive.add(id); }
ruaj();

const pamjet = { "2d": new Harta2D($("harta2d")), "3d": null };
let pamja = "2d";
const dorezuar = { "2d": new Set(), "3d": new Set() };     // cilat shtresa i janë dhënë cilës pamje
let sensoret = null, K = null;

// --- të dhënat → pamjet --------------------------------------------------------
const teDhenat = new TeDhenat((id, fc) => {
  for (const [emri, p] of Object.entries(pamjet)) if (p) p.gati.then(() => { p.vendos(id, fc); dorezuar[emri].add(id); });
  vizato_permbajtjen();
});

async function apliko(emri) {
  const p = pamjet[emri];
  await p.gati;
  for (const id of Object.keys(SHTRESAT)) p.shfaq(id, aktive.has(id));
  for (const id of ME_TE_DHENA) {
    if (aktive.has(id)) {
      const fc = await teDhenat.merr(id);
      if (!dorezuar[emri].has(id)) { p.vendos(id, fc); dorezuar[emri].add(id); }
    }
  }
  if (aktive.has("numeruesit")) await nis_numeruesit();
}

// --- numëruesit: sensorët + shiriti i kohës -------------------------------------
const STATUSI = { "aktiv": "aktiv", "pa sinjal": "kein Signal" };
const teksti_numeruesit = p => {
  const v = K?.S?.vlera[p.ds]?.[K.i], n = K?.S?.ngarkesa[p.ds]?.[K.i];
  return `<b>🔢 ${p.rruga ?? "Zählstelle " + p.zaehlstelle}</b><br><span class="sub">Zählstelle ${p.zaehlstelle} · ${STATUSI[p.statusi] ?? p.statusi ?? ""}</span><br>
    ${v == null ? "keine Messung" : `<b>${v * K.S.ne_ore}</b> Fahrzeuge/Std. · Auslastung <b>${Math.round(n * 100)}%</b>`}`;
};
async function nis_numeruesit() {
  sensoret ??= await merr("/api/sensoret");
  for (const [emri, p] of Object.entries(pamjet)) {
    if (!p || dorezuar[emri].has("numeruesit")) continue;
    await p.gati; p.sensoret(sensoret); p.teksti_numeruesit = teksti_numeruesit; dorezuar[emri].add("numeruesit");
  }
  if (!K) {
    K = krijoKontrollin({ panel: $("koha"), titulli: "", nentitulli: "",
      neKuader: (S, i) => { for (const p of Object.values(pamjet)) p?.kuadri(S, i); } });
    await K.ngarko();
  } else if (K.S) {
    for (const p of Object.values(pamjet)) p?.kuadri(K.S, K.i);
  }
}

// --- paneli i përmbajtjes ---------------------------------------------------------
function vizato_permbajtjen() {
  $("permbajtja-lista").innerHTML = GRUPET.map(g => `
    <section class="grup ${g.vetem3d && pamja !== "3d" ? "joaktiv" : ""}">
      <h3>${g.emri}${g.vetem3d && pamja !== "3d" ? ' <span class="sub">· nur in 3D</span>' : ""}</h3>
      ${g.shtresat.map(s => {
        const n = teDhenat.cache[s.id]?.features.length;
        return `<label class="shtresa ${aktive.has(s.id) ? "on" : ""}">
          <input type="checkbox" data-id="${s.id}" ${aktive.has(s.id) ? "checked" : ""} ${g.vetem3d && pamja !== "3d" ? "disabled" : ""}>
          <span class="ikona">${s.ikona}</span>
          <span class="emri">${s.emri}<small>${s.info}${n != null && aktive.has(s.id) ? ` · ${n.toLocaleString("de-DE")}` : ""}</small></span>
        </label>
        ${aktive.has(s.id) && s.legjenda ? `<div class="legjenda">${s.legjenda.map(([c, t]) =>
          `<span><i style="background:${c}"></i>${t}</span>`).join("")}</div>` : ""}`;
      }).join("")}
    </section>`).join("");
}
$("permbajtja-lista").addEventListener("change", async e => {
  const id = e.target.dataset.id; if (!id) return;
  e.target.checked ? aktive.add(id) : aktive.delete(id);
  ruaj();
  $("koha").hidden = !aktive.has("numeruesit");
  vizato_permbajtjen();
  await apliko(pamja);
});

// --- 2D ↔ 3D --------------------------------------------------------------------------
async function kalo(tek) {
  if (tek === pamja) return;
  const kamera = pamjet[pamja].kamera();
  if (tek === "3d" && !pamjet["3d"]) {
    const { Harta3D } = await import("./harta3d.js?v=5");
    $("harta3d").hidden = false;
    pamjet["3d"] = new Harta3D($("harta3d"));
  }
  $("harta2d").hidden = tek !== "2d"; $("harta3d").hidden = tek !== "3d";
  pamja = tek;
  document.querySelectorAll("[data-pamja]").forEach(b => b.classList.toggle("aktiv", b.dataset.pamja === tek));
  $("fluturo").hidden = tek !== "3d";
  if (tek !== "3d") { $("fluturo").classList.remove("aktiv"); pamjet["3d"]?.fluturo(false); }
  await pamjet[tek].gati;
  pamjet[tek].madhesia();
  pamjet[tek].vendosKameren(kamera);
  vizato_permbajtjen();
  await apliko(tek);
  if (vendi) { pamjet[tek]?.uneKetu(...vendi, false); }
  if (K?.S) pamjet[tek].kuadri(K.S, K.i);
  history.replaceState(null, "", tek === "3d" ? "#3d" : "#");
}
document.querySelectorAll("[data-pamja]").forEach(b => b.addEventListener("click", () => kalo(b.dataset.pamja)));
$("palos").addEventListener("click", () => document.body.classList.toggle("pa-permbajtje"));

// --- celulari: përmbajtja si sirtar, moti/Elba si fletë nga poshtë ----------------------
const CELULAR = matchMedia("(max-width: 760px)");
if (CELULAR.matches) document.body.classList.add("pa-permbajtje");          // në telefon: harta fillimisht e lirë
$("mbyll-permbajtje").addEventListener("click", () => document.body.classList.add("pa-permbajtje"));
$("kushtet-btn").addEventListener("click", () => document.body.classList.toggle("hap-kushtet"));
for (const id of ["harta2d", "harta3d"])                                     // prek hartën → mbyll panelet
  $(id).addEventListener("pointerdown", () => {
    if (!CELULAR.matches) return;
    document.body.classList.add("pa-permbajtje");
    document.body.classList.remove("hap-kushtet");
  });

// --- pulsi i qytetit: ora live + numrat kryesorë --------------------------------------
const nr = v => v == null ? "–" : Math.round(v).toLocaleString("de-DE");
let pulsi_para = {};
async function rifresko_pulsin() {
  const p = await merr("/api/permbledhja");
  const t = p.trafiku ?? {}, gjithsej = Object.values(t).reduce((a, b) => a + b, 0) || 1;
  const vlerat = {
    rrjedh: ["🚦", `${nr(100 * (t.fliessend ?? 0) / gjithsej)} %`, "fließend"],
    dendur: ["🟠", nr((t.dicht ?? 0) + (t["zäh"] ?? 0) + (t.stau ?? 0)), "belastete Abschnitte"],
    bllokime: ["🚓", nr(p.bllokime), "Störungen"],
    ajri: p.ajri_ndotur ? ["🌫️", nr(p.ajri_ndotur), "Stationen mit Smog"] : ["🌿", "Luft sauber", ""],
    parkimi: ["🅿️", nr(p.parkimi), "freie Parkplätze"],
    karikimi: ["⚡", `${nr(p.karikimi?.te_lira)}/${nr(p.karikimi?.gjithsej)}`, "Ladepunkte frei"],
    bicikleta: ["🚲", nr(p.bicikleta), "StadtRäder"],
  };
  $("pulsi").innerHTML = Object.entries(vlerat).map(([k, [ik, v, t]]) =>
    `<span class="${pulsi_para[k] !== undefined && pulsi_para[k] !== v ? "ndryshoi" : ""}">${ik} <b>${v}</b> ${t}</span>`).join("");
  pulsi_para = Object.fromEntries(Object.entries(vlerat).map(([k, [, v]]) => [k, v]));
  if (p.koha) {
    const min = Math.max(0, Math.round((Date.now() - Date.parse(p.koha)) / 60000));
    $("perditesuar").textContent = min < 1 ? "Daten aktuell" : `Daten vor ${min} Min.`;
  }
}
setInterval(() => $("ora-live").textContent = new Date().toLocaleTimeString("de-DE"), 1000);
rifresko_pulsin().catch(console.error);
setInterval(() => rifresko_pulsin().catch(() => {}), 5 * 60 * 1000);   // rezervë

// --- live: serveri njofton sapo ndryshon diçka → rifreskohet vetëm ajo pjesë --------
let rifresko_kushtet = null;
teDhenat.neLive = shtresat => {
  rifresko_pulsin().catch(() => {});
  if (shtresat.some(s => s === "moti" || s === "elba")) {
    rifresko_kushtet?.();
    pamjet["3d"]?.rifreskoKushtet?.().catch(() => {});
  }
};
teDhenat.neLidhje = po => {
  $("pulsi-live").classList.toggle("shkeputur", !po);
  $("pulsi-live").title = po ? "Live: die Karte aktualisiert sich, sobald sich etwas ändert" : "Live-Verbindung unterbrochen – verbinde neu…";
};

// --- "Mein Standort": GPS i telefonit/kompjuterit, ndiqet derisa ta fikësh ----------------
let vendi = null, ndjekja = null;
function lajm(t) {
  const el = $("lajmi"); el.textContent = t; el.hidden = false;
  clearTimeout(lajm.t); lajm.t = setTimeout(() => el.hidden = true, 4000);
}
$("vendndodhja").addEventListener("click", () => {
  const btn = $("vendndodhja");
  if (ndjekja != null) {                                          // shtypja e dytë: fik
    navigator.geolocation.clearWatch(ndjekja); ndjekja = null; vendi = null;
    btn.classList.remove("aktiv", "kerkon");
    for (const p of Object.values(pamjet)) p?.hiqMua?.();
    return;
  }
  if (!("geolocation" in navigator)) return lajm("Standort wird von diesem Browser nicht unterstützt.");
  btn.classList.add("kerkon");
  let ePara = true;
  ndjekja = navigator.geolocation.watchPosition(poz => {
    const { longitude: lon, latitude: lat, accuracy } = poz.coords;
    vendi = [lon, lat, accuracy];
    btn.classList.remove("kerkon"); btn.classList.add("aktiv");
    pamjet[pamja]?.uneKetu(lon, lat, accuracy, ePara);
    ePara = false;
  }, gabim => {
    navigator.geolocation.clearWatch(ndjekja); ndjekja = null;
    btn.classList.remove("kerkon", "aktiv");
    lajm(gabim.code === 1 ? "Standortzugriff wurde nicht erlaubt (Browser-Einstellungen)." : "Standort konnte nicht ermittelt werden.");
  }, { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 });
});

// --- 3D: fluturimi rreth qytetit ------------------------------------------------------
$("fluturo").addEventListener("click", e => {
  const po = e.currentTarget.classList.toggle("aktiv");
  pamjet["3d"]?.fluturo(po);
});

// --- nisja ----------------------------------------------------------------------------
vizato_permbajtjen();
$("koha").hidden = !aktive.has("numeruesit");
nis_kushtet($("karta-moti"), $("karta-elba")).then(f => rifresko_kushtet = f).catch(console.error);
await apliko("2d");
$("ngarkimi").remove();
if (location.hash === "#3d") kalo("3d");
