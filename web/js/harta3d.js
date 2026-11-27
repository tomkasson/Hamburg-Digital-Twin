// =============================================================================
// Hamburg-Twin · pamja 3D me CesiumJS + ndërtesat zyrtare LoD2 (basemap.de)
// Ndërfaqja e njëjtë me harta2d.js. Cesium ngarkohet vetëm herën e parë që hapet 3D.
// =============================================================================
import { pershkrimi, RADARI_WMS } from "./shtresat.js";
import { ngjyra_rgb } from "./kontrolli.js";

const CESIUM = "https://cdn.jsdelivr.net/npm/cesium@1/Build/Cesium/";
const LOD2 = "https://sgx.geodatenzentrum.de/gdz_basemapde_3d_gebaeude/lod2_4326_null.json";
const STILI_NDERTESAVE = "color('#b8c0cc', 0.95)";
const M_NE_ORE = 0.25;            // kolonat: 1 automjet/orë = 0,25 m

function ngarko_cesium() {
  if (window.Cesium) return Promise.resolve();
  window.CESIUM_BASE_URL = CESIUM;
  const css = Object.assign(document.createElement("link"), { rel: "stylesheet", href: CESIUM + "Widgets/widgets.css" });
  document.head.append(css);
  return new Promise((ok, gabim) => document.head.append(Object.assign(document.createElement("script"),
    { src: CESIUM + "Cesium.js", onload: ok, onerror: gabim })));
}

export class Harta3D {
  constructor(container) {
    this.el = container;
    this.shtresat = {};             // id -> { lloji, objekt(e) }
    this.dukshme = {};
    this.gati = ngarko_cesium().then(() => this.#ngre());
  }

  async #ngre() {
    const C = this.C = window.Cesium;
    this.viewer = new C.Viewer(this.el, {
      baseLayer: new C.ImageryLayer(new C.UrlTemplateImageryProvider({
        url: "https://tile.openstreetmap.org/{z}/{x}/{y}.png", maximumLevel: 19, credit: "© OpenStreetMap contributors" })),
      terrainProvider: new C.EllipsoidTerrainProvider(),
      baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false, navigationHelpButton: false,
      animation: false, timeline: false, fullscreenButton: false, infoBox: false, selectionIndicator: false
    });
    const v = this.viewer, baza = v.imageryLayers.get(0);
    Object.assign(baza, { brightness: 0.32, contrast: 1.35, saturation: 0.15 });
    v.scene.globe.baseColor = C.Color.fromCssColorString("#0d1117");
    v.scene.backgroundColor = C.Color.fromCssColorString("#0d1117");
    v.scene.postProcessStages.fxaa.enabled = true;
    v.creditDisplay.addStaticCredit?.(new C.Credit("Ndërtesat 3D: © basemap.de / BKG, GeoBasis-DE"));

    try {
      this.ndertesat = await C.Cesium3DTileset.fromUrl(LOD2, { maximumScreenSpaceError: 12 });
      this.ndertesat.style = new C.Cesium3DTileStyle({ color: STILI_NDERTESAVE });
      v.scene.primitives.add(this.ndertesat);
    } catch (e) { console.error("LoD2 nuk u ngarkua", e); }

    this.radari = v.imageryLayers.addImageryProvider(new C.WebMapServiceImageryProvider({
      url: RADARI_WMS.url, layers: RADARI_WMS.shtresa,
      parameters: { transparent: true, format: "image/png" }, credit: "Radari: © DWD" }));
    this.radari.alpha = 0.65; this.radari.show = false;

    // klik → popup
    this.tip = Object.assign(document.createElement("div"), { className: "popup3d" });
    this.tip.hidden = true; this.el.append(this.tip);
    new C.ScreenSpaceEventHandler(v.scene.canvas).setInputAction(k => {
      const zgjedhur = v.scene.pick(k.position);
      const info = zgjedhur?.id?._ht ?? (zgjedhur?.id != null ? this.linjat?.[zgjedhur.id] : null);
      if (!info) { this.tip.hidden = true; return; }
      const html = info.id === "numeruesit" ? this.teksti_numeruesit?.(info.p) : pershkrimi(info.id, info.p);
      this.tip.innerHTML = `<button class="mbyll">×</button>${html}`;
      this.tip.querySelector(".mbyll").onclick = () => this.tip.hidden = true;
      Object.assign(this.tip.style, { left: k.position.x + 12 + "px", top: k.position.y - 12 + "px" });
      this.tip.hidden = false;
    }, C.ScreenSpaceEventType.LEFT_CLICK);
  }

  #ngjyra(css, alfa = 1) { return this.C.Color.fromCssColorString(css).withAlpha(alfa); }

  /** të dhënat e një shtrese: linjat (trafiku) si një primitiv, pikat si entitete */
  vendos(id, fc) {
    const C = this.C, v = this.viewer;
    const e_vjeter = this.shtresat[id];
    if (e_vjeter?.primitivi) v.scene.primitives.remove(e_vjeter.primitivi);
    if (e_vjeter?.burimi) v.dataSources.remove(e_vjeter.burimi);

    if (id === "trafiku") {
      this.linjat = {};
      const instancat = [];
      fc.features.forEach((f, k) => {
        const c = f.geometry?.coordinates;
        if (!c || c.length < 2 || f.geometry.type !== "LineString") return;
        const kodi = "t" + k;
        this.linjat[kodi] = { id, p: f.properties };
        instancat.push(new C.GeometryInstance({ id: kodi,
          geometry: new C.PolylineGeometry({ positions: C.Cartesian3.fromDegreesArrayHeights(c.flatMap(([x, y]) => [x, y, 2])),
                                             width: Math.max(f.properties._gjeresia * 1.4, 1.5) }),
          attributes: { color: C.ColorGeometryInstanceAttribute.fromColor(this.#ngjyra(f.properties._ngjyra)) } }));
      });
      const primitivi = instancat.length ? v.scene.primitives.add(new C.Primitive({
        geometryInstances: instancat, appearance: new C.PolylineColorAppearance(), asynchronous: true })) : null;
      if (primitivi) primitivi.show = !!this.dukshme[id];
      this.shtresat[id] = { primitivi };
      return;
    }
    const burimi = new C.CustomDataSource(id);
    for (const f of fc.features) {
      if (f.geometry?.type !== "Point") continue;
      const [lon, lat] = f.geometry.coordinates, p = f.properties;
      const ent = burimi.entities.add({ position: C.Cartesian3.fromDegrees(lon, lat, 3),
        point: { pixelSize: p._madhesia * 2, color: this.#ngjyra(p._ngjyra, 0.95),
                 outlineColor: C.Color.fromCssColorString("#0d1117"), outlineWidth: 1.5,
                 disableDepthTestDistance: Number.POSITIVE_INFINITY } });
      ent._ht = { id, p };
    }
    burimi.show = !!this.dukshme[id];
    v.dataSources.add(burimi);
    this.shtresat[id] = { burimi };
  }

  shfaq(id, po) {
    this.dukshme[id] = po;
    if (!this.viewer) return;
    if (id === "radari") this.radari.show = po;
    else if (id === "ndertesat" && this.ndertesat) this.ndertesat.show = po;
    else if (id === "ngjyrat_lod2" && this.ndertesat)
      this.ndertesat.style = po ? undefined : new this.C.Cesium3DTileStyle({ color: STILI_NDERTESAVE });
    else if (id === "numeruesit") { if (this.kolonat) this.kolonat.show = po; }
    else {
      const s = this.shtresat[id];
      if (s?.primitivi) s.primitivi.show = po;
      if (s?.burimi) s.burimi.show = po;
    }
  }

  /** numëruesit: kolona drite, lartësia = automjete/orë, ngjyra = ngarkesa */
  sensoret(fc) {
    const C = this.C;
    if (this.kolonat) this.viewer.dataSources.remove(this.kolonat);
    this.kolonat = new C.CustomDataSource("numeruesit");
    this.kolona = {};
    for (const f of fc.features) {
      const [lon, lat] = f.geometry.coordinates;
      const e = this.kolonat.entities.add({ position: C.Cartesian3.fromDegrees(lon, lat, 2.5),
        cylinder: { length: 5, topRadius: 35, bottomRadius: 35, material: C.Color.GRAY } });
      e._ht = { id: "numeruesit", p: f.properties };
      this.kolona[f.properties.ds] = { e, lon, lat };
    }
    this.kolonat.show = !!this.dukshme.numeruesit;
    this.viewer.dataSources.add(this.kolonat);
  }
  kuadri(S, i) {
    if (!this.kolona) return;
    const C = this.C;
    for (const [ds, k] of Object.entries(this.kolona)) {
      const v = S.vlera[ds]?.[i], n = S.ngarkesa[ds]?.[i];
      const h = v == null ? 5 : Math.max(v * S.ne_ore * M_NE_ORE, 5);
      k.e.position = C.Cartesian3.fromDegrees(k.lon, k.lat, h / 2);
      k.e.cylinder.length = h;
      const [r, g, b] = ngjyra_rgb(n ?? 0);
      k.e.cylinder.material = v == null ? C.Color.GRAY.withAlpha(0.4) : new C.Color(r / 255, g / 255, b / 255, 0.9);
    }
  }

  /** kamera: konverton zoom-in e MapLibre në lartësi dhe anasjelltas */
  kamera() {
    const C = this.C, v = this.viewer;
    const qendra = v.camera.pickEllipsoid(new C.Cartesian2(v.canvas.clientWidth / 2, v.canvas.clientHeight / 2));
    const g = qendra ? C.Cartographic.fromCartesian(qendra) : v.camera.positionCartographic;
    const lat = C.Math.toDegrees(g.latitude), lon = C.Math.toDegrees(g.longitude);
    const largesia = qendra ? C.Cartesian3.distance(v.camera.position, qendra) : v.camera.positionCartographic.height;
    const mpp = largesia * 1.1547 / v.canvas.clientHeight;
    const zoom = Math.log2(156543.03392 * Math.cos(g.latitude) / mpp);
    return { lon, lat, zoom, bearing: C.Math.toDegrees(v.camera.heading) };
  }
  vendosKameren(k) {
    const C = this.C, v = this.viewer;
    const mpp = 156543.03392 * Math.cos(k.lat * Math.PI / 180) / 2 ** k.zoom;
    const largesia = mpp * v.canvas.clientHeight / 1.1547;
    const qendra = C.Cartesian3.fromDegrees(k.lon, k.lat, 0);
    v.camera.lookAt(qendra, new C.HeadingPitchRange(C.Math.toRadians(k.bearing ?? 0), C.Math.toRadians(-40), largesia));
    v.camera.lookAtTransform(C.Matrix4.IDENTITY);
  }
  madhesia() { this.viewer?.resize?.(); }
}
