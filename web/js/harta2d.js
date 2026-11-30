// =============================================================================
// Hamburg-Twin · pamja 2D me MapLibre
// Ndërfaqja e njëjtë me harta3d.js: vendos(), shfaq(), sensoret(), kuadri(), kamera()
// =============================================================================
import * as maplibregl from "https://unpkg.com/maplibre-gl@6/dist/maplibre-gl.mjs";
import { pershkrimi, RADARI_WMS, SIMBOLET, ME_KLASTER } from "./shtresat.js";
import { ngjyra_css } from "./kontrolli.js";
import { ikona, DPR } from "./ikonat.js";
import { maska, era, SmoguAnimuar, ZONA_KOORD } from "./ajri.js";

const FONTI = ["Noto Sans Bold"];
/** rreth (poligon) me rreze në metra, për saktësinë e GPS-it */
const rrethi = (lon, lat, m) => ({ type: "Feature", geometry: { type: "Polygon", coordinates: [Array.from({ length: 65 }, (_, i) => {
  const a = i / 64 * 2 * Math.PI;
  return [lon + m * Math.cos(a) / (111320 * Math.cos(lat * Math.PI / 180)), lat + m * Math.sin(a) / 110570];
})] } });
const TEKSTI = { "text-font": FONTI, "text-size": 11, "text-anchor": "left", "text-offset": [1.45, 0],
                 "text-allow-overlap": false, "text-optional": true };
const HALO = { "text-color": "#ffffff", "text-halo-color": "#0d1117", "text-halo-width": 1.6 };

/** ikona SVG për "shtresa|ngjyra" ose "shtresa|klaster", e rasterizuar me densitetin e ekranit */
async function ikona_per(celesi) {
  const [id, ngjyra] = celesi.split("|"), sim = SIMBOLET[id];
  if (!sim) return null;
  const c = await (ngjyra === "klaster" ? ikona({ ...sim, ngjyra: sim.klaster, madhesia: 30 })
                                        : ikona({ ...sim, ngjyra, madhesia: 24 }));
  return c.getContext("2d").getImageData(0, 0, c.width, c.height);
}

// rrjedha e trafikut: viza të bardha që lëvizin përgjatë rrugëve (si te shembulli "ant path" i MapLibre)
const VIZAT = [[0, 4, 3], [0.5, 4, 2.5], [1, 4, 2], [1.5, 4, 1.5], [2, 4, 1], [2.5, 4, 0.5], [3, 4, 0],
               [0, 0.5, 3, 3.5], [0, 1, 3, 3], [0, 1.5, 3, 2.5], [0, 2, 3, 2], [0, 2.5, 3, 1.5], [0, 3, 3, 1], [0, 3.5, 3, 0.5]];
const RRJEDHA = [["fliessend", 1], ["dicht", 3], ["zäh", 6]];          // [klasa, sa kuadro për një hap] → shpejt / ngadalë
const PULSOJNE = ["STAU", "SPERRUNG", "UNFALL"];
const PA_LEVIZJE = matchMedia("(prefers-reduced-motion: reduce)").matches;

const RENDI = ["radari", "trafiku", "kantieret", "policia", "parkimi", "karikimi", "stadtrad", "ajri", "numeruesit"];
const bosh = () => ({ type: "FeatureCollection", features: [] });
const radari_url = () => `${RADARI_WMS.url}?service=WMS&version=1.1.1&request=GetMap&layers=${RADARI_WMS.shtresa}` +
  `&styles=&format=image/png&transparent=true&srs=EPSG:3857&width=256&height=256&bbox={bbox-epsg-3857}&_t=${Date.now()}`;

export class Harta2D {
  constructor(container) {
    this.el = container;
    this.harta = new maplibregl.Map({
      container, center: [10.0, 53.56], zoom: 11.2, maxPitch: 70,
      attributionControl: { compact: true, customAttribution: "Urban Data Platform Hamburg · DWD · WSV" },
      style: "https://tiles.openfreemap.org/styles/dark"
    });
    this.harta.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
    this.popup = new maplibregl.Popup({ closeButton: true, maxWidth: "320px", offset: 8 });
    this.dukshme = {};
    this.gati = new Promise(r => this.harta.on("load", () => { this.#ngre(); this.#animo(); r(); }));
  }

  #ngre() {
    const h = this.harta;
    // radari i reshjeve (WMS i DWD), poshtë të gjithave
    h.addSource("radari", { type: "raster", tiles: [radari_url()], tileSize: 256,
      attribution: "Radari: © DWD" });
    h.addLayer({ id: "radari", type: "raster", source: "radari", layout: { visibility: "none" },
      paint: { "raster-opacity": 0.65, "raster-fade-duration": 0 } });
    setInterval(() => h.getSource("radari")?.setTiles([radari_url()]), 5 * 60 * 1000);

    h.on("styleimagemissing", e => this.#shto_ikonen(e.id));
    this.klasterat = Promise.all(ME_KLASTER.map(id => this.#shto_ikonen(id + "|klaster")));
    this.smogu = new SmoguAnimuar();

    for (const id of RENDI.slice(1)) {
      const klaster = ME_KLASTER.includes(id);
      h.addSource(id, { type: "geojson", data: bosh(), ...(klaster ? { cluster: true, clusterMaxZoom: 13, clusterRadius: 46 } : {}) });
      const nen = [];                                  // të gjitha shtresat MapLibre të kësaj shtrese
      if (id === "trafiku") {
        h.addLayer({ id, type: "line", source: id, layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
          paint: { "line-color": ["get", "_ngjyra"], "line-opacity": 0.9,
                   "line-width": ["interpolate", ["linear"], ["zoom"],
                     10, ["*", ["get", "_gjeresia"], 0.6], 13, ["get", "_gjeresia"], 16, ["*", ["get", "_gjeresia"], 2.2]] } });
        // lëvizja: viza që rrjedhin (vetëm rrugët jo-lokale, nga zoom 11.5) + pulsimi i bllokimeve
        for (const [klasa] of RRJEDHA) {
          h.addLayer({ id: "rrjedha-" + klasa, type: "line", source: id, minzoom: 11.5,
            filter: ["all", ["==", ["get", "klasa"], klasa], ["!=", ["get", "klasa_rruges"], "Anliegerstraße"]],
            layout: { visibility: "none", "line-cap": "butt" },
            paint: { "line-color": "rgba(255,255,255,.75)", "line-dasharray": VIZAT[0],
                     "line-width": ["interpolate", ["linear"], ["zoom"], 12, 0.8, 16, 2.4] } });
          nen.push("rrjedha-" + klasa);
        }
        h.addLayer({ id: "trafiku-bllokim", type: "line", source: id, filter: ["in", ["get", "klasa"], ["literal", ["stau", "zäh"]]],
          layout: { visibility: "none", "line-cap": "round" },
          paint: { "line-color": "#ff3b30", "line-blur": 4, "line-opacity": 0.4,
                   "line-width": ["interpolate", ["linear"], ["zoom"], 10, 4, 16, 14] } }, id);
        nen.push(id, "trafiku-bllokim");
      } else if (id === "numeruesit") {
        h.addLayer({ id, type: "circle", source: id, layout: { visibility: "none" },
          paint: { "circle-color": "#888", "circle-radius": 4, "circle-stroke-color": "#fff", "circle-stroke-width": 1.2,
                   "circle-opacity": 0.85 } });
        nen.push(id);
      } else if (id === "ajri") {
        // smogu si sipërfaqe: një canvas i gjeoreferencuar që rivizatohet ~14 herë në sekondë (pa pika, pa stacione)
        h.addSource("ajri-smog", { type: "canvas", canvas: this.smogu.canvas, coordinates: ZONA_KOORD, animate: true });
        h.addLayer({ id: "ajri-smog", type: "raster", source: "ajri-smog", layout: { visibility: "none" },
          paint: { "raster-opacity": 0.9, "raster-fade-duration": 0, "raster-resampling": "linear" } }, "trafiku");
        nen.push("ajri-smog");
      } else {
        // grupet (kur je larg): ikona e temës + numri i objekteve
        h.addLayer({ id: id + "-klaster", type: "symbol", source: id, filter: ["has", "point_count"],
          layout: { visibility: "none", "icon-image": id + "|klaster", "icon-allow-overlap": true,
                    "text-field": ["get", "point_count_abbreviated"], ...TEKSTI, "text-size": 12, "text-offset": [1.6, 0], "text-allow-overlap": true },
          paint: HALO });
        if (id === "policia") {          // valë që zgjerohen rreth bllokimeve, mbylljeve dhe aksidenteve
          h.addLayer({ id: "policia-puls", type: "circle", source: id,
            filter: ["all", ["!", ["has", "point_count"]], ["in", ["get", "statusi"], ["literal", PULSOJNE]]],
            layout: { visibility: "none" },
            paint: { "circle-color": ["get", "_ngjyra"], "circle-radius": 10, "circle-opacity": 0.5, "circle-blur": 0.4 } });
          nen.push("policia-puls");
        }
        // objektet e veçanta: piktogrami me ngjyrën e gjendjes + numri (nga zoom 13)
        h.addLayer({ id, type: "symbol", source: id, filter: ["!", ["has", "point_count"]],
          layout: { visibility: "none", "icon-image": ["get", "_ikona"], "icon-allow-overlap": true,
                    "symbol-sort-key": ["case", ["==", ["get", "_ngjyra"], "#e74c3c"], 0, 1],
                    "text-field": ["step", ["zoom"], "", 13, ["get", "_etiketa"]], ...TEKSTI },
          paint: HALO });
        nen.push(id + "-klaster", id);
        h.on("click", id + "-klaster", async e => {
          const f = e.features[0], z = await h.getSource(id).getClusterExpansionZoom(f.properties.cluster_id);
          h.easeTo({ center: f.geometry.coordinates, zoom: z + 0.3 });
        });
        h.on("mouseenter", id + "-klaster", () => h.getCanvas().style.cursor = "pointer");
        h.on("mouseleave", id + "-klaster", () => h.getCanvas().style.cursor = "");
      }
      this.nen = { ...(this.nen ?? {}), [id]: nen };
      if (id === "ajri") continue;                     // smogu është sipërfaqe, s'ka objekte për të klikuar
      h.on("click", id, e => this.#popup(id, e.features[0].properties, e.lngLat));
      h.on("mouseenter", id, () => h.getCanvas().style.cursor = "pointer");
      h.on("mouseleave", id, () => h.getCanvas().style.cursor = "");
    }
  }

  /** cikli i animimit: viza që rrjedhin, bllokime që marrin frymë, valë te njoftimet */
  #animo() {
    if (PA_LEVIZJE) return;
    const h = this.harta;
    let kuadri = 0, hapi = {}, e_fundit = 0;
    const cikli = t => {
      requestAnimationFrame(cikli);
      if (t - e_fundit < 70) return;                                // ~14 kuadro/sekondë mjaftojnë
      e_fundit = t; kuadri++;
      if (this.dukshme.trafiku) {
        for (const [klasa, cdo] of RRJEDHA) {
          if (kuadri % cdo) continue;
          hapi[klasa] = ((hapi[klasa] ?? 0) + 1) % VIZAT.length;
          h.setPaintProperty("rrjedha-" + klasa, "line-dasharray", VIZAT[hapi[klasa]]);
        }
        h.setPaintProperty("trafiku-bllokim", "line-opacity", 0.25 + 0.25 * Math.sin(t / 400));
      }
      if (this.dukshme.ajri && this.smogu.maska) this.smogu.vizato(t);
      if (this.dukshme.policia) {
        const f = (t % 1800) / 1800;                                // 0 → 1 çdo 1,8 s
        h.setPaintProperty("policia-puls", "circle-radius", 10 + 22 * f);
        h.setPaintProperty("policia-puls", "circle-opacity", 0.55 * (1 - f));
      }
    };
    requestAnimationFrame(cikli);
  }

  async #shto_ikonen(celesi) {
    if (this.harta.hasImage(celesi)) return;
    const data = await ikona_per(celesi);
    if (data && !this.harta.hasImage(celesi)) this.harta.addImage(celesi, data, { pixelRatio: DPR });
  }

  #popup(id, p, lngLat) {
    const html = id === "numeruesit" ? this.teksti_numeruesit?.(p) : pershkrimi(id, p);
    if (html) this.popup.setLngLat(lngLat).setHTML(html).addTo(this.harta);
  }

  async vendos(id, fc) {
    if (id === "ajri") {
      this.smogu.maska = maska(fc);
      this.smogu.era = await era();
      this.smogu.vizato(performance.now());             // edhe pa animacion: të paktën një pamje
      return;
    }
    // ikonat (SVG) gatitet PARA të dhënave, që çdo tile t'i gjejë menjëherë
    await this.klasterat;
    await Promise.all([...new Set(fc.features.map(f => f.properties._ikona))].filter(Boolean).map(k => this.#shto_ikonen(k)));
    this.harta.getSource(id)?.setData(fc);
  }
  shfaq(id, po) {
    this.dukshme[id] = po;
    for (const l of this.nen?.[id] ?? [id])
      if (this.harta.getLayer(l)) this.harta.setLayoutProperty(l, "visibility", po ? "visible" : "none");
  }
  sensoret(fc) { this.vendos("numeruesit", fc); }

  /** kuadri i filmit të numëruesve: ngjyra = ngarkesa, madhësia = automjete/orë */
  kuadri(S, i) {
    const ngjyra = ["match", ["get", "ds"]], madhesia = ["match", ["get", "ds"]];
    for (const [ds, seri] of Object.entries(S.ngarkesa)) {
      if (seri[i] == null) continue;
      ngjyra.push(Number(ds), ngjyra_css(seri[i]));
      madhesia.push(Number(ds), 4 + Math.min(Math.sqrt((S.vlera[ds][i] ?? 0) * S.ne_ore) / 4, 12));
    }
    this.harta.setPaintProperty("numeruesit", "circle-color", ngjyra.length > 2 ? [...ngjyra, "#555"] : "#555");
    this.harta.setPaintProperty("numeruesit", "circle-radius", madhesia.length > 2 ? [...madhesia, 4] : 4);
  }

  kamera() {
    const c = this.harta.getCenter();
    return { lon: c.lng, lat: c.lat, zoom: this.harta.getZoom(), bearing: this.harta.getBearing() };
  }
  vendosKameren(k) {
    this.harta.jumpTo({ center: [k.lon, k.lat], zoom: k.zoom, bearing: k.bearing ?? 0, pitch: 0 });
  }
  madhesia() { this.harta.resize(); }

  /** "Mein Standort": pika blu që rreh + rrethi i saktësisë; fluturo=true → kamera shkon atje */
  uneKetu(lon, lat, saktesia, fluturo) {
    const h = this.harta;
    if (!this.une) {
      const el = Object.assign(document.createElement("div"), { className: "une-pika" });
      this.une = new maplibregl.Marker({ element: el }).setLngLat([lon, lat]).addTo(h);
      h.addSource("une-saktesia", { type: "geojson", data: rrethi(lon, lat, saktesia) });
      h.addLayer({ id: "une-saktesia", type: "fill", source: "une-saktesia",
                   paint: { "fill-color": "#1e90ff", "fill-opacity": 0.15, "fill-outline-color": "#1e90ff" } });
    }
    this.une.setLngLat([lon, lat]);
    h.getSource("une-saktesia").setData(rrethi(lon, lat, saktesia));
    if (fluturo) h.flyTo({ center: [lon, lat], zoom: Math.max(h.getZoom(), saktesia > 500 ? 13 : 16), duration: 1800 });
  }
  hiqMua() {
    this.une?.remove(); this.une = null;
    if (this.harta.getLayer("une-saktesia")) { this.harta.removeLayer("une-saktesia"); this.harta.removeSource("une-saktesia"); }
  }
}
