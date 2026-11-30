// =============================================================================
// Hamburg-Twin · pamja 3D me CesiumJS + ndërtesat zyrtare LoD2 (basemap.de)
// Ndërfaqja e njëjtë me harta2d.js. Cesium ngarkohet vetëm herën e parë që hapet 3D.
// =============================================================================
import { pershkrimi, RADARI_WMS, SIMBOLET } from "./shtresat.js";
import { ngjyra_rgb } from "./kontrolli.js";
import { ikona, DPR } from "./ikonat.js";
import { maska, zhurma, era, ZONA } from "./ajri.js";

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
      animation: false, timeline: false, fullscreenButton: false, infoBox: false, selectionIndicator: false,
      useBrowserRecommendedResolution: false        // vizato me densitetin e plotë të ekranit → ikona të mprehta
    });
    const v = this.viewer, baza = v.imageryLayers.get(0);
    Object.assign(baza, { brightness: 0.32, contrast: 1.35, saturation: 0.15 });
    v.scene.globe.baseColor = C.Color.fromCssColorString("#0d1117");
    v.scene.backgroundColor = C.Color.fromCssColorString("#0d1117");
    v.scene.postProcessStages.fxaa.enabled = true;
    v.creditDisplay.addStaticCredit?.(new C.Credit("3D-Gebäude: © basemap.de / BKG, GeoBasis-DE"));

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
  async vendos(id, fc) {
    const C = this.C, v = this.viewer;
    if (id === "ajri") return this.#smogu(fc);
    // ikonat SVG gatitet para se të ndërtohet shtresa (async); thirrja e fundit fiton
    const radha = this.radha = { ...this.radha, [id]: (this.radha?.[id] ?? 0) + 1 };
    const sim = SIMBOLET[id], ikonat = {};
    if (sim) {
      await Promise.all([...new Set(fc.features.map(f => f.properties._ngjyra))].map(async n =>
        ikonat[n] = await ikona({ ...sim, ngjyra: n, madhesia: 24 })));
      ikonat.klaster = await ikona({ ...sim, ngjyra: sim.klaster, madhesia: 30 });
      if (this.radha[id] !== radha[id]) return;
    }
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
      if (f.geometry?.type !== "Point" || !ikonat[f.properties._ngjyra]) continue;
      const [lon, lat] = f.geometry.coordinates, p = f.properties;
      const ent = burimi.entities.add({ position: C.Cartesian3.fromDegrees(lon, lat, 4),
        billboard: { image: ikonat[p._ngjyra], scale: 1 / DPR, disableDepthTestDistance: Number.POSITIVE_INFINITY },
        label: p._etiketa ? { text: p._etiketa, font: "600 13px Segoe UI, sans-serif",
          fillColor: C.Color.WHITE, outlineColor: C.Color.fromCssColorString("#0d1117"), outlineWidth: 3,
          style: C.LabelStyle.FILL_AND_OUTLINE, horizontalOrigin: C.HorizontalOrigin.LEFT, pixelOffset: new C.Cartesian2(17, 0),
          disableDepthTestDistance: Number.POSITIVE_INFINITY, distanceDisplayCondition: new C.DistanceDisplayCondition(0, 7000) } : undefined });
      ent._ht = { id, p };
    }
    // grupimi: kur je larg, objektet afër njëri-tjetrit bashkohen në një ikonë me numër
    if (sim) {
      Object.assign(burimi.clustering, { enabled: true, pixelRange: 40, minimumClusterSize: 3 });
      burimi.clustering.clusterEvent.addEventListener((entitetet, grupi) => {
        Object.assign(grupi.billboard, { show: true, image: ikonat.klaster, scale: 1 / DPR, disableDepthTestDistance: Number.POSITIVE_INFINITY,
                                         id: grupi.label.id });
        Object.assign(grupi.label, { show: true, text: String(entitetet.length), font: "700 13px Segoe UI, sans-serif",
          fillColor: C.Color.WHITE, outlineColor: C.Color.fromCssColorString("#0d1117"), outlineWidth: 3,
          style: C.LabelStyle.FILL_AND_OUTLINE, horizontalOrigin: C.HorizontalOrigin.LEFT, pixelOffset: new C.Cartesian2(20, 0),
          disableDepthTestDistance: Number.POSITIVE_INFINITY });
        grupi.point.show = false;
      });
    }
    burimi.show = !!this.dukshme[id];
    v.dataSources.add(burimi);
    this.shtresat[id] = { burimi };
  }

  /** smogu si sipërfaqe 40 m mbi tokë, mes ndërtesave: maska (ku/sa) × dy shtresa mjegulle që i shtyn era.
   *  Animacioni bëhet në GPU (shader): çdo kuadër ndryshojnë vetëm dy numra (zhvendosjet). */
  async #smogu(fc) {
    const C = this.C, v = this.viewer;
    if (this.smogu) { v.scene.primitives.remove(this.smogu); this.smogu = null; }
    this.heqSmogun?.(); this.heqSmogun = null;
    const m = maska(fc);
    if (!m) return;
    const { drejtimi, forca } = await era(), rad = drejtimi * Math.PI / 180;
    const materiali = new C.Material({ fabric: {
      uniforms: { maska: m.toDataURL(), zhurma: zhurma().toDataURL(),
                  zh1: new C.Cartesian2(0, 0), zh2: new C.Cartesian2(0, 0) },
      source: `czm_material czm_getMaterial(czm_materialInput materialInput) {
        czm_material mat = czm_getDefaultMaterial(materialInput);
        vec2 st = materialInput.st;
        vec4 k = texture(maska, st);
        float n = texture(zhurma, fract(st * vec2(9.0, 5.25) + zh1)).a
                + texture(zhurma, fract(st * vec2(15.0, 8.75) + zh2)).a * 0.75;
        mat.diffuse = k.rgb;
        mat.alpha = k.a * clamp(n, 0.0, 1.0) * 0.9;
        return mat;
      }` } });
    this.smogu = v.scene.primitives.add(new C.Primitive({
      geometryInstances: new C.GeometryInstance({ geometry: new C.RectangleGeometry({
        rectangle: C.Rectangle.fromDegrees(...ZONA), height: 40, vertexFormat: C.EllipsoidSurfaceAppearance.VERTEX_FORMAT }) }),
      appearance: new C.EllipsoidSurfaceAppearance({ material: materiali, aboveGround: true, translucent: true }),
      asynchronous: false }));
    this.smogu.show = !!this.dukshme.ajri;
    const dx = Math.sin(rad) * forca, dy = Math.cos(rad) * forca, t0 = performance.now();
    this.heqSmogun = v.scene.preRender.addEventListener(() => {
      const t = (performance.now() - t0) / 1000;
      materiali.uniforms.zh1.x = -dx * t * 0.006; materiali.uniforms.zh1.y = -dy * t * 0.006;
      materiali.uniforms.zh2.x = -dx * t * 0.011; materiali.uniforms.zh2.y = -dy * t * 0.011;
    });
  }

  shfaq(id, po) {
    this.dukshme[id] = po;
    if (!this.viewer) return;
    if (id === "radari") this.radari.show = po;
    else if (id === "ajri") { if (this.smogu) this.smogu.show = po; }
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

  /** "Mein Standort" në 3D: pikë blu mbi ndërtesa + rrethi i saktësisë në tokë */
  uneKetu(lon, lat, saktesia, fluturo) {
    const C = this.C, v = this.viewer;
    if (!v) return;
    const pozicioni = C.Cartesian3.fromDegrees(lon, lat, 2);
    if (!this.une) {
      this.une = v.entities.add({ position: pozicioni,
        point: { pixelSize: 15, color: C.Color.fromCssColorString("#1e90ff"), outlineColor: C.Color.WHITE, outlineWidth: 3,
                 disableDepthTestDistance: Number.POSITIVE_INFINITY },
        ellipse: { semiMajorAxis: saktesia, semiMinorAxis: saktesia, height: 1,
                   material: C.Color.fromCssColorString("#1e90ff").withAlpha(0.15),
                   outline: true, outlineColor: C.Color.fromCssColorString("#1e90ff").withAlpha(0.6) } });
    }
    this.une.position = pozicioni;
    this.une.ellipse.semiMajorAxis = this.une.ellipse.semiMinorAxis = Math.max(saktesia, 5);
    if (fluturo) {
      this.fluturo(false);
      v.camera.flyTo({ destination: C.Cartesian3.fromDegrees(lon, lat - 0.0065, 650), duration: 2,
                       orientation: { heading: 0, pitch: C.Math.toRadians(-40), roll: 0 } });
    }
  }
  hiqMua() { if (this.une) { this.viewer.entities.remove(this.une); this.une = null; } }

  /** kamera rrotullohet ngadalë rreth pikës në qendër të ekranit */
  fluturo(po) {
    const C = this.C, v = this.viewer;
    if (!v) return;
    this.heqFluturimin?.(); this.heqFluturimin = null;
    if (!po) return;
    const qendra = v.camera.pickEllipsoid(new C.Cartesian2(v.canvas.clientWidth / 2, v.canvas.clientHeight / 2))
                   ?? C.Cartesian3.fromDegrees(9.99, 53.55);
    const largesia = C.Cartesian3.distance(v.camera.position, qendra);
    let kendi = v.camera.heading;
    const pitch = Math.min(v.camera.pitch, C.Math.toRadians(-25));
    this.heqFluturimin = v.scene.preRender.addEventListener(() => {
      kendi += 0.0012;
      v.camera.lookAt(qendra, new C.HeadingPitchRange(kendi, pitch, largesia));
    });
    const ndal = this.heqFluturimin;
    this.heqFluturimin = () => { ndal(); v.camera.lookAtTransform(C.Matrix4.IDENTITY); };
  }
}
