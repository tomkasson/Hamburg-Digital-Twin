// =============================================================================
// Hamburg-Twin · pamja 2D me MapLibre
// Ndërfaqja e njëjtë me harta3d.js: vendos(), shfaq(), sensoret(), kuadri(), kamera()
// =============================================================================
import * as maplibregl from "https://unpkg.com/maplibre-gl@6/dist/maplibre-gl.mjs";
import { pershkrimi, RADARI_WMS } from "./shtresat.js";
import { ngjyra_css } from "./kontrolli.js";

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
    this.gati = new Promise(r => this.harta.on("load", () => { this.#ngre(); r(); }));
  }

  #ngre() {
    const h = this.harta;
    // radari i reshjeve (WMS i DWD), poshtë të gjithave
    h.addSource("radari", { type: "raster", tiles: [radari_url()], tileSize: 256,
      attribution: "Radari: © DWD" });
    h.addLayer({ id: "radari", type: "raster", source: "radari", layout: { visibility: "none" },
      paint: { "raster-opacity": 0.65, "raster-fade-duration": 0 } });
    setInterval(() => h.getSource("radari")?.setTiles([radari_url()]), 5 * 60 * 1000);

    for (const id of RENDI.slice(1)) {
      h.addSource(id, { type: "geojson", data: bosh() });
      if (id === "trafiku") {
        h.addLayer({ id, type: "line", source: id, layout: { visibility: "none", "line-cap": "round", "line-join": "round" },
          paint: { "line-color": ["get", "_ngjyra"], "line-opacity": 0.9,
                   "line-width": ["interpolate", ["linear"], ["zoom"],
                     10, ["*", ["get", "_gjeresia"], 0.6], 13, ["get", "_gjeresia"], 16, ["*", ["get", "_gjeresia"], 2.2]] } });
      } else {
        h.addLayer({ id, type: "circle", source: id, layout: { visibility: "none" },
          paint: { "circle-color": id === "numeruesit" ? "#888" : ["get", "_ngjyra"],
                   "circle-radius": id === "numeruesit" ? 4 : ["get", "_madhesia"],
                   "circle-stroke-color": id === "policia" ? "#fff" : "#0d1117",
                   "circle-stroke-width": id === "policia" ? 1.5 : 1, "circle-opacity": 0.92 } });
      }
      h.on("click", id, e => this.#popup(id, e.features[0].properties, e.lngLat));
      h.on("mouseenter", id, () => h.getCanvas().style.cursor = "pointer");
      h.on("mouseleave", id, () => h.getCanvas().style.cursor = "");
    }
  }

  #popup(id, p, lngLat) {
    const html = id === "numeruesit" ? this.teksti_numeruesit?.(p) : pershkrimi(id, p);
    if (html) this.popup.setLngLat(lngLat).setHTML(html).addTo(this.harta);
  }

  vendos(id, fc) { this.harta.getSource(id)?.setData(fc); }
  shfaq(id, po) { if (this.harta.getLayer(id)) this.harta.setLayoutProperty(id, "visibility", po ? "visible" : "none"); }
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
}
