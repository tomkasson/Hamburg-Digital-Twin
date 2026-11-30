// =============================================================================
// Hamburg-Twin · pamja 3D me CesiumJS + ndërtesat zyrtare LoD2 (basemap.de)
// Ndërfaqja e njëjtë me harta2d.js. Cesium ngarkohet vetëm herën e parë që hapet 3D.
// Efektet (dielli/nata, moti, shkëlqimi i trafikut, etiketat pezull) janë te efektet3d.js.
// =============================================================================
import { pershkrimi, RADARI_WMS, SIMBOLET } from "./shtresat.js";
import { ngjyra_rgb } from "./kontrolli.js";
import { ikona, DPR } from "./ikonat.js";
import { maska, zhurma, era, ZONA } from "./ajri.js";
import { merr } from "./te-dhenat.js";
import { IKONAT, PERSHKRIMI } from "./kushtet.js";
import { VENDET, PEGELI, STACIONI_MOTIT, koha_e_pamjes, lartesia_diellit, shaderi_ndertesave,
         materiali_trafikut, Moti3D, Etiketat } from "./efektet3d.js";

const CESIUM = "https://cdn.jsdelivr.net/npm/cesium@1.147.0/Build/Cesium/";   // version i fiksuar
const LOD2 = "https://sgx.geodatenzentrum.de/gdz_basemapde_3d_gebaeude/lod2_4326_null.json";
// Esri "Dark Gray Canvas": pa çelës API, e errët si harta 2D
const HARTA_BAZE = "https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}";
const QENDRA = [9.99, 53.55];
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
        url: HARTA_BAZE, maximumLevel: 16, credit: "Esri, HERE, Garmin, © OpenStreetMap contributors" })),
      terrainProvider: new C.EllipsoidTerrainProvider(),
      baseLayerPicker: false, geocoder: false, homeButton: false, sceneModePicker: false, navigationHelpButton: false,
      animation: false, timeline: false, fullscreenButton: false, infoBox: false, selectionIndicator: false,
      useBrowserRecommendedResolution: false        // vizato me densitetin e plotë të ekranit → ikona të mprehta
    });
    const v = this.viewer, sc = v.scene;
    sc.globe.baseColor = C.Color.fromCssColorString("#0d1117");
    sc.backgroundColor = C.Color.fromCssColorString("#0d1117");
    sc.postProcessStages.fxaa.enabled = true;
    // qielli dhe atmosfera ndjekin diellin. Pa hije: LoD2 s'ka normale → hijet dalin me vija ("shadow acne")
    sc.skyAtmosphere.show = true;
    sc.globe.showGroundAtmosphere = true;
    sc.atmosphere.dynamicLighting = C.DynamicAtmosphereLightingType.SUNLIGHT;
    sc.fog.enabled = true;
    v.creditDisplay.addStaticCredit?.(new C.Credit("3D-Gebäude: © basemap.de / BKG, GeoBasis-DE"));

    try {
      this.ndertesat = await C.Cesium3DTileset.fromUrl(LOD2, { maximumScreenSpaceError: 12 });
      const rrezja = C.Cartesian3.magnitude(C.Cartesian3.fromDegrees(...QENDRA, 0));
      this.shaderi = shaderi_ndertesave(C, rrezja);
      this.ndertesat.customShader = this.shaderi;
      sc.primitives.add(this.ndertesat);
    } catch (e) { console.error("LoD2 nuk u ngarkua", e); }

    // efektet: moti në ekran, etiketat pezull, dielli/nata
    this.moti = new Moti3D(C, sc);
    this.etiketat = new Etiketat(C, v, this.el);
    for (const vend of VENDET)
      this.etiketat.vendos("v:" + vend.emri, vend, `<span>${vend.emri}</span>`, "vend", 9000);
    this.#drita();
    setInterval(() => this.#drita(), 60 * 1000);
    sc.preRender.addEventListener(() => this.#kuadri_trafikut());
    this.rifreskoKushtet().catch(console.error);
    setInterval(() => this.rifreskoKushtet().catch(() => {}), 5 * 60 * 1000);   // rezervë; zakonisht nga live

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
    e_vjeter?.primitivat?.forEach(pr => v.scene.primitives.remove(pr));
    if (e_vjeter?.burimi) v.dataSources.remove(e_vjeter.burimi);

    if (id === "trafiku") {
      // një primitiv për çdo ngjyrë (materiali me shkëlqim është për gjithë primitivin)
      this.linjat = {};
      const grupet = {};
      fc.features.forEach((f, k) => {
        const c = f.geometry?.coordinates;
        if (!c || c.length < 2 || f.geometry.type !== "LineString") return;
        const kodi = "t" + k, p = f.properties;
        this.linjat[kodi] = { id, p };
        (grupet[p._ngjyra] ??= { klasa: p.klasa, instancat: [] }).instancat.push(new C.GeometryInstance({ id: kodi,
          geometry: new C.PolylineGeometry({ positions: C.Cartesian3.fromDegreesArrayHeights(c.flatMap(([x, y]) => [x, y, 2])),
            width: Math.max(p._gjeresia * 1.4, 1.5) * 2.8, vertexFormat: C.PolylineMaterialAppearance.VERTEX_FORMAT }) }));
      });
      const primitivat = Object.entries(grupet).map(([ngjyra, g]) => {
        const materiali = materiali_trafikut(C, ngjyra, g.klasa === "stau" || g.klasa === "zäh");
        const pr = v.scene.primitives.add(new C.Primitive({ geometryInstances: g.instancat, asynchronous: true,
          appearance: new C.PolylineMaterialAppearance({ material: materiali, translucent: true }) }));
        pr.show = !!this.dukshme[id];
        return Object.assign(pr, { _materiali: materiali, _klasa: g.klasa });
      });
      this.shtresat[id] = { primitivat };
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
    else if (id === "ngjyrat_lod2" && this.ndertesat) this.ndertesat.customShader = po ? undefined : this.shaderi;
    else if (id === "efektet") this.moti?.shfaq(po);
    else if (id === "etiketat") this.etiketat?.shfaq(po);
    else if (id === "numeruesit") { if (this.kolonat) this.kolonat.show = po; }
    else {
      const s = this.shtresat[id];
      if (s?.primitivi) s.primitivi.show = po;
      s?.primitivat?.forEach(pr => pr.show = po);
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

  /** dielli sipas orës (ose ?ora=…): ditën SunLight me hije, natën dritë e zbehtë e kaltër + dritaret ndizen */
  #drita() {
    const C = this.C, v = this.viewer, sc = v.scene, koha = koha_e_pamjes();
    v.clock.currentTime = C.JulianDate.fromDate(koha);
    const lart = lartesia_diellit(koha, ...QENDRA);
    const nata = Math.min(Math.max((2 - lart) / 10, 0), 1);
    if (nata < 0.5) sc.light = new C.SunLight({ intensity: 2.0 });
    else {
      const enu = C.Transforms.eastNorthUpToFixedFrame(C.Cartesian3.fromDegrees(...QENDRA));
      const drejtimi = C.Cartesian3.normalize(C.Matrix4.multiplyByPointAsVector(enu, new C.Cartesian3(0.4, 0.5, -1),
                                              new C.Cartesian3()), new C.Cartesian3());
      sc.light = new C.DirectionalLight({ direction: drejtimi, color: new C.Color(0.65, 0.72, 0.9), intensity: 0.5 });
    }
    this.shaderi?.setUniform("u_nata", nata);
    if (this.moti) this.moti.nata = nata;
    this.nata = nata;
  }

  /** çdo kuadër: rrjedha e dritës te bllokimet; nga larg trafiku i lirë zbehet, bllokimet mbeten */
  #kuadri_trafikut() {
    const primitivat = this.shtresat.trafiku?.primitivat;
    if (!primitivat) return;
    const h = this.viewer.camera.positionCartographic.height, t = performance.now() / 1000;
    const larg = Math.min(Math.max((h - 2500) / 22000, 0), 1);
    for (const pr of primitivat) {
      const u = pr._materiali.uniforms;
      u.koha = t;
      u.alfa = pr._klasa === "fliessend" ? 1 - 0.8 * larg : pr._klasa === "dicht" ? 1 - 0.35 * larg : 1;
    }
  }

  /** moti (efektet në ekran + etiketa) dhe pegeli i Elbës; thirret edhe nga app.js kur vjen njoftim live */
  async rifreskoKushtet() {
    const [m, e] = await Promise.allSettled([merr("/api/moti"), merr("/api/elba")]);
    this.moti?.vendos(m.value ?? null);
    if (m.value) this.#etiketa_motit(m.value);
    if (e.value) this.#etiketa_elbes(e.value);
  }
  #etiketa_motit(m) {
    const d = m.te_dhena ?? {};
    const nr = (x, k = 0) => x == null ? "–" : Number(x).toLocaleString("de-DE", { maximumFractionDigits: k, minimumFractionDigits: k });
    this.etiketat.vendos("moti", STACIONI_MOTIT, `<div class="et-koka">${IKONAT[m.tekst] ?? "🌡️"} Wetter · Fuhlsbüttel</div>
      <div class="et-vlera">${nr(m.vlera, 1)}°</div>
      <div class="sub">${PERSHKRIMI[m.tekst] ?? ""} · 💨 ${nr(d.era_kmh)} km/h</div>`, "karta", 45000);
  }
  #etiketa_elbes(e) {
    const k = e.atribute?.karakteristike ?? {}, v = e.vlera, MThw = k.MThw ?? 711, MTnw = k.MTnw ?? 347;
    if (v == null) return;
    let ngjyra = "#4aa3df", gjendja = "im normalen Bereich";
    if (v >= MThw + 150) { ngjyra = "#e74c3c"; gjendja = "⚠️ Sturmflut-Niveau"; }
    else if (v >= MThw) { ngjyra = "#f39c12"; gjendja = "über mittl. Hochwasser"; }
    else if (v <= MTnw) { ngjyra = "#9b59b6"; gjendja = "unter mittl. Niedrigwasser"; }
    const tr = e.te_dhena?.trend, shigjeta = tr === 1 ? "↗" : tr === -1 ? "↘" : "→";
    this.etiketat.vendos("elba", PEGELI, `<div class="et-koka">🌊 Pegel St. Pauli</div>
      <div class="et-vlera" style="color:${ngjyra}">${Math.round(v)} <small>cm</small> ${shigjeta}</div>
      <div class="sub">${gjendja}</div>`, "karta", 45000);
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

  /** Rundflug: kamera fluturon nga një vend te tjetri (VENDET) dhe rrotullohet pak rreth secilit */
  fluturo(po) {
    const C = this.C, v = this.viewer;
    if (!v) return;
    const turi = this.turi = (this.turi ?? 0) + 1;            // çdo thirrje e re anulon turin e vjetër
    this.heqFluturimin?.(); this.heqFluturimin = null;
    v.camera.cancelFlight();
    if (!po) return;
    const vazhdon = () => this.turi === turi;
    (async () => {
      for (let i = 0; vazhdon(); i++) {
        const vend = VENDET[i % VENDET.length];
        const pika = C.Cartesian3.fromDegrees(vend.lon, vend.lat, vend.h * 0.5);
        const kendi = v.camera.heading + C.Math.toRadians(35);
        await new Promise(ok => v.camera.flyToBoundingSphere(new C.BoundingSphere(pika, 100), {
          offset: new C.HeadingPitchRange(kendi, C.Math.toRadians(-24), 950), duration: 5,
          easingFunction: C.EasingFunction.QUADRATIC_IN_OUT, complete: ok, cancel: ok }));
        if (!vazhdon()) return;
        await new Promise(ok => {                               // ~9 s rrotullim i ngadaltë
          let k = kendi; const t0 = performance.now();
          const ndal = v.scene.preRender.addEventListener(() => {
            if (!vazhdon() || performance.now() - t0 > 9000) { ndal(); v.camera.lookAtTransform(C.Matrix4.IDENTITY); ok(); return; }
            k += 0.0016;
            v.camera.lookAt(pika, new C.HeadingPitchRange(k, C.Math.toRadians(-24), 950));
          });
          this.heqFluturimin = () => { ndal(); v.camera.lookAtTransform(C.Matrix4.IDENTITY); ok(); };
        });
      }
    })();
  }
}
