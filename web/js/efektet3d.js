// =============================================================================
// Hamburg-Twin · efektet e pamjes 3D (CesiumJS)
//   · dielli dhe nata sipas orës reale (ose ?ora=21 për demo)
//   · ndërtesat: ngjyrë sipas lartësisë, dritë anësore, dritare të ndezura natën
//   · moti në ekran: shi, borë, mjegull, rrufe, sipas DWD (ose ?moti=shi|bore|stuhi|mjegull|kthjellet)
//   · trafiku: vija me shkëlqim, bllokimet me rrjedhë drite
//   · etiketa pezull (HTML) mbi vendet kryesore dhe pegelin e Elbës
// =============================================================================

const RAD = Math.PI / 180;
const PARAM = new URLSearchParams(location.search);
export const DEMO_MOTI = PARAM.get("moti");                 // shi · bore · stuhi · mjegull · kthjellet
export const DEMO_ORA = PARAM.has("ora") ? Number(PARAM.get("ora")) : null;

/** vendet kryesore: etiketat dhe ndalesat e Rundflug-ut */
export const VENDET = [
  { emri: "Elbphilharmonie", lon: 9.9841, lat: 53.5413, h: 110 },
  { emri: "Speicherstadt",   lon: 9.9890, lat: 53.5443, h: 40 },
  { emri: "Rathaus",         lon: 9.9925, lat: 53.5503, h: 112 },
  { emri: "Michel",          lon: 9.9788, lat: 53.5484, h: 132 },
  { emri: "Köhlbrandbrücke", lon: 9.9420, lat: 53.5190, h: 135 },
  { emri: "Hauptbahnhof",    lon: 10.0067, lat: 53.5527, h: 50 },
];
export const PEGELI = { lon: 9.9686, lat: 53.5459, h: 70 };        // St. Pauli, Landungsbrücken
export const STACIONI_MOTIT = { lon: 9.9881, lat: 53.6332, h: 90 };  // Fuhlsbüttel

/** koha që përdor pamja: tani, ose ora e demos (sot, ora lokale) */
export function koha_e_pamjes() {
  if (DEMO_ORA == null || Number.isNaN(DEMO_ORA)) return new Date();
  const d = new Date(); d.setHours(Math.floor(DEMO_ORA), Math.round((DEMO_ORA % 1) * 60), 0, 0); return d;
}

/** lartësia e diellit në gradë (formula e thjeshtuar, mjafton për dritën) */
export function lartesia_diellit(data, lon, lat) {
  const d = data.getTime() / 86400000 + 2440587.5 - 2451545.0;
  const g = (357.529 + 0.98560028 * d) * RAD, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g)) * RAD, e = (23.439 - 0.00000036 * d) * RAD;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dek = Math.asin(Math.sin(e) * Math.sin(L));
  const gmst = ((18.697374558 + 24.06570982441908 * d) % 24 + 24) % 24;
  const H = gmst * 15 * RAD + lon * RAD - ra;
  return Math.asin(Math.sin(lat * RAD) * Math.sin(dek) + Math.cos(lat * RAD) * Math.cos(dek) * Math.cos(H)) / RAD;
}

// -----------------------------------------------------------------------------
// Ndërtesat: CustomShader (pa dritë të Cesium-it, hijezimin e bëjmë vetë → gjithmonë i lexueshëm)
// -----------------------------------------------------------------------------
export function shaderi_ndertesave(C, rrezja) {
  return new C.CustomShader({
    lightingModel: C.LightingModel.UNLIT,
    uniforms: {
      u_nata:   { type: C.UniformType.FLOAT, value: 0 },     // 0 ditë … 1 natë
      u_rrezja: { type: C.UniformType.FLOAT, value: rrezja },// rrezja e Tokës te Hamburgu (m)
      u_toka:   { type: C.UniformType.FLOAT, value: 0 },     // lartësia e tokës (m)
    },
    fragmentShaderText: `
      float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      void fragmentMain(FragmentInput fsInput, inout czm_modelMaterial material) {
        vec3 pEC = fsInput.attributes.positionEC;
        vec3 pWC = fsInput.attributes.positionWC;
        vec3 pMC = fsInput.attributes.positionMC;
        vec3 n = normalize(cross(dFdx(pEC), dFdy(pEC)));              // normalja e faqes (hijezim i sheshtë)
        vec3 upWC = normalize(pWC);
        vec3 upEC = normalize(czm_viewRotation * upWC);
        float catia = smoothstep(0.65, 0.9, dot(n, upEC));            // 1 = çati, 0 = mur
        float h = length(pWC) - u_rrezja - u_toka;
        float lart = smoothstep(0.0, 70.0, h);

        // ngjyrat janë lineare (UNLIT) → Cesium i kthen në sRGB, prandaj duken më të çelura se numrat
        vec3 muri = mix(vec3(0.03, 0.04, 0.055), vec3(0.30, 0.33, 0.39), lart);
        vec3 catija = vec3(0.13, 0.15, 0.19);
        vec3 baza = mix(muri, catija, catia);

        vec3 drita = normalize(czm_lightDirectionEC);                   // dielli (ose drita e natës)
        vec3 mbushja = normalize(czm_viewRotation * normalize(cross(upWC, vec3(0.0, 0.0, 1.0)) + upWC));
        float dielli = max(dot(n, drita), 0.0);
        float anesore = max(dot(n, mbushja), 0.0);                      // dritë e dytë nga perëndimi, për kontrast
        float dite = 1.0 - u_nata;
        vec3 ngjyra = baza * (0.35 + 0.8 * dielli * dite + 0.35 * anesore);
        ngjyra *= mix(1.0, 0.5, u_nata);                                // natën gjithçka më e errët

        float buza = pow(1.0 - abs(n.z), 3.0);                          // buzë e kaltër, si në një "twin"
        ngjyra += vec3(0.04, 0.25, 0.55) * buza * (0.10 + 0.10 * u_nata);

        // dritaret natën: rrjetë kate (3,2 m) × kolona (2,6 m) në koordinatat e modelit.
        // Koordinatat e LoD2 janë ~200 km larg origjinës së modelit → i "mbështjellim" me mod 512 m,
        // dhe normalen e marrim nga koordinatat e kamerës (të sakta), përndryshe dritaret dridhen.
        if (u_nata > 0.01 && catia < 0.5) {
          vec3 upMC = normalize(mat3(czm_inverseModel) * upWC);
          vec3 nMC = normalize(mat3(czm_inverseModelView) * n);
          vec3 anash = normalize(cross(upMC, nMC));
          vec3 pL = mod(pMC, 512.0);
          vec2 q = vec2(dot(pL, anash) / 2.6, dot(pL, upMC) / 3.2);
          vec2 qe = floor(q), f = fract(q);
          float dritarja = step(0.22, f.x) * step(f.x, 0.78) * step(0.32, f.y) * step(f.y, 0.78);
          float ndezur = step(0.58, hash21(qe)) * (0.6 + 0.4 * hash21(qe + 9.7));
          // nga larg dritaret janë më të vogla se një piksel → në vend të zhurmës, shkëlqim mesatar
          float qarte = clamp(1.6 - max(fwidth(q.x), fwidth(q.y)) * 4.0, 0.0, 1.0);
          float sasia = mix(0.10, dritarja * ndezur, qarte);
          vec3 ngrohte = mix(vec3(1.0, 0.55, 0.2), vec3(0.5, 0.72, 1.0), step(0.85, hash21(qe + 4.1)) * qarte);
          ngjyra += ngrohte * sasia * u_nata * (0.35 + 0.65 * lart) * 1.4;
        }
        material.diffuse = ngjyra;
      }`
  });
}

// -----------------------------------------------------------------------------
// Trafiku: materiali i vijave me shkëlqim; rrjedha = drita që lëviz te bllokimet
// -----------------------------------------------------------------------------
export function materiali_trafikut(C, css, rrjedha) {
  return new C.Material({ fabric: {
    uniforms: { ngjyra: C.Color.fromCssColorString(css), alfa: 1.0, rrjedha: rrjedha ? 1.0 : 0.0, koha: 0.0 },
    source: `
      czm_material czm_getMaterial(czm_materialInput materialInput) {
        czm_material m = czm_getDefaultMaterial(materialInput);
        vec2 st = materialInput.st;
        float d = abs(st.t - 0.5) * 2.0;                       // 0 në mes, 1 në buzë
        float berthama = 1.0 - smoothstep(0.16, 0.40, d);
        float shkelqimi = pow(1.0 - d, 3.0) * 0.55;
        float rryma = rrjedha * smoothstep(0.7, 1.0, sin((st.s * 4.0 - koha * 0.7) * 6.2832));
        m.diffuse = ngjyra.rgb * 0.15;
        m.emission = ngjyra.rgb * (berthama * 0.85 + shkelqimi) + vec3(berthama * (0.05 + 0.7 * rryma));
        m.alpha = clamp(berthama + shkelqimi, 0.0, 1.0) * alfa * ngjyra.a;
        return m;
      }` } });
}

// -----------------------------------------------------------------------------
// Moti në ekran: një PostProcessStage (shi, borë, mjegull sipas thellësisë, rrufe, ngjyrë e zymtë)
// -----------------------------------------------------------------------------
const SHADERI_MOTIT = `
  uniform sampler2D colorTexture;
  uniform sampler2D depthTexture;
  uniform float u_koha, u_shi, u_bore, u_mjegull, u_rrufe, u_erresira, u_pjerresia, u_nata;
  in vec2 v_textureCoordinates;

  float hash21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  float shiu(vec2 uv, float shkalla, float shpejtesia, float dendesia) {
    uv.x += uv.y * u_pjerresia;
    vec2 g = uv * vec2(shkalla, shkalla * 0.09);
    float kolona = floor(g.x);
    g.y += u_koha * shpejtesia * (0.8 + 0.4 * hash21(vec2(kolona, 3.7)));
    vec2 id = floor(g), f = fract(g);
    float x = abs(f.x - (0.2 + 0.6 * hash21(id)));
    float pika = smoothstep(0.06, 0.0, x) * smoothstep(0.0, 0.25, f.y) * smoothstep(0.6, 0.3, f.y);
    return pika * step(1.0 - dendesia, hash21(id + 7.3));
  }

  float bora(vec2 uv, float shkalla, float shpejtesia) {
    uv.x += sin(uv.y * 4.0 + u_koha * 0.8) * 0.015 + u_koha * 0.03 * u_pjerresia;
    vec2 g = uv * shkalla; g.y += u_koha * shpejtesia;
    vec2 id = floor(g), f = fract(g);
    vec2 c = vec2(hash21(id), hash21(id + 3.1)) * 0.7 + 0.15;
    return smoothstep(0.10, 0.0, length(f - c)) * step(0.55, hash21(id + 1.7));
  }

  void main() {
    vec4 c = texture(colorTexture, v_textureCoordinates);
    vec2 uv = gl_FragCoord.xy / czm_viewport.w;

    // mjegull/turbullirë sipas distancës nga kamera (thellësia 0 = qielli)
    float thellesia = czm_unpackDepth(texture(depthTexture, v_textureCoordinates));
    float qielli = thellesia == 0.0 ? 1.0 : 0.0;
    float largesia = 1.0e7;
    if (qielli < 0.5) {
      vec4 pEC = czm_windowToEyeCoordinates(gl_FragCoord.xy, thellesia);
      largesia = -pEC.z / pEC.w;
    }
    float dendesia = mix(0.000012, 0.00035, u_mjegull) + max(u_shi, u_bore) * 0.00002;
    float mjegulla = mix(1.0 - exp(-largesia * dendesia), u_mjegull * 0.85 + max(u_shi, u_bore) * 0.3, qielli);
    vec3 ngjyra_mjegulles = mix(vec3(0.46, 0.52, 0.60), vec3(0.07, 0.09, 0.13), u_nata);
    c.rgb = mix(c.rgb, ngjyra_mjegulles, clamp(mjegulla, 0.0, 0.92));

    // qiell i zymtë: më pak ngjyrë, pak më errët, nuancë e ftohtë
    float lum = dot(c.rgb, vec3(0.299, 0.587, 0.114));
    c.rgb = mix(c.rgb, vec3(lum) * vec3(0.93, 0.98, 1.06), u_erresira * 0.55);
    c.rgb *= 1.0 - u_erresira * 0.22;

    // nata: qielli bëhet blu i errët (atmosfera e Cesium-it nuk errësohet pa ndriçim të globit), toka pak më e errët
    c.rgb = mix(c.rgb, vec3(0.012, 0.02, 0.045), qielli * u_nata * 0.92);
    c.rgb *= mix(1.0, 0.9, u_nata * (1.0 - qielli));

    // shiu dhe bora (shtohen sipër, nuk e errësojnë skenën)
    vec3 ngjyra_pikave = mix(vec3(0.72, 0.80, 0.90), vec3(0.45, 0.52, 0.62), u_nata);
    float s = shiu(uv, 70.0, 2.6, 0.55) * 0.55 + shiu(uv * 1.6 + 2.3, 110.0, 3.4, 0.5) * 0.35
            + shiu(uv * 0.7 + 5.1, 45.0, 2.0, 0.35) * 0.6;
    c.rgb += ngjyra_pikave * s * u_shi;
    float b = bora(uv, 9.0, 0.35) + bora(uv * 1.4 + 1.3, 14.0, 0.5) * 0.7 + bora(uv * 2.1 + 4.7, 22.0, 0.7) * 0.5;
    c.rgb += vec3(0.92, 0.95, 1.0) * b * u_bore;

    // rrufeja
    c.rgb += vec3(0.75, 0.82, 1.0) * u_rrufe * (0.35 + 0.65 * qielli);
    out_FragColor = vec4(c.rgb, 1.0);
  }`;

export class Moti3D {
  constructor(C, scene) {
    this.C = C; this.scene = scene;
    this.v = { shi: 0, bore: 0, mjegull: 0, erresira: 0, pjerresia: 0, stuhi: 0 };   // vlerat tani (të zbutura)
    this.synimi = { ...this.v };                                                       // ku po shkojmë
    this.rrufe = 0; this.nata = 0; this.aktiv = true; this.t0 = performance.now();
    const u = this.v;
    this.faza = scene.postProcessStages.add(new C.PostProcessStage({
      name: "hamburg_twin_moti", fragmentShader: SHADERI_MOTIT,
      uniforms: {
        u_koha: () => (performance.now() - this.t0) / 1000,
        u_shi: () => this.aktiv ? u.shi : 0, u_bore: () => this.aktiv ? u.bore : 0,
        u_mjegull: () => this.aktiv ? u.mjegull : 0, u_erresira: () => this.aktiv ? u.erresira : 0,
        u_pjerresia: () => u.pjerresia, u_rrufe: () => this.aktiv ? this.rrufe : 0, u_nata: () => this.nata,
      } }));
    this.para = performance.now();
    this.heq = scene.preRender.addEventListener(() => this.#hap());
  }

  /** nga të dhënat e DWD (ose demoja) → sa shi, borë, mjegull … */
  vendos(m) {
    const s = { shi: 0, bore: 0, mjegull: 0, erresira: 0, pjerresia: 0, stuhi: 0 };
    const d = m?.te_dhena ?? {}, tekst = DEMO_MOTI ? null : m?.tekst;
    const mm = d.reshjet_mm_ore ?? 0, era = d.era_kmh ?? 0, ret = d["retë_%"] ?? 0;
    const djathtas = -Math.sin((d.era_drejtimi ?? 250) * RAD);           // era nga perëndimi → shiu anon djathtas
    if (DEMO_MOTI === "shi") Object.assign(s, { shi: 0.8, erresira: 0.6, pjerresia: 0.18 });
    else if (DEMO_MOTI === "stuhi") Object.assign(s, { shi: 1, erresira: 0.85, pjerresia: 0.42, stuhi: 1, mjegull: 0.15 });
    else if (DEMO_MOTI === "bore") Object.assign(s, { bore: 0.9, erresira: 0.45, pjerresia: 0.1, mjegull: 0.15 });
    else if (DEMO_MOTI === "mjegull") Object.assign(s, { mjegull: 1, erresira: 0.4 });
    else if (DEMO_MOTI === "kthjellet") { /* gjithçka 0 */ }
    else {
      if (["rain", "thunderstorm", "hail"].includes(tekst) || (mm > 0.1 && !["snow", "sleet"].includes(tekst)))
        s.shi = Math.min(Math.max(mm / 4, 0.35), 1);
      if (tekst === "sleet") { s.shi = 0.4; s.bore = 0.4; }
      if (tekst === "snow") s.bore = Math.min(Math.max(mm / 2, 0.4), 1);
      if (tekst === "fog") s.mjegull = 1;
      if (tekst === "thunderstorm") s.stuhi = 1;
      s.erresira = Math.min(ret / 100, 1) * 0.45 + (s.shi || s.bore ? 0.2 : 0);
      s.pjerresia = Math.min(era / 70, 0.5) * djathtas;
    }
    this.synimi = s;
  }

  #hap() {
    const tani = performance.now(), dt = Math.min((tani - this.para) / 1000, 0.1); this.para = tani;
    const k = 1 - Math.exp(-dt / 1.5);                                    // kalim i butë ~1,5 s
    for (const e in this.v) this.v[e] += (this.synimi[e] - this.v[e]) * k;
    // rrufeja: herë pas here një ndezje e dyfishtë
    this.rrufe *= Math.exp(-dt * 7);
    if (this.v.stuhi > 0.5 && Math.random() < dt * 0.12) {
      this.rrufe = 1;
      setTimeout(() => { this.rrufe = Math.max(this.rrufe, 0.7); }, 120 + Math.random() * 120);
    }
  }
  shfaq(po) { this.aktiv = po; }
}

// -----------------------------------------------------------------------------
// Etiketat pezull: HTML mbi pika 3D, rifreskohen pas çdo kuadri
// -----------------------------------------------------------------------------
export class Etiketat {
  constructor(C, viewer, prindi) {
    this.C = C; this.v = viewer; this.lista = new Map(); this.aktiv = true;
    this.el = Object.assign(document.createElement("div"), { className: "etiketat3d" });
    prindi.append(this.el);
    this.tmp = new C.Cartesian2();
    viewer.scene.postRender.addEventListener(() => this.#vizato());
  }
  vendos(id, { lon, lat, h }, html, klasa = "", maks = 30000) {
    let e = this.lista.get(id);
    if (!e) {
      e = { el: Object.assign(document.createElement("div"), { className: "etiketa3d " + klasa }), maks };
      this.el.append(e.el); this.lista.set(id, e);
    }
    e.poz = this.C.Cartesian3.fromDegrees(lon, lat, h);
    e.el.innerHTML = html;
  }
  shfaq(po) { this.aktiv = po; this.el.hidden = !po; }
  #vizato() {
    if (!this.aktiv) return;
    const C = this.C, kamera = this.v.camera.positionWC;
    const okluderi = new C.EllipsoidalOccluder(C.Ellipsoid.WGS84, kamera);
    for (const e of this.lista.values()) {
      const p = C.SceneTransforms.worldToWindowCoordinates(this.v.scene, e.poz, this.tmp);
      const d = C.Cartesian3.distance(kamera, e.poz);
      const duket = p && d < e.maks && okluderi.isPointVisible(e.poz);
      e.el.style.display = duket ? "" : "none";
      if (!duket) continue;
      const shkalla = Math.max(0.7, Math.min(1.1, 1.25 - d / 25000));
      e.el.style.transform = `translate(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px) translate(-50%, calc(-100% - var(--zh))) scale(${shkalla.toFixed(3)})`;
      e.el.style.opacity = String(Math.min(1, (e.maks - d) / (e.maks * 0.25)));
    }
  }
}
