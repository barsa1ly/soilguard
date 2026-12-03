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
  const stateFiles = st => Promise.all(["county_crops.json", "rma_dates.json", "agrilife_windows.json", "swftl.json", "n_guidance.json", "windows.json", "fert_recipe.json"].map(f => data(`${st}/${f}`).catch(e => { console.warn("field plan", st, f, e); return e instanceof Error ? e : new Error(String(e)); })));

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
    // the legend's "% of area" column: NASS's own acres by class (CropScape cannot be read from a browser: no CORS)
    shares: { id: `cdl${year}`, none: null, classes: () => data("cdl/classes.json").then(C => (C ? Object.entries(C).map(([, [n, c]]) => [c, n]) : [])), exact: A => cdlShares(A, String(year)) },
    note: `USDA NASS Cropland Data Layer ${year}: the crop or land cover of each field from satellite images and farm records (public domain), through NASS's CropScape map service. Its legend lists every class; the field plan lists this county's crops by acres.`,
  });
  /* the crops' shares of the chosen states, or of a boundary, for the Cropland Data Layer's legend: the acres of each
     class from NASS's statistics (data/fieldplan/cdl/<ST>.json, tools/build_cdl_stats.py), summed over the states; for
     a boundary, each county under it (Census TIGERweb) adds its acres by class in proportion to its part of the
     boundary (as if the county's crops were spread evenly over it). The largest classes are rows, the rest one row. */
  const inRings = (x, y, rings) => { let inside = false; for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside; } return inside; };
  async function countyParts(A) {
    const [w, s, e, n] = A.box;
    const q = new URLSearchParams({ geometry: `${w},${s},${e},${n}`, geometryType: "esriGeometryEnvelope", inSR: "4326", spatialRel: "esriSpatialRelIntersects", outFields: "GEOID", returnGeometry: "true", outSR: "4326", maxAllowableOffset: String(Math.max(0.0005, (e - w) / 2000)), f: "json" });
    const j = await fetchJSON(`${TIGER_Q}?${q}`, {}, 30000), C = (j.features || []).map(f => { const rings = (f.geometry && f.geometry.rings) || [], xs = rings.flat();
      return { fips: f.attributes.GEOID, rings, bb: [Math.min(...xs.map(p => p[0])), Math.min(...xs.map(p => p[1])), Math.max(...xs.map(p => p[0])), Math.max(...xs.map(p => p[1]))] }; });
    if (!C.length) throw new Error("no county found under the boundary");
    const N = 160, dx = (e - w) / N, dy = (n - s) / N, part = new Map();
    for (let r = 0; r < N; r++) { const y = s + (r + 0.5) * dy, wt = Math.cos((y * Math.PI) / 180);
      for (let k = 0; k < N; k++) { const x = w + (k + 0.5) * dx;
        if (!inRings(x, y, A.rings)) continue;
        const c = C.find(c => x >= c.bb[0] && x <= c.bb[2] && y >= c.bb[1] && y <= c.bb[3] && inRings(x, y, c.rings));
        if (c) part.set(c.fips, (part.get(c.fips) || 0) + wt); } }
    if (!part.size) throw new Error("the boundary is too small for this estimate");
    return part;
  }
  async function cdlShares(A, year) {
    const [C, idx] = await Promise.all([data("cdl/classes.json"), data("cdl/index.json")]);
    if (!C || !idx) throw new Error("the crop statistics are not on this site yet");
    const acc = new Map(), add = (list, k) => list.forEach(([v, a]) => acc.set(v, (acc.get(v) || 0) + a * k));
    let note;
    if (A.recs) {
      for (const r of A.recs) { const f = await data(`cdl/${r.code}.json`), y = f && f.years && f.years[year]; if (!y) throw new Error(`no ${year} crop statistics for ${r.name || r.code} yet`); add(y.state, 1); }
      note = `NASS's own count of the Cropland Data Layer's ${year} pixels by class (CropScape statistics) for ${A.of}: shares of the whole area, all land and water included.`;
    } else {
      const part = await countyParts(A);
      let used = 0, all = 0;
      for (const [fips, wpart] of part) {
        all += wpart;
        const st = idx[fips.slice(0, 2)], f = st ? await data(`cdl/${st}.json`) : null, list = f && f.years && f.years[year] && f.years[year].counties ? f.years[year].counties[fips] : null;
        const tot = list ? list.reduce((t, x) => t + x[1], 0) : 0;
        if (tot > 0) { add(list, wpart / tot); used += wpart; }
      }
      if (!used) throw new Error(`no ${year} crop statistics for these counties yet`);
      note = `Estimated from NASS's ${year} Cropland Data Layer acres of the ${part.size} count${part.size > 1 ? "ies" : "y"} under your boundary, each in proportion to its part of the boundary, as if each county's crops were spread evenly over it${used < all * 0.999 ? ` (${Math.round((100 * used) / all)}% of the boundary covered by counties with statistics)` : ""}; your fields' own mix can differ a good deal.`;
    }
    const tot = [...acc.values()].reduce((a, b) => a + b, 0), sorted = [...acc.entries()].sort((a, b) => b[1] - a[1]);
    const top = sorted.filter(([, a], i) => i < 14 && a / tot >= 0.005), rest = tot - top.reduce((t, [, a]) => t + a, 0);
    const classes = top.map(([v]) => [(C[v] || ["", "#999999"])[1], (C[v] || [`Class ${v}`])[0]]), km2 = top.map(([, a]) => a);
    if (rest > 0) { classes.push(["#d9d9d9", "All other classes"]); km2.push(rest); }
    return { km2, classes, note };
  }
  Wx.THEMES.push({ key: "fieldplan", name: "Field plan", short: "Plan", icon: ICON, layersTitle: "Field plan", startOff: true,
    title: "Field plan: when to plant, the water a crop needs, the irrigation on top of the rain, and when water matters most",
    hint: "to plan a crop: when to plant, the water it needs, the irrigation on top of the rain in a typical and a dry year, and when water matters most.",
    note: "The crops grown field by field (USDA Cropland Data Layer): off until you turn it on in Layers, as it is slow to draw. The panel's Field plan: choose a crop, a planting date and irrigated or dryland; it gives the planting windows here, the crop's water use, the rain it can use, the irrigation needed and the dates of its critical stages.",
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
      const [county, sf] = await Promise.all([countyAt(lat, lon), st ? stateFiles(st) : Promise.resolve([null, null, null, null, null, null, null])]);
      let c = county;
      if (!c) { // the soil survey's county symbol, once the soil is read ("TX027" -> 48027)
        const s = WG.state.soil, sym = s && !s.error ? s.countySym : null;
        if (sym && rec && rec.fips && /^[A-Z]{2}\d{3}$/.test(sym)) c = { fips: `${String(rec.fips).padStart(2, "0")}${sym.slice(2)}`, name: s.county || sym, from: "survey" };
      }
      const failed = sf.filter(x => x instanceof Error).length;
      const [crops, rma, winTx, fert, ng, winSt, recipe] = sf.map(x => (x instanceof Error ? null : x)), win = winTx || winSt, cc = c && crops && crops.counties ? crops.counties[c.fips] : null;
      if (!c || failed) setTimeout(() => Wx.forget("fp:place"), 0); // asked again by a Reload or the next visit to the tab
      return { st, stName: rec ? rec.name : null, county: c, crops, rma, win, fert, ng, recipe, cc, asd: cc ? cc.asd : null, failed };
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
    el.dataset.fpSize = String(mem.zoom || 0); // the reader's text size (Your field card)
    el.setAttribute("data-nofold", ""); // its notes sit in the (i), a fold or the sources, not behind the panel's automatic More
    el.innerHTML = `<div id="fpPlace">${Wx.wait("this place's county and crops")}</div><div id="fpChoose"></div><div id="fpTest"></div><div id="fpFert"></div><div id="fpBuy"></div><div id="fpOut"></div>${NOTE}`;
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
    drawFert();
    // the soil may come at any time: the field, the crop list, the water and the fertilizer are drawn again with it
    const soilIn = () => { if (!live()) return document.removeEventListener("wg-soil", soilIn); drawPlace(); drawChoose(); drawOut(); drawFert(); };
    document.addEventListener("wg-soil", soilIn);
    put("fpOut", Wx.wait("30 years of daily weather here (rain, reference ET, lows, humidity and wind; about 10 s, once)"));
    try { view.w = await weather(lat, lon); }
    catch (e) { view.wErr = e; if (live()) put("fpOut", Wx.failed("30 years of daily weather here", e)); return; }
    if (!live()) return;
    if (HAY.has(S.crop) && S.plant.why !== "you") S.plant = defaultPlant(S.crop, P, windows(S.crop, here), S.irr); // green-up at this place's last freeze
    drawPlace();
    drawChoose();
    drawOut();
    drawFert(); // the typical irrigation and the hay cuttings are known now
  };

  function drawPlace() {
    const v = view, el = v && v.el.querySelector("#fpPlace");
    if (!el || !v.live()) return;
    const h = v.here, soil = soilModel();
    const asdName = h.asd && h.crops && h.crops.asds ? h.crops.asds[h.asd] : null;
    const rows = [];
    if (!h.county || h.county.from === "survey") rows.push(["County", h.county ? `${esc(h.county.name)}${h.county.from === "survey" ? " <small>(the soil survey's county; the Census map did not answer)</small>" : ""}` : `<span class="fine">not found ${RETRY}</span>`]);
    if (asdName) rows.push(["Crop district", `${esc(titleCase(asdName))} <small>(USDA NASS)</small>`]);
    if (soil.ok) {
      const z = Math.min(soil.depth, 150);
      rows.push(["Soil", `${esc(soil.name)} <small>(${esc(String(soil.pct))}% of the map unit)</small>`]);
      // the water the soil holds for a crop when wet (available water) over the depth roots can reach, in plain words
      const dz = x => (isIn() ? `${fmt(x / 30.48, 1)} ft` : `${fmt(x / 100, 1)} m`);
      rows.push(["Water for the crop", `Holds about <b>${dep(soil.taw(z))}</b> a crop can use when the soil is wet <small>(in the top ${dz(z)} of soil${soil.restr && soil.restr.depth <= 150 ? `; below ${dz(soil.restr.depth)}, ${esc((soil.restr.kind || "a hard layer").toLowerCase())} stops the roots` : ""})</small>`]);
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
    const jump = `<nav class="fp-jump" aria-label="Go to a part of the plan">${[["fpCrop", "Crop"], ["fpDate", "Planting date"], ["fpTest", "Soil test"], ["fpFert", "Fertilizer"], ["fpOut", "Water"]].map(([id, t]) => `<button type="button" data-fp-jump="${id}">${t}</button>`).join("")}</nav>`;
    const z = mem.zoom || 0, size = `<span class="fp-zoom" role="group" aria-label="Text size">${["normal", "larger", "largest"].map((t, k) => `<button type="button" class="z${k}${z === k ? " on" : ""}" data-fp-zoom="${k}" aria-pressed="${z === k}" title="Text size: ${t}">A</button>`).join("")}</span>`;
    el.innerHTML = `<div class="risk-card fp-hero fp-field"><div class="fp-hero-top"><div><div class="eyebrow">Your field${h.st ? ` · ${esc(h.stName || h.st)}` : ""}</div><div class="risk-level">${h.county ? esc(h.county.name) : "This place"}</div></div>${size}</div>
      <table class="fp-kv">${rows.map(([k, x]) => `<tr><th>${k}</th><td>${x}</td></tr>`).join("")}</table>
      ${h.failed ? `<p class="fine">${h.failed} of this state's crop and planting files could not be read just now. ${RETRY}</p>` : !h.crops ? `<p class="fine">This state's crop lists and planting dates are not built yet: the crops below are all those in the crop table, and the water and stages still work here.</p>` : ""}${jump}</div>`;
  }

  // a small (i) that opens a note in place: the longer explanations, out of the way
  const info = html => `<details class="fp-i"><summary title="More about this" aria-label="More about this">i</summary><div class="fp-i-box">${html}</div></details>`;
  /* numbered sources: cite(id) gives [n] for a ref id (the first time it is cited, the next number), list() the
     sources folded under a Sources summary, each with its link */
  function citer(refs) {
    const ids = [];
    const cite = src => [].concat(src || []).filter(id => id && refs && refs[id]).map(id => { let i = ids.indexOf(id); if (i < 0) { ids.push(id); i = ids.length - 1; } return `<sup class="fp-cn">[${i + 1}]</sup>`; }).join("");
    const list = (extra = "", title = "Sources") => (ids.length || extra ? `<details class="fp-more fp-srcs"><summary>${title}${ids.length ? ` (${ids.length} source${ids.length > 1 ? "s" : ""})` : ""}</summary>${ids.length ? `<ol class="fp-src">${ids.map(id => { const r = refs[id]; return `<li>${esc(r[0])}${r[1] ? ` <a href="${esc(r[1])}" target="_blank" rel="noopener">link</a>` : ""}</li>`; }).join("")}</ol>` : ""}${extra}</details>` : "");
    return { cite, list };
  }
  /* folds the reader opens when wanted (how and when, the buy tables, the cost calculator): an open one stays open
     when the card is drawn again (OPEN, by its data-fp-keep name) */
  const OPEN = new Set();
  const keep = key => `data-fp-keep="${key}"${OPEN.has(key) ? " open" : ""}`;
  // how and when with the cautions under it, in one fold (the cautions in their warning box)
  const foldHow = (how, warn) => (how.length || warn.length ? `<details class="fp-more fp-fold" ${keep("how")}><summary>How and when${warn.length ? ", cautions" : ""} (${how.length + warn.length})</summary>${how.length ? `<ul class="fp-list">${how.map(h => `<li>${h}</li>`).join("")}</ul>` : ""}${warn.length ? `<ul class="fp-list fp-warn">${warn.map(h => `<li>${h}</li>`).join("")}</ul>` : ""}</details>` : "");
  document.addEventListener("toggle", e => { const d = e.target; if (!d || !d.matches || !d.matches("details[data-fp-keep]")) return; if (d.open) OPEN.add(d.dataset.fpKeep); else OPEN.delete(d.dataset.fpKeep); }, true);
  // a guide's best dates as text
  const bestOf = x => (x && x.optimum ? (x.optimum[0] === x.optimum[1] ? `about ${mdText(x.optimum[0])}` : `${mdText(x.optimum[0])} – ${mdText(x.optimum[1])}`) : "—");
  // the window the plan goes by (as defaultPlant: the first regular one that suits the water) and RMA's row for the water
  const mainWin = (W, irrigated) => { const c = W.agrilife.filter(x => !lateOf(x, W.refs) && (x.optimum || x.from)); return c.find(x => fitsWater(x, irrigated) === true) || c.find(x => fitsWater(x, irrigated) !== false) || null; };
  const mainRma = (W, irrigated) => {
    const R = (W.rma || []).filter(r => r.final && !/spring/i.test(r.type || "")), whole = R.filter(r => !r.sub), pool = whole.length ? whole : R;
    const irr = r => /irrig/i.test(r.practice || "") && !/non/i.test(r.practice || "");
    return (irrigated ? pool.find(irr) : pool.find(r => /non/i.test(r.practice || ""))) || pool.find(r => !r.practice) || pool.find(r => irr(r) === !!irrigated) || pool[0] || null;
  };
  // a goal's unit as the app writes units ("bu/A" -> "bu/ac", "t/A a year" -> "t/ac a year")
  const uTxt = u => String(u || "").replace(/\/A\b/g, "/ac");
  // a crop's short name for headings and sentences ("Corn", "Rice"); outside Texas "other hay" is any grass hay
  const cropShort = k => (k === "bermuda" ? (view && view.here && view.here.st && view.here.st !== "TX" ? "Other hay" : "Bermudagrass hay") : String(((view && view.P.crops[k]) || {}).name || k).replace(/\s*\(.*\)$/, ""));
  /* a choice's options as a list shows them: a long one cut at its first ":", ";" or "(" (else at a word), two that
     would read alike kept apart; the one chosen is written in full under the list */
  function shortLabels(opts) {
    const words = t => { const w = t.slice(0, 32); return `${w.slice(0, Math.max(w.lastIndexOf(" "), 20)).trim()}…`; };
    const cut = t => { if (t.length <= 34) return t; const a = t.split(/[:;(]/)[0].trim(); return a.length >= 4 && a.length <= 34 ? a : words(t); };
    const sh = opts.map(o => cut(o.label));
    return sh.map((x, i) => (sh.indexOf(x) !== sh.lastIndexOf(x) && x !== opts[i].label ? words(opts[i].label) : x));
  }
  // the planting date as a month and a day (no year: the plan runs over 30 seasons)
  const DIM = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  const dayOpts = (n, d) => Array.from({ length: n }, (_, i) => `<option value="${i + 1}" ${i + 1 === d ? "selected" : ""}>${i + 1}</option>`).join("");
  // the fertilizer answer's headline: N, P₂O₅ and K₂O in large type ("up to" without a soil test), the goal and the test's use under it
  function fertHero(name, items, sub, tested) {
    const big = items.filter(([, x]) => ok(x)).map(([t, x, up]) => `${t} ${x > 0 ? `${up ? "up to " : ""}${UN.num("massArea", x, 0)}` : "none"}`).join(" · ");
    return `<div class="risk-card fp-hero f${tested ? 1 : 2}"><div class="eyebrow">Fertilizer for ${esc(name.toLowerCase())}</div>${big ? `<div class="risk-level">${big} <small>${esc(UN.sym("massArea"))}</small></div>` : ""}<p class="risk-text" data-nofold>${sub}</p></div>`;
  }
  // a NASS yield unit as a short one ("BU / ACRE" -> "bu/ac")
  const yUnit = u => String(u || "").toLowerCase().replace(/\s*\/\s*acre/, "/ac").replace(/^tons/, "t").replace(/\s+/g, " ").trim();

  function drawChoose() {
    const v = view, el = v && v.el.querySelector("#fpChoose");
    if (!el || !v.live()) return;
    const { P, here } = v, soil = soilModel(), L = cropList(P, here, soil), c = P.crops[S.crop];
    // 1. the crop: a list, the county's crops first (most acres first)
    const opt = k => `<option value="${k}" ${k === S.crop ? "selected" : ""}>${esc(k === "bermuda" && here.st && here.st !== "TX" ? "Other hay (grass)" : P.crops[k].name)}</option>`;
    const og = (title, list) => (list.length ? `<optgroup label="${esc(title)}">${list.map(opt).join("")}</optgroup>` : "");
    const county = here.cc ? `${titleCase(here.cc.name)} County` : "";
    const cropCard = `<div class="card" id="fpCrop"><div class="card-h"><h3>1. Select your crop</h3>${info("Crops grown in the county come first, most acres first (USDA NASS: its latest survey years, else the 2022 Census of Agriculture); then the crops the soil survey rates for this soil, then the rest.")}</div>
        <div class="fp-row"><label>Crop<select data-fp="crop">${og(county ? `Grown in ${county}` : "Crops", L.grown.length ? L.grown : L.other)}${og("Rated for this soil by the soil survey", L.surveyed)}${L.grown.length ? og("Other crops", L.other) : ""}</select></label></div>
      </div>`;
    // 2. the water: lists, the longer notes behind the (i)
    const sel = (k, label, opts, on) => `<label>${label}<select data-fp="${k}">${opts.map(([val, t]) => `<option value="${esc(val)}" ${String(val) === String(on) ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
    const rice = S.crop === "rice", irr = S.irr && !rice;
    const waterNote = [rice ? "Rice is grown flooded: the answer is the water the crop itself uses on top of the rain. Filling the field and keeping the flood (seepage, percolation) take more, and are not worked out here." : "",
      irr ? `The percent after each system is the share of the water pumped that the crop's roots get (application efficiency, a planning value: ${esc(SYS[S.sys].src)}). Sources differ; the range is shown with the answer.` : "",
      hasTx(v, c) ? "Crop water curve: TexasET's crop coefficients by days after planting (the Grower's Guide, North High Plains; within about 10% elsewhere in Texas, it says) or FAO-56's four stages with its Texas or US row and the wind and dryness of each season here. They can differ a good deal: FAO-56's season is longer and starts higher." : ""].filter(Boolean).map(t => `<p class="fine">${t}</p>`).join("");
    const waterCard = `<div class="card"><div class="card-h"><h3>2. Water</h3>${waterNote ? info(waterNote) : ""}</div>
        <div class="fp-row">${rice ? sel("irr", "Water", [["1", "Flooded (irrigated)"]], "1") : sel("irr", "Water", [["1", "Irrigated"], ["0", "Dryland (rain only)"]], S.irr ? "1" : "0")}
          ${irr ? sel("sys", "Irrigation system", SYSTEMS.map(s => [s[0], `${s[1]} (${Math.round(s[2] * 100)}%)`]), S.sys) : ""}
          ${sel("start", "Soil water at planting", START.map(s => [s[0], s[1]]), S.start)}
          ${hasTx(v, c) ? sel("kc", "Crop water curve", [["tx", "TexasET (Texas A&M AgriLife)"], ["fao", "FAO-56"]], S.kc === "fao" ? "fao" : "tx") : ""}</div>
      </div>`;
    // 3. the planting date: the date to plan with, the guide's windows (plant from, best, latest) and the insurance dates
    const W = windows(S.crop, here), refs = W.refs || {}, C = citer(refs);
    const hay = HAY.has(S.crop), water = S.irr || S.crop === "rice", aMain = mainWin(W, water), rMain = mainRma(W, water);
    const wLabel = a => { const t = lateOf(a, refs) ? "After a failed crop" : [a.variant, a.region].filter(Boolean).join(", ") || "Recommended"; return t.charAt(0).toUpperCase() + t.slice(1); };
    const dTile = (k, val, sub) => `<div class="stat"><div class="k">${k}</div><div class="v">${val}</div>${sub ? `<div class="s">${sub}</div>` : ""}</div>`;
    const dTiles = [];
    if (aMain) {
      dTiles.push(dTile(hay ? "New stand: plant from" : "Plant from", aMain.from ? mdText(aMain.from) : "—"));
      if (aMain.optimum) dTiles.push(dTile("Best yields", bestOf(aMain)));
      if (aMain.latest || aMain.to) dTiles.push(dTile("Latest", mdText(aMain.latest || aMain.to)));
    }
    if (rMain) dTiles.push(dTile("Insurance: final planting date", mdText(rMain.final), rMain.late ? `late planting to ${mdText(rMain.late)}` : ""));
    const winRows = W.agrilife.map(a => {
      const end = a.latest || a.to;
      return `<tr><td>${esc(wLabel(a))}${C.cite(a.src)}</td><td>${a.from ? mdText(a.from) : "—"}</td><td>${bestOf(a)}</td><td>${end ? mdText(end) : "—"}</td></tr>`; }).join("");
    // RMA's rows: type "" and practice "" mean every type and practice in the county; sub: an area of the county drawn on RMA's map
    const rmaRows = W.rma.map(r => { const who = [r.type && !/no type/i.test(r.type) ? r.type : "", r.practice ? r.practice.toLowerCase() : ""].filter(Boolean).join(", ");
      return `<tr><td>${who ? esc(who.charAt(0).toUpperCase() + who.slice(1)) : "All"}${r.sub ? " <small>(part of the county)</small>" : ""}</td><td>${r.early ? mdText(r.early) : "—"}</td><td>${mdText(r.final)}</td><td>${r.late ? mdText(r.late) : "—"}</td></tr>`; }).join("");
    const org = here.win ? (here.win.org || "Texas A&M AgriLife Extension").replace(/\s*\([^()]*\)$/, "") : ""; // "X (its lab)" -> "X" in the heading
    const dateNote = [S.crop === "bermuda" && here.st && here.st !== "TX" ? "NASS's “other hay” here can be any hay but alfalfa; its water is worked out as bermudagrass hay, a warm-season grass (FAO-56). A cool-season grass hay grows and uses water on another calendar." : "",
      c.season && c.season.why ? `The crop table's ${HAY.has(S.crop) ? "hay season" : "season"} (${esc(c.season.region || "Texas")}) and its basis: ${esc(c.season.why)}` : "",
      winRows ? "Plant from: the first day of the guide's window. Best yields: the guide's best dates; yields usually fall after them. Latest: the last planting date the guide gives (for good yields, or the last practical one, when yields are already well down), else the end of its window." : ""].filter(Boolean).map(t => `<p class="fine">${t}</p>`).join("");
    const district = here.asd && here.crops ? titleCase(here.crops.asds[here.asd] || "") : "";
    const allDates = (winRows ? `<p class="fp-gl">${hay ? "Establishing a new stand" : "Every window here"} (${esc(org)}${district ? `, ${esc(district)}` : ""})</p>
          <table class="fp-y fp-dates"><thead><tr><th></th><th>Plant from</th><th>Best yields</th><th>Latest</th></tr></thead><tbody>${winRows}</tbody></table>` : "")
      + (rmaRows ? `<p class="fp-gl">Crop insurance dates, ${esc(here.county ? here.county.name : "this county")} (USDA RMA ${esc(String((here.rma.source || {}).year || ""))})</p>
          <table class="fp-y fp-dates"><thead><tr><th></th><th>Earliest</th><th>Final</th><th>Late planting to</th></tr></thead><tbody>${rmaRows}</tbody></table>
          <p class="fine">Insurance dates say when a crop is still insurable, not when it yields best: planting after the final date reduces the coverage, and after the late planting period ends it; before the earliest date a replanted crop gets no replant payment.</p>` : "");
    const dateCard = `<div class="card" id="fpDate"><div class="card-h"><h3>3. Target planting date</h3>${dateNote ? info(dateNote) : ""}</div>
        <div class="fp-row"><div class="fp-field" role="group" aria-label="Target planting date"><span>Target planting date${hay ? " <small>(hay: when growth starts in spring)</small>" : ""}</span>
          <span class="fp-md"><select data-fp="pm" aria-label="Month">${MONTHS.map((t, i) => `<option value="${i}" ${i === S.plant.m ? "selected" : ""}>${t}</option>`).join("")}</select><select data-fp="pd" aria-label="Day">${dayOpts(DIM[S.plant.m], S.plant.d)}</select></span></div></div>
        ${dTiles.length ? `<div class="stat-grid fp-dtiles">${dTiles.join("")}</div>` : ""}
        ${!aMain && here.win ? `<p class="fine">This app has no ${esc(org)} window for ${esc(c.name.toLowerCase())} in this ${((here.win.windows || {})[S.crop] || []).length ? "district" : "state"}; the crop insurance dates and your county agent can guide the date.</p>` : ""}
        ${S.plant.why === "table" && !hay && !c.season && !W.agrilife.some(a => !lateOf(a, refs)) ? `<p class="fine">No regular planting window is in this app for here yet: the date is the month of the FAO-56 stage lengths used (${esc(c.stageRow || "")}), a starting point only.</p>` : S.plant.why === "none" ? `<p class="fine">No planting window is in this app for this crop here: choose your usual date.</p>` : ""}
        ${C.list(allDates, allDates ? "Every window, insurance dates and sources" : "Sources")}
      </div>`;
    el.innerHTML = cropCard + waterCard + dateCard;
    drawTest();
  }
  // the soil test card, drawn into its own box: not while one of its fields has the focus (the soil or the weather arriving)
  function drawTest(force) {
    const v = view, el = v && v.el.querySelector("#fpTest");
    if (!el || !v.live()) return;
    if (!force && el.contains(document.activeElement) && document.activeElement.matches("input")) return;
    el.innerHTML = testCard(v, v.P.crops[S.crop]);
  }

  /* the soil test card: with a test, its numbers (the Texas A&M lab's tests: nitrate-N in 1 M KCl, P and K by Mehlich
     III); without, the plan uses none; the yield goal and the crop's own choices either way */
  function testCard(v, c) {
    const FT = v.here.fert, crop = S.crop;
    if (!FT && v.here.recipe) return recipeCard(v);
    if (!FT) return `<div class="card"><div class="card-h"><h3>4. Soil test and fertilizer</h3></div><p class="fine">Fertilizer from a soil test is worked out for Texas and the states whose land-grant guide is in this app so far. Elsewhere, your state's land-grant university soil lab gives recommendations with its tests.</p></div>`;
    if (F.tok !== v.tok) { F.v = {}; F.tok = v.tok; } // a soil test belongs to a field: a new place starts empty
    if (F.deep === "6-36" && crop !== "sunflower") F.deep = "6-24"; // 36 in is sunflower's only
    const inp = (k, label, step, ph, hint) => `<label>${label}<input type="number" inputmode="decimal" min="0" step="${step}" data-fp-f="${k}" value="${esc(F.v[k] ?? "")}"${ph ? ` placeholder="${esc(ph)}"` : ""}>${hint ? `<small class="fp-hint">${hint}</small>` : ""}</label>`;
    const sel = (k, label, opts) => `<label>${label}<select data-fp-f="${k}">${opts.map(([val, t]) => `<option value="${val}" ${String(F[k]) === String(val) ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
    const dg = goalDefault(crop, v.here, soilModel()), unit = GOAL_UNIT[crop];
    const extra = crop === "wheat" ? sel("wheat", "Wheat for", [["grain", "Grain only"], ["grazing", "Grazing and grain"]])
      : crop === "rice" ? sel("rice", "Rice variety height", [["short", "Short"], ["medium", "Medium height"], ["tall", "Tall"]])
      : crop === "alfalfa" ? sel("alf", "Stand", [["est", "Established stand"], ["new", "New stand (establishment)"]])
      : crop === "bermuda" ? inp("cuts", "Hay cuttings a season", 1, String((view && view.cuts) || 4)) : "";
    const about = `<p class="fine">Use the numbers on your soil test report, from a 0–6 in sample. The rates follow the Texas A&amp;M AgriLife Soil, Water and Forage Testing Laboratory's recommendations, made for its own tests: Mehlich III for P and K, nitrate-N in 1 M KCl.</p>
      <p class="fine">Without a soil test the plan can give nitrogen for the yield goal (with no credit for nitrate already in the soil) and only the most P and K the crop could need. A soil test from your county Extension office or the Texas A&amp;M soil lab costs little and pays back.${FT.source && FT.source.index ? ` <a href="${esc(FT.source.index)}" target="_blank" rel="noopener">Texas A&amp;M soil lab</a>` : ""}</p>
      ${GOAL_UNIT[crop] ? `<p class="fine">Yield goal: set it to what your field really makes; more N for a goal it cannot reach is wasted.</p>` : ""}
      ${S.irr && crop !== "rice" ? `<p class="fine">Irrigation water's nitrate: as nitrate-N (a report giving nitrate, NO₃, × 0.23 first). It is credited at 0.23 lb N an acre for each ppm and inch of this plan's typical irrigation, in full for water put on during the crop's growth; a pre-plant watering of 4 in or more counts for half or less.</p>` : ""}`;
    const goalHint = GOAL_UNIT[crop] && dg ? `Left empty: ${esc(String(dg.g))} ${esc(uTxt(unit))} (${esc(dg.from.replace(/ \(.*$/, "").replace(/^This /, "this "))}${crop === "bermuda" ? "" : dg.all ? ", all fields" : `, ${S.irr || crop === "rice" ? "irrigated" : "dryland"}`})` : "";
    return `<div class="card"><div class="card-h"><h3>4. Soil test and fertilizer</h3>${info(about)}</div>
      <div class="seg fp-test"><button type="button" data-fp-test="1" class="${F.has ? "on" : ""}" aria-pressed="${F.has}">I have a soil test</button><button type="button" data-fp-test="0" class="${!F.has ? "on" : ""}" aria-pressed="${!F.has}">No soil test</button></div>
      ${F.has ? `<div class="fp-row fp-test-in">
          ${inp("no3", "Nitrate-N, 0–6 in (ppm)", 0.1)}${inp("p", "Phosphorus P (ppm)", 1)}${inp("k", "Potassium K (ppm)", 1)}${inp("ph", "pH", 0.1)}${inp("zn", "Zinc, DTPA (ppm, if tested)", 0.01)}
          ${inp("no3d", "Nitrate-N deeper (ppm, if sampled)", 0.1)}${sel("deep", "Deeper sample", [["6-12", "6–12 in"], ["6-18", "6–18 in"], ["6-24", "6–24 in"], ...(crop === "sunflower" ? [["6-36", "6–36 in"]] : [])])}
          ${sel("method", "P and K test", [["m3", "Mehlich III (Texas A&M lab)"], ["other", "Another (Olsen, Bray, Mehlich 1…)"]])}</div>
        ${F.method === "other" ? `<p class="fp-hint"><b>Another lab's P or K test reads differently:</b> use that lab's own recommendation for P and K; nitrogen is still worked out.</p>` : ""}` : ""}
      <div class="fp-row">${GOAL_UNIT[crop] ? inp(`goal:${crop}`, `Yield goal (${uTxt(unit)})`, crop === "cotton" || crop === "bermuda" || crop === "alfalfa" ? 0.1 : 1, dg ? String(dg.g) : "", goalHint) : ""}${extra}
        ${S.irr && crop !== "rice" ? inp("wno3", "Nitrate-N in the irrigation water (ppm, if tested)", 0.1) : ""}</div>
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
    const { P, soil, cn, all } = compute(), rice = S.crop === "rice", irrd = S.irr || rice, name = cropShort(S.crop);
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
    v.irrIn = irrd ? net / sys.ea / 25.4 : null; // inches pumped in a typical year: the cotton N calculator's irrigation water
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
    if (P.cut) v.cuts = crit.filter(x => /cutting \d+/.test(x.name) && (x.rank || 1) === 1).length || null; // the fertilizer card's default cuttings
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
    // the share of the crop's water the rain and the stored soil water meet in the typical season: the headline's colour
    const met = irrd ? (etc > 0 ? (100 * (used + soilUse)) / etc : null) : shareT, wc = !ok(met) ? 0 : met >= 75 ? 1 : met >= 50 ? 2 : met >= 25 ? 3 : 4;
    const head = rice ? `Add about ${dep(net)} of water` : S.irr ? `Irrigation: about ${dep(net)}` : `Rain meets about ${pctTxt(shareT)}`;
    el.innerHTML = `<div class="risk-card fp-hero w${wc}"><div class="eyebrow">Water for ${esc(name.toLowerCase())} · ${y0}–${y1}, ${all.length} seasons</div>
        <div class="risk-level">${head}</div><p class="risk-text" data-nofold>${sentence}</p></div>
      <div class="card fp-ans"><div class="card-h"><h3>How the water adds up</h3></div>
        <div class="stat-grid">${tiles.join("")}</div>
        <details class="fp-more fp-fold" ${keep("waterHow")}><summary>How it is worked out</summary><p class="fine">The crop's water use is its crop coefficient × grass reference ET, ${P.curve ? "the coefficient TexasET's for each day after planting (Texas A&amp;M AgriLife, Grower's Guide)" : `the coefficient FAO-56's by stage, the mid and late values adjusted to the wind${v.w.src === "gridmet" ? " and dryness" : " (NASA POWER gives no daily minimum humidity, so not to the dryness)"} of each season here`}, and FAO-56's day-by-day water balance of the root zone, run on each of the ${all.length} seasons ${y0}–${y1} with ${esc(wxName(v.w))} weather. Rain runs off by the SCS curve number${cn ? ` (${cn}: TR-55, ${HAY.has(S.crop) ? "pasture or hay, good" : "row crops, straight row, good"}, soil group ${soil.group})` : " (none: a rice field holds its water)"}; what soaks in fills the root zone, then the soil below it down to the deepest roots (here ${UN.fmt("depth", Math.min(P.zr[1] * 100, soil.depth), 0)} irrigated${P.zrMax && ok(P.zrMax[1]) ? `, ${UN.fmt("depth", Math.min(P.zrMax[1] * 100, soil.depth), 0)} dryland, where roots go deeper` : ""}), and drains away below that. Irrigated, the root zone is refilled whenever the crop has used ${Math.round(P.p * 100)}% (adjusted daily) of the water it can reach; that is the net irrigation, and pumped = net ÷ the system's efficiency. Soil water at planting: ${esc((START.find(s => s[0] === S.start) || START[1])[1].toLowerCase())}. ${soil.ok ? `Soil: ${esc(soil.name)}, the soil survey's dominant soil here${soil.awcAssumed ? " (no available water in the survey: a loam's 0.15 in/in assumed)" : ""}.` : `Soil: ${esc(soil.why)}; a loam's available water (0.15 in/in) and 2 m depth assumed.`} Crop values: ${esc(srcList(P.src))}. ${S.crop === "rice" ? "<b>Rice:</b> the flood itself (filling the field, seepage and percolation) is not included; this is the crop's own water use only." : ""} ${HAY.has(S.crop) ? "<b>Hay:</b> the crop factors are FAO-56's averages over cuttings; the water use right after each cutting is lower." : ""}</p></details>
      </div>
      ${Wx.card("fpMonths", `Water by month, typical year`, 220, { file: `fieldplan_${S.crop}_months`, x: "Month", sub, table: () => ({ header: ["Month", `Crop water use (${UN.sym("precip")})`, `Rain used (${UN.sym("precip")})`, `Irrigation, net (${UN.sym("precip")})`], rows: months.map((m, i) => [MONTHS[m], depN(mEtc[i]), depN(mUse[i]), depN(mIrr[i])]) }),
        foot: `The median of each month over the ${all.length} seasons; the irrigation is net (pumped is more).` })}
      <div class="card"><div class="card-h"><h3>When water matters most</h3></div>
        ${bar}
        <div class="fp-leg"><span><i class="fp-st s0"></i>Start</span><span><i class="fp-st s1"></i>Growing</span><span><i class="fp-st s2"></i>Full cover</span><span><i class="fp-st s3"></i>Ripening</span><span><b class="fp-cr"></b>Most sensitive</span>${crit.some(x => x.rank > 1) ? '<span><b class="fp-cr r2"></b>Also sensitive</span>' : ""}</div>
        ${crit.length ? `<table class="fp-y fp-crit"><thead><tr><th>Sensitive to drought (most sensitive in bold)</th><th>Dates</th><th>Typical year</th></tr></thead><tbody>${critRows}</tbody></table>` : `<p class="fine">No critical stage is listed for this crop in the table.</p>`}
        <details class="fp-more fp-fold" ${keep("why")}><summary>Why these stages, and their dates</summary>
        ${crit.length ? `<p class="fine">${[...new Map(crit.map(x => [x.name.replace(/ \(cutting \d+\)$/, ""), x.why])).entries()].filter(([, w]) => w).map(([nm, w]) => `<b>${esc(nm)}:</b> ${esc(w)}`).join(" ")}</p>` : ""}
        ${(P.critical || []).filter(x => x.afterSeeding).map(x => `<p class="fine"><b>${esc(x.name)}:</b> the first ${x.afterSeeding[1]} days after seeding a new stand. ${esc(x.why || "")}</p>`).join("")}
        ${ok(P.anchored) ? `<p class="fine">Winter wheat: the season ends near ${mdText(P.season.harvest)} (${esc(P.season.region || "")}); a later planting shortens its winter stage, down to 30 days for a planting after early February.</p>` : ""}
        ${P.cut ? `<p class="fine">The hay season here: green-up ${md(plantDay)} to ${md(dOf(n - 1))}${P.hayLocal ? ", this place's typical last spring and first fall freeze" : ", the crop table's central Texas dates (this place's freezes are not read yet, or most years have none)"}; a cutting every ${P.cut.every} days from day ${P.cut.first} after green-up, the last about ${n - 1 - P.cut.last} days before the end.</p>` : ""}
        <p class="fine">${P.curve ? `Season length from TexasET's crop curve (${n} days to harvest), with FAO-56's four stages (${esc(P.stageRow || "")}) fitted to it: ${L.join(", ")} days.` : `Stages from FAO-56 Table 11 (${esc(P.stageRow || "the row used")}): ${L.join(", ")} days; ${n} days from planting to harvest.`} Real stages move with the variety, the weather and the planting date: check the crop in the field. Critical stages: ${esc(srcList([...new Set(crit.flatMap(x => x.src || []))]))}.</p>
        </details>
      </div>
      ${Wx.card("fpSeasons", "Irrigation needed, season by season", 200, { file: `fieldplan_${S.crop}_seasons`, x: "Season", sub, table: figTable,
        foot: `Each season planted on ${md(plantDay)}, ${y0}–${y1}: the net irrigation${S.irr ? ` (grey: pumped at ${Math.round(sys.ea * 100)}%)` : ""}; red, more than 8 seasons in 10 need.` })}`;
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


  /* ---------- fertilizer from a soil test (Texas: Texas A&M AgriLife's soil lab, SWFTL) ----------
     The lab's Soil Fertility Recommendation Calculator (2023; the same lines as its 2012 printed tables, with 0 at and
     above the critical level), from data/fieldplan/TX/swftl.json (tools/build_swftl.py):
       N = n0 − nSlope × 2 × nitrate-N (ppm, 0–6 in);  P2O5 = p0 − pSlope × P (ppm, Mehlich III);  K2O = k0 − kSlope × K;
     each 0 at or above its critical level and rounded down to 5 lb. Cotton N: AgriLife's Cotton N Calculator, 50 lb N a
     bale less 2 × nitrate (0–6 in), the deepest layer sampled (6–12 in × 2, 6–18 in × 4, 6–24 in × 6) and the
     irrigation water's nitrate (ppm × 0.23 × inches). The crop's row: the yield goal's (the nearest goal, or the range
     holding it), with the crop's own choices (wheat grazed or not, rice height, alfalfa stand, bermudagrass cuttings). */
  const F = { has: mem.ftHas !== false, method: "m3", wheat: "grain", rice: "medium", alf: "est", perCut: 2, deep: "6-24", v: {}, tok: null };
  const fv = k => { const x = F.v[k]; return x === "" || x === undefined || x === null || !Number.isFinite(+x) ? null : +x; };
  const floor5 = x => Math.max(0, Math.floor(x / 5 + 1e-9) * 5);
  const BU_LB = { corn: 56, sorghum: 56, wheat: 60, soybean: 60, rice: 45 }; // lb a bushel
  // the unit of a crop's yield goal in the lab's rows
  const GOAL_UNIT = { corn: "bu/A", sorghum: "lb/A", cotton: "bales/A", wheat: "bu/A", rice: "lb/A", alfalfa: "t/A a year", bermuda: "t/A a cutting" };
  // a yield in one unit to the lab's: bu ↔ lb by the crop's bushel weight, lint lb to 480 lb bales, tons to lb
  // the unit of a crop's yield goal: Texas's lab rows, else the state recipe's own (null: no goal)
  const goalUnitOf = (crop, here) => (here && here.fert ? GOAL_UNIT[crop] : here && here.recipe && here.recipe.crops && here.recipe.crops[crop] ? here.recipe.crops[crop].goalUnit || null : GOAL_UNIT[crop]);
  function toGoal(crop, v, unit, want = GOAL_UNIT[crop]) {
    if (!ok(v)) return null;
    const u = String(unit || "").toLowerCase();
    if (!want) return null;
    const lb = /bale/.test(u) ? v * 480 : /\bbu/.test(u) ? (BU_LB[crop] ? v * BU_LB[crop] : null) : /ton/.test(u) ? v * 2000 : /\blb|lbs/.test(u) ? v : /aum/.test(u) ? null : null;
    if (lb === null) return null;
    return want === "bu/A" ? (BU_LB[crop] ? lb / BU_LB[crop] : null) : want === "bales/A" ? lb / 480 : want === "lb/A" ? lb : want === "t/A a cutting" ? lb / 2000 / cutsNow() : lb / 2000;
  }
  // the default yield goal: this soil's (soil survey) or NASS's, dryland or irrigated as chosen, in the goal's unit
  function goalDefault(crop, here, soil) {
    const want = goalUnitOf(crop, here);
    if (!want) return null;
    // bermudagrass hay in Texas: NASS's hay yields take in unfertilized meadows, and the soil survey's are AUM: the lab's 2 t a cutting
    if (crop === "bermuda" && here && here.fert) return { g: 2, from: "the lab's middle row (2 t a cutting)" };
    const rows = yieldsHere(crop, here, soil); // [label, dryland, irrigated, all fields, unit]
    // the plan's own water (rice is always irrigated) from the nearest row that has it, before any all-fields average
    for (const all of [false, true]) for (const r of rows) {
      const v = all ? r[3] : S.irr || crop === "rice" ? r[2] : r[1];
      const g = toGoal(crop, v, r[4], want);
      // a soil the survey gives no yield (0, e.g. Udorthents) falls through to NASS
      if (ok(g) && g > 0) return { g: crop === "cotton" || crop === "bermuda" || crop === "alfalfa" ? Math.round(g * 10) / 10 : Math.round(g), from: r[0], all };
    }
    return null;
  }
  // the lab's rows for a crop, with their parameters [n0, nSlope, pCrit, p0, pSlope, kCrit, k0, kSlope]
  function labRows(FT, crop) {
    const key = FT && FT.keys && FT.keys[crop], cf = FT && FT.calculator && FT.calculator.formulas && FT.calculator.formulas.recommendations;
    if (!key || !cf || !cf.params) return null;
    const [group, prefix] = key.N, pars = cf.params[group] || {}, tab = ((FT.tables.N || {})[group] || { rows: [] }).rows;
    const rows = tab.filter(r => String(r.crop).startsWith(prefix)).map(r => ({ ...r, par: pars[r.crop], goal: num(r.goal), cuttings: num(r.cuttings), range: r.range }));
    return { key, rows: rows.filter(r => r.par || r.text) };
  }
  // the hay cuttings a season: as typed for this place, else the water plan's season here, else 4
  const cutsNow = () => clamp(Math.round(fv("cuts") || (view && view.cuts) || 4), 1, 7);
  function pickRow(crop, L, goal) {
    const rs = L.rows, V = L.key.variants || {}, near = list => list.slice().sort((a, b) => Math.abs(a.goal - goal) - Math.abs(b.goal - goal) || b.goal - a.goal)[0];
    /* a range row ([lo, hi]; null = open: "<6,000" or ">10,000") holding the goal, else the nearest; with no goal the
       middle one, by its lower bound */
    const lo = r => (r.range[0] === null ? -Infinity : r.range[0]), hi = r => (r.range[1] === null ? Infinity : r.range[1]);
    const holds = r => (r.range[0] === null ? goal < hi(r) : r.range[1] === null ? goal > lo(r) : goal >= lo(r) && goal <= hi(r));
    const mid = r => (r.range[0] === null ? r.range[1] : r.range[1] === null ? r.range[0] : (r.range[0] + r.range[1]) / 2);
    const inRange = list => { const s = list.slice().sort((a, b) => lo(a) - lo(b)); return !ok(goal) ? s[Math.floor((s.length - 1) / 2)] : s.find(holds) || s.slice().sort((a, b) => Math.abs(mid(a) - goal) - Math.abs(mid(b) - goal))[0]; };
    if (crop === "wheat") { const v = F.wheat === "grazing" ? V.grazing : V.grain; return inRange(rs.filter(r => r.range && r.crop.endsWith(v))); }
    if (crop === "rice") return inRange(rs.filter(r => r.range && r.crop.startsWith(V[F.rice] || V.medium)));
    if (crop === "peanut") return rs.find(r => r.crop === (S.irr ? V.irrigated : V.dryland)) || rs[0];
    if (crop === "alfalfa") return rs.find(r => r.crop === (F.alf === "new" ? (S.irr ? V.establishIrrigated : V.establishDryland) : !S.irr ? V.dryland : ok(goal) && goal >= 8 ? V.irrigated8to12 : V.irrigated6)) || rs[0];
    if (crop === "bermuda") {
      const cuts = cutsNow(), list = rs.filter(r => r.cuttings === cuts && ok(r.goal)), t = ok(goal) ? goal : F.perCut;
      return list.length ? list.slice().sort((a, b) => Math.abs(a.goal - t) - Math.abs(b.goal - t) || b.goal - a.goal)[0] : rs[0];
    }
    const g = rs.filter(r => ok(r.goal)).sort((a, b) => a.goal - b.goal);
    return g.length && ok(goal) ? near(g) : g[Math.floor((g.length - 1) / 2)] || rs[0];
  }
  // the recommendation: { row, N, P, K, notes, maxP, maxK } in lb an acre
  function fertilize(FT, crop, here) {
    const L = labRows(FT, crop);
    if (!L || !L.rows.length) return null;
    const unitGoal = fv(`goal:${crop}`), dflt = goalDefault(crop, here, soilModel()), goal = ok(unitGoal) ? unitGoal : dflt ? dflt.g : null;
    const row = pickRow(crop, L, goal);
    if (!row) return null;
    const gs = L.rows.map(r => r.goal).filter(ok), top = gs.length ? Math.max(...gs) : null, bottom = gs.length ? Math.min(...gs) : null;
    const out = { row, goal: ok(goal) ? goal : row.goal, goalFrom: ok(unitGoal) ? "you" : dflt ? dflt.from : ok(row.goal) ? "the lab's middle row" : null, notes: [], credits: [],
      beyond: crop !== "bermuda" && ok(goal) && ok(top) && (goal > top || goal < bottom) ? `${goal > top ? "above the lab's highest row" : "below the lab's lowest row"}, ${fmt(goal > top ? top : bottom, Number.isInteger(goal > top ? top : bottom) ? 0 : 1)}; that row is used${crop === "cotton" ? " for P and K" : ""}` : null };
    const has = F.has, no3 = has ? fv("no3") || 0 : 0, P = has && F.method === "m3" ? fv("p") : null, K = has && F.method === "m3" ? fv("k") : null;
    if (row.text) out.nText = row.text; // rice: the lab gives no N, only "Follow the Texas Rice Production Guidelines"
    if (!row.par) return out;
    const [n0, nSlope, pCrit, p0, pSlope, kCrit, k0, kSlope] = row.par;
    /* nitrate below 6 in (ppm × the layer's inches ÷ 3: 6–12 × 2, 6–18 × 4, 6–24 × 6, 6–36 × 10), credited in full to 24 in
       (36 in for sunflower), and the irrigation water's (ppm × 0.23 × inches, the plan's typical pumped irrigation):
       AgriLife's Cotton N Calculator and its cotton, wheat and sorghum guides (n_guidance.json) */
    const more = (() => {
      const deep = has ? fv("no3d") : null, depthF = { "6-12": 2, "6-18": 4, "6-24": 6, "6-36": 10 }[F.deep] || 6;
      const w = S.irr && crop !== "rice" ? fv("wno3") : null, inches = S.irr && view && view.irrIn ? view.irrIn : null;
      const c1 = ok(deep) && (F.deep !== "6-36" || crop === "sunflower") ? deep * depthF : 0, c2 = ok(w) && ok(inches) ? w * 0.23 * inches : 0;
      return { lb: c1 + c2, list: [["deeper", c1, ok(deep) ? `${fmt(deep, 1)} ppm at ${F.deep.replace("-", "–")} in × ${depthF}` : null], ["water", c2, ok(w) && ok(inches) ? `${fmt(w, 1)} ppm × 0.23 × ${fmt(inches, 1)} in` : null]], waterWait: ok(w) && !ok(inches) };
    })();
    out.waterWait = more.waterWait;
    if (crop === "cotton") { // AgriLife's Cotton N Calculator
      const bales = ok(goal) ? goal : row.goal, need = 50 * bales;
      out.N = floor5(need - 2 * no3 - more.lb);
      out.credits = [["need", need, `${fmt(bales, 1)} bales × 50 lb`], ["0–6 in", 2 * no3], ...more.list].filter(x => x[0] === "need" || x[1] > 0);
      out.nFrom = "cotton";
    } else if (!out.nText) {
      out.N = floor5(n0 - nSlope * 2 * no3 - more.lb);
      out.credits = [["0–6 in", nSlope * 2 * no3], ...more.list].filter(x => x[1] > 0);
      const extra = /additional (\d+) lbs?\/A of nitrogen for each subsequent/i.exec(row.comment || "");
      if (crop === "bermuda" && extra && row.cuttings > 1) { out.nFirst = out.N; out.nEach = +extra[1]; out.N = out.N + out.nEach * (row.cuttings - 1); }
    }
    out.maxP = floor5(p0); out.maxK = floor5(k0); out.pCrit = pCrit; out.kCrit = kCrit;
    out.P = ok(P) ? (P >= pCrit ? 0 : floor5(p0 - pSlope * P)) : null;
    out.K = ok(K) ? (K >= kCrit ? 0 : floor5(k0 - kSlope * K)) : null;
    return out;
  }


  /* ---------- a state's own guide (data/fieldplan/<ST>/fert_recipe.json, tools/fieldplan_states/<st>.py) ----------
     Its formulas are strings in a small expression language, the same as the checker the data was tested with
     (fert_eval.py): numbers, variables, + - * / ^, comparisons, && || !, a ? b : c, min, max, abs, round, floor, ceil,
     clamp, step, has(name). Parsed here, never run as code. A missing input makes a formula null unless has() guards it. */
  const EXPR = (() => {
    const TOK = /\s*(?:(\d+\.\d*|\.\d+|\d+)|([A-Za-z_][A-Za-z_0-9]*)|(<=|>=|==|!=|&&|\|\||[-+*/^()<>!?:,]))/y;
    function tokens(s) {
      const out = [];
      TOK.lastIndex = 0;
      while (TOK.lastIndex < s.length) {
        const at = TOK.lastIndex, m = TOK.exec(s);
        if (!m || TOK.lastIndex === at) { if (!s.slice(at).trim()) break; throw new Error(`bad formula near "${s.slice(at, at + 10)}"`); }
        out.push(m[1] ? ["n", +m[1]] : m[2] ? ["v", m[2]] : ["o", m[3]]);
      }
      return out;
    }
    function parse(s) {
      const t = tokens(s);
      let i = 0;
      const peek = () => t[i] || [null, null], take = op => { const x = t[i++] || [null, null]; if (op !== undefined && x[1] !== op) throw new Error(`expected ${op}`); return x; };
      const bin = (next, ops) => () => { let a = next(); while (peek()[0] === "o" && ops.includes(peek()[1])) { const op = take()[1]; a = [op, a, next()]; } return a; };
      let ternary;
      const atom = () => {
        const [k, v] = take();
        if (k === "n") return ["num", v];
        if (k === "o" && v === "(") { const e = ternary(); take(")"); return e; }
        if (k === "v") {
          if (peek()[1] === "(") { take("("); const args = []; if (peek()[1] !== ")") { args.push(ternary()); while (peek()[1] === ",") { take(","); args.push(ternary()); } } take(")"); return ["call", v, args]; }
          return ["var", v];
        }
        throw new Error(`unexpected ${v}`);
      };
      let unary;
      const power = () => { const a = atom(); if (peek()[1] === "^") { take(); return ["^", a, unary()]; } return a; };
      unary = () => { const [k, v] = peek(); if (k === "o" && (v === "-" || v === "!")) { take(); return [`u${v}`, unary()]; } return power(); };
      const mul = bin(unary, ["*", "/"]), add = bin(mul, ["+", "-"]), cmp = bin(add, ["<", "<=", ">", ">="]), eq = bin(cmp, ["==", "!="]), and = bin(eq, ["&&"]), or = bin(and, ["||"]);
      ternary = () => { const c = or(); if (peek()[1] === "?") { take("?"); const a = ternary(); take(":"); const b = ternary(); return ["?:", c, a, b]; } return c; };
      const e = ternary();
      if (i !== t.length) throw new Error("trailing tokens");
      return e;
    }
    const FN = { min: Math.min, max: Math.max, abs: Math.abs, round: x => Math.floor(x + 0.5), floor: Math.floor, ceil: Math.ceil, clamp: (x, a, b) => Math.max(a, Math.min(b, x)), step: (x, n) => Math.floor(x / n + 1e-9) * n };
    const has = v => v !== null && v !== undefined;
    let T = null; // when given: the names read, and the has() checks that found nothing, on the path taken
    function ev(e, env) {
      const k = e[0];
      if (k === "num") return e[1];
      if (k === "var") { if (!Object.prototype.hasOwnProperty.call(env, e[1])) throw new Error(`unknown variable ${e[1]}`); if (T) { T.read.add(e[1]); if (!has(env[e[1]])) T.miss.add(e[1]); } return env[e[1]]; }
      if (k === "call") {
        if (e[1] === "has") { const n = e[2][0][1], h = has(env[n]); if (!h && T) { T.miss.add(n); T.read.add(n); } return h ? 1 : 0; }
        if (!FN[e[1]]) throw new Error(`unknown function ${e[1]}`);
        const a = e[2].map(x => ev(x, env));
        if (a.some(x => !has(x))) return null;
        const r = FN[e[1]](...a);
        return Number.isFinite(r) ? r : null;
      }
      if (k === "?:") { const c = ev(e[1], env); return !has(c) ? null : c ? ev(e[2], env) : ev(e[3], env); }
      if (k === "u-" || k === "u!") { const a = ev(e[1], env); return !has(a) ? null : k === "u-" ? -a : +!a; }
      if (k === "&&" || k === "||") { const a = ev(e[1], env); if (!has(a)) return null; if (k === "&&" && !a) return 0; if (k === "||" && a) return 1; const b = ev(e[2], env); return !has(b) ? null : +!!b; }
      const a = ev(e[1], env), b = ev(e[2], env);
      if (!has(a) || !has(b)) return null;
      const r = { "+": a + b, "-": a - b, "*": a * b, "/": a / b, "^": a ** b, "<": +(a < b), "<=": +(a <= b), ">": +(a > b), ">=": +(a >= b), "==": +(a === b), "!=": +(a !== b) }[k];
      return Number.isFinite(r) ? r : null;
    }
    const cache = new Map();
    return (s, env, trk) => { if (!cache.has(s)) cache.set(s, parse(s)); T = trk || null; try { return ev(cache.get(s), env); } finally { T = null; } };
  })();
  // the farmer's inputs (as typed, F.v["i:<key>"]) and choices (F.v["c:<key>"]) for a recipe, and the goal
  const rInput = k => fv(`i:${k}`);
  // a choice's option by id, else the one the recipe marks "default": true, else the first
  const optOf = (ch, id) => ch.options.find(o => o.id === id) || ch.options.find(o => o.default) || ch.options[0];
  const rChoice = (R, ch) => optOf(ch, F.v[`c:${ch.key}`]);
  /* a crop's results by the state's recipe, from given = { goal, irrigated, <input key>: typed value, <choice key>: option
     id }: { out: {name: lb or null}, specs, miss: {name: [empty inputs its has() checks met]}, err }. The same steps as
     tools/fert_eval.py run(). */
  function recipeRun(R, crop, given) {
    const c = R.crops[crop], env = { goal: ok(given.goal) ? given.goal : null, irrigated: given.irrigated ? 1 : 0 }, out = {}, miss = {};
    // a var's or output's value, noting the empty inputs it fell back on (its own has() checks and those of what it read)
    const track = (k, f) => { const t = { read: new Set(), miss: new Set() }, v = EXPR(f, env, t); t.read.forEach(n => (miss[n] || []).forEach(x => t.miss.add(x))); miss[k] = [...t.miss]; return v; };
    try {
      (R.inputs || []).forEach(inp => {
        let x = num(given[inp.key]);
        if (ok(x) && inp.convert) x = EXPR(inp.convert, { ...env, x });
        env[inp.key] = ok(x) ? x : null;
      });
      (R.choices || []).forEach(ch => { env[ch.key] = +optOf(ch, given[ch.key]).value; });
      Object.entries(c.vars || {}).forEach(([k, f]) => { env[k] = track(k, f); });
      Object.entries(c.outputs || {}).forEach(([k, spec]) => {
        let v = track(k, spec.f);
        if (ok(v)) { v = Math.max(0, v); const r = spec.round ?? R.round; if (r) v = Math.floor(v / r + 1e-9) * r; } else v = null;
        out[k] = v; env[k] = v;
      });
      return { out, specs: c.outputs, env, miss };
    } catch (e) { console.warn("field plan: recipe", R.state, crop, e); return { out, specs: c.outputs || {}, err: e.message || String(e) }; }
  }
  // the farmer's: the typed inputs (none without a soil test), the choices, irrigated or not
  function runRecipe(R, crop, goal) {
    const given = { goal, irrigated: S.irr };
    (R.inputs || []).forEach(inp => { given[inp.key] = F.has ? rInput(inp.key) : null; });
    (R.choices || []).forEach(ch => { given[ch.key] = rChoice(R, ch).id; });
    return { ...recipeRun(R, crop, given), given };
  }
  /* whether an empty input changes a result: the rule run again with it set to each value the guide's own examples
     (the recipe's checks) give it; an input none of them changes is not named on the tile (an "or" its other side
     decided, a maintenance rate that ignores it). With no example values, it is taken to matter. */
  function matters(R, crop, res, k, input) {
    const vals = [...new Set((R.checks || []).map(ck => ck.given && ck.given[input]).filter(x => ok(num(x))).map(Number))].slice(0, 8);
    if (!vals.length) return true;
    return vals.some(x => recipeRun(R, crop, { ...res.given, [input]: x }).out[k] !== res.out[k]);
  }
  // a recipe's own checks run through the app's evaluator (for testing in the browser: the same as tools/fert_eval.py)
  function checkRecipe(R) {
    return (R.checks || []).map(ck => { const got = recipeRun(R, ck.crop, ck.given).out; return Object.entries(ck.expect).map(([k, want]) => {
      const g = got[k], pass = (g === null || g === undefined) ? want === null : want !== null && Math.abs(g - want) <= (ck.tol ?? 0.5);
      return { crop: ck.crop, k, got: g, want, pass }; }); }).flat();
  }
  // does any of a crop's rates use the yield goal (else the card asks for none)
  const usesGoal = c => [...Object.values(c.vars || {}), ...Object.values(c.outputs || {}).map(o => o.f)].some(f => /\bgoal\b/.test(String(f)));
  // the soil test card for a state with its own guide: its inputs and choices as the guide names them
  function recipeCard(v) {
    const R = v.here.recipe, crop = S.crop, c = R.crops[crop];
    if (F.tok !== v.tok) { F.v = {}; F.tok = v.tok; }
    if (!c) return `<div class="card"><div class="card-h"><h3>4. Soil test and fertilizer</h3></div><p class="fine">${esc(R.org || "This state's guide")} in this app has no fertilizer rule for ${esc(cropShort(crop).toLowerCase())}; your state's soil lab gives one with its test.</p></div>`;
    const inp = i => `<label>${esc(i.label)}<input type="number" inputmode="decimal" min="0" step="any" data-fp-f="i:${esc(i.key)}" value="${esc(F.v[`i:${i.key}`] ?? "")}"></label>`;
    const sel = ch => { const sh = shortLabels(ch.options), on = rChoice(R, ch), i0 = ch.options.indexOf(on);
      return `<label>${esc(ch.label)}<select data-fp-f="c:${esc(ch.key)}">${ch.options.map((o, i) => `<option value="${esc(o.id)}" ${on.id === o.id ? "selected" : ""} title="${esc(o.label)}">${esc(sh[i])}</option>`).join("")}</select><small class="fp-hint" data-fp-full ${sh[i0] === on.label ? "hidden" : ""}>${esc(on.label)}</small></label>`; };
    const unit = usesGoal(c) ? c.goalUnit : null, dg = unit ? goalDefault(crop, v.here, soilModel()) : null, forCrop = x => !x.crops || x.crops.includes(crop); // an input or choice may name its crops
    const about = `<p class="fine">Use the numbers and the tests on your soil test report: the rates follow ${esc(R.guide || R.org || "the state's guide")}, made for its own tests.</p><p class="fine">Without a soil test the plan gives what ${esc(R.org || "the guide")} says to do without one, or the most the crop could need. A soil test from your state's soil lab is the basis of any fertilizer plan.</p>`;
    const goalHint = unit && dg ? `Left empty: ${esc(String(dg.g))} ${esc(uTxt(unit))} (${esc(dg.from.replace(/ \(.*$/, "").replace(/^This /, "this "))}${dg.all ? ", all fields" : `, ${S.irr || crop === "rice" ? "irrigated" : "dryland"}`})` : "";
    return `<div class="card"><div class="card-h"><h3>4. Soil test and fertilizer</h3>${info(about)}</div>
      ${R.org ? `<p class="fp-org">${esc(R.org)}</p>` : ""}
      <div class="seg fp-test"><button type="button" data-fp-test="1" class="${F.has ? "on" : ""}" aria-pressed="${F.has}">I have a soil test</button><button type="button" data-fp-test="0" class="${!F.has ? "on" : ""}" aria-pressed="${!F.has}">No soil test</button></div>
      ${F.has ? `<div class="fp-row fp-test-in">${(R.inputs || []).filter(forCrop).map(inp).join("")}</div>` : ""}
      <div class="fp-row">${unit ? `<label>${esc(c.goalLabel || "Yield goal")} (${esc(uTxt(unit))})<input type="number" inputmode="decimal" min="0" step="any" data-fp-f="goal:${crop}" value="${esc(F.v[`goal:${crop}`] ?? "")}" placeholder="${dg ? esc(String(dg.g)) : ""}">${goalHint ? `<small class="fp-hint">${goalHint}</small>` : ""}</label>` : ""}${(R.choices || []).filter(forCrop).map(sel).join("")}</div>
      ${unit && c.goalNote ? `<p class="fp-hint">${esc(c.goalNote)}</p>` : ""}
    </div>`;
  }
  function drawFertRecipe(v, el) {
    const R = v.here.recipe, crop = S.crop, c = R.crops[crop], name = cropShort(crop);
    if (!c) { el.innerHTML = ""; drawBuy(null); return; }
    const unit = usesGoal(c) ? c.goalUnit : null, typed = fv(`goal:${crop}`), dg = goalDefault(crop, v.here, soilModel()), goal = ok(typed) ? typed : dg ? dg.g : null;
    const res = runRecipe(R, crop, goal), refs = R.refs || {}, C = citer(refs);
    const lb = x => UN.as("massArea", x, "lb/ac", 0);
    // "I have a soil test" with nothing typed yet gives the guide's no-test rates: say so
    // the soil test values this crop's card shows ("optional" inputs, such as a deeper sample or the irrigation water, are not)
    const tests = (R.inputs || []).filter(i => !i.optional && (!i.crops || i.crops.includes(crop)));
    const fromTest = F.has && tests.some(i => ok(rInput(i.key)));
    const stat = (k, val, sub) => `<div class="stat"><div class="k">${k}</div><div class="v">${val}</div>${sub ? `<div class="s">${sub}</div>` : ""}</div>`;
    // an output that fell back on an empty input (the guide's rate without it) names that input
    const short = k => { const i = (R.inputs || []).find(q => q.key === k); const t = (i ? i.label : k).split(/[(:]/)[0].trim().replace(/,$/, ""); return /^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t; };
    // does a result read a soil test value (its formula, or the crop's helper values, names one)
    const vText = Object.values(c.vars || {}).join(" "), readsTest = spec => tests.some(i => new RegExp(`\\b${i.key}\\b`).test(`${spec.f} ${vText}`));
    /* a result's line says only what is out of the ordinary (the headline says whether the soil test was used): an empty
       result, none needed at this level, a rate that reads no soil test value, or one that went without an input */
    const subOf = (k, spec, x) => {
      if (!ok(x)) return unit && !ok(goal) && /\bgoal\b/.test(`${spec.f} ${vText}`) ? `needs a ${esc((c.goalLabel || "yield goal").toLowerCase())}` : "needs the soil test's value";
      if (spec.crit && x === 0) return "none needed at this soil test level";
      if (!fromTest) return "";
      if (!readsTest(spec)) return "the guide's rate";
      const miss = ((res.miss || {})[k] || []).filter(n => tests.some(i => i.key === n) && matters(R, crop, res, k, n));
      return miss.length ? `no ${esc(short(miss[0]))} entered: the rate without it` : "";
    };
    const subs = t => String(t).replace(/P2O5/g, "P₂O₅").replace(/K2O/g, "K₂O"); // the guides' plain-text formulas, written with subscripts
    const tiles = Object.entries(res.specs).map(([k, spec]) => { const x = res.out[k], sb = subOf(k, spec, x); return stat(esc(subs(spec.label || k)), ok(x) ? (x > 0 ? lb(x) : "none") : "—", `${sb ? `<b>${sb}</b>` : ""}${C.cite(spec.src)}${spec.nonState ? " <small>(another state's guide)</small>" : ""}`); });
    const works = Object.entries(res.specs).filter(([, sp]) => sp.where).map(([k2, sp]) => `<li><b>${esc(subs(sp.label || k2))}:</b> ${esc(sp.where)}${C.cite(sp.src)}</li>`);
    // a result named by its label's first words ("Sulfur (S), sulfate, up to" -> sulfur); "up to" in a label marks an upper bound
    const word = spec => (spec.label || "").split(/\s*[(,]/)[0].trim().toLowerCase() || "?", upTo = spec => /\bup to\b/i.test((spec && spec.label) || "");
    const steps = [...new Set(Object.values(res.specs).map(sp => sp.round ?? R.round ?? 1))], rnd = steps.length === 1 ? `to ${steps[0]} lb` : `(most to ${R.round || 1} lb; ${Object.entries(res.specs).filter(([, sp]) => (sp.round ?? R.round ?? 1) !== (R.round || 1)).map(([, sp]) => `${esc(word(sp))} to ${sp.round ?? 1} lb`).join(", ")})`;
    const how = [...(c.notes || []), ...((R.timing || {})[crop] || [])].map(t => `${esc(t.text)}${C.cite(t.src)}${t.nonState ? " <small>(another state's guide)</small>" : ""}`);
    const warn = (R.cautions || []).filter(x => !x.crops || x.crops.includes(crop)).map(t => `${esc(t.text)}${C.cite(t.src)}`);
    // the headline: N (with any fall N), P₂O₅ and K₂O; the goal and the soil test's use under it
    const o0 = res.out || {}, HL = [["N", "N"], ["P2O5", "P₂O₅"], ["K2O", "K₂O"]].filter(([k]) => res.specs[k] || (k === "N" && res.specs.Nfall))
      .map(([k, t]) => [t, k === "N" ? (ok(o0.N) || ok(o0.Nfall) ? (ok(o0.N) ? o0.N : 0) + (ok(o0.Nfall) ? o0.Nfall : 0) : null) : ok(o0[k]) ? o0[k] : null, k !== "N" && (!fromTest || upTo(res.specs[k]))]);
    const heroSub = `${unit && ok(goal) ? `At a ${esc((c.goalLabel || "yield goal").toLowerCase())} of ${fmt(goal, goal < 10 ? 1 : 0)} ${esc(uTxt(unit))}${!ok(typed) && dg && dg.all && S.irr ? " (the all-fields average here, mostly dryland: set your irrigated goal above)" : ""}. ` : ""}${fromTest ? "From your soil test values." : F.has ? "No soil test values entered yet: the guide's rates without a test." : "No soil test: the guide's rates without one."}`;
    el.innerHTML = `${fertHero(name, HL, heroSub, fromTest)}<div class="card fp-ans"><div class="card-h"><h3>Each nutrient</h3></div>
        ${res.err ? `<p class="fine">This state's rule could not be worked out (${esc(res.err)}).</p>` : ""}
        <div class="stat-grid">${tiles.join("")}</div>
        ${foldHow(how, warn)}
        ${C.list(`<p class="fine">Rates in pounds an acre, rounded down ${rnd}, by ${esc(R.guide || R.org || "the state's guide")}${R.org ? ` (${esc(R.org)})` : ""}. A planning figure: your soil lab's own recommendation and your county Extension agent come first.</p>${works.length ? `<p class="fp-gl">How each rate is worked out</p><ul class="fp-list">${works.join("")}</ul>` : ""}`)}
      </div>`;
    const o = res.out || {};
    const num0 = x => (ok(x) && x > 0 ? x : 0), limeK = ["Lime", "lime"].find(k => ok(o[k])), phv = rInput("ph");
    drawBuy(res.err ? null : { N: num0(o.N) + num0(o.Nfall), P: num0(o.P2O5), K: num0(o.K2O), S: num0(o.S), Zn: num0(o.Zn), Mn: num0(o.Mn), B: num0(o.B), Ca: num0(o.Ca), Cl: num0(o.Cl),
      lime: limeK ? num0(o[limeK]) : 0, limeBasis: limeK && res.specs[limeK] ? `the guide's rate, ${String(res.specs[limeK].label || "").replace(/^Lime\s*/i, "").replace(/^\((.*)\)$/, "$1") || "as limestone"}` : "",
      upP: !fromTest, upK: !fromTest, peanut: crop === "peanut", phLow: !limeK && ok(phv) && phv < 5.8, phHigh: ok(phv) && phv >= 7.8 });
  }

  /* ---------- fertilizer to buy (#fpBuy) ----------
     The farmer ticks the products they use: common N, P and K products by grade and, where this field's answer asks
     for them, zinc, manganese, boron, sulfur, gypsum or lime. The card then gives each one's amount an acre and the
     nutrients it brings. The phosphate products' N and the sulfate products' S count first; two products ticked for one
     nutrient share it evenly. The cost calculator (folded) takes each product's rate (the amount shown, or the farmer's
     own), its price per lb, kg, ton, tonne or 50-lb bag, and the field's size; all kept on this device. */
  // [id, name, grade, group, % by weight of each nutrient (P as P2O5, K as K2O; lime: the guide's own basis)]
  const PRODUCTS = [
    ["urea", "Urea", "46-0-0", "N", { N: 46 }], ["nh3", "Anhydrous ammonia", "82-0-0", "N", { N: 82 }], ["uan32", "UAN solution, 32%", "32-0-0", "N", { N: 32 }],
    ["uan28", "UAN solution, 28%", "28-0-0", "N", { N: 28 }], ["an", "Ammonium nitrate", "34-0-0", "N", { N: 34 }], ["as", "Ammonium sulfate", "21-0-0-24S", "N", { N: 21, S: 24 }],
    ["dap", "Diammonium phosphate (DAP)", "18-46-0", "P", { N: 18, P: 46 }], ["map", "Monoammonium phosphate (MAP)", "11-52-0", "P", { N: 11, P: 52 }],
    ["tsp", "Triple superphosphate", "0-46-0", "P", { P: 46 }], ["app", "Ammonium polyphosphate, liquid", "10-34-0", "P", { N: 10, P: 34 }],
    ["mop", "Muriate of potash (potassium chloride)", "0-0-60", "K", { K: 60, Cl: 47 }], ["sop", "Potassium sulfate", "0-0-50-17S", "K", { K: 50, S: 17 }],
    ["znso4", "Zinc sulfate", "35.5% Zn, 17.5% S", "Zn", { Zn: 35.5, S: 17.5 }], ["mnso4", "Manganese sulfate", "32% Mn, 19% S", "Mn", { Mn: 32, S: 19 }],
    ["borate", "Sodium borate, granular", "15% B", "B", { B: 15 }], ["gypsum", "Gypsum (calcium sulfate)", "22% Ca, 17% S", "Ca", { Ca: 22, S: 17 }],
    ["sulfur", "Elemental sulfur", "90% S", "S", { S: 90 }], ["lime", "Agricultural limestone", "lime", "lime", { lime: 100 }],
  ];
  const GROUPS = [["N", "Nitrogen"], ["P", "Phosphate"], ["K", "Potash"], ["x", "Other, for this crop and soil"]];
  const NUTS = { N: "N", P: "P₂O₅", K: "K₂O", S: "S", Zn: "Zn", Mn: "Mn", B: "B", Ca: "Ca", Cl: "Cl", lime: "Lime" };
  const KG = 0.45359237, HA = 2.4710538, PER = { lb: 1, kg: 1 / KG, ton: 2000, tonne: 1000 / KG, bag50: 50 };
  const PER_NAME = { lb: "lb", kg: "kg", ton: "ton", tonne: "tonne", bag50: "50 lb bag" }; // a ton is 2,000 lb, a tonne 1,000 kg
  let buyNeed = null;
  const metric = () => !isIn();
  const money = x => `$${fmt(x, x < 100 ? 2 : 0)}`;
  const perArea = x => (metric() ? `${money(x * HA)}/ha` : `${money(x)}/ac`); // x: $ an acre
  const mass = lb => UN.as("massArea", lb, "lb/ac", 0);
  const pname = q => q[1].replace(/ \(.*$/, "");
  // the products offered: N, P and K always; the others where this field's answer asks for them
  const offered = need => PRODUCTS.filter(q => ["N", "P", "K"].includes(q[3]) || ({
    Zn: need.Zn > 0 || need.znLow, Mn: need.Mn > 0, B: need.B > 0, S: need.S > 0,
    Ca: need.Ca > 0 || need.S > 0 || need.peanut || need.phHigh, lime: need.lime > 0 || need.phLow })[q[3]]);
  const chosen = need => { const on = new Set(mem.sel || []); return offered(need).filter(q => on.has(q[0])); };
  /* each chosen product's amount (lb an acre, rounded to 5 lb, lime to 100 lb) and the nutrients they bring together:
     phosphate and potash first (their N, S and Cl counted), then the N still needed, the micronutrients, calcium,
     lime, and the S still needed (elemental sulfur, else gypsum when no calcium need set its amount) */
  function allocate(need, sel) {
    const amt = new Map(sel.map(q => [q[0], 0])), sup = {};
    const bring = (q, lb) => Object.entries(q[4]).forEach(([k, pc]) => { sup[k] = (sup[k] || 0) + (lb * pc) / 100; });
    const share = (g, key, total) => { const L = sel.filter(q => q[3] === g); if (!(total > 0) || !L.length) return; L.forEach(q => { const lb = total / L.length / (q[4][key] / 100); amt.set(q[0], amt.get(q[0]) + lb); bring(q, lb); }); };
    share("P", "P", need.P); share("K", "K", need.K);
    share("N", "N", Math.max(0, (need.N || 0) - (sup.N || 0)));
    share("Zn", "Zn", need.Zn); share("Mn", "Mn", need.Mn); share("B", "B", need.B); share("Ca", "Ca", need.Ca); share("lime", "lime", need.lime);
    const sLeft = Math.max(0, (need.S || 0) - (sup.S || 0));
    if (sLeft > 0) { if (sel.some(q => q[3] === "S")) share("S", "S", sLeft); else if (!(need.Ca > 0)) share("Ca", "S", sLeft); }
    const got = {};
    sel.forEach(q => { const r = q[3] === "lime" ? 100 : 5, lb = Math.round(amt.get(q[0]) / r) * r; amt.set(q[0], lb); Object.entries(q[4]).forEach(([k, pc]) => { got[k] = (got[k] || 0) + (lb * pc) / 100; }); });
    return { amt, got };
  }
  // the farmer's price of a product ($ per its unit) and rate (lb an acre), kept on this device; an old price per lb carries over
  const costOf = id => { const c = (mem.cost || {})[id]; if (c) return c; const old = num((mem.price || {})[id]); return ok(old) && old > 0 ? { p: old, u: "lb" } : { p: null, u: metric() ? "tonne" : "ton" }; };
  const priceLb = id => { const c = costOf(id), x = num(c.p); return ok(x) && x > 0 ? x / (PER[c.u] || 1) : null; };
  const rateOf = (id, rec) => { const x = num((mem.rate || {})[id]); return ok(x) && x >= 0 ? x : rec; };
  function drawBuy(need, force) {
    const v = view, el = v && v.el.querySelector("#fpBuy");
    if (!el || !v.live()) return;
    const prev = buyNeed;
    buyNeed = need && (["N", "P", "K", "S", "Zn", "Mn", "B", "Ca", "lime"].some(k => need[k] > 0) || need.phLow || need.phHigh) ? need : null;
    if (!buyNeed) { el.innerHTML = ""; return; }
    // a field of the card has the focus (typing a price): its numbers only, with the amounts on show
    if (!force && el.contains(document.activeElement) && document.activeElement.matches("input, select")) { if (prev && prev._amt && !buyNeed._amt) buyNeed._amt = prev._amt; buyNumbers(); return; }
    const off = offered(buyNeed), sel = chosen(buyNeed), on = new Set(sel.map(q => q[0]));
    const box = GROUPS.map(([g, title]) => { const L = off.filter(q => (g === "x" ? !["N", "P", "K"].includes(q[3]) : q[3] === g)); return L.length ? `<p class="fp-gl">${title}</p>${L.map(q => `<label class="fp-pick"><input type="checkbox" data-fp-sel="${q[0]}" ${on.has(q[0]) ? "checked" : ""}> ${esc(q[1])} <small>${esc(q[3] === "lime" ? (buyNeed.limeBasis || "the soil lab's rate") : q[2])}</small></label>`).join("")}` : ""; }).join("");
    const pick = `<details class="fp-msel" ${keep("buySel")}><summary>Fertilizers you use <small>${sel.length ? `(${sel.length} chosen)` : "(choose)"}</small></summary><div class="fp-msel-box">${box}</div></details>`;
    let body = `<p class="fine">Tick the fertilizers you use: the amounts to apply then show here.</p>`;
    if (sel.length) {
      const { amt, got } = allocate(buyNeed, sel);
      const cols = Object.keys(NUTS).filter(k => buyNeed[k] > 0 || (got[k] > 0 && k !== "Cl") || (k === "Cl" && buyNeed.Cl > 0));
      const ru = metric() ? "kg/ha" : "lb/ac", cell = (k, x) => (x > 0 ? fmt(metric() ? x * KG * HA : x, x < 10 && !metric() ? 1 : 0) : "—"); // numbers in the table's unit
      const rows = sel.map(q => { const lb = amt.get(q[0]);
        const noRate = !(lb > 0) && ((q[3] === "lime" && buyNeed.phLow) || (q[3] === "Ca" && !(buyNeed.Ca > 0) && !(buyNeed.S > 0)) || (q[3] === "Zn" && !(buyNeed.Zn > 0)));
        return `<tr><td>${esc(pname(q))} <small>${esc(q[3] === "lime" ? "" : q[2])}</small></td><td><b>${lb > 0 ? cell("x", lb) : noRate ? "your lab's rate" : "not needed"}</b></td>${cols.map(k => `<td>${cell(k, (lb * (q[4][k] || 0)) / 100)}</td>`).join("")}</tr>`; }).join("");
      const up = buyNeed.upP || buyNeed.upK;
      const left = ["N", "P", "K"].filter(k => buyNeed[k] > 0 && (got[k] || 0) < buyNeed[k] * 0.9).map(k => `${{ N: "nitrogen", P: "phosphate", K: "potash" }[k]} (${mass(buyNeed[k] - (got[k] || 0))} more)`);
      const notes = [sel.some(q => sel.filter(r => r[3] === q[3]).length > 1) ? "Two products ticked for one nutrient share it evenly." : "",
        sel.some(q => q[4].N && q[3] !== "N") && sel.some(q => q[3] === "N") ? "The phosphate product's nitrogen is counted first." : "",
        up ? "With no soil test the phosphate and potash are the most the crop could need." : "",
        sel.some(q => q[3] === "lime") ? `Lime: ${esc(buyNeed.limeBasis || "rate as the guide gives it")}; divide by your limestone's neutralizing value (as a fraction) for its own rate.` : "",
        sel.some(q => q[3] === "Ca") && buyNeed.phHigh && !buyNeed.peanut ? "Gypsum adds calcium and sulfur; it does not lower the pH (it helps soils high in sodium)." : "",
        left.length ? `Not yet covered: ${left.join(", ")}: tick a product for it.` : ""].filter(Boolean);
      body = `<div class="fp-scroll"><table class="fp-y fp-rec"><thead><tr><th>Recommended, ${ru}</th><th>Apply</th>${cols.map(k => `<th>${NUTS[k]}</th>`).join("")}</tr></thead><tbody>${rows}
        <tr class="fp-tot"><td>Nutrients supplied</td><td></td>${cols.map(k => `<td>${cell(k, got[k] || 0)}</td>`).join("")}</tr>
        <tr class="fp-tot"><td>The guide's rate${up ? " (up to)" : ""}</td><td></td>${cols.map(k => `<td>${buyNeed[k] > 0 ? cell(k, buyNeed[k]) : "—"}</td>`).join("")}</tr></tbody></table></div>
        ${notes.length ? `<p class="fine" data-nofold>${notes.join(" ")}</p>` : ""}`;
      // the cost calculator: each product's rate (placeholder: the amount above), price and its unit; the field's size
      const shownRate = id => { const x = num((mem.rate || {})[id]); return ok(x) ? String(+(metric() ? x * KG * HA : x).toFixed(1)) : ""; };
      const recShown = lb => String(Math.round(metric() ? lb * KG * HA : lb));
      body += `<details class="fp-more fp-fold" ${keep("buyCost")}><summary>Cost calculator for fertilizer</summary>
        <div class="fp-scroll"><table class="fp-y fp-cost"><thead><tr><th>Product</th><th>Rate, ${ru}</th><th>Price, $</th><th>per</th><th>Cost</th></tr></thead><tbody>${sel.map(q => { const c = costOf(q[0]);
          return `<tr><td>${esc(pname(q))}</td><td><input type="number" inputmode="decimal" min="0" step="any" data-fp-rate="${q[0]}" value="${shownRate(q[0])}" placeholder="${amt.get(q[0]) > 0 ? recShown(amt.get(q[0])) : "0"}" aria-label="Rate of ${esc(pname(q))}, ${ru}"></td>
            <td><input type="number" inputmode="decimal" min="0" step="any" data-fp-price="${q[0]}" value="${ok(num(c.p)) ? esc(String(c.p)) : ""}" placeholder="—" aria-label="Price of ${esc(pname(q))}, dollars"></td>
            <td><select data-fp-per="${q[0]}" aria-label="Price per">${Object.keys(PER).map(u => `<option value="${u}" ${c.u === u ? "selected" : ""}>${PER_NAME[u]}</option>`).join("")}</select></td><td data-buy-cost="${q[0]}">—</td></tr>`; }).join("")}
          <tr class="fp-tot"><td colspan="4">Total</td><td data-buy-cost="all">—</td></tr></tbody></table></div>
        <div class="fp-row"><label>Field size (${metric() ? "hectares" : "acres"}, optional)<input type="number" inputmode="decimal" min="0" step="any" data-fp-acres value="${esc(mem.acres ?? "")}"></label></div>
        <p class="fp-say" data-nofold id="fpBuyCost"></p></details>`;
      buyNeed._amt = amt;
    }
    el.innerHTML = `<div class="card"><div class="card-h"><h3>Fertilizer to buy</h3>${info(`<p class="fine">Common products by their grade (% by weight: N, P₂O₅ and K₂O; zinc, manganese, boron, calcium and sulfur as named). The list offers zinc, manganese, boron, sulfur, gypsum or lime only where this field's answer asks for them or its pH is out of range. Amounts are an acre, rounded to 5 lb (lime to 100 lb). The cost calculator takes your own rate (empty: the amount shown), price and its unit (a ton is 2,000 lb, a tonne 1,000 kg), and the field's size; they stay on this device. Spreading and application costs are not included.</p>`)}</div>
      ${pick}${body}</div>`;
    buyNumbers();
  }
  // the cost calculator's numbers, filled in place (typing keeps the field's focus)
  function buyNumbers() {
    const v = view, el = v && v.el.querySelector("#fpBuy");
    if (!el || !buyNeed || !buyNeed._amt) return;
    const put = (q, html) => { const x = el.querySelector(q); if (x) x.innerHTML = html; };
    const sel = chosen(buyNeed).filter(q => buyNeed._amt.has(q[0]));
    const ac = num(mem.acres), fieldN = ok(ac) && ac > 0 ? ac : null, field = fieldN && (metric() ? fieldN * HA : fieldN); // in acres
    const tons = lb => (metric() ? `${fmt((lb * KG) / 1000, 2)} t` : lb < 2000 ? `${fmt(lb, 0)} lb` : `${fmt(lb / 2000, 1)} tons`);
    let total = 0, priced = true;
    const buy = [];
    sel.forEach(q => {
      const lb = rateOf(q[0], buyNeed._amt.get(q[0])), pr = priceLb(q[0]);
      if (!(lb > 0)) { put(`[data-buy-cost="${q[0]}"]`, "—"); return; }
      buy.push([q, lb]);
      if (pr === null) { priced = false; put(`[data-buy-cost="${q[0]}"]`, "—"); return; }
      total += lb * pr; put(`[data-buy-cost="${q[0]}"]`, perArea(lb * pr));
    });
    put(`[data-buy-cost="all"]`, buy.length && priced ? `<b>${perArea(total)}</b>` : "—");
    put("#fpBuyCost", !buy.length ? "" : !field ? `Type the field's size to see what to buy for it.`
      : `For ${fmt(fieldN, fieldN < 10 ? 1 : 0)} ${metric() ? "hectares" : "acres"}: ${buy.map(([q, lb]) => `<b>${tons(lb * field)}</b> of ${esc(pname(q).toLowerCase())}`).join(", ")}${priced ? `: <b>${money(total * field)}</b> in all` : "; type the prices to see the cost"}.`);
  }

  /* the fertilizer answer card (#fpFert), drawn again with every change of the soil test or the crop */
  function drawFert() {
    const v = view, el = v && v.el.querySelector("#fpFert");
    if (!el || !v.live()) return;
    const FT = v.here.fert, NG = v.here.ng || {}, crop = S.crop, name = cropShort(crop);
    if (!FT) { if (v.here.recipe) drawFertRecipe(v, el); else { el.innerHTML = ""; drawBuy(null); } return; }
    const ci = v.el.querySelector('#fpTest [data-fp-f="cuts"]');
    if (ci && !ci.value) ci.placeholder = String(cutsNow());
    const R = fertilize(FT, crop, v.here);
    if (!R) { el.innerHTML = `<div class="card"><p class="fine">The Texas A&amp;M soil lab's recommendations have no row for ${esc(name.toLowerCase())}.</p></div>`; drawBuy(null); return; }
    const lb = x => UN.as("massArea", x, "lb/ac", 0), refs = NG.refs || {}, C = citer(refs);
    const has = F.has, m3 = F.method === "m3", P = fv("p"), K = fv("k"), soil = soilModel(), sv = WG.state.soil && !WG.state.soil.error ? WG.state.soil.surface : null;
    const ph = has ? fv("ph") : null, phSurvey = sv && ok(sv.ph) ? sv.ph : null, phUse = ok(ph) ? ph : phSurvey;
    const stat = (k, val, sub) => `<div class="stat"><div class="k">${k}</div><div class="v">${val}</div>${sub ? `<div class="s">${sub}</div>` : ""}</div>`;
    const credits = R.credits.filter(c => c[0] !== "need").map(c => `${c[0] === "0–6 in" ? "soil nitrate, 0–6 in" : c[0] === "deeper" ? "soil nitrate below 6 in" : "nitrate in the irrigation water"} ${lb(c[1])}${c[2] ? ` (${esc(c[2])})` : ""}`);
    // each tile's line: only what the headline does not say (a credit, a value to enter, the test's level)
    const nTile = R.nText ? stat("Nitrogen (N)", "see How and when", "<b>the lab gives no number for rice</b>")
      : stat("Nitrogen (N)", lb(R.N), R.nFirst !== undefined ? `<b>${lb(R.nFirst)} for the first cutting, ${lb(R.nEach)} after each later one${credits.length ? `; the first less ${credits.join(", ")}` : ""}</b>` : credits.length ? `<b>less ${credits.join(", ")}</b>` : has ? "<b>no nitrate credit (none entered)</b>" : "");
    const pk = (nut, el2, val, max, crit, test) => !has ? stat(nut, `up to ${lb(max)}`, "")
      : !m3 ? stat(nut, "—", "<b>use your lab's recommendation</b>")
      : !ok(test) ? stat(nut, `up to ${lb(max)}`, `<b>enter the soil test's ${el2}</b>`)
      : stat(nut, lb(val), `<b>${el2} ${fmt(test, 0)} ppm: ${test >= crit ? "high enough" : `below ${crit} ppm`}</b> (none needed at ${crit} ppm or more${test < crit && val === 0 ? "; the lab's line for this goal reaches 0 first" : ""})`);
    const goalTxt = ok(R.goal) && GOAL_UNIT[crop] ? `${fmt(R.goal, crop === "cotton" || crop === "bermuda" || crop === "alfalfa" ? 1 : 0)} ${uTxt(GOAL_UNIT[crop])}` : "";
    const rowName = R.row.crop.replace(/\s+/g, " ").replace(/ ,/g, ",").replace(/ \)/g, ")"); // as the lab prints it
    // how and when: the lab's own note on its row, then AgriLife's timing for the crop
    const how = [];
    if (R.row.comment) how.push(`${esc(R.row.comment)} <small>(the lab's note)</small>`);
    if (R.nText) how.push(`${esc(R.nText.split("---")[0].trim())}.`);
    ((NG.timing || {})[crop] || []).forEach(t => how.push(`${esc(t.text)}${C.cite(t.src)}${t.nonTexas ? " <small>(outside Texas)</small>" : ""}`));
    if (has && m3 && (R.P > 0 || R.K > 0)) (NG.placement || []).slice(0, 2).forEach(t => how.push(`${esc(t.text)}${C.cite(t.src)}`));
    if (!R.nText && R.N > 0) (NG.tillage || []).slice(0, 3).filter((t, i) => i !== 1).forEach(t => how.push(`${esc(t.text)}${C.cite(t.src)}`));
    if (R.waterWait) how.push("The irrigation water's nitrate is counted once the water plan above has its typical irrigation.");
    // cautions: soil pH (lime, calcareous soils), zinc, peanut calcium, high P
    const warn = [];
    // soil pH: below the crop's range, lime (AgriLife's tables from pH and texture; a buffer test is better); high, calcareous soil
    const L0 = NG.lime || {}, TP = L0.targetPh || {}, tKey = { bermuda: "bermudagrass", sorghum: "grainSorghum" }[crop] || crop, range = TP[tKey];
    let limeLb = 0, znLow = false; // for the buy card: AgriLife's lime (t/A of 100% ECCE limestone, in lb) and a low zinc test
    if (ok(phUse) && phUse < (range ? range[0] : 5.5)) {
      // the table's texture row: sands and loamy sands, sandy loams, or clays and clay loams (loams and silts read as the last; peanut: sands or sandy loams and loams)
      const tex = String((sv && sv.texCode) || "").toUpperCase(), cls = !tex ? null : /^(S|LS|COS|FS|VFS|LCOS|LFS|LVFS)$/.test(tex) ? 0 : /SL$/.test(tex) ? 1 : 2;
      const tab = crop === "peanut" ? L0.peanutTable : crop === "soybean" || crop === "alfalfa" ? L0.legumesTable : L0.grassesTable;
      let t = null, rowName = "", below = false;
      if (tab && tab.pH && cls !== null) {
        /* the pH bins by their lower bounds (">6.0" above 6.0, "5.5-6.0" from 5.5, "<5.0" below), the highest one the pH
           reaches, so no pH falls between bins; below the lowest bin, the lowest (the rate at least) */
        const bins = tab.pH.map((r, k) => { const m = /([<>])?\s*(\d+(?:\.\d+)?)/.exec(r); return m ? { k, a: m[1] === "<" ? -Infinity : +m[2], gt: m[1] === ">" } : null; }).filter(Boolean).sort((x, y) => y.a - x.a);
        let bin = bins.find(b => (b.gt ? phUse > b.a : phUse >= b.a - 1e-9));
        if (!bin && bins.length) { bin = bins[bins.length - 1]; below = true; }
        const rowv = crop === "peanut" ? (cls === 0 ? tab.sandLoamySand : tab.sandyLoamLoam) : [tab.sandsLoamySands, tab.sandyLoams, tab.claysClayLoams][cls];
        rowName = crop === "peanut" ? (cls === 0 ? "sand or loamy sand" : "sandy loam or loam") : ["sands and loamy sands", "sandy loams", "clays and clay loams (loams and silts read here)"][cls];
        if (bin && rowv) t = rowv[bin.k];
      }
      if (ok(t) && t > 0) limeLb = t * 2000;
      warn.push(`<b>Acid soil (pH ${fmt(phUse, 1)}${ok(ph) ? "" : ", the soil survey's"}${range ? `; ${esc(name.toLowerCase())} does best at ${range[0]}–${range[1]}` : ""}):</b> lime may pay before fertilizer${ok(t) && t > 0 ? `: ${below ? "at least" : "about"} ${fmt(t, 1)} t/A of 100% ECCE limestone for this pH on ${esc(rowName)} (${esc(tab.note.replace(/^Minimum suggested limestone, t\/A of 100% ECCE limestone, |^Suggested limestone, t\/A, /, ""))})` : cls === null ? " (the soil survey's texture is not read, so no rate from AgriLife's table)" : ""}. A buffer-pH (lime requirement) test gives a better rate; divide by the limestone's ECCE (as a fraction) for the product rate.${C.cite(["scs2001_05", "scs2013_11"])}`);
    }
    if (ok(phUse) && phUse >= 7.8) warn.push(`<b>Alkaline or calcareous soil (pH ${fmt(phUse, 1)}${ok(ph) ? "" : ", the soil survey's"}):</b> the Mehlich III P test can read off on these soils, and iron or zinc can run short. ${esc((((NG.micro || {}).iron || {}).text) || "")}`);
    const zn = has ? fv("zn") : null, znG = (NG.micro || {}).zinc || {}, zc = znG.critical || {};
    if (ok(zn)) { const corn = crop === "corn" || crop === "sorghum", crit = (corn ? zc.cornSorghum : zc.otherCrops) ?? (corn ? 0.8 : 0.27); znLow = zn < crit; warn.push(`<b>Zinc ${fmt(zn, 2)} ppm (DTPA):</b> ${zn < crit ? `below ${crit} ppm, where AgriLife expects a response${corn ? " in corn and sorghum" : ""}. ${esc(znG.rate || "")}` : `at or above ${crit} ppm: no zinc needed.`} ${C.cite(znG.src)}`); }
    const pn = ((NG.legumes || {}).peanut) || {};
    if (crop === "peanut" && pn.calcium) warn.push(`<b>Calcium and inoculation for peanuts:</b> ${esc(pn.calcium.soilTest || "")} ${esc(pn.calcium.gypsum || "")} ${esc(pn.inoculation || "")}${C.cite(pn.calcium.src || pn.src)}`);
    if (has && m3 && ok(P) && P >= 200) warn.push(`<b>Phosphorus ${fmt(P, 0)} ppm:</b> above 200 ppm, Texas NRCS's nutrient management standard (590) starts to limit P from manure, effluent and biosolids (350 or 500 ppm by county and distance to water).${C.cite(["tx590app"])}`);
    const src = [FT.calculator && FT.calculator.formulas ? `Texas A&amp;M AgriLife Soil, Water and Forage Testing Laboratory, <a href="${esc(FT.calculator.formulas.recommendations.url)}" target="_blank" rel="noopener">Soil Fertility Recommendation Calculator</a> (2023; ${crop === "cotton" ? "for cotton its P and K run higher than the lab's 2012 printed tables, and the calculator is used" : "the same lines as its 2012 tables"})` : "",
      crop === "cotton" && FT.calculator.formulas.cottonN ? `AgriLife <a href="${esc(FT.calculator.formulas.cottonN.url)}" target="_blank" rel="noopener">Cotton N Calculator</a>` : ""].filter(Boolean).join("; ");
    const tested = has && ["no3", "p", "k", "ph", "zn", "no3d"].some(k => ok(fv(k)));
    const HL = [["N", R.nText ? null : R.N || 0, false], ["P₂O₅", has && !m3 ? null : has && ok(R.P) ? R.P : R.maxP, !(has && m3 && ok(R.P))], ["K₂O", has && !m3 ? null : has && ok(R.K) ? R.K : R.maxK, !(has && m3 && ok(R.K))]];
    const heroSub = `${goalTxt ? `At a yield goal of ${esc(goalTxt)}${R.beyond ? ` (${esc(R.beyond)})` : ""}. ` : ""}${tested ? "From your soil test values." : has ? "No soil test values entered yet: the lab's rates without a test." : "No soil test: nitrogen with no credit for nitrate in the soil, and the most phosphate and potash the crop could need."}${R.nText ? " Nitrogen for rice: the Texas Rice Production Guidelines (How and when)." : ""}${has && !m3 ? " Phosphate and potash: use your lab's recommendation (these rates are for Mehlich III)." : ""}`;
    el.innerHTML = `${fertHero(name, HL, heroSub, tested)}<div class="card fp-ans"><div class="card-h"><h3>Each nutrient</h3></div>
        <div class="stat-grid">${nTile}${pk("Phosphate (P₂O₅)", "P", R.P, R.maxP, R.pCrit, P)}${pk("Potash (K₂O)", "K", R.K, R.maxK, R.kCrit, K)}</div>
        ${foldHow(how, warn)}
        ${C.list(`<p class="fine">The lab's row used: ${esc(rowName)}${R.goalFrom && R.goalFrom !== "you" ? ` (the yield goal from ${esc(R.goalFrom.replace(/ \(.*$/, ""))})` : ""}. Rates in pounds of N, P₂O₅ and K₂O an acre, rounded down to 5 lb, as the lab does; 0 at and above the critical level. Source: ${src}. A planning figure: your lab's own recommendation with your soil test, and your county Extension agent, come first.</p>`)}
      </div>`;
    drawBuy(R.nText && !(R.P > 0 || R.K > 0 || !has) ? null : { N: R.nText ? 0 : R.N || 0, P: has && m3 && ok(R.P) ? R.P : R.maxP || 0, K: has && m3 && ok(R.K) ? R.K : R.maxK || 0, upP: !(has && m3 && ok(R.P)), upK: !(has && m3 && ok(R.K)),
      lime: limeLb, limeBasis: limeLb ? "AgriLife's table, as 100% ECCE limestone" : "", phLow: ok(phUse) && phUse < (range ? range[0] : 5.5), phHigh: ok(phUse) && phUse >= 7.8, peanut: crop === "peanut", znLow });
  }

  /* ---------- the choices ---------- */
  function redraw(choose) { if (!view) return; if (choose) drawChoose(); drawOut(); drawFert(); }
  // Your field's jump links: the part of the plan, at the top of the panel
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("[data-fp-jump]");
    if (!b || !view || !view.el.contains(b)) return;
    const t = view.el.querySelector(`#${b.dataset.fpJump}`);
    if (t) t.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  });
  // the text size of the tab (kept on this device): its box is scaled, so every card grows alike
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("button[data-fp-zoom]");
    if (!b || !view || !view.el.contains(b)) return;
    mem.zoom = +b.dataset.fpZoom || 0; keepMem();
    view.el.dataset.fpSize = String(mem.zoom);
    view.el.querySelectorAll("button[data-fp-zoom]").forEach(x => { const on = +x.dataset.fpZoom === mem.zoom; x.classList.toggle("on", on); x.setAttribute("aria-pressed", String(on)); });
  });
  // the soil test: its toggle, its numbers (as typed: only the answer is drawn again, so the field keeps its focus) and its choices
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("[data-fp-test]");
    if (!b || !view || !view.el.contains(b)) return;
    F.has = b.dataset.fpTest === "1"; mem.ftHas = F.has; keepMem();
    drawTest(true); drawFert();
  });
  document.addEventListener("input", e => {
    const t = e.target.closest && e.target.closest("input[data-fp-f]");
    if (!t || !view || !view.el.contains(t)) return;
    const k = t.dataset.fpF;
    F.v[k] = t.value;
    drawFert();
  });
  // the buy card: the products ticked (the card drawn again); the cost calculator's rates, prices, units and field size (in place)
  document.addEventListener("change", e => {
    const t = e.target.closest && e.target.closest("input[data-fp-sel], select[data-fp-per]");
    if (!t || !view || !view.el.contains(t)) return;
    if (t.matches("select")) { mem.cost = mem.cost || {}; mem.cost[t.dataset.fpPer] = { ...costOf(t.dataset.fpPer), u: t.value }; keepMem(); buyNumbers(); return; }
    const on = new Set(mem.sel || []); if (t.checked) on.add(t.dataset.fpSel); else on.delete(t.dataset.fpSel);
    mem.sel = [...on]; keepMem(); drawBuy(buyNeed, true);
  });
  document.addEventListener("input", e => {
    const t = e.target.closest && e.target.closest("input[data-fp-price], input[data-fp-rate], input[data-fp-acres]");
    if (!t || !view || !view.el.contains(t)) return;
    if (t.hasAttribute("data-fp-acres")) mem.acres = t.value;
    else if (t.hasAttribute("data-fp-rate")) { const x = num(t.value); mem.rate = mem.rate || {}; mem.rate[t.dataset.fpRate] = ok(x) && x >= 0 ? (metric() ? x / (KG * HA) : x) : null; }
    else { const x = num(t.value); mem.cost = mem.cost || {}; mem.cost[t.dataset.fpPrice] = { ...costOf(t.dataset.fpPrice), p: ok(x) && x > 0 ? x : null }; }
    keepMem(); buyNumbers();
  });
  document.addEventListener("change", e => {
    const t = e.target.closest && e.target.closest("select[data-fp-f]");
    if (!t || !view || !view.el.contains(t)) return;
    if (t.dataset.fpF.startsWith("c:")) F.v[t.dataset.fpF] = t.value; else F[t.dataset.fpF] = t.value;
    const full = t.parentElement && t.parentElement.querySelector("[data-fp-full]"), o = t.options[t.selectedIndex];
    if (full && o) { full.textContent = o.title; full.hidden = o.title === o.textContent; }
    if (t.dataset.fpF === "method" || t.dataset.fpF === "deep") drawTest(true);
    drawFert();
  });
  document.addEventListener("change", e => {
    const t = e.target.closest && e.target.closest("[data-fp]");
    if (!t || !view || !view.el.contains(t)) return;
    const k = t.dataset.fp;
    // the crop, the water and the crop curve: a new crop starts from its own windows; a date typed stays across irrigated and dryland
    if (k === "crop" || k === "irr" || k === "kc") {
      if (k === "crop") { S.crop = t.value; mem.crop = S.crop; S.plant = null; }
      if (k === "irr") { S.irr = t.value === "1"; mem.irr = S.irr; if (S.plant && S.plant.why === "you") S.plantFor = `${view.tok}|${S.crop}|${S.irr}`; }
      if (k === "kc") { S.kc = t.value; mem.kc = S.kc; }
      keepMem();
      if (!S.plant || S.plantFor !== `${view.tok}|${S.crop}|${S.irr}`) { S.plant = defaultPlant(S.crop, view.P, windows(S.crop, view.here), S.irr); S.plantFor = `${view.tok}|${S.crop}|${S.irr}`; }
      redraw(true);
      return;
    }
    if (k === "sys") { S.sys = t.value; mem.sys = S.sys; }
    if (k === "start") { S.start = t.value; mem.start = S.start; }
    if (k === "pm" || k === "pd") { // the month and the day: a new month offers its own days
      const box = t.closest(".fp-md"), mS = box.querySelector('[data-fp="pm"]'), dS = box.querySelector('[data-fp="pd"]'), m = +mS.value, d = Math.min(+dS.value || 1, DIM[m]);
      if (k === "pm") dS.innerHTML = dayOpts(DIM[m], d);
      S.plant = { m, d, why: "you" };
    }
    keepMem();
    redraw(k === "sys" || k === "start" ? true : k !== "pm" && k !== "pd");
  });

  return { SYSTEMS, runSeason, seasons, soilModel, freezes, quant, fertilize, checkRecipe };
})();
