/* Field plan: for a crop at the point, when to plant, the water it uses stage by stage, the irrigation it needs on top
   of the rain in a typical and in a dry year, and the dates its most water-sensitive stages fall on. Texas first: the
   crop lists and planting dates are built per state (tools/build_county_crops.py, tools/build_rma_dates.py), and a state
   without them gets the water and the stages only. Sources, all free (docs/METHODS.md §17 and the Methods sheet):
   - the crops grown in the county: USDA NASS Quick Stats (data/fieldplan/XX/county_crops.json);
   - planting dates: Texas A&M AgriLife Extension's guides by region (data/fieldplan/XX/agrilife_windows.json) and the
     USDA Risk Management Agency's crop insurance dates by county (data/fieldplan/XX/rma_dates.json);
   - crop coefficients, stage lengths, rooting depth and depletion fraction: FAO-56 (Allen et al. 1998), with the
     critical stages from NRCS NEH 652 and extension guides (data/fieldplan/crops.json);
   - irrigation system efficiencies: Texas A&M AgriLife B-6113 (2011) and NRCS NEH 652 ch. 6 (SYSTEMS below);
   - weather: gridMET's daily rain, grass reference ET0, low temperature, minimum humidity and wind at the point, the
     last 30 seasons (NASA POWER when gridMET's THREDDS server does not answer);
   - soil: the soil survey's dominant soil at the point (available water by horizon, the depth roots can reach, the
     hydrologic group for runoff).
   The water balance is FAO-56's single crop coefficient balance of the root zone (ch. 8), day by day for each season;
   the irrigation needed is its net irrigation, the typical amount its median over the seasons and the dry-year amount
   the one enough in 8 seasons out of 10 (NRCS NEH 623 ch. 2, NEH 652 ch. 4). Loaded after weather.js and soilmaps.js
   (the theme is the last in the bar). */
WG.fieldplan = (function () {
  const { $, esc, fmt, MONTHS, fetchJSON, clamp } = WG.util;
  const UN = WG.units, Wd = WG.wind, Wx = WG.weather, Ch = WG.charts, C = Ch.C;
  const V = ((document.querySelector('script[src*="data/states.js"]') || {}).src || "").split("v=")[1] || "1";
  const ok = v => v !== null && v !== undefined && Number.isFinite(v);
  const num = v => (v === null || v === undefined || v === "" ? null : Number.isFinite(+v) ? +v : null);
  const median = a => quant(a, 0.5);
  function quant(a, q) {
    const s = a.filter(ok).sort((x, y) => x - y);
    if (!s.length) return null;
    const i = (s.length - 1) * q, lo = Math.floor(i), hi = Math.ceil(i);
    return s[lo] + (s[hi] - s[lo]) * (i - lo);
  }

  /* ---------- reference data ---------- */
  const files = new Map(); // path -> promise (a missing file is null, not an error: that state's lists come later)
  const data = path => {
    if (!files.has(path)) files.set(path, fetchJSON(`data/fieldplan/${path}?v=${V}`, {}, 30000).catch(e => { if (/^404\b/.test(e.message || "")) return null; files.delete(path); throw e; }));
    return files.get(path);
  };
  const CROPS = () => data("crops.json"); // FAO-56 parameters and critical stages, all states
  // a state's files: null where the file is not built, an Error where it could not be read (the place is then asked again)
  const stateFiles = st => Promise.all(["county_crops.json", "rma_dates.json", "agrilife_windows.json"].map(f => data(`${st}/${f}`).catch(e => { console.warn("field plan", st, f, e); return e instanceof Error ? e : new Error(String(e)); })));

  /* irrigation systems: planning application efficiency, its range across sources, and the sources (B-6113: Texas A&M
     AgriLife "Economics of Irrigation Systems", 2011, Table 1; NEH 652: NRCS National Irrigation Guide ch. 6, Table 6-4
     and text; TWDB: Texas Water Development Board, Agricultural BMP 5.5; TexasET: Texas A&M AgriLife TexasET Network
     grower's guide; NEH 623: NRCS ch. 2, Table 2-51) */
  const SYSTEMS = [
    ["lepa", "Center pivot, LEPA (drag hoses or bubblers)", 0.95, [0.90, 0.95], "B-6113 95%; NEH 652 90–95%; TWDB 95%"],
    ["lesa", "Center pivot, LESA or LPIC (low spray in the crop)", 0.88, [0.70, 0.90], "B-6113 88%; TWDB 85–90%; NEH 652 at least 85%"],
    ["mesa", "Center pivot, MESA (spray at mid height)", 0.78, [0.60, 0.85], "B-6113 78%; TWDB; measured 60–70% in Texas tests"],
    ["impact", "Center pivot, high-pressure impact sprinklers", 0.75, [0.65, 0.85], "NEH 652 75–85%; TWDB 65–80%"],
    ["linear", "Linear move, spray", 0.85, [0.80, 0.87], "NEH 652 80–87%"],
    ["drip", "Drip, subsurface (SDI) or on the surface", 0.90, [0.80, 0.97], "B-6113 SDI 97%; NEH 652 designed above 90%; TexasET 80–90%"],
    ["furrow", "Furrow, graded (no tailwater reuse)", 0.60, [0.50, 0.65], "B-6113 60%; TexasET surface 50%"],
    ["surge", "Furrow with surge flow or tailwater reuse", 0.75, [0.70, 0.90], "TexasET grower's guide"],
    ["border", "Graded border", 0.70, [0.50, 0.80], "NEH 623 Table 2-51"],
    ["solid", "Solid-set sprinklers", 0.70, [0.60, 0.85], "NEH 652 60–75% (60–85% in its text)"],
    ["gun", "Traveling gun", 0.60, [0.55, 0.65], "NEH 652 55–65%"],
  ];
  const SYS = Object.fromEntries(SYSTEMS.map(s => [s[0], { key: s[0], name: s[1], ea: s[2], range: s[3], src: s[4] }]));
  // soil water when the crop is planted: the share of the root zone's water a crop can use that is there
  const START = [["full", "Full (after a wet winter or a pre-plant watering)", 1], ["half", "Half full", 0.5], ["dry", "Dry", 0]];
  // the soil survey's crop names for each crop (its yields at this soil)
  const SURVEY_NAME = { corn: /^corn$/i, sorghum: /^grain sorghum$/i, cotton: /^cotton lint/i, wheat: /^(winter )?wheat$/i, peanut: /^peanuts?$/i,
    soybean: /^soybeans?$/i, rice: /^rice$/i, sunflower: /^sunflowers?$/i, alfalfa: /^alfalfa hay$/i, bermuda: /bermudagrass/i };
  const HAY = new Set(["alfalfa", "bermuda"]);
  // TR-55 Table 2-2 curve numbers, soil groups A-D: row crops, straight row, good condition; hay as pasture, good (js/basins.js)
  const CN_ROW = { A: 67, B: 78, C: 85, D: 89 }, CN_HAY = { A: 39, B: 61, C: 74, D: 80 };
  const FALLBACK_AWC = 0.15; // cm/cm: a loam (FAO-56 Table 19, θFC − θWP 0.11–0.20), only when the survey gives no available water

  // the visitor's last choices, kept on this device
  const MEM = "fg.fieldplan";
  const mem = (() => { try { return JSON.parse(localStorage.getItem(MEM)) || {}; } catch (e) { return {}; } })();
  const keepMem = () => { try { localStorage.setItem(MEM, JSON.stringify(mem)); } catch (e) { /* storage off */ } };

  /* ---------- the theme and its map ---------- */
  const ICON = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21v-9"/><path d="M12 12c0-4 3-6.5 7-6.5 0 4-3 6.5-7 6.5Z"/><path d="M12 14.5c0-3.2-2.4-5.2-5.6-5.2 0 3.2 2.4 5.2 5.6 5.2Z"/><path d="M5 21h14"/></svg>`;
  const CDL = "https://nassgeodata.gmu.edu/CropScapeService/wms_cdlall.cgi";
  const cdl = year => ({
    key: `cdl${year}`, name: `Crops grown in ${year}`, sub: "USDA NASS Cropland Data Layer, field by field", def: year === 2025,
    layer: L.tileLayer.wms(CDL, { layers: `cdl_${year}`, format: "image/png", transparent: true, pane: "thematic", maxZoom: 19, crs: L.CRS.EPSG4326, attribution: "USDA NASS Cropland Data Layer" }),
    legend: { title: `Crops grown in ${year} (Cropland Data Layer)`, img: `${CDL}?version=1.1.1&service=WMS&request=GetLegendGraphic&layer=cdl_${year}&format=image/png&STYLE=default` },
    note: `USDA NASS Cropland Data Layer ${year}: the crop or land cover of each field from satellite images and farm records (public domain), through NASS's CropScape map service. Its legend lists every class; the field plan lists this county's crops by acres.`,
  });
  Wx.THEMES.push({ key: "fieldplan", name: "Field plan", short: "Plan", icon: ICON, layersTitle: "Field plan",
    title: "Field plan: when to plant, the water a crop needs, the irrigation on top of the rain, and when water matters most",
    hint: "to plan a crop: when to plant, the water it needs, the irrigation on top of the rain in a typical and a dry year, and when water matters most.",
    note: "The crops grown across the state (USDA Cropland Data Layer). The panel's Field plan: choose a crop, a planting date and irrigated or dryland; it gives the planting windows here, the crop's water use, the rain it can use, the irrigation needed and the dates of its critical stages.",
    layersNote: "A planning estimate from published methods and 30 years of weather here; your county Extension agent and your groundwater district's rules come first." });
  Wx.layers.fieldplan = [cdl(2025), cdl(2024)];

  /* ---------- the place: county, district, state files ---------- */
  const TIGER_Q = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/1/query";
  // the county at the point (Census TIGERweb), else the soil survey's county for the map unit
  async function countyAt(lat, lon) {
    try {
      const q = new URLSearchParams({ geometry: `${lon.toFixed(5)},${lat.toFixed(5)}`, geometryType: "esriGeometryPoint", inSR: "4326", spatialRel: "esriSpatialRelIntersects", outFields: "GEOID,NAME", returnGeometry: "false", f: "json" });
      const j = await fetchJSON(`${TIGER_Q}?${q}`, {}, 15000);
      const a = ((j.features || [])[0] || {}).attributes;
      if (a && /^\d{5}$/.test(a.GEOID)) return { fips: a.GEOID, name: a.NAME, from: "census" };
    } catch (e) { console.warn("field plan: county from TIGERweb", e); }
    return null;
  }
  async function place(lat, lon) {
    return Wx.once("fp:place", async () => {
      const rec = WG.app && WG.app.stateAt ? WG.app.stateAt(lat, lon) : null, st = rec ? rec.code : null;
      const [county, sf] = await Promise.all([countyAt(lat, lon), st ? stateFiles(st) : Promise.resolve([null, null, null])]);
      let c = county;
      if (!c) { // the soil survey's county symbol, once the soil is read ("TX027" -> 48027)
        const s = WG.state.soil, sym = s && !s.error ? s.countySym : null;
        if (sym && rec && rec.fips && /^[A-Z]{2}\d{3}$/.test(sym)) c = { fips: `${String(rec.fips).padStart(2, "0")}${sym.slice(2)}`, name: s.county || sym, from: "survey" };
      }
      const failed = sf.filter(x => x instanceof Error).length;
      const [crops, rma, win] = sf.map(x => (x instanceof Error ? null : x)), cc = c && crops && crops.counties ? crops.counties[c.fips] : null;
      if (!c || failed) setTimeout(() => Wx.forget("fp:place"), 0); // asked again by a Reload or the next visit to the tab
      return { st, stName: rec ? rec.name : null, county: c, crops, rma, win, cc, asd: cc ? cc.asd : null, failed };
    });
  }

  /* ---------- weather: 30 seasons at the point ---------- */
  const SEASONS = 30;
  function weather(lat, lon) {
    return Wx.once("fp:wx", async () => {
      const last = await Wd.gridmetLast(), y = new Date(last * 864e5).getUTCFullYear();
      const d0 = Wd.epochDay(y - SEASONS - 2, 0, 1);
      if (Wd.gridmetServer() !== "files") {
        try {
          const w = await Wd.dailyWeather(lat, lon, d0, last, "gridmet", null, ["pr", "pet", "tmmn", "rmin", "vs"]);
          return { ...w, d0, last, src: "gridmet" };
        } catch (e) { console.warn("field plan: gridMET", e); }
      }
      // gridMET's THREDDS server is down (its files would be megabytes a year a variable): NASA POWER, one request
      const a = Math.max(d0, Wd.epochDay(1981, 0, 1)), b = Wd.today() - 8;
      const w = await Wd.dailyWeather(lat, lon, a, b, "power");
      return { ...w, d0: a, last: b, src: "power" };
    });
  }
  const wxName = w => (w.src === "gridmet" ? "gridMET (University of Idaho, 4 km)" : "NASA POWER (0.5°), as gridMET's THREDDS server did not answer");

  // freezes at the point: the last day at or below 32 °F (0 °C) in spring (to 31 July) and the first in fall, each year
  function freezes(w) {
    const out = [];
    const y0 = new Date(w.d0 * 864e5).getUTCFullYear() + 1, y1 = new Date(w.last * 864e5).getUTCFullYear() - 1;
    for (let y = Math.max(y0, y1 - SEASONS + 1); y <= y1; y++) {
      const a = Wd.epochDay(y, 0, 1), mid = Wd.epochDay(y, 6, 31), e = Wd.epochDay(y, 11, 31);
      let spring = null, fall = null, miss = 0;
      for (let d = a; d <= e; d++) {
        const t = w.tmin[d - w.d0];
        if (!ok(t)) { miss++; continue; }
        if (t <= 0) { if (d <= mid) spring = d - a; else if (fall === null) fall = d - a; }
      }
      if (miss < 30) out.push({ y, spring, fall });
    }
    return out;
  }
  const doyLabel = doy => { const x = new Date(Date.UTC(2001, 0, 1 + Math.round(doy))); return `${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]}`; };

  /* ---------- soil: the root zone's water ---------- */
  function soilModel() {
    const s = WG.state.soil, comp = s && !s.error ? s.dominant : null;
    if (!comp) return { ok: false, why: s && s.error ? `the soil survey could not be read (${s.error})` : "the soil survey is not read yet",
      taw: z => FALLBACK_AWC * z * 10, depth: 200, group: "B", awcAssumed: true };
    const layers = WG.soil.profileLayers(comp, null).filter(h => ok(h.top) && ok(h.bot) && h.bot > h.top);
    const r = (comp.restrictions || []).find(x => ok(num(x.resdept_r)));
    const bottom = layers.length ? layers[layers.length - 1].bot : 200;
    const depth = Math.max(10, Math.min(bottom, r ? num(r.resdept_r) : Infinity));
    const anyAwc = layers.some(h => ok(h.awc));
    const taw = z => { // mm of water a crop can use in the top z cm: Σ available water × thickness
      if (!anyAwc) return FALLBACK_AWC * Math.min(z, depth) * 10;
      let mm = 0;
      for (const h of layers) { const o = Math.min(h.bot, z, depth) - h.top; if (o > 0) mm += (ok(h.awc) ? h.awc : 0) * o * 10; }
      return mm;
    };
    const g = String(comp.hydgrp || "B").split("/").pop().trim().charAt(0).toUpperCase();
    return { ok: true, name: comp.compname, pct: comp.comppct_r, taw, depth, restr: r ? { kind: r.reskind, depth: num(r.resdept_r) } : null, bottom,
      group: "ABCD".includes(g) && g ? g : "B", hydgrp: comp.hydgrp, awcAssumed: !anyAwc, yields: comp.yields || [] };
  }

  /* ---------- the water balance (FAO-56 ch. 8, single crop coefficient) ----------
     One season from the planting day (index k0 of the weather), stage lengths L (days), Kc ini/mid/end with mid and end
     adjusted to the season's wind and dryness (Eq. 62, 65), roots growing from zr[0] to zr[1] (capped by the soil) over
     the initial and development stages. The water a crop can use in the root zone (TAW) and below it to the deepest
     roots (the reserve) start at the share f0 of full; roots reaching deeper take the reserve's water with them. Each
     day: runoff by the SCS curve number, the rest soaks in and fills the root zone, then the reserve, and drains below
     the roots when both are full; the crop uses Ks·Kc·ET0, Ks < 1 once the root zone is drier than its readily
     available water (p·TAW, p adjusted to the day's ETc); irrigated, the root zone is refilled whenever it gets that
     dry (the net irrigation). */
  function stageOf(t, L) { return t < L[0] ? 0 : t < L[0] + L[1] ? 1 : t < L[0] + L[1] + L[2] ? 2 : 3; }
  const kcAdj = (kc, u2, rh, h) => kc + (0.04 * (clamp(u2, 1, 6) - 2) - 0.004 * (clamp(rh, 20, 80) - 45)) * Math.pow(h / 3, 0.3);
  function kcCurve(t, L, kc) {
    const [a, b, c] = [L[0], L[0] + L[1], L[0] + L[1] + L[2]];
    if (t < a) return kc[0];
    if (t < b) return kc[0] + ((t - a + 0.5) / L[1]) * (kc[1] - kc[0]);
    if (t < c) return kc[1];
    return kc[1] + ((t - c + 0.5) / L[3]) * (kc[2] - kc[1]);
  }
  // a crop's Kc on day t from a curve of [days after planting, Kc] points (TexasET), in straight lines between them
  function kcOnCurve(curve, t) {
    if (t <= curve[0][0]) return curve[0][1];
    for (let i = 1; i < curve.length; i++) if (t <= curve[i][0]) { const [x0, y0] = curve[i - 1], [x1, y1] = curve[i]; return x1 === x0 ? y1 : y0 + ((t - x0) / (x1 - x0)) * (y1 - y0); }
    return curve[curve.length - 1][1];
  }
  /* TexasET's crop (Texas A&M AgriLife, the Grower's Guide): its Kc by days after planting on grass reference ET, for
     Texas, with no climate adjustment; the season ends at its harvest point (the last day with a Kc above 0), and
     FAO-56's four stages are stretched or shrunk to that length for the roots and the stage bar */
  function texasetCrop(P) {
    const pts = P.texaset.slice().sort((a, b) => a[0] - b[0]), last = pts.filter(x => x[1] > 0).pop()[0], n = Math.round(last);
    const curve = pts.filter(x => x[0] <= last), f = n / P.stages.reduce((s, x) => s + x, 0);
    const st = P.stages.map(x => Math.max(1, Math.round(x * f))); st[3] = Math.max(1, n - st[0] - st[1] - st[2]);
    return { ...P, curve, stages: st, kcFrom: "texaset" };
  }
  /* winter wheat heads and ripens by the calendar (day length and warmth), not by the days since planting: the season
     ends on the crop table's harvest date, a later planting shortening the winter (development) stage (30 days at
     least), and the critical windows after the initial stage moving with it (app choice; FAO-56 Table 11 lengthens
     the winter stage where winters stop growth) */
  function anchorHarvest(P, plant) {
    const h = mdOf(P.season.harvest);
    if (!h) return P;
    const pd = Wd.epochDay(2001, plant.m, plant.d);
    let hd = Wd.epochDay(2001, h.m, h.d);
    if (hd <= pd) hd = Wd.epochDay(2002, h.m, h.d);
    const L = P.stages.slice(), old = L[1];
    L[1] = Math.max(30, hd - pd - L[0] - L[2] - L[3]);
    const dl = L[1] - old;
    return { ...P, stages: L, anchored: dl, critical: (P.critical || []).map(x => (ok(x.from) && x.from > L[0] ? { ...x, from: x.from + dl, to: x.to + dl } : x)) };
  }
  function runSeason(w, k0, P, soil, f0, irrigated, cn) {
    const L = P.stages, n = L[0] + L[1] + L[2] + L[3];
    if (k0 < 0 || k0 + n > w.days.length) return null;
    // the season's mean wind and minimum humidity over the mid and the late stage (Eq. 62, 65)
    const meanOver = (arr, a, b, dflt) => { const v = []; for (let k = k0 + a; k < k0 + b; k++) if (arr && ok(arr[k])) v.push(arr[k]); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : dflt; };
    const m0 = L[0] + L[1], m1 = m0 + L[2];
    const kc = [P.kc[0], kcAdj(P.kc[1], meanOver(w.wind2, m0, m1, 2), meanOver(w.rhmin, m0, m1, 45), P.hmax),
      P.kc[2] >= 0.45 ? kcAdj(P.kc[2], meanOver(w.wind2, m1, n, 2), meanOver(w.rhmin, m1, n, 45), P.hmax) : P.kc[2]];
    // irrigated: the smaller Table 22 depth, which FAO-56 suggests for scheduling; dryland: the deeper end of its range (zrMax)
    const zTop = (!irrigated && P.zrMax && ok(P.zrMax[1]) ? P.zrMax[1] : P.zr[1]) * 100;
    const zmax = Math.max(1, Math.min(zTop, soil.depth)), zmin = Math.min(P.zr[0] * 100, zmax);
    const tawMax = soil.taw(zmax);
    let z = zmin, taw = soil.taw(z), Dr = (1 - f0) * taw, Dres = (1 - f0) * Math.max(0, tawMax - taw);
    const S = cn ? 25400 / cn - 254 : null;
    const R = { etc: 0, eta: 0, rain: 0, ro: 0, dp: 0, irr: 0, n: 0, miss: 0, kc, zmax, tawMax, daily: [], short0: Dr + Dres };
    for (let t = 0; t < n; t++) {
      const k = k0 + t, e0 = w.et0[k], p = ok(w.prcp[k]) ? Math.max(0, w.prcp[k]) : 0;
      if (!ok(e0)) R.miss++;
      const etc = ok(e0) ? (P.curve ? kcOnCurve(P.curve, t + 0.5) : kcCurve(t, L, kc)) * e0 : 0;
      // roots grow through the initial and development stages
      const zNew = zmin + (zmax - zmin) * Math.min(1, (t + 1) / Math.max(1, L[0] + L[1]));
      if (zNew > z) { const tNew = soil.taw(zNew), dT = tNew - taw, resT = tawMax - taw; const moved = resT > 0 ? (Dres * dT) / resT : 0; Dr += moved; Dres = Math.max(0, Dres - moved); taw = tNew; z = zNew; }
      const pd = clamp(P.p + 0.04 * (5 - etc), 0.1, 0.8), raw = pd * taw;
      let I = 0;
      if (irrigated && Dr > raw) { I = Dr; Dr = 0; }
      const ro = S !== null && p > 0.2 * S ? (p - 0.2 * S) ** 2 / (p + 0.8 * S) : 0, inf = p - ro;
      // Ks (Eq. 84); and never more than the root zone holds and the day's rain brings
      const ks = taw <= 0 ? 0 : Dr > raw ? clamp((taw - Dr) / ((1 - pd) * taw), 0, 1) : 1, eta = Math.min(ks * etc, Math.max(0, taw - Dr + inf));
      Dr = Dr - inf + eta;
      let dp = 0;
      if (Dr < 0) { Dres += Dr; Dr = 0; if (Dres < 0) { dp = -Dres; Dres = 0; } }
      if (Dr > taw) Dr = taw;
      R.etc += etc; R.eta += eta; R.rain += p; R.ro += ro; R.dp += dp; R.irr += I; R.n++;
      R.daily.push({ d: w.days[k], etc, eta, p, use: p - ro - dp, I });
    }
    if (R.miss > n * 0.1) return null; // a season with too many days missing is left out
    R.used = R.rain - R.ro - R.dp; // the rain that stayed within the roots' reach
    /* the crop's water use split so it adds up: ETa = rain + irrigation + stored soil water drawn down (the soil's
       water to the deepest roots at harvest less at planting, when lower); rain that is still in the soil at harvest
       is not counted as used */
    R.soil = Math.max(0, Dr + Dres - R.short0);
    R.rainUse = Math.max(0, R.eta - R.irr - R.soil);
    return R;
  }

  /* every season of the record planted on month m, day d (the last 30 that end before the weather does) */
  function seasons(w, P, plant, soil, f0, cn) {
    const n = P.stages.reduce((s, x) => s + x, 0), out = [];
    const yLast = new Date(w.last * 864e5).getUTCFullYear();
    for (let y = yLast; y >= yLast - SEASONS - 2 && out.length < SEASONS; y--) {
      const d = Wd.epochDay(y, plant.m, plant.d), k0 = d - w.days[0];
      if (d + n - 1 > w.last || k0 < 0) continue;
      const irr = runSeason(w, k0, P, soil, f0, true, cn), dry = runSeason(w, k0, P, soil, f0, false, cn);
      if (irr && dry) out.push({ y, d, irr, dry });
    }
    return out.reverse();
  }

  /* ---------- formatting ---------- */
  const isIn = () => UN.sym("precip") === "in";
  const dep = (mm, d) => UN.fmt("precip", mm, d ?? (isIn() ? 1 : 0)); // a depth of water in the chosen unit
  const depN = mm => +UN.conv("precip", mm).toFixed(isIn() ? 2 : 1);
  const md = d => { const x = new Date(d * 864e5); return `${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]}`; };
  const mdOf = s => { const m = /^(\d\d)-(\d\d)$/.exec(s || ""); return m ? { m: +m[1] - 1, d: +m[2] } : null; };
  const mdStr = p => `${String(p.m + 1).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
  const mdText = s => { const p = mdOf(s); return p ? `${p.d} ${MONTHS[p.m]}` : "—"; };
  const pctTxt = v => `${Math.round(v)}%`;
  const GPM = 18.857; // gallons a minute that put 1 inch on an acre in a day (27,154 gal / 1,440 min)

  /* ---------- the crop list here ---------- */
  function cropList(P, here, soil) {
    const cc = here.cc && here.cc.crops ? here.cc.crops : {};
    const all = Object.keys(P.crops);
    const grown = all.filter(k => cc[k]).sort((a, b) => (cc[b].acres || 0) - (cc[a].acres || 0));
    const surveyed = all.filter(k => !cc[k] && soil.ok && soil.yields.some(y => SURVEY_NAME[k] && SURVEY_NAME[k].test(y.cropname || "")));
    const other = all.filter(k => !grown.includes(k) && !surveyed.includes(k));
    return { grown, surveyed, other, cc };
  }
  /* yields here: the soil survey's for this soil (dryland, irrigated), then NASS's mean for the county, else its crop
     district, else the state: all fields, and dryland and irrigated where NASS split them (to 2018 or 2019); each with
     its years. Rows: [label, dryland, irrigated, all fields, unit, years note] */
  function yieldsHere(k, here, soil) {
    const rows = [];
    const sv = soil.ok ? soil.yields.filter(y => SURVEY_NAME[k] && SURVEY_NAME[k].test(y.cropname || "")) : [];
    sv.forEach(y => { const a = num(y.nonirryield_r), b = num(y.irryield_r); if (ok(a) || ok(b)) rows.push([`This soil (soil survey, ${y.cropname})`, a, b, null, (y.yldunits || "").toLowerCase(), ""]); });
    const cr = here.crops, cc = here.cc && here.cc.crops ? here.cc.crops[k] : null, has = c => c && (ok(c.y) || ok(c.yIrr) || ok(c.yNon));
    const [c, who] = has(cc) ? [cc, `${titleCase(here.cc.name)} County`]
      : cr && here.asd && cr.asdYields && has((cr.asdYields[here.asd] || {})[k]) ? [cr.asdYields[here.asd][k], `${titleCase((cr.asds || {})[here.asd] || "the district")} district`]
      : cr && cr.stateYields && has(cr.stateYields[k]) ? [cr.stateYields[k], here.stName || "The state"] : [null, ""];
    if (c) {
      const yrs = [c.yYrs && `all fields ${c.yYrs}`, (c.yNonYrs || c.yIrrYrs) && `dryland and irrigated ${c.yNonYrs || c.yIrrYrs}`].filter(Boolean).join("; ");
      rows.push([`${who} average (USDA NASS)`, c.yNon ?? null, c.yIrr ?? null, c.y ?? null, (c.yUnit || "").toLowerCase(), yrs]);
    }
    return rows;
  }
  const titleCase = s => String(s || "").toLowerCase().replace(/\b\w/g, x => x.toUpperCase());

  /* ---------- planting windows ---------- */
  function windows(k, here) {
    const out = { agrilife: [], rma: [], refs: here.win ? here.win.refs || {} : {} };
    /* AgriLife's windows here: those naming this county; else those for the whole crop district; else a county list's
       entry that stands for the district (asdFallback) */
    if (here.win && here.win.windows && here.win.windows[k] && here.asd) {
      const W = here.win.windows[k], fips = here.county ? here.county.fips : null, asd = String(here.asd);
      const mine = W.filter(x => fips && (x.counties || []).includes(fips)), dist = W.filter(x => !x.counties && (x.asds || []).map(String).includes(asd));
      out.agrilife = mine.concat(dist.filter(x => !mine.includes(x)));
      if (!out.agrilife.length) out.agrilife = W.filter(x => (x.asdFallback || []).map(String).includes(asd));
    }
    if (here.rma && here.rma.counties && here.county && here.rma.counties[here.county.fips])
      out.rma = here.rma.counties[here.county.fips][k] || [];
    return out;
  }
  // a window from a guide for replanting after a failed crop (hail, a failed cotton stand): shown, never the default
  const lateOf = (x, refs) => /hail|replant/i.test(x.src || "") || /fail|late-season|replant/i.test(((refs || {})[x.src] || [""])[0]);
  // does a window's variant suit irrigated or dryland: true, false, or null when it says neither
  const fitsWater = (x, irrigated) => { const v = String(x.variant || ""); return /dryland/i.test(v) ? !irrigated : /irrigat/i.test(v) ? irrigated : null; };
  // the default planting date: the middle of AgriLife's optimum (or window) here, else of RMA's earliest to final
  // date, else the crop table's own (FAO-56's planting month for its stage row)
  function defaultPlant(k, P, win, irrigated) {
    if (HAY.has(k)) { const g = hayDates(P.crops[k], view && view.w); return { ...g.green, why: g.local ? "freeze" : "table" }; } // green-up; AgriLife's hay windows are for new stands
    const cands = win.agrilife.filter(x => !lateOf(x, win.refs) && (x.optimum || x.from));
    const a = cands.find(x => fitsWater(x, irrigated) === true) || cands.find(x => fitsWater(x, irrigated) !== false) || null;
    const mid = (x, y) => { const p = mdOf(x), q = mdOf(y); if (!p || !q) return null; const t0 = Date.UTC(2001, p.m, p.d), t1 = Date.UTC(q.m < p.m ? 2002 : 2001, q.m, q.d); const t = new Date((t0 + t1) / 2); return { m: t.getUTCMonth(), d: t.getUTCDate() }; };
    const isIrr = t => /irrig/i.test(t || "") && !/non/i.test(t || "");
    const rmaFor = win.rma.filter(r => isIrr(r.practice) === irrigated).concat(win.rma);
    // AgriLife's optimum, else its window; a window with a start only ends at its latest date or RMA's final planting date here
    if (a) { const end = a.to || a.latest || ((rmaFor.find(r => r.final) || {}).final); const o = a.optimum && a.optimum.length === 2 ? mid(a.optimum[0], a.optimum[1]) : mid(a.from, end); if (o) return { ...o, why: "AgriLife" }; }
    const pr = rmaFor.find(r => r.early && r.final);
    if (pr) { const o = mid(pr.early, pr.final); if (o) return { ...o, why: "RMA" }; }
    // the crop table's own: a season's planting or green-up date ("10-15"), else the month of FAO-56's stage row ("Apr": its 15th)
    const c = P.crops[k], sn = c && c.season, raw = String((sn && (sn.plant || sn.greenup)) || (c && c.plant) || "");
    let p = mdOf(raw);
    if (!p) { const mi = MONTHS.findIndex(x => x.toLowerCase() === raw.slice(0, 3).toLowerCase()); if (mi >= 0) p = { m: mi, d: 15 }; }
    return p ? { ...p, why: "table" } : { m: 3, d: 15, why: "none" };
  }

  /* A hay crop's season here: green-up at this place's typical last spring freeze and the end at its first fall freeze
     (the crop table's are central Texas's, Waco's average freezes; its basis: FAO-56 runs alfalfa's season between the
     spring and fall freezes); the table's dates where the record has no freeze in a typical year or is not read yet */
  function hayDates(c, w) {
    const sn = (c && c.season) || {}, g0 = mdOf(sn.greenup), e0 = mdOf(sn.end);
    if (w) {
      const F = freezes(w), sp = F.map(x => x.spring).filter(ok), fa = F.map(x => x.fall).filter(ok);
      if (sp.length * 2 > F.length && fa.length * 2 > F.length) {
        const at = doy => { const x = new Date(Date.UTC(2001, 0, 1 + Math.round(doy))); return { m: x.getUTCMonth(), d: x.getUTCDate() }; };
        return { green: at(median(sp)), end: at(median(fa)), local: true };
      }
    }
    return { green: g0 || { m: 2, d: 11 }, end: e0 || { m: 10, d: 21 }, local: false };
  }
  /* its stages fitted to that season (the mid stage takes up the change) and its cuttings: the first as long after
     green-up, and the last as long before the end, as in the crop table, every cutEvery days (their middle) between */
  function haySeason(P, plant, w) {
    const s0 = P.season, at = t => { const q = mdOf(t); return q ? Wd.epochDay(2001, q.m, q.d) : null; };
    const hd = hayDates(P, w), pd = Wd.epochDay(2001, plant.m, plant.d);
    let ed = Wd.epochDay(2001, hd.end.m, hd.end.d);
    if (ed <= pd + 60) ed += 365;
    const L = P.stages.slice();
    L[2] = Math.max(30, ed - pd - L[0] - L[1] - L[3]);
    const n = L[0] + L[1] + L[2] + L[3], every = Math.round((s0.cutEvery[0] + s0.cutEvery[1]) / 2), g0 = at(s0.greenup), e0 = at(s0.end);
    const first = ok(at(s0.firstCut)) && ok(g0) ? at(s0.firstCut) - g0 : ok(at(s0.active)) && ok(g0) ? at(s0.active) - g0 + every : L[0] + L[1];
    const gap = ok(at(s0.lastCut)) && ok(e0) ? e0 - at(s0.lastCut) : 28;
    return { ...P, stages: L, cut: { first, last: n - 1 - gap, every }, hayEnd: hd.end, hayLocal: hd.local };
  }
  /* the critical windows as days from planting (or green-up), most sensitive first: a row crop's from its table; a hay
     crop's after each cutting (haySeason) */
  function critOf(P, plantDay, n) {
    const out = [];
    (P.critical || []).forEach(x => {
      if (ok(x.from) && ok(x.to)) out.push({ ...x, rank: x.rank || 1 });
      else if (x.afterCut && P.cut)
        for (let c = P.cut.first, k = 1; c <= P.cut.last && c < n; c += P.cut.every, k++) out.push({ ...x, name: `${x.name} (cutting ${k})`, from: c + x.afterCut[0], to: Math.min(n - 1, c + x.afterCut[1]), rank: x.rank || 1 });
    });
    return out.filter(x => x.from >= 0 && x.from < n).sort((a, b) => a.from - b.from);
  }

  /* ---------- the tab ---------- */
  const S = { crop: null, plant: null, irr: mem.irr !== false, sys: mem.sys || "lepa", start: mem.start || "half", kc: mem.kc || "tx" }; // the choices on show
  let view = null; // { tok, el, P, here, w, soil } for the location on show
  const RETRY = `<button type="button" class="wx-retry" data-wx-retry title="Reload this part" aria-label="Reload this part"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/></svg></button>`;
  const NOTE = `<div class="card fp-note"><p class="fine" data-nofold><b>A planning estimate.</b> It comes from published methods, the soil survey and 30 years of weather here. Your county Extension agent, your crop adviser and your groundwater district's rules come first.</p></div>`;

  Wx.RENDER.fieldplan = async (el, live) => {
    const { lat, lon } = WG.state.site, tok = WG.state.token;
    el.innerHTML = `<div id="fpPlace">${Wx.wait("this place's county and crops")}</div><div id="fpChoose"></div><div id="fpOut"></div>${NOTE}`;
    const put = (id, html) => { const x = el.querySelector(`#${id}`); if (x && live()) x.innerHTML = html; return x; };
    let P, here;
    try { [P, here] = await Promise.all([CROPS(), place(lat, lon)]); }
    catch (e) { put("fpPlace", Wx.failed("the field plan's crop table", e)); return; }
    if (!live()) return;
    if (!P || !P.crops) { put("fpPlace", `<div class="card"><p class="fine">The crop table (data/fieldplan/crops.json) is not on this site yet. ${RETRY}</p></div>`); return; }
    view = { tok, el, P, here, w: null, wErr: null, live };
    const soilNow = () => soilModel();
    // the choices: a crop grown here first; a planting date from this crop's windows
    const pick = () => {
      const L = cropList(P, here, soilNow());
      if (!S.crop || !P.crops[S.crop]) S.crop = (mem.crop && P.crops[mem.crop] ? mem.crop : null) || L.grown[0] || L.surveyed[0] || Object.keys(P.crops)[0];
      if (!S.plant || S.plantFor !== `${tok}|${S.crop}|${S.irr}`) { S.plant = defaultPlant(S.crop, P, windows(S.crop, here), S.irr); S.plantFor = `${tok}|${S.crop}|${S.irr}`; }
    };
    pick();
    drawPlace();
    drawChoose();
    // the soil may come at any time: the field, the crop list and the water are drawn again with it
    const soilIn = () => { if (!live()) return document.removeEventListener("wg-soil", soilIn); drawPlace(); drawChoose(); drawOut(); };
    document.addEventListener("wg-soil", soilIn);
    put("fpOut", Wx.wait("30 years of daily weather here (rain, reference ET, lows, humidity and wind; about 10 s, once)"));
    try { view.w = await weather(lat, lon); }
    catch (e) { view.wErr = e; if (live()) put("fpOut", Wx.failed("30 years of daily weather here", e)); return; }
    if (!live()) return;
    if (HAY.has(S.crop) && S.plant.why !== "you") S.plant = defaultPlant(S.crop, P, windows(S.crop, here), S.irr); // green-up at this place's last freeze
    drawPlace();
    drawChoose();
    drawOut();
  };

  function drawPlace() {
    const v = view, el = v && v.el.querySelector("#fpPlace");
    if (!el || !v.live()) return;
    const h = v.here, soil = soilModel();
    const asdName = h.asd && h.crops && h.crops.asds ? h.crops.asds[h.asd] : null;
    const rows = [];
    rows.push(["County", h.county ? `${esc(h.county.name)}${h.county.from === "survey" ? " <small>(the soil survey's county; the Census map did not answer)</small>" : ""}` : `<span class="fine">not found ${RETRY}</span>`]);
    if (asdName) rows.push(["Crop district", `${esc(titleCase(asdName))} <small>(USDA NASS)</small>`]);
    if (soil.ok) {
      const z = Math.min(soil.depth, 150);
      rows.push(["Soil", `${esc(soil.name)} <small>(${esc(String(soil.pct))}% of the map unit)</small>`]);
      rows.push(["Water it holds", `${dep(soil.taw(z))} a crop can use in the top ${UN.fmt("depth", z, 0)}${soil.restr && soil.restr.depth <= 150 ? ` <small>(roots stop at ${UN.fmt("depth", soil.restr.depth, 0)}: ${esc((soil.restr.kind || "a restrictive layer").toLowerCase())})</small>` : ""}`]);
    } else rows.push(["Soil", `<span class="fine">${esc(soil.why)}; until then a loam's water is assumed.</span>`]);
    if (v.w) {
      /* a year with no spring freeze counts as the earliest, one with no fall freeze as the latest; a year's rank, not
         a value between years, so "none" can be the answer */
      const F = freezes(v.w), rank = (a, q) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.max(0, Math.ceil(q * a.length) - 1))];
      if (F.length) {
        const sp = F.map(x => (ok(x.spring) ? x.spring : -1)), fa = F.map(x => (ok(x.fall) ? x.fall : 999)), noS = sp.filter(x => x < 0).length, noF = fa.filter(x => x > 900).length;
        const yrs = `32 °F, ${F[0].y}–${F[F.length - 1].y}`;
        const s50 = rank(sp, 0.5), s90 = rank(sp, 0.9), f50 = rank(fa, 0.5), f10 = rank(fa, 0.1);
        rows.push(["Last spring freeze", `${s50 < 0 ? "none in a typical year" : `${doyLabel(s50)} in a typical year`}; ${s90 < 0 ? "none in 9 years out of 10" : `after ${doyLabel(s90)} 1 year in 10`} <small>(${yrs}${noS ? `; none in ${noS} of ${F.length} years` : ""})</small>`]);
        rows.push(["First fall freeze", `${f50 > 900 ? "none in a typical year" : `${doyLabel(f50)} in a typical year`}; ${f10 > 900 ? "none in 9 years out of 10" : `before ${doyLabel(f10)} 1 year in 10`}${noF ? ` <small>(none in ${noF} of ${F.length} years)</small>` : ""}`]);
      }
    }
    el.innerHTML = `<div class="card"><div class="card-h"><h3>Your field</h3>${h.st ? `<span class="tag">${esc(h.stName || h.st)}</span>` : ""}</div>
      <table class="fp-kv">${rows.map(([k, x]) => `<tr><th>${k}</th><td>${x}</td></tr>`).join("")}</table>
      ${h.failed ? `<p class="fine">${h.failed} of this state's crop and planting files could not be read just now. ${RETRY}</p>` : !h.crops ? `<p class="fine">This state's crop lists and planting dates are not built yet: the crops below are all those in the crop table, and the water and stages still work here.</p>` : ""}</div>`;
  }

  function drawChoose() {
    const v = view, el = v && v.el.querySelector("#fpChoose");
    if (!el || !v.live()) return;
    const { P, here } = v, soil = soilModel(), L = cropList(P, here, soil), c = P.crops[S.crop];
    const chip = k => { const a = L.cc[k]; return `<button type="button" class="${k === S.crop ? "on" : ""}" data-fp-crop="${k}" aria-pressed="${k === S.crop}">${esc(P.crops[k].name)}${a && ok(a.acres) ? ` <small title="${a.h ? `acres harvested, ${a.yrs} Census of Agriculture` : `acres planted, mean of ${a.yrs}`}">${fmt(a.acres, 0)} ac</small>` : a && a.d ? ' <small title="grown here; NASS withholds the acres">grown</small>' : ""}</button>`; };
    const group = (title, list) => (list.length ? `<p class="fp-gl">${title}</p><div class="seg fp-crops">${list.map(chip).join("")}</div>` : "");
    const ys = yieldsHere(S.crop, here, soil);
    const W = windows(S.crop, here), plantISO = (() => { const y = new Date().getUTCFullYear(); return `${y}-${mdStr(S.plant)}`; })();
    const agri = W.agrilife.map(a => `<li>${lateOf(a, W.refs) ? "<i>After a failed crop (late planting):</i> " : ""}<b>${a.from && !a.to ? `From ${mdText(a.from)}` : !a.from && a.to ? `By ${mdText(a.to)}` : a.from ? `${mdText(a.from)} – ${mdText(a.to)}` : "When to plant"}</b>${a.optimum ? `, best ${mdText(a.optimum[0])} – ${mdText(a.optimum[1])}` : ""}${a.latest ? `; latest for good yields ${mdText(a.latest)}` : ""}${a.region || a.variant ? ` <small>(${esc([a.region, a.variant].filter(Boolean).join(", "))})</small>` : ""}${a.note ? `. ${esc(a.note)}` : ""} <small>(${esc((W.refs[a.src] || [a.src])[0])}${a.where ? `, ${esc(a.where)}` : ""})</small>${a.soilTemp ? `<br><small>${esc(a.soilTemp)}</small>` : ""}</li>`).join("");
    // RMA's rows: type "" and practice "" mean every type and practice in the county; sub: an area of the county drawn on RMA's map
    const rma = W.rma.map(r => { const who = [r.type && !/no type/i.test(r.type) ? r.type : "", r.practice ? r.practice.toLowerCase() : ""].filter(Boolean).join(", ");
      return `<li>${who ? `${esc(who.charAt(0).toUpperCase() + who.slice(1))}${r.sub ? " (part of the county)" : ""}: ` : r.sub ? "Part of the county: " : ""}${r.early ? `earliest ${mdText(r.early)}, ` : ""}final ${mdText(r.final)}${r.late ? `, late planting to ${mdText(r.late)}` : ""}</li>`; }).join("");
    el.innerHTML = `<div class="card"><div class="card-h"><h3>1. Crop</h3></div>
        ${group(here.cc ? `Grown in ${esc(titleCase(here.cc.name))} County (acres, USDA NASS)` : "Crops", L.grown.length ? L.grown : L.other)}
        ${group("Rated for this soil by the soil survey", L.surveyed)}
        ${L.grown.length ? group("Other crops", L.other) : ""}
        ${ys.length ? `<table class="fp-y"><thead><tr><th>Yields here</th><th>Dryland</th><th>Irrigated</th><th>All fields</th></tr></thead><tbody>${ys.map(r => `<tr><td>${esc(r[0])}${r[5] ? `<br><small>${esc(r[5])}</small>` : ""}</td>${[r[1], r[2], r[3]].map(x => `<td>${ok(x) ? `${fmt(x, x < 100 ? 1 : 0)} <small>${esc(r[4])}</small>` : "—"}</td>`).join("")}</tr>`).join("")}</tbody></table>
          <p class="fine">The soil survey's yields assume a high level of management at the time of the survey; NASS's are recent averages over all the farms (it stopped splitting dryland and irrigated after 2018). Your own fields' records are the best guide.</p>` : ""}
      </div>
      <div class="card"><div class="card-h"><h3>2. Water</h3></div>
        ${S.crop === "rice" ? `<p class="fine">Rice is grown flooded: the answer is the water the crop itself uses on top of the rain. Filling the field and keeping the flood (seepage, percolation) take more, and are not worked out here.</p>` : `<div class="seg fp-irr"><button type="button" data-fp-irr="1" class="${S.irr ? "on" : ""}" aria-pressed="${S.irr}">Irrigated</button><button type="button" data-fp-irr="0" class="${!S.irr ? "on" : ""}" aria-pressed="${!S.irr}">Dryland (rain only)</button></div>`}
        <div class="fp-row">${S.irr && S.crop !== "rice" ? `<label>Irrigation system<select data-fp="sys">${SYSTEMS.map(s => `<option value="${s[0]}" ${s[0] === S.sys ? "selected" : ""}>${esc(s[1])} (${Math.round(s[2] * 100)}%)</option>`).join("")}</select></label>` : ""}
          <label>Soil water at planting<select data-fp="start">${START.map(s => `<option value="${s[0]}" ${s[0] === S.start ? "selected" : ""}>${esc(s[1])}</option>`).join("")}</select></label></div>
        ${hasTx(v, c) ? `<p class="fp-gl">Crop water curve</p><div class="seg fp-kc"><button type="button" data-fp-kc="tx" class="${S.kc !== "fao" ? "on" : ""}" aria-pressed="${S.kc !== "fao"}">TexasET (Texas A&amp;M AgriLife)</button><button type="button" data-fp-kc="fao" class="${S.kc === "fao" ? "on" : ""}" aria-pressed="${S.kc === "fao"}">FAO-56</button></div>
          <p class="fine">TexasET's crop coefficients by days after planting (the Grower's Guide, North High Plains; within about 10% elsewhere in Texas, it says) or FAO-56's four stages with its Texas or US row and the wind and dryness of each season here. They can differ a good deal: FAO-56's season is longer and starts higher.</p>` : ""}
        ${S.irr && S.crop !== "rice" ? `<p class="fine">The percent is the share of the water pumped that the crop's roots get (application efficiency, a planning value: ${esc(SYS[S.sys].src)}). Sources differ; the range is shown with the answer.</p>` : ""}
      </div>
      <div class="card"><div class="card-h"><h3>3. Planting date</h3></div>
        <div class="fp-row"><label>${HAY.has(S.crop) ? "Green-up (growth starts)" : "Planting date"}<input type="date" data-fp="plant" value="${plantISO}"></label></div>
        ${c.season && c.season.why ? `<p class="fine">The crop table's ${HAY.has(S.crop) ? "hay season" : "season"} (${esc(c.season.region || "Texas")}) and its basis: ${esc(c.season.why)}</p>` : ""}
        ${agri ? `<p class="fp-gl">${HAY.has(S.crop) ? "Establishing a new stand" : "Recommended here"} (Texas A&amp;M AgriLife Extension${here.asd && here.crops ? `, ${esc(titleCase(here.crops.asds[here.asd] || ""))}` : ""})</p><ul class="fp-list">${agri}</ul>` : here.win ? `<p class="fine">No AgriLife window for ${esc(c.name.toLowerCase())} in this district was found; the crop insurance dates below and your county agent can guide the date.</p>` : ""}
        ${rma ? `<p class="fp-gl">Crop insurance dates, ${esc(here.county ? here.county.name : "this county")} (USDA RMA ${esc(String((here.rma.source || {}).year || ""))})</p><ul class="fp-list">${rma}</ul><p class="fine">Insurance dates say when a crop is still insurable, not when it yields best; planting after the final date reduces or ends the coverage.</p>` : ""}
        ${S.plant.why === "table" && !HAY.has(S.crop) && !c.season && !W.agrilife.some(a => !lateOf(a, W.refs)) ? `<p class="fine">No regular planting window is in this app for here yet: the date is the month of the FAO-56 stage lengths used (${esc(c.stageRow || "")}), a starting point only.</p>` : S.plant.why === "none" ? `<p class="fine">No planting window is in this app for this crop here: choose your usual date.</p>` : ""}
      </div>`;
  }

  /* ---------- the answer ---------- */
  const hasTx = (v, P0) => v.here.st === "TX" && Array.isArray(P0.texaset) && P0.texaset.length > 3;
  function compute() {
    const v = view, P0 = v.P.crops[S.crop], soil = soilModel();
    let P = hasTx(v, P0) && S.kc !== "fao" ? texasetCrop(P0) : P0;
    if (P.season && P.season.harvest && !HAY.has(S.crop)) P = anchorHarvest(P, S.plant);
    if (P.season && HAY.has(S.crop) && P.season.cutEvery) P = haySeason(P, S.plant, v.w);
    const f0 = (START.find(s => s[0] === S.start) || START[1])[2];
    const cn = S.crop === "rice" ? null : (HAY.has(S.crop) ? CN_HAY : CN_ROW)[soil.group];
    const all = seasons(v.w, P, S.plant, soil, f0, cn);
    return { P, soil, f0, cn, all };
  }

  function drawOut() {
    const v = view, el = v && v.el.querySelector("#fpOut");
    if (!el || !v.live() || !v.w) return;
    const { P, soil, cn, all } = compute(), rice = S.crop === "rice", irrd = S.irr || rice, name = P.name;
    const sys = rice ? { ea: 1, range: [1, 1], name: "a flooded field (the flood's own losses not included)" } : SYS[S.sys];
    if (all.length < 10) { el.innerHTML = `<div class="card"><p class="fine">Too few whole seasons in the weather record for this planting date (${all.length}). ${RETRY}</p></div>`; return; }
    const L = P.stages, n = L.reduce((s, x) => s + x, 0), y0 = all[0].y, y1 = all[all.length - 1].y;
    const med = f => median(all.map(f)), q80 = f => quant(all.map(f), 0.8), q20 = f => quant(all.map(f), 0.2);
    /* the typical season: the middle one by irrigation (irrigated) or by the share of needs met (dryland); its own
       numbers make the sentence and the first tiles, so they add up: water use = rain used + soil water used + irrigation */
    const byKey = f => all.slice().sort((a, b) => f(a) - f(b))[Math.floor((all.length - 1) / 2)];
    const ty = irrd ? byKey(s => s.irr.irr) : byKey(s => s.dry.eta / s.dry.etc), run = irrd ? ty.irr : ty.dry;
    const etc = run.etc, rain = run.rain, used = run.rainUse, soilUse = run.soil;
    const net = ty.irr.irr, net80 = q80(s => s.irr.irr), shareT = (100 * ty.dry.eta) / ty.dry.etc;
    const share20 = q20(s => (100 * s.dry.eta) / s.dry.etc);
    // the peak: each season's highest 7-day mean crop water use, the typical season's
    const peak = med(s => { let best = 0; const d = s.irr.daily; for (let i = 0; i + 7 <= d.length; i++) { let x = 0; for (let j = i; j < i + 7; j++) x += d[j].etc; best = Math.max(best, x / 7); } return best; });
    const plantDay = Wd.epochDay(2001, S.plant.m, S.plant.d), dOf = t => plantDay + t;
    const sentence = rice
      ? `In a typical year rice planted on ${md(plantDay)} uses about <b>${dep(etc)}</b> of water; the rain gives it about ${dep(used)}${soilUse >= 2.5 ? ` and the soil's stored water ${dep(soilUse)}` : ""}, so about <b>${dep(net)}</b> must be added, <b>${dep(net80)}</b> in a dry year (8 years in 10 need no more). Filling the field and keeping the flood take more.`
      : S.irr
      ? `In a typical year ${esc(name.toLowerCase())} ${HAY.has(S.crop) ? "from green-up on" : "planted on"} ${md(plantDay)} uses about <b>${dep(etc)}</b> of water; the rain gives it about ${dep(used)}${soilUse >= 2.5 ? ` and the soil's stored water ${dep(soilUse)}` : ""}, so it needs about <b>${dep(net)}</b> of irrigation, or <b>${dep(net / sys.ea)}</b> pumped with this system. In a dry year (8 years in 10 need no more): <b>${dep(net80)}</b>, or <b>${dep(net80 / sys.ea)}</b> pumped.`
      : `In a typical year the rain and the water stored in the soil meet about <b>${pctTxt(shareT)}</b> of what ${esc(name.toLowerCase())} ${HAY.has(S.crop) ? "from green-up on" : "planted on"} ${md(plantDay)} could use (${dep(etc)} with full water); in a dry year (2 years in 10 are drier) about <b>${pctTxt(share20)}</b>.`;
    const stat = (k, val, sub) => `<div class="stat"><div class="k">${k}</div><div class="v">${val}</div>${sub ? `<div class="s">${sub}</div>` : ""}</div>`;
    const tiles = rice ? [
      stat("Crop water use", dep(etc), "the season"),
      stat("Rain it can use", dep(used), `of ${dep(rain)} that falls in the season`),
      stat("Water to add, typical year", dep(net), "besides the flood's own losses"),
      stat("Water to add, dry year", dep(net80), "enough in 8 years out of 10"),
    ] : S.irr ? [
      stat("Crop water use", dep(etc), "the season, with full water"),
      stat("Rain it can use", dep(used), `of ${dep(rain)} that falls in the season`),
      stat("Irrigation, typical year", dep(net / sys.ea), `<b>pumped; ${dep(net)} reaches the roots</b> At ${Math.round(sys.range[0] * 100)}–${Math.round(sys.range[1] * 100)}% efficiency (the sources' range): ${dep(net / sys.range[1])}–${dep(net / sys.range[0])} pumped.`),
      stat("Irrigation, dry year", dep(net80 / sys.ea), `<b>pumped; ${dep(net80)} reaches the roots</b> Enough in 8 years out of 10.`),
      stat("Peak water use", `${UN.fmt("precip", peak, isIn() ? 2 : 1)}/day`, `<b>about ${fmt((peak / 25.4 / sys.ea) * GPM, 1)} gpm an acre to keep up</b> The highest week's mean use in a typical season; the well or canal flow per acre this system needs to keep up with it.`),
    ] : [
      stat("Crop water use", dep(etc), "the season, with full water"),
      stat("Rain in the season", dep(rain), `${dep(used)} of it used by the crop`),
      stat("Needs met", pctTxt(shareT), `by rain and stored soil water; ${pctTxt(share20)} in a dry year`),
      stat("Water short, typical year", dep(ty.dry.etc - ty.dry.eta), "what full irrigation would have added"),
    ];
    // month by month (the typical season): the median of each calendar month across the seasons, in season order
    const months = [];
    for (let t = 0; t < n; t++) { const m = new Date(dOf(t) * 864e5).getUTCMonth(); if (!months.includes(m)) months.push(m); }
    const byMonth = (s, key, run) => { const o = {}; s[run].daily.forEach(x => { const m = new Date(x.d * 864e5).getUTCMonth(); o[m] = (o[m] || 0) + x[key]; }); return o; };
    const mm = (key, run) => months.map(m => median(all.map(s => byMonth(s, key, run)[m] || 0)));
    const mEtc = mm("etc", "irr"), mUse = mm("use", "dry"), mIrr = mm("I", "irr");
    // the stages and the critical windows
    const st = [["Start (initial)", 0, L[0]], ["Growing (development)", L[0], L[0] + L[1]], ["Full cover (mid-season)", L[0] + L[1], L[0] + L[1] + L[2]], ["Ripening (late season)", L[0] + L[1] + L[2], n]];
    const crit = critOf(P, plantDay, n);
    const pos = t => `${((100 * t) / n).toFixed(2)}%`;
    const bar = `<div class="fp-bar" role="img" aria-label="The season's stages and its critical windows">${st.map((s, i) => `<i class="fp-st s${i}" style="left:${pos(s[1])};width:${pos(s[2] - s[1])}" title="${esc(s[0])}: ${md(dOf(s[1]))} – ${md(dOf(s[2] - 1))}"></i>`).join("")}
      ${crit.map(x => `<b class="fp-cr${x.rank > 1 ? " r2" : ""}" style="left:${pos(x.from)};width:${pos(Math.max(1, x.to - x.from))}" title="${esc(x.name)}: ${md(dOf(x.from))} – ${md(dOf(x.to))}"></b>`).join("")}</div>
      <div class="fp-axis"><span>${md(plantDay)}</span><span>${md(dOf(n - 1))}</span></div>`;
    const critRows = crit.map(x => { const e = median(all.map(s => s.irr.daily.slice(x.from, x.to + 1).reduce((a, d) => a + d.etc, 0))); const r = median(all.map(s => (irrd ? s.irr : s.dry).daily.slice(x.from, x.to + 1).reduce((a, d) => a + d.use, 0)));
      return `<tr><td>${x.rank > 1 ? esc(x.name) : `<b>${esc(x.name)}</b>`}</td><td>${md(dOf(x.from))} – ${md(dOf(x.to))}</td><td>${dep(e)} needed; ${dep(Math.max(0, r))} rain</td></tr>`; }).join("");
    const refs = v.P.refs || {}, srcList = ids => (ids || []).map(id => (refs[id] ? refs[id][0] : id)).join("; ");
    const sub = `${Wx.siteLine()} · ${name}, planted ${md(plantDay)}, ${irrd ? sys.name : "dryland"}`;
    const figTable = () => ({ header: ["Season (planted)", `Crop water use, full water (${UN.sym("precip")})`, `Season rain (${UN.sym("precip")})`, `Irrigated: rain used (${UN.sym("precip")})`, `Irrigated: soil water drawn (${UN.sym("precip")})`, `Irrigation, net (${UN.sym("precip")})`, `Irrigation pumped at ${Math.round(sys.ea * 100)}% (${UN.sym("precip")})`, `Dryland: water used (${UN.sym("precip")})`, `Dryland: runoff (${UN.sym("precip")})`, `Dryland: drained below the roots (${UN.sym("precip")})`, "Dryland: share of needs met (%)"],
      rows: all.map(s => [Wd.isoDay(s.d), depN(s.irr.etc), depN(s.irr.rain), depN(s.irr.rainUse), depN(s.irr.soil), depN(s.irr.irr), depN(s.irr.irr / sys.ea), depN(s.dry.eta), depN(s.dry.ro), depN(s.dry.dp), Math.round((100 * s.dry.eta) / s.dry.etc)]) });
    el.innerHTML = `<div class="card fp-ans"><div class="card-h"><h3>Water for ${esc(name.toLowerCase())}</h3><span class="tag">${y0}–${y1}, ${all.length} seasons</span></div>
        <p class="fp-say" data-nofold>${sentence}</p>
        <div class="stat-grid">${tiles.join("")}</div>
        <p class="fine">How: the crop's water use is its crop coefficient × grass reference ET, ${P.curve ? "the coefficient TexasET's for each day after planting (Texas A&amp;M AgriLife, Grower's Guide)" : `the coefficient FAO-56's by stage, the mid and late values adjusted to the wind${v.w.src === "gridmet" ? " and dryness" : " (NASA POWER gives no daily minimum humidity, so not to the dryness)"} of each season here`}, and FAO-56's day-by-day water balance of the root zone, run on each of the ${all.length} seasons ${y0}–${y1} with ${esc(wxName(v.w))} weather. Rain runs off by the SCS curve number${cn ? ` (${cn}: TR-55, ${HAY.has(S.crop) ? "pasture or hay, good" : "row crops, straight row, good"}, soil group ${soil.group})` : " (none: a rice field holds its water)"}; what soaks in fills the root zone, then the soil below it down to the deepest roots (here ${UN.fmt("depth", Math.min(P.zr[1] * 100, soil.depth), 0)} irrigated${P.zrMax && ok(P.zrMax[1]) ? `, ${UN.fmt("depth", Math.min(P.zrMax[1] * 100, soil.depth), 0)} dryland, where roots go deeper` : ""}), and drains away below that. Irrigated, the root zone is refilled whenever the crop has used ${Math.round(P.p * 100)}% (adjusted daily) of the water it can reach; that is the net irrigation, and pumped = net ÷ the system's efficiency. Soil water at planting: ${esc((START.find(s => s[0] === S.start) || START[1])[1].toLowerCase())}. ${soil.ok ? `Soil: ${esc(soil.name)}, the soil survey's dominant soil here${soil.awcAssumed ? " (no available water in the survey: a loam's 0.15 in/in assumed)" : ""}.` : `Soil: ${esc(soil.why)}; a loam's available water (0.15 in/in) and 2 m depth assumed.`} Crop values: ${esc(srcList(P.src))}. ${S.crop === "rice" ? "<b>Rice:</b> the flood itself (filling the field, seepage and percolation) is not included; this is the crop's own water use only." : ""} ${HAY.has(S.crop) ? "<b>Hay:</b> the crop factors are FAO-56's averages over cuttings; the water use right after each cutting is lower." : ""}</p>
      </div>
      ${Wx.card("fpMonths", `Water by month, typical year`, 220, { file: `fieldplan_${S.crop}_months`, x: "Month", sub, table: () => ({ header: ["Month", `Crop water use (${UN.sym("precip")})`, `Rain used (${UN.sym("precip")})`, `Irrigation, net (${UN.sym("precip")})`], rows: months.map((m, i) => [MONTHS[m], depN(mEtc[i]), depN(mUse[i]), depN(mIrr[i])]) }),
        foot: `The median of each month over the ${all.length} seasons: the crop's water use with full water, the rain within the roots' reach on dryland, and the irrigation into the root zone (net; pumped is more). A month at either end holds only the season's days in it.` })}
      <div class="card"><div class="card-h"><h3>When water matters most</h3></div>
        ${bar}
        <div class="fp-leg"><span><i class="fp-st s0"></i>Start</span><span><i class="fp-st s1"></i>Growing</span><span><i class="fp-st s2"></i>Full cover</span><span><i class="fp-st s3"></i>Ripening</span><span><b class="fp-cr"></b>Most sensitive</span>${crit.some(x => x.rank > 1) ? '<span><b class="fp-cr r2"></b>Also sensitive</span>' : ""}</div>
        ${crit.length ? `<table class="fp-y fp-crit"><thead><tr><th>Sensitive to drought (most sensitive in bold)</th><th>Dates</th><th>Typical year</th></tr></thead><tbody>${critRows}</tbody></table>` : `<p class="fine">No critical stage is listed for this crop in the table.</p>`}
        ${crit.length ? `<p class="fine">Why these stages, and where their days come from: ${[...new Map(crit.map(x => [x.name.replace(/ \(cutting \d+\)$/, ""), x.why])).entries()].filter(([, w]) => w).map(([nm, w]) => `<b>${esc(nm)}:</b> ${esc(w)}`).join(" ")}</p>` : ""}
        ${(P.critical || []).filter(x => x.afterSeeding).map(x => `<p class="fine"><b>${esc(x.name)}:</b> the first ${x.afterSeeding[1]} days after seeding a new stand. ${esc(x.why || "")}</p>`).join("")}
        ${ok(P.anchored) ? `<p class="fine">Winter wheat: the season ends near ${mdText(P.season.harvest)} (${esc(P.season.region || "")}); a later planting shortens its winter stage, down to 30 days for a planting after early February.</p>` : ""}
        ${P.cut ? `<p class="fine">The hay season here: green-up ${md(plantDay)} to ${md(dOf(n - 1))}${P.hayLocal ? ", this place's typical last spring and first fall freeze" : ", the crop table's central Texas dates (this place's freezes are not read yet, or most years have none)"}; a cutting every ${P.cut.every} days from day ${P.cut.first} after green-up, the last about ${n - 1 - P.cut.last} days before the end.</p>` : ""}
        <p class="fine">${P.curve ? `Season length from TexasET's crop curve (${n} days to harvest), with FAO-56's four stages (${esc(P.stageRow || "")}) fitted to it: ${L.join(", ")} days.` : `Stages from FAO-56 Table 11 (${esc(P.stageRow || "the row used")}): ${L.join(", ")} days; ${n} days from planting to harvest.`} Real stages move with the variety, the weather and the planting date: check the crop in the field. Critical stages: ${esc(srcList([...new Set(crit.flatMap(x => x.src || []))]))}.</p>
      </div>
      ${Wx.card("fpSeasons", "Irrigation needed, season by season", 200, { file: `fieldplan_${S.crop}_seasons`, x: "Season", sub, table: figTable,
        foot: `Each season planted on ${md(plantDay)}, ${y0}–${y1}: the net irrigation (into the root zone) the water balance needed${S.irr ? `, and what was pumped at ${Math.round(sys.ea * 100)}%` : ""}. The typical year is the middle one; the dry year is the one that 8 seasons in 10 do not exceed. Download (the arrow) for every season's numbers.` })}`;
    Ch.draw("fpMonths", () => ({ type: "bar", data: { labels: months.map(m => MONTHS[m]), datasets: [
      { label: "Crop water use", data: mEtc.map(depN), backgroundColor: C.orange },
      { label: "Rain used", data: mUse.map(depN), backgroundColor: C.sky },
      { label: "Irrigation (net)", data: mIrr.map(depN), backgroundColor: C.blue }] },
      options: { maintainAspectRatio: false, scales: { y: { title: { display: true, text: UN.sym("precip") } } } } }));
    Ch.draw("fpSeasons", () => ({ type: "bar", data: { labels: all.map(s => String(s.y)), datasets: [
      { label: "Irrigation (net)", data: all.map(s => depN(s.irr.irr)), backgroundColor: all.map(s => (s.irr.irr > net80 ? C.red : C.blue)) },
      ...(S.irr && !rice ? [{ label: `Pumped at ${Math.round(sys.ea * 100)}%`, data: all.map(s => depN(s.irr.irr / sys.ea)), backgroundColor: C.gray }] : [])] },
      options: { maintainAspectRatio: false, scales: { y: { title: { display: true, text: UN.sym("precip") } } } } }));
  }

  /* ---------- the choices ---------- */
  function redraw(choose) { if (!view) return; if (choose) drawChoose(); drawOut(); }
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("[data-fp-crop], [data-fp-irr], [data-fp-kc]");
    if (!b || !view || !view.el.contains(b)) return;
    if (b.dataset.fpCrop) { S.crop = b.dataset.fpCrop; mem.crop = S.crop; S.plant = null; }
    if (b.dataset.fpIrr) { S.irr = b.dataset.fpIrr === "1"; mem.irr = S.irr; if (S.plant && S.plant.why === "you") S.plantFor = `${view.tok}|${S.crop}|${S.irr}`; }
    if (b.dataset.fpKc) { S.kc = b.dataset.fpKc; mem.kc = S.kc; }
    keepMem();
    if (!S.plant || S.plantFor !== `${view.tok}|${S.crop}|${S.irr}`) {
      S.plant = defaultPlant(S.crop, view.P, windows(S.crop, view.here), S.irr); S.plantFor = `${view.tok}|${S.crop}|${S.irr}`;
    }
    redraw(true);
  });
  document.addEventListener("change", e => {
    const t = e.target.closest && e.target.closest("[data-fp]");
    if (!t || !view || !view.el.contains(t)) return;
    const k = t.dataset.fp;
    if (k === "sys") { S.sys = t.value; mem.sys = S.sys; }
    if (k === "start") { S.start = t.value; mem.start = S.start; }
    if (k === "plant") { const m = /^\d{4}-(\d\d)-(\d\d)$/.exec(t.value); if (!m) return; S.plant = { m: +m[1] - 1, d: +m[2], why: "you" }; }
    keepMem();
    redraw(k === "sys" || k === "start" ? true : k !== "plant");
  });

  return { SYSTEMS, runSeason, seasons, soilModel, freezes, quant };
})();
