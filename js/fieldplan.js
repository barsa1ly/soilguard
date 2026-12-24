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
   (the theme is the last in THEMES; the bar puts it first by default: js/app.js themeOrder). */
WG.fieldplan = (function () {
  const { $, esc, fmt, MONTHS, fetchJSON, clamp } = WG.util;
  const UN = WG.units, Wd = WG.wind, Wx = WG.weather;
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
  /* Which of the files every state is asked for (STATE_FILES) each state has: data/fieldplan/files.json
     (tools/fieldplan_files.py writes it from the folders and checks it, and that its list of names is this one). One of
     them it does not list is not asked for and is missing (null), as the server's 404 made it until v=141 (Texas has no
     windows.json or fert_recipe.json, the other states no AgriLife files; each has a fertigation.json, the Fertigation
     tab's, since 2026-12-22); without the list (not read), every file is
     asked as before. A state's other files are always asked: they are read only where another file names them (its
     revisions.json where the national revisions.json lists the state, as tools/check_revisions.py writes them; a
     recipe's mapUnitYields file). */
  const STATE_FILES = ["county_crops.json", "rma_dates.json", "agrilife_windows.json", "swftl.json", "n_guidance.json", "windows.json", "fert_recipe.json", "fertigation.json"];
  const HAS = () => data("files.json").catch(() => null);
  const data = path => {
    if (!files.has(path)) {
      const m = /^([A-Z]{2})\/([\w.-]+)$/.exec(path), ask = () => fetchJSON(`data/fieldplan/${path}?v=${V}`, {}, 30000);
      files.set(path, (m && STATE_FILES.includes(m[2]) ? HAS().then(I => (I && I.states && !(I.states[m[1]] || []).includes(m[2]) ? null : ask())) : ask())
        .catch(e => { if (/^404\b/.test(e.message || "")) return null; files.delete(path); throw e; }));
    }
    return files.get(path);
  };
  const CROPS = () => data("crops.json"); // FAO-56 parameters and critical stages, all states
  /* the crop table for a place in one state: a crop's own row for that state (crops.json crops[crop].byState[ST]: stage
     lengths, critical stages and the row's words, as Texas potatoes' shorter season) laid over its row for all states;
     the cached file never changes, and the same copy serves the state until the file is read again */
  const BY_ST = new Map();
  function forState(P, st) {
    if (!P || !P.crops || !st) return P;
    const hit = BY_ST.get(st);
    if (hit && hit[0] === P) return hit[1];
    const own = Object.entries(P.crops).filter(([, c]) => c && c.byState && c.byState[st]);
    const out = own.length ? { ...P, crops: { ...P.crops, ...Object.fromEntries(own.map(([k, c]) => [k, { ...c, ...c.byState[st], forState: st }])) } } : P;
    BY_ST.set(st, [P, out]);
    return out;
  }
  // a state's files: null where the file is not built, an Error where it could not be read (the place is then asked again)
  const stateFiles = st => Promise.all(STATE_FILES.map(f => data(`${st}/${f}`).catch(e => { console.warn("field plan", st, f, e); return e instanceof Error ? e : new Error(String(e)); })));
  // the values that were in this code, as tables with their sources (all states), and the approved revisions' national file
  const PARAMS = () => data("params.json");
  /* the shared review service (a Cloudflare Worker with its database, WG.config.reviewApi; the owner's decision of
     2026-12-17: "once a modetator reviews and approves, just update the database table and use these approved values"):
     its decided values (GET /live) join the app's files here, so a value approved on the Reviewer page is used in every
     visitor's plan at once, and a contributor's "sent for review" ends with the decision. On this computer (localhost
     only) a test copy may stand in (localStorage "fg.reviewApi"). Not reached: the files alone. */
  const API = (() => {
    let u = WG.config && WG.config.reviewApi;
    try { if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && localStorage.getItem("fg.reviewApi")) u = localStorage.getItem("fg.reviewApi"); } catch (e) { /* storage off */ }
    u = typeof u === "string" ? u.trim().replace(/\/+$/, "") : "";
    return /^https:\/\/[a-z0-9.-]+$/i.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(u) ? u : "";
  })();
  let LIVE = null, liveRows = [], liveGood = null, liveSeq = 0; // the last answer (a promise), its approved rows, the last good answer, the newest request
  function liveData(again) {
    if (!API) return Promise.resolve(null);
    if (LIVE && !again) return LIVE;
    const ac = typeof AbortController === "function" ? new AbortController() : null, tm = ac ? setTimeout(() => ac.abort(), 8000) : 0, my = ++liveSeq;
    LIVE = fetch(`${API}/live`, { cache: again ? "reload" : "default", credentials: "omit", ...(ac ? { signal: ac.signal } : {}) })
      .then(r => (r.ok ? r.json() : null)).then(j => (j && Array.isArray(j.rows) && Array.isArray(j.decided) ? j : null))
      .catch(e => { console.warn("field plan: review service", e); return null; })
      .then(j => { clearTimeout(tm); if (j && my === liveSeq) { liveGood = j; liveRows = j.rows.filter(r => r && typeof r === "object" && !Array.isArray(r) && r.status === "approved" && typeof r.id === "string" && r.id.startsWith("db-")); }
        return my === liveSeq ? j || liveGood : liveGood; }); // not reached again: the last good answer stays
    return LIVE;
  }
  const isLive = r => !!r && typeof r.id === "string" && r.id.startsWith("db-"); // a row approved on the review service
  // the national file with the shared decisions: their approved rows after the files' (at the same place a later row wins),
  // and their decisions over the file's for the same suggestion's values
  function withLive(nat, L) {
    if (!L) return nat;
    const n = nat || {}, dec = new Map((Array.isArray(n.decided) ? n.decided : []).filter(d => d && typeof d.suggestion === "string").map(d => [d.suggestion, d]));
    L.decided.filter(d => d && typeof d.suggestion === "string" && d.rows && typeof d.rows === "object").forEach(d => {
      const was = dec.get(d.suggestion), rows = { ...((was && was.rows) || {}), ...d.rows };
      dec.set(d.suggestion, was ? { ...was, ...d, rows, outcome: Object.values(rows).includes("approved") ? "approved" : d.outcome } : d);
    });
    return { ...n, rows: [...(Array.isArray(n.rows) ? n.rows.filter(r => !isLive(r)) : []), ...liveRows], decided: [...dec.values()] };
  }
  const REVS = () => Promise.all([data("revisions.json"), liveData()]).then(([nat, L]) => withLive(nat, L));
  /* the reviewers' decisions on saved suggestions (the national file's "decided", written by the owner's checker): a
     contributor's own values of a decided suggestion are no longer "sent for review"; an approved one gives way to the
     approved rows (the owner, 2026-12-17: "once the moderator reviews (approves/ declines), then there don't need to be
     revised: your value, sent for review text shown") */
  const DECIDED = new Map();
  /* the decisions saved on the Reviewer page in this browser (fg.fieldplan.decisions: { decided, approved }): shown here at
     once, until the owner publishes them (the published ones win); accepted values as approved rows, with their credit */
  const LOCAL_DEC = "fg.fieldplan.decisions";
  const localDec = () => { if (API) return { decided: [], approved: [], rejected: [] }; // with the review service its database alone decides
    try { const j = JSON.parse(localStorage.getItem(LOCAL_DEC)); return j && Array.isArray(j.decided) && Array.isArray(j.approved) ? { ...j, rejected: Array.isArray(j.rejected) ? j.rejected : [] } : { decided: [], approved: [], rejected: [] }; } catch (e) { return { decided: [], approved: [], rejected: [] }; } };
  let natDecided = [];
  const setDecided = nat => { natDecided = (nat && Array.isArray(nat.decided)) ? nat.decided : []; DECIDED.clear();
    // a suggestion decided value by value in both: the published decisions win for their values, this browser's fill the others
    const loc = new Map(localDec().decided.filter(d => d && typeof d.suggestion === "string").map(d => [d.suggestion, d]));
    [...localDec().decided.filter(d => d && !natDecided.some(n => n && n.suggestion === d.suggestion)), ...natDecided.map(d => (d && d.rows && loc.has(d.suggestion) && loc.get(d.suggestion).rows ? { ...d, rows: { ...loc.get(d.suggestion).rows, ...d.rows } } : d))].forEach(d => { if (d && typeof d.suggestion === "string" && ["approved", "rejected", "changes", "retired"].includes(d.outcome)) DECIDED.set(d.suggestion, d); }); return nat; };
  const decidedOf = r => (r && r.status === "sent" && typeof r.suggestion === "string" && DECIDED.get(r.suggestion)) || null;
  // the suggestions whose approved rows are among this place's rows (a suggestion approved for another place, or retired, is not)
  // the published decisions win: a value decided there (approved, rejected or retired rows, or the suggestion in the national
  // "decided"), so a local acceptance is used only until the owner publishes a decision on it
  const withLocal = revs => { if (API) return [...(revs || []).filter(r => !isLive(r)), ...liveRows]; // the newest shared values (after a save here too)
    const pub = new Set((revs || []).filter(r => r && typeof r.suggestion === "string" && ["approved", "rejected", "retired"].includes(r.status)).map(r => `${r.suggestion}|${rowKey(r)}`)), natIds = new Set(natDecided.map(d => d && d.suggestion));
    const natRow = r => { const d = natDecided.find(x => x && x.suggestion === r.suggestion); return d ? (d.rows ? d.rows[rowKey(r)] || null : d.outcome) : null; };
    return [...(revs || []), ...localDec().approved.filter(r => r && !natRow(r) && !pub.has(`${r.suggestion}|${rowKey(r)}`))]; };
  const liveSug = () => new Set(withLocal(((view && view.base && view.base.here) || {}).revs).filter(r => r && r.status === "approved" && typeof r.suggestion === "string").map(r => r.suggestion));
  // a value's own decision: the entry's "rows" ({ rowKey: "approved" | "rejected" }, since v=156: each value decided on its own,
  // the others still waiting), else the suggestion's outcome ("declined": values declined in a suggestion approved otherwise)
  const rowDec = r => { const d = decidedOf(r); if (!d) return null; if (d.rows && typeof d.rows === "object") return d.rows[rowKey(r)] || null;
    return d.outcome === "approved" && Array.isArray(d.declined) && d.declined.includes(rowKey(r)) ? "rejected" : d.outcome; };
  const declinedOf = r => rowDec(r) === "rejected";
  const approvedNow = (r, live) => rowDec(r) === "approved" && (live || liveSug()).has(r.suggestion);

  /* The values below come from data/fieldplan/params.json (useParams, after any revision is applied): irrigation
     systems (planning application efficiency, its range across sources, and the sources: Texas A&M AgriLife B-6113,
     NRCS NEH 652 and 623, TWDB, TexasET), soil water at planting, TR-55 curve numbers, a loam's available water, the
     freeze threshold, the water answer's statistics, bushel weights and yield goal units, fertilizer products (a liquid's
     weight a gallon with them) and the Texas N credits. Nothing reads them before the Field plan is drawn. */
  let SYSTEMS = [], SYS = {}, START = [], CN_ROW = {}, CN_HAY = {}, FALLBACK_AWC = null, PV = {}, BU_LB = {}, GOAL_UNIT = {}, CUTS0 = null, PRODUCTS = [], TXN = {}, GAL = {}, LIQ = new Set();
  function useParams(p) {
    const rows = t => (p[t] && p[t].rows) || [], by = (t, k) => Object.fromEntries(rows(t).map(r => [r[k], r]));
    SYSTEMS = rows("systems").map(r => [r.key, r.name, r.ea, [r.lo, r.hi], r.src]);
    SYS = Object.fromEntries(SYSTEMS.map(s => [s[0], { key: s[0], name: s[1], ea: s[2], range: s[3], src: s[4] }]));
    START = rows("start").map(r => [r.key, r.name, r.f]);
    const cn = by("curveNumbers", "cover"), grp = r => ({ A: r.A, B: r.B, C: r.C, D: r.D });
    CN_ROW = grp(cn.row); CN_HAY = grp(cn.hay);
    PV = Object.fromEntries(rows("values").map(r => [r.key, r.value]));
    FALLBACK_AWC = PV.fallbackAwc;
    BU_LB = Object.fromEntries(rows("cropUnits").filter(r => ok(r.buLb)).map(r => [r.crop, r.buLb]));
    GOAL_UNIT = Object.fromEntries(rows("cropUnits").filter(r => r.goalUnit).map(r => [r.crop, r.goalUnit]));
    CUTS0 = (by("cropUnits", "crop").bermuda || {}).cuttings;
    PRODUCTS = rows("products").map(r => [r.id, r.name, r.grade, r.group, r.pct]);
    // the liquids (form "liquid") and the weight a gallon of each, cited in the table (lb): the card's gallons beside the pounds
    LIQ = new Set(rows("products").filter(r => r.form === "liquid").map(r => r.id));
    GAL = Object.fromEntries(rows("products").filter(r => r.form === "liquid" && ok(r.lbPerGal) && r.lbPerGal > 0).map(r => [r.id, r.lbPerGal]));
    TXN = Object.fromEntries(rows("txNCredits").map(r => [r.key, r.value]));
  }
  const nTxt = x => String(+(+x).toFixed(4)); // a table's number as written there (0.23, 50)
  const inTen = q => nTxt(q * 10); // a share of the seasons as "8" (in 10)
  // the soil survey's crop names for each crop (its yields at this soil)
  const SURVEY_NAME = { corn: /^corn$/i, sorghum: /^grain sorghum$/i, cotton: /^cotton lint/i, wheat: /^(winter )?wheat$/i, wheat_spring: /^spring wheat$/i, peanut: /^peanuts?$/i,
    soybean: /^soybeans?$/i, rice: /^rice$/i, sunflower: /^sunflowers?$/i, alfalfa: /^alfalfa hay$/i, bermuda: /bermudagrass/i, potato: /^irish potatoes$/i };
  const HAY = new Set(["alfalfa", "bermuda"]);

  // the visitor's last choices, kept on this device
  const MEM = "fg.fieldplan";
  const mem = (() => { try { return JSON.parse(localStorage.getItem(MEM)) || {}; } catch (e) { return {}; } })();
  delete mem.irr; // the water is not kept (until 2026-12-14 the last choice was): a value saved then is dropped at the next save
  delete mem.kc; // nor the crop water curve: FAO-56's always starts (the owner, 2026-12-15; until then TexasET's, once chosen, was kept)
  const held = {}; // the system and the products a question in the Ask box chose are used, not kept: here is what is kept in their stead
  const keepMem = () => { try { localStorage.setItem(MEM, JSON.stringify({ ...mem, ...held })); } catch (e) { /* storage off */ } };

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
        const st = idx[fips.slice(0, 2)], f = st ? await data(`cdl/${st}.json`) : null, yc = f && f.years && f.years[year] && f.years[year].counties;
        let list = yc ? yc[fips] : null;
        // a county the statistics do not name (Connecticut's planning regions): its old counties' acres by their share of land in it (county_crops.json "from")
        if (!list && yc && st) {
          const cc = await data(`${st}/county_crops.json`).catch(() => null), fr = cc && cc.counties && cc.counties[fips] ? cc.counties[fips].from : null, m = new Map();
          if (fr) Object.entries(fr).forEach(([old, s]) => (yc[old] || []).forEach(([v, a]) => m.set(v, (m.get(v) || 0) + a * s)));
          if (m.size) list = [...m.entries()];
        }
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
    // the fertilizer first, as the theme opens on its Fertilizer tab (2026-12-15)
    title: "Field plan: the fertilizer a crop needs, when to plant, the water it needs, the irrigation on top of the rain, and when water matters most",
    hint: "to plan a crop: its fertilizer, when to plant, the water it needs, the irrigation on top of the rain in a typical and a dry year, and when water matters most.",
    note: "Grid: crops (USDA Cropland Data Layer) 10 m.",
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
      const [county, sf, nat] = await Promise.all([countyAt(lat, lon), st ? stateFiles(st) : Promise.resolve(STATE_FILES.map(() => null)),
        REVS().then(setDecided).catch(e => { console.warn("field plan: revisions", e); return null; })]);
      // approved revisions: the national file's rows, and the state's own file only where the national file lists it
      const revSt = st && nat && (nat.states || []).includes(st) ? await data(`${st}/revisions.json`).catch(e => { console.warn("field plan: revisions", st, e); return null; }) : null;
      const revs = [...((nat && nat.rows) || []), ...((revSt && revSt.rows) || [])];
      let c = county;
      if (!c) { // the soil survey's county symbol, once the soil is read ("TX027" -> 48027)
        const s = WG.state.soil, sym = s && !s.error ? s.countySym : null;
        if (sym && rec && rec.fips && /^[A-Z]{2}\d{3}$/.test(sym)) c = { fips: `${String(rec.fips).padStart(2, "0")}${sym.slice(2)}`, name: s.county || sym, from: "survey" };
      }
      const failed = sf.filter(x => x instanceof Error).length;
      const [crops, rma, winTx, fert, ng, winSt, recipe, fg] = sf.map(x => (x instanceof Error ? null : x)), win = winTx || winSt, cc = c && crops && crops.counties ? crops.counties[c.fips] : null;
      /* 2026-12-22 (each state on the map has a fertigation file now): a state with its other files but no fertigation file
         read (missing on the server, not listed in files.json, or one with no crops) is told it could not be read, with the
         Reload, which asks for it and files.json again; a place in no state of the map is not */
      const fgMiss = !!st && !(sf[7] instanceof Error) && !(fg && fg.crops) && !!(crops || recipe);
      if (fgMiss) { files.delete(`${st}/fertigation.json`); files.delete("files.json"); }
      // a state guide's yields by soil map unit (its recipe's mapUnitYields: NC's Realistic Yield Expectations), when it has them
      const muFile = recipe && recipe.mapUnitYields && /^[\w-]+\.json$/.test(recipe.mapUnitYields.file || "") ? recipe.mapUnitYields.file : null;
      const muY = muFile ? await data(`${st}/${muFile}`).catch(e => { console.warn("field plan", st, muFile, e); return null; }) : null;
      if (!c || failed || fgMiss) setTimeout(() => Wx.forget("fp:place"), 0); // asked again by a Reload or the next visit to the tab
      // fgFailed: the state's fertigation file could not be read just now, or is missing (fgMiss): the Fertigation tab says so, with its Reload
      return { st, stName: rec ? rec.name : null, county: c, crops, rma, win, fert, ng, recipe, fg: fgMiss ? null : fg, fgFailed: sf[7] instanceof Error || fgMiss, muY, cc, asd: cc ? cc.asd : null, failed, revs };
    });
  }

  /* ---------- weather: 30 seasons at the point ---------- */
  const SEASONS = 30;
  function weather(lat, lon) {
    return Wx.once("fp:wx", async () => {
      // gridMET from THREDDS only, once js/wind.js has chosen its server: at once while THREDDS is remembered down, so the
      // plan then asks NASA POWER with no wait for THREDDS's check (up to 15 s) nor for gridMET's last day
      const thredds = (await Wd.gridmetPick()) === "thredds";
      const last = thredds ? await Wd.gridmetLast() : Wd.today() - 4, y = new Date(last * 864e5).getUTCFullYear();
      const d0 = Wd.epochDay(y - SEASONS - 2, 0, 1);
      if (thredds && Wd.gridmetServer() === "thredds") {
        try {
          const w = await Wd.dailyWeather(lat, lon, d0, last, "gridmet", null, ["pr", "pet", "tmmn", "rmin", "vs"]);
          return { ...w, d0, last, src: "gridmet" };
        } catch (e) { console.warn("field plan: gridMET", e); }
      }
      // gridMET's THREDDS server did not answer (its file server, when a page can read it, would be megabytes a year a
      // variable; since mid-November 2026 it cannot): NASA POWER, one request
      const a = Math.max(d0, Wd.epochDay(1981, 0, 1)), b = Wd.today() - 8;
      const w = await Wd.dailyWeather(lat, lon, a, b, "power");
      return { ...w, d0: a, last: b, src: "power" };
    });
  }
  const wxName = w => (w.src === "gridmet" ? "gridMET (University of Idaho, 4 km)" : "NASA POWER (0.5°), as gridMET's THREDDS server did not answer");

  /* freezes at the point: the last day at or below the freeze threshold (params: 0 °C, 32 °F; a crop may have its own,
     revised) in spring (to 31 July) and the first in fall, each year */
  const freezeC = crop => { const t = crop && liveRev("freezeC"); return t && ok(t[crop]) ? t[crop] : PV.freezeC; };
  const freezeF = crop => nTxt(Math.round((freezeC(crop) * 9) / 5 + 32));
  function freezes(w, crop) {
    const out = [], tc = freezeC(crop);
    const y0 = new Date(w.d0 * 864e5).getUTCFullYear() + 1, y1 = new Date(w.last * 864e5).getUTCFullYear() - 1;
    for (let y = Math.max(y0, y1 - SEASONS + 1); y <= y1; y++) {
      const a = Wd.epochDay(y, 0, 1), mid = Wd.epochDay(y, 6, 31), e = Wd.epochDay(y, 11, 31);
      let spring = null, fall = null, miss = 0;
      for (let d = a; d <= e; d++) {
        const t = w.tmin[d - w.d0];
        if (!ok(t)) { miss++; continue; }
        if (t <= tc) { if (d <= mid) spring = d - a; else if (fall === null) fall = d - a; }
      }
      if (miss < 30) out.push({ y, spring, fall });
    }
    return out;
  }
  const doyLabel = doy => { const x = new Date(Date.UTC(2001, 0, 1 + Math.round(doy))); return `${x.getUTCDate()} ${MONTHS[x.getUTCMonth()]}`; };

  /* ---------- soil: the root zone's water ---------- */
  // the soil survey's, with this field's own values where the farmer gave them (a field test: available water, rooting depth, soil group)
  function soilModel() {
    const m = soilSurvey(), o = liveRev("soil");
    if (!o) return m;
    const depth = ok(o.depth) ? o.depth : m.depth, awc = ok(o.awc) ? o.awc : null, base = m.taw;
    return { ...m, depth, group: o.group || m.group, awcAssumed: awc === null && m.awcAssumed, revised: o,
      taw: awc !== null ? z => awc * Math.min(z, depth) * 10 : z => base(Math.min(z, depth)) };
  }
  function soilSurvey() {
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
    const grown = all.filter(k => cc[k]).sort((a, b) => (cc[b].first ? 1 : 0) - (cc[a].first ? 1 : 0) || (cc[b].acres || 0) - (cc[a].acres || 0)); // a revision may put a crop first
    const surveyed = all.filter(k => !cc[k] && soil.ok && soil.yields.some(y => SURVEY_NAME[k] && SURVEY_NAME[k].test(y.cropname || "")));
    const other = all.filter(k => !grown.includes(k) && !surveyed.includes(k) && listedHere(P, here, k));
    return { grown, surveyed, other, cc };
  }
  /* a crop the crop table marks "regional" (spring wheat) is listed under Other crops only where this state's files
     carry it: its county lists (county_crops.json has spring wheat only where USDA RMA insures wheat sown in spring),
     its guide or its windows; a county that grows it or a soil the survey rates for it lists it anywhere */
  const listedHere = (P, here, k) => !P.crops[k].regional || !here.crops || !!((here.crops.crops || {})[k] || (here.recipe && (here.recipe.crops || {})[k]) || (here.win && (here.win.windows || {})[k]));
  /* a crop whose county acres NASS withholds ("d", to protect individual farms) or gives only in part ("dPart"): the
     acres of it in USDA NASS's Cropland Data Layer, an estimate from satellite images (county_crops.json "est": the
     mean of the years, and each year's; tools/build_county_crops.py CDL_EST, potatoes so far), shown as one beside the
     census's own words, then its cautions: a year with none, or years more than EST_SWING-fold apart; more than the
     census leaves for the county (est.max: the state's census acres less what it publishes for the other counties); the
     layer's acres in the state more than EST_BIAS % off NASS's state survey of acres planted ("estimates" state); and
     NASS's check of the layer's class in the state ("estimates" acc: in the states it mapped and checked as one, where
     it did so, "group"), low under EST_LOW %, under EST_FEW test pixels mapped right (about 20 acres), none mapped right
     or no test fields. Any of them, or fewer than the census's published part: "take the estimate as rough". Figures
     are compared as shown. It never orders the crop list or picks the crop first: those stay with NASS's survey and
     census figures (cropList, pick). "" where none */
  const EST_LOW = 80, EST_FEW = 100, EST_BIAS = 10, EST_SWING = 3;
  function estNote(k, here) {
    const q = here && here.cc && here.cc.crops ? here.cc.crops[k] : null, e = q && q.est, E = here && here.crops ? here.crops.estimates : null;
    if (!e || !ok(e.acres) || !(q.d || q.dPart) || !E) return "";
    const nm = esc(cropShort(k).toLowerCase()), n = x => fmt(x, 0), yrs = E.years || [], C = (E.crops && E.crops[k]) || {}, acc = C.acc || null;
    const acres = x => `${n(x)} acre${x === 1 ? "" : "s"}`, sum = L => L.reduce((a, b) => a + b, 0);
    const two = x => { const p = 10 ** Math.max(0, Math.floor(Math.log10(Math.max(1, x))) - 1); return Math.round(x / p) * p; }, about = x => n(two(x)); // two figures: "about 58,000"
    const src = q.src === "SURVEY" ? `NASS's ${esc(q.yrs || "")} survey` : `the ${esc(q.yrs || "2022")} Census of Agriculture`;
    const census = q.dPart && ok(q.acres) ? `${src} withholds the county's total (to protect individual farms) but publishes at least ${acres(q.acres)}, a part of it` : `${src} withholds the county's acres (to protect individual farms)`;
    const B = (e.by || []).length === yrs.length && yrs.length > 1 ? e.by : [];
    const by = B.length ? ` (${B.map((a, i) => `${a ? n(a) : "none"} in ${yrs[i]}`).join(", ")})` : "";
    const span = yrs.length > 1 ? `a year in ${yrs[0]}–${yrs[yrs.length - 1]}` : yrs.length ? `in ${yrs[0]}` : "";
    const shown = two(e.acres), under = q.dPart && ok(q.acres) && shown < q.acres; // as shown (Walsh, ND: 15,619 is "about 16,000", beside 15,946)
    const st = esc(here.stName || here.st || "this state"), notes = [];
    let rough = under;
    const none = yrs.filter((y, i) => B.length && !B[i]);
    if (none.length) { notes.push(`The figure rests on ${andList(yrs.filter(y => !none.includes(y)).map(String))} alone: the layer found none in ${andList(none.map(String))}.`); rough = true; }
    else if (B.length && Math.max(...B) > EST_SWING * Math.min(...B)) { notes.push(`The layer's ${B.length === 2 ? "two years differ" : "years differ"} more than threefold.`); rough = true; }
    if (ok(e.max) && shown > e.max) {
      notes.push(`That is more than the census leaves for the county: ${st}'s ${esc(String((C.census && C.census.yr) || q.yrs || ""))} total, less what it publishes for its other counties, is ${e.max ? acres(e.max) : "none"}.`);
      rough = true;
    }
    const S = C.state;
    if (S && (S.cdl || []).length && (S.survey || []).length === S.cdl.length && sum(S.survey) > 0) {
      const r = sum(S.cdl) / sum(S.survey), pct = Math.round(Math.abs(r - 1) * 100);
      if (pct > EST_BIAS) {
        const ys = S.yrs.length > 1 ? `a year in ${S.yrs[0]}–${S.yrs[S.yrs.length - 1]}` : `in ${S.yrs[0]}`;
        notes.push(`Across ${st} the layer maps about ${about(sum(S.cdl) / S.cdl.length)} acres of ${nm} ${ys}, where NASS's survey gives about ${about(sum(S.survey) / S.survey.length)} planted: it runs about ${pct}% ${r > 1 ? "high" : "low"} in the state, and may in the county too.`);
        rough = true;
      }
    }
    if (acc && acc.yr) {
      const where = acc.group ? `${esc(acc.group)}, mapped and checked as one` : st, chk = `NASS's ${acc.yr} check of the layer`;
      if (!ok(acc.prod)) { notes.push(`${chk} had no ${nm} test fields in ${where}, so how well it maps ${nm} there is not known.`); rough = true; }
      else if (!(acc.px > 0)) { notes.push(`${chk} in ${where}: none of the ${nm} in its test fields was mapped as ${nm}.`); rough = true; }
      else if (!(acc.px >= EST_FEW)) { notes.push(`${chk} had few ${nm} test fields in ${where} (it found ${Math.round(acc.prod)}% of the ${nm} in them).`); rough = true; }
      else {
        const pa = Math.round(acc.prod), ua = ok(acc.user) ? Math.round(acc.user) : null; // the figures as shown
        notes.push(`${chk} in ${where}: it found ${pa}% of the ${nm} in its test fields${ua !== null ? `, and ${ua}% of what it mapped as ${nm} was ${nm}` : ""}.`);
        if (pa < EST_LOW || ua === null || ua < EST_LOW) rough = true;
      }
    }
    return `<p class="fine fp-est"><b>${esc(cropShort(k))} acres in ${esc(ctyName(here.cc))}:</b> ${census}. USDA NASS's Cropland Data Layer, mapped from satellite images, shows about <b>${about(e.acres)} acres</b> ${span}${by}${under ? ", fewer than the census's published part" : ""}: an estimate, not a census figure. ${notes.join(" ")}${rough ? " Take the estimate as rough." : ""}</p>`;
  }
  // this state sows wheat in spring too (its county lists have spring wheat): its "wheat" is called winter wheat
  const springHere = here => !!(here && here.crops && (here.crops.crops || {}).wheat_spring);
  /* yields here: the soil survey's for this soil (dryland, irrigated), then NASS's mean for the county, else its crop
     district, else the state: all fields, and dryland and irrigated where NASS split them (to 2018 or 2019); each with
     its years. Rows: [label, dryland, irrigated, all fields, unit, years note] */
  function yieldsHere(k, here, soil) {
    const rows = [];
    const sv = soil.ok ? soil.yields.filter(y => SURVEY_NAME[k] && SURVEY_NAME[k].test(y.cropname || "")) : [];
    sv.forEach(y => { const a = num(y.nonirryield_r), b = num(y.irryield_r); if (ok(a) || ok(b)) rows.push([`This soil (soil survey, ${y.cropname})`, a, b, null, (y.yldunits || "").toLowerCase(), ""]); });
    const my = (liveRev("soilYield") || {})[k]; // this field's own yields, given by the farmer: in place of the survey's
    if (my) { if (rows.length) { if (ok(my.yNon)) rows[0][1] = my.yNon; if (ok(my.yIrr)) rows[0][2] = my.yIrr; } else rows.push(["This field (your value)", my.yNon ?? null, my.yIrr ?? null, null, String(my.unit || "").toLowerCase(), ""]); }
    const cr = here.crops, cc = here.cc && here.cc.crops ? here.cc.crops[k] : null, has = c => c && (ok(c.y) || ok(c.yIrr) || ok(c.yNon));
    const [c, who] = has(cc) ? [cc, ctyName(here.cc)]
      : cr && here.asd && cr.asdYields && has((cr.asdYields[here.asd] || {})[k]) ? [cr.asdYields[here.asd][k], `${titleCase((cr.asds || {})[here.asd] || "the district")} district`]
      : cr && cr.stateYields && has(cr.stateYields[k]) ? [cr.stateYields[k], here.stName || "The state"] : [null, ""];
    if (c) {
      const yl = x => String(x).replace(/\s*,\s*/g, ", "); // "2020,2021" -> "2020, 2021"
      const yrs = [c.yYrs && `all fields ${yl(c.yYrs)}`, (c.yNonYrs || c.yIrrYrs) && `dryland and irrigated ${yl(c.yNonYrs || c.yIrrYrs)}`].filter(Boolean).join("; ");
      rows.push([`${who} average (USDA NASS)`, c.yNon ?? null, c.yIrr ?? null, c.y ?? null, (c.yUnit || "").toLowerCase(), yrs]);
    }
    return rows;
  }
  const titleCase = s => String(s || "").toLowerCase().replace(/\b\w/g, x => x.toUpperCase());
  // a county list's name as a place: "Hale County"; one that names its kind already stays ("Capitol Planning Region",
  // Connecticut's county-equivalents since 2022, made from its old counties in county_crops.json)
  const ctyName = c => { const n = titleCase(c && c.name); return /\b(county|region|parish|borough)$/i.test(n) ? n : `${n} County`; };

  /* ---------- planting windows ---------- */
  function windows(k, here) {
    const out = { agrilife: [], rma: [], refs: here.win ? here.win.refs || {} : {}, crop: k };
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
  /* a window's sources, each once: its "src", then the others it names (srcAlso: the guides its note also rests on;
     srcSoil: its soil temperature's; srcFrost, srcLatest and the like: a date's own source) */
  const winSrcs = a => [...new Set([a.src, ...Object.keys(a).filter(k => /^src[A-Z]/.test(k)).flatMap(k => [].concat(a[k]))].filter(x => typeof x === "string" && x))];
  // does a window's variant suit irrigated or dryland: true, false, or null when it says neither
  const fitsWater = (x, irrigated) => { const v = String(x.variant || ""); return /dryland/i.test(v) ? !irrigated : /irrigat/i.test(v) ? irrigated : null; };
  // the default planting date: the middle of AgriLife's optimum (or window) here, else of RMA's earliest to final
  // date, else the crop table's own (FAO-56's planting month for its stage row), moved up to a window's start where the
  // window gives no end and the table's date comes before it
  function defaultPlant(k, P, win, irrigated) {
    if (HAY.has(k)) { const g = hayDates(P.crops[k], view && view.w, k); return { ...g.green, why: g.local ? "freeze" : "table" }; } // green-up; AgriLife's hay windows are for new stands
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
    /* a window with a start only and no end here (no latest date, no RMA final date): the table's date, but not before the
       window's start (a table date in the half year before the start, or none, gives the start) */
    const s0 = a ? mdOf(a.from) : null, doy = q => Date.UTC(2001, q.m, q.d) / 864e5;
    if (s0 && (!p || (doy(p) - doy(s0) + 365) % 365 > 182)) return { ...s0, why: "AgriLife" };
    return p ? { ...p, why: "table" } : { m: 3, d: 15, why: "none" };
  }

  /* A hay crop's season here: green-up at this place's typical last spring freeze and the end at its first fall freeze
     (the crop table's are central Texas's, Waco's average freezes; its basis: FAO-56 runs alfalfa's season between the
     spring and fall freezes); the table's dates where the record has no freeze in a typical year or is not read yet */
  function hayDates(c, w, crop) {
    const sn = (c && c.season) || {}, g0 = mdOf(sn.greenup), e0 = mdOf(sn.end);
    let out = null;
    if (w) {
      const F = freezes(w, crop), sp = F.map(x => x.spring).filter(ok), fa = F.map(x => x.fall).filter(ok);
      if (sp.length * 2 > F.length && fa.length * 2 > F.length) {
        const at = doy => { const x = new Date(Date.UTC(2001, 0, 1 + Math.round(doy))); return { m: x.getUTCMonth(), d: x.getUTCDate() }; };
        out = { green: at(median(sp)), end: at(median(fa)), local: true };
      }
    }
    out = out || { green: g0 || { m: 2, d: 11 }, end: e0 || { m: 10, d: 21 }, local: false };
    const my = liveRev("freeze"); // this field's own freeze dates, given by the farmer
    if (my) { if (mdOf(my.spring)) out.green = mdOf(my.spring); if (mdOf(my.fall)) out.end = mdOf(my.fall); out.local = true; out.mine = true; }
    return out;
  }
  /* its stages fitted to that season (the mid stage takes up the change) and its cuttings: the first as long after
     green-up, and the last as long before the end, as in the crop table, every cutEvery days (their middle) between */
  function haySeason(P, plant, w) {
    const s0 = P.season, at = t => { const q = mdOf(t); return q ? Wd.epochDay(2001, q.m, q.d) : null; };
    const hd = hayDates(P, w, S.crop), pd = Wd.epochDay(2001, plant.m, plant.d);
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

  /* ---------- revised values (docs/PLAN_fieldplan_revisions.md; the rows: tools/fieldplan_revisions_format.md) ----------
     The guide's files are never edited: applyRevisions() returns patched copies for the place on show, in this order:
     the guide's value, then the approved rows (data/fieldplan/revisions.json and <ST>/revisions.json), then this
     browser's own (fg.fieldplan.rev). Within each the most specific place wins (field > county > district > state >
     nation), and your own beat shared ones at any place size (an approved county row too). A row changes only the place
     it names: a district row reaches a county that uses the district's value, and a county with its own value keeps it.
     KINDS lists what may be revised: its group on the form; its items (key, label, unit, the range for everyone, the
     bounds past which a value is impossible, or its choices); who may revise it (P: for your own plan; E: for everyone,
     after review; none: weather and the county and district lookup); its scopes; what its sub-key names (which row of
     its table); the file and the place in this code its value is read from; and apply(), which patches the copy (or
     gives the reason a row is skipped). Rows for the field itself (soil, freeze dates, this soil's yields) go to live:
     those values are read live at the point (soilModel, hayDates, yieldsHere). */
  // REV-BLOCK-START: the tests read this block on its own (it uses only ok, num, lateOf, fitsWater and DIM from above, and EXPR from below in choiceTests)
  const LEVEL = { nation: 0, state: 1, district: 2, county: 3, field: 4 };
  const FIELD_M = 400; // a field's own row is used within about 400 m (a quarter section) of its point, in the same county
  const TEXT_MAX = 400;
  const it = (key, label, unit, range, hard, choices) => ({ key, label, unit, range: range || null, hard: hard || null, choices: choices || null });
  const DATES = (keys, labels) => keys.map((k, i) => it(k, labels[i], "date"));
  const YN = [0, 1], PLACES = ["state", "district", "county", "field"], ALL = ["nation", ...PLACES];
  // a guide value's state-wide yield, for the range 0.2–3 × it
  const stateYield = (c, r) => { const s = ((c.guide.here.crops || {}).stateYields || {})[r.crop], b = s && (ok(s[r.item]) ? s[r.item] : s.y); return ok(b) ? [0.2 * b, 3 * b] : null; };
  const LAB = ["n0", "nSlope", "pCrit", "p0", "pSlope", "kCrit", "k0", "kSlope"];
  /* a state guide's final rate for everyone: 0 to the result's own cap ("max" in fert_recipe.json, else the cap for its
     nutrient: lb an acre, Lime 40,000 lb or 20 t; any other result 500) */
  const OUT_MAX = { N: 500, Nfall: 500, Nside: 500, Npre: 500, P2O5: 400, P2O5band: 400, K2O: 700, S: 100, Zn: 25, B: 10, Mn: 50, Cu: 25, Mg: 400, Ca: 1000, Cl: 100, Fe: 50, Mo: 2 };
  const outCap = (k, spec) => (spec && ok(spec.max) ? spec.max : /^lime/i.test(k) ? (/^\s*(t|tons?)\b/i.test(String((spec && spec.unit) || "")) ? 20 : 40000) : OUT_MAX[k] || 500);
  const outMax = (c, r) => { const R = c.guide.here.recipe, sp = R && R.crops && R.crops[r.crop] && (R.crops[r.crop].outputs || {})[r.item]; return [0, outCap(r.item, sp)]; };
  /* a choice whose values are codes, not numbers: compared with == or !=, tested as a condition (?, &&, ||, !), in any
     formula of the guide (its inputs' conversions, vars and results, and the "nonStateIf" conditions of its results,
     notes, timing lines and cautions). A revised code would change
     which branch a formula takes, not a number (KS's target pH 6.7 for 6.8 gave no lime at all), so it is refused.
     tools/check_revisions.py refuses the same (the same text test, and tools/fert_eval.py choice_uses()'s parser) */
  const CODES = new WeakMap(), TESTS = new WeakMap();
  /* every formula of a recipe as [the crop whose own formula it is, else null; the text] (as tools/fert_eval.py
     formulas(): a crop's vars, results and notes, and its timing lines, are its own) */
  function recipeSites(R) {
    const fs = [], crops = R.crops || {}, mine = k => (Object.prototype.hasOwnProperty.call(crops, k) ? k : null);
    (R.inputs || []).forEach(i => { if (i.convert) fs.push([null, i.convert]); });
    const ns = k => x => { if (x && typeof x === "object" && x.nonStateIf) fs.push([k, x.nonStateIf]); };
    Object.entries(crops).forEach(([k, c]) => { Object.values(c.vars || {}).forEach(f => fs.push([k, f])); Object.values(c.outputs || {}).forEach(o => { fs.push([k, o.f]); ns(k)(o); }); (c.notes || []).forEach(ns(k)); });
    Object.entries(R.timing || {}).forEach(([k, L]) => (Array.isArray(L) ? L : []).forEach(ns(mine(k)))); (R.cautions || []).forEach(ns(null));
    // and the tables' formula cells ({v, f})
    Object.values(R.tables || {}).forEach(t => (Array.isArray(t && t.cells) ? t.cells.flat() : []).forEach(c => { if (c && typeof c === "object" && typeof c.f === "string") fs.push([null, c.f]); }));
    return fs.map(([k, f]) => [k, String(f)]);
  }
  // every formula of a recipe, as text
  function recipeFormulas(R) { return recipeSites(R).map(x => x[1]); }
  function codeChoices(R) {
    if (!R) return new Set();
    if (CODES.has(R)) return CODES.get(R);
    const all = recipeFormulas(R).join("\n"), out = new Set();
    (R.choices || []).forEach(ch => {
      const k = String(ch.key).replace(/[^A-Za-z0-9_]/g, "");
      const re = new RegExp("\\b" + k + "\\s*([!=]=|\\?|&&|\\|\\|)|([!=]=|&&|\\|\\||!|\\?)\\s*" + k + "\\b(?!\\s*[-+*/^<>=])");
      if (k && (ch.codes || re.test(all))) out.add(ch.key);
    });
    CODES.set(R, out);
    return out;
  }
  /* the tests the guide's formulas make on a value choice with <, <=, > or >= against a number: { key: [[op, n], ...] },
     the choice on the left. What is tested is the choice itself, a var that can be the choice unchanged (WI: rp = om >
     10 ? -1 : ... : rng), or a bracket that can be ((has(cec) ? cec : tex) <= 5). A sign or a sentinel is such a test
     (KS: approach > 0, 0 for sufficiency; AR: prevr > 500, 999 for a new field; MD and VA: prev < 0, -1 after soybean).
     A revised value that falls on the other side of any of them than the guide's value would switch a formula to
     another branch (KS sufficiency revised to 0.5 gave a build-up rate of 426 lb P2O5), so it is refused, for everyone
     and for your own plan. Parsed by EXPR.tree (further down; read only when this runs). tools/fert_eval.py
     choice_tests() is the same, for tools/check_revisions.py */
  function choiceTests(R) {
    if (!R) return {};
    if (TESTS.has(R)) return TESTS.get(R);
    const tree = f => { try { return EXPR.tree(String(f)); } catch (e) { return null; } };
    // the nodes whose value a formula can take unchanged: itself, and each branch of a ?:
    const ends = e => (!Array.isArray(e) ? [] : e[0] === "?:" ? [...ends(e[2]), ...ends(e[3])] : [e]);
    /* a number: a literal, or one of the guide's named numbers: the recipe's "coef", else a crop's own (in a crop's own
       formula, that crop's value; in a formula for every crop, as a conversion or a table cell, each crop's value) */
    const has = (m, n) => !!m && Object.prototype.hasOwnProperty.call(m, n), RC = R.coef || {};
    const OWN = Object.fromEntries(Object.entries(R.crops || {}).map(([k, c]) => [k, c.coef || {}]));
    const lits = (e, cr) => (!Array.isArray(e) ? [] : e[0] === "num" ? [e[1]] : e[0] === "var" && has(RC, e[1]) ? [+RC[e[1]].value]
      : e[0] === "var" ? [...new Set(cr !== null ? (has(OWN[cr], e[1]) ? [+OWN[cr][e[1]].value] : []) : Object.values(OWN).filter(m => has(m, e[1])).map(m => +m[e[1]].value))]
      : e[0] === "u-" && Array.isArray(e[1]) && (e[1][0] === "num" || e[1][0] === "var") ? lits(e[1], cr).map(x => -x) : []);
    const FLIP = { "<": ">", "<=": ">=", ">": "<", ">=": "<=" };
    const vars = [];
    Object.values(R.crops || {}).forEach(c => Object.entries(c.vars || {}).forEach(([n, f]) => vars.push([n, tree(f)])));
    const trees = recipeSites(R).map(([k, f]) => [k, tree(f)]), out = {};
    (R.choices || []).forEach(ch => {
      const names = new Set([String(ch.key)]), is = e => ends(e).some(x => x[0] === "var" && names.has(x[1]));
      for (let more = true; more; ) { more = false; vars.forEach(([n, t]) => { if (!names.has(n) && is(t)) { names.add(n); more = true; } }); }
      const tests = [], seen = new Set();
      const walk = (e, cr) => {
        if (!Array.isArray(e) || e[0] === "num" || e[0] === "var") return;
        if (FLIP[e[0]]) {
          const a = lits(e[2], cr), b = lits(e[1], cr), ts = a.length && is(e[1]) ? a.map(x => [e[0], x]) : b.length && is(e[2]) ? b.map(x => [FLIP[e[0]], x]) : [];
          ts.forEach(t => { if (!seen.has(t.join(" "))) { seen.add(t.join(" ")); tests.push(t); } });
        }
        (e[0] === "call" ? e[2] : e.slice(1)).forEach(x => walk(x, cr));
      };
      trees.forEach(([k, t]) => walk(t, k));
      if (tests.length) out[ch.key] = tests;
    });
    TESTS.set(R, out);
    return out;
  }
  const passes = (op, a, n) => (op === "<" ? a < n : op === "<=" ? a <= n : op === ">" ? a > n : a >= n);
  const optOfRow = (R, r) => { const ch = R && (R.choices || []).find(x => x.key === r.sub); return ch ? { ch, o: ch.options.find(x => x.id === r.item) || null } : null; };
  // a value choice's range for everyone: the option's own ("range"), else half to twice the guide's value (a 0 stays 0)
  const choiceRange = (c, r) => { const x = optOfRow(c.guide.here.recipe, r), v = x && x.o ? +x.o.value : NaN; return !x || !x.o || !ok(v) || codeChoices(c.guide.here.recipe).has(x.ch.key) ? null : x.o.range || (v >= 0 ? [v / 2, v * 2] : [v * 2, v / 2]); };
  /* a choice value refused for everyone and for your own plan: a code, a value on the other side of a test the
     formulas make on it than the guide's (choiceTests), or past the option's impossible limits ("hard", else its sign) */
  const choiceRefused = (c, r, v) => {
    const R = c.guide.here.recipe, x = optOfRow(R, r);
    if (!x || !x.o) return null;
    if (codeChoices(R).has(x.ch.key)) return "this choice's values are codes the guide's formulas test, not numbers: not revised (a final rate can be)";
    const g = +x.o.value, t = ok(v) && ok(g) ? (choiceTests(R)[x.ch.key] || []).find(([op, n]) => passes(op, g, n) !== passes(op, v, n)) : null;
    if (t) return `the guide's formulas test this value (${t[0]} ${t[1]}): ${v} is on the other side of it from the guide's ${g}, so it would switch a formula to another branch: not revised (a final rate can be)`;
    return outside(x.o.hard || (+x.o.value >= 0 ? [0, null] : [null, 0]), v) ? `impossible value ${v}` : null;
  };
  // a params.json row by its key column, in the copy (made only when the guide has that row)
  const prow = (c, table, col, key) => { if (!c.guide.find(table, col, key)) return undefined; const t = c.file("params")[table]; return t.rows.find(x => x[col] === key); };
  const webUrl = u => (typeof u === "string" && /^https?:\/\/\S+$/i.test(u.trim()) ? u.trim() : ""); // a link the page may show (never javascript: or mailto:)
  // a revision's source as a reference the card's Sources list numbers ([text, link]); the row's id names it
  function refOf(r, refs) {
    const s = r.source;
    if (!s || !refs) return [];
    const t = typeof s === "string" ? [s, ""] : [[s.title, s.where].filter(Boolean).join(", "), webUrl(s.url) || (s.doi ? `https://doi.org/${s.doi}` : "")];
    refs[`rev:${r.id}`] = t;
    return [`rev:${r.id}`];
  }
  /* a state guide's named numbers and printed tables (fert_recipe.json "coef", crops[crop].coef and "tables";
     tools/fieldplan_recipe_format.md), revised one by one: fert-coef names a number (item; crop for a crop's own number,
     none for the guide's number for every crop), fert-cell a table's cell (sub: the table; item: "<row id>" for a 1-D
     table or a whole row, else "<row id>|<col id>"), fert-key where a row or column of a table starts (item: "rows|<id>",
     "cols|<id>", or "cols|<row id>|<col id>" in a ragged table). Ids are the addresses: they never change when a key is
     revised. A number or table renamed keeps its old names in "aliases", so rows made before still find it. */
  const own = (m, k) => !!m && typeof m === "object" && Object.prototype.hasOwnProperty.call(m, k);
  // the name a row's name stands for: itself, else the number or table that lists it in its aliases
  const named = (m, k) => (own(m, k) ? k : m && typeof m === "object" ? Object.keys(m).find(n => m[n] && Array.isArray(m[n].aliases) && m[n].aliases.includes(k)) || null : null);
  const coefOf = (R, r) => { const m = !R ? null : r.crop ? ((R.crops || {})[r.crop] || {}).coef : R.coef, n = named(m, r.item); return n ? m[n] : null; };
  const tabOf = (R, r) => { const n = R ? named(R.tables, r.sub) : null; return n ? R.tables[n] : null; };
  // a row's slot in recipeRun()'s uses: "coef:<name>", "cell:<table>|<cell id>"; a key's: any cell of its table ("cell:<table>|")
  const revSlot = (R, r) => (r.kind === "fert-coef" ? (n => (n ? `coef:${n}` : null))(named(!R ? null : r.crop ? ((R.crops || {})[r.crop] || {}).coef : R.coef, r.item))
    : r.kind === "fert-cell" || r.kind === "fert-key" ? (n => (!n ? null : r.kind === "fert-cell" ? `cell:${n}|${r.item}` : `cell:${n}|`))(R ? named(R.tables, r.sub) : null) : null);
  const idsOf = ax => ax.keys.map((k, i) => (ax.ids ? String(ax.ids[i]) : k === null ? String(i) : String(k))); // as lookup() names the cells
  const colsAt = (t, i) => (Array.isArray(t.cols) ? t.cols[i] : t.cols);
  // a cell: [the list that holds it, its index], or null
  function cellAt(t, item) {
    const p = String(item).split("|"), i = idsOf(t.rows).indexOf(p[0]);
    if (i < 0 || p.length > 2 || !Array.isArray(t.cells)) return null;
    const row = t.cells[i];
    if (!t.cols || !Array.isArray(row)) return p.length === 1 ? [t.cells, i] : null;
    const ax = colsAt(t, i), j = ax && p.length === 2 ? idsOf(ax).indexOf(p[1]) : -1;
    return j < 0 ? null : [row, j];
  }
  const cellNum = x => (x && typeof x === "object" ? x.v : x); // a formula cell's own number
  // a key: [its axis, its index]; an exact axis's keys are codes (a choice's values), and a step axis's last (null) none
  function keyAt(t, item) {
    const p = String(item).split("|");
    let A = null, id = p[1];
    if (p[0] === "rows" && p.length === 2) A = t.rows;
    else if (p[0] === "cols" && p.length === 2 && t.cols && !Array.isArray(t.cols)) A = t.cols;
    else if (p[0] === "cols" && p.length === 3 && Array.isArray(t.cols)) { const i = idsOf(t.rows).indexOf(p[1]); A = i >= 0 ? t.cols[i] : null; id = p[2]; }
    if (!A || A.read === "exact" || !Array.isArray(A.keys)) return null;
    const i = idsOf(A).indexOf(id);
    return i < 0 || A.keys[i] === null ? null : [A, i];
  }
  const half2 = v => (v > 0 ? [v / 2, v * 2] : v < 0 ? [v * 2, v / 2] : null);
  const clip = (b, h) => (!h ? b : [ok(h[0]) && (!ok(b[0]) || b[0] < h[0]) ? h[0] : b[0], ok(h[1]) && (!ok(b[1]) || b[1] > h[1]) ? h[1] : b[1]]);
  const isPh = u => /^\s*(soil |buffer )?ph\b/i.test(u || "");
  /* the range for everyone, from the guide's own recipe: a number's "range" (else half to twice it); a cell's table
     "range", else half to twice the cell widened by the table's slack (20 lb for a table in lb), within its hard limits
     (an empty cell has none: it is never revised); a key: pH the guide's +-0.5, others half to 1.5 times it, always
     between its neighbours and within the axis's hard limits */
  const coefRange = (c, r) => { const co = coefOf(c.guide.here.recipe, r); return !co || co.fixed ? null : co.range || (co.oneOf ? null : half2(+co.value)); };
  const cellRange = (c, r) => {
    const t = tabOf(c.guide.here.recipe, r), at = t && cellAt(t, r.item), v = at ? cellNum(at[0][at[1]]) : null;
    if (!ok(v)) return null;
    if (t.range) return t.range;
    const s = ok(t.slack) ? t.slack : 0, b = v >= 0 ? [v / 2, v * 2] : [v * 2, v / 2];
    return clip([b[0] - s, b[1] + s], t.hard);
  };
  const keyRange = (c, r) => {
    const t = tabOf(c.guide.here.recipe, r), at = t && keyAt(t, r.item);
    if (!at) return null;
    const [A, i] = at, k = A.keys, g = k[i], b = isPh(A.unit) ? [g - 0.5, g + 0.5] : g >= 0 ? [g / 2, g * 1.5] : [g * 1.5, g / 2];
    return clip(clip(b, [i > 0 ? k[i - 1] : null, i + 1 < k.length && k[i + 1] !== null ? k[i + 1] : null]), A.hard);
  };
  // the unit a number's, a cell's or a key's value is in, as the guide prints it (never converted)
  const unitOfRow = (R, r) => {
    if (r.kind === "fert-coef") { const co = coefOf(R, r); return co ? co.unit || "" : ""; }
    const t = tabOf(R, r);
    if (!t) return "";
    if (r.kind === "fert-cell") return t.unit || "";
    const at = keyAt(t, r.item);
    return at ? at[0].unit || "" : "";
  };
  /* why a value cannot be used, even for your own plan (R: the recipe it is laid on), else null: no such number, cell
     or key; a unit conversion or definition; a value a number cannot take ("oneOf"); an empty cell; a key out of order;
     an impossible value (past "hard") */
  function guideRefused(R, r, v) {
    if (r.kind === "fert-coef") {
      const co = coefOf(R, r);
      if (!co) return r.crop && coefOf(R, { item: r.item }) ? `the guide's number for every crop (${Object.keys((R && R.crops) || {}).map(k => (typeof cropShort === "function" ? cropShort(k).toLowerCase() : k)).join(", ")}): leave the crop out` // the crops by name (the gate's copy of this block has no cropShort)
        : !r.crop && Object.values((R && R.crops) || {}).some(x => named(x && x.coef, r.item)) ? "a crop's own number: name the crop" : "no such number in this state's guide";
      if (co.fixed) return "a unit conversion or definition: not revised";
      if (Array.isArray(co.oneOf) && !co.oneOf.includes(v)) return `one of ${co.oneOf.join(", ")} only (a table's columns)`;
      return outside(co.hard, v) ? `impossible value ${v} ${co.unit || ""}`.trim() : null;
    }
    const t = tabOf(R, r);
    if (!t) return "no such table in this state's guide";
    if (r.kind === "fert-cell") {
      const at = cellAt(t, r.item);
      if (!at) return "no such cell in this table";
      if (at[0][at[1]] === null) return "the guide gives no value here";
      return outside(t.hard, v) ? `impossible value ${v} ${t.unit || ""}`.trim() : null;
    }
    const at = keyAt(t, r.item);
    if (!at) return "no such row or column (or its keys are codes)";
    const [A, i] = at, k = A.keys;
    if ((i > 0 && !(v > k[i - 1])) || (i + 1 < k.length && k[i + 1] !== null && !(v < k[i + 1]))) return "the rows would be out of order";
    return outside(A.hard, v) ? `impossible value ${v} ${A.unit || ""}`.trim() : null;
  }
  // the number, cell or key a row changes in the copy (c.set keeps the guide's value for the mark), else the reason not
  function setGuide(c, r, lvl, v) {
    const R = c.file("recipe"), why = guideRefused(R, r, v);
    if (why) return why;
    if (r.kind === "fert-coef") return void c.set(r, lvl, coefOf(R, r), "value", v);
    const t = tabOf(R, r);
    if (r.kind === "fert-key") { const [A, i] = keyAt(t, r.item); return void c.set(r, lvl, A.keys, i, v); }
    const [a, i] = cellAt(t, r.item), x = a[i];
    if (x && typeof x === "object") c.set(r, lvl, x, "v", v); else c.set(r, lvl, a, i, v);
  }
  const KINDS = [
    { kind: "crops-grown", group: "Crops grown", label: "Crops grown in the county (list order, default crop)", who: "PE", scopes: ["county", "field"], crop: true,
      items: [it("grown", "Grown here", "yes/no", null, null, YN), it("first", "Comes first (the default crop)", "yes/no", null, null, YN)],
      file: "<ST>/county_crops.json counties[fips].crops", read: "cropList(); the default crop in RENDER's pick()",
      apply(c, r, lvl, v) {
        c.file("crops");
        const cc = c.here.cc;
        if (!cc) return "no crop list for this county";
        const L = cc.crops = cc.crops || {}, had = L[r.crop];
        if (r.item === "grown") { if (v && !had) c.set(r, lvl, L, r.crop, { acres: 0, added: true }, 0, 1); else if (!v && had) c.set(r, lvl, L, r.crop, undefined, 1, 0); else c.mark(r, lvl, had ? 1 : 0, v); return; }
        if (!had) c.set(r, lvl, L, r.crop, { acres: 0, added: true, first: !!v }, 0, v);
        else c.set(r, lvl, had, "first", !!v, had.first ? 1 : 0, v);
      } },
    { kind: "yield", group: "Yield goal", label: "Default yield goal (USDA NASS county, district or state average)", who: "PE", scopes: PLACES, crop: true,
      items: [it("y", "All fields", "the crop's NASS unit", stateYield, [0, null]), it("yNon", "Dryland", "the crop's NASS unit", stateYield, [0, null]), it("yIrr", "Irrigated", "the crop's NASS unit", stateYield, [0, null])],
      file: "<ST>/county_crops.json counties[fips].crops, asdYields, stateYields", read: "yieldsHere(), goalDefault()",
      apply(c, r, lvl, v) {
        const cr = c.file("crops");
        if (!cr) return "no NASS yields in this state";
        const at = lvl === "state" ? cr.stateYields : lvl === "district" ? (cr.asdYields || {})[c.asd] : ((cr.counties || {})[c.fips] || {}).crops, y = at && at[r.crop];
        if (!y) return `no ${lvl === "field" ? "county" : lvl} entry for this crop here`;
        // yieldsHere() takes the most specific average here: a county's (then a district's) own keeps it, unless your row beats an approved one there
        const has = q => !!q && (ok(q.y) || ok(q.yNon) || ok(q.yIrr)), cy = ((cr.counties || {})[c.fips] || {}).crops, dy = (cr.asdYields || {})[c.asd];
        if (!c.whole && !c.over && (lvl === "state" || lvl === "district") && has(cy && cy[r.crop])) return "this county has its own NASS average for this crop";
        if (!c.whole && !c.over && lvl === "state" && has(dy && dy[r.crop])) return "this crop district has its own NASS average for this crop";
        if (!y.yUnit) { const s = ((cr.asdYields || {})[c.asd] || {})[r.crop] || (cr.stateYields || {})[r.crop]; if (s && s.yUnit) y.yUnit = s.yUnit; }
        c.set(r, lvl, y, r.item, v);
      } },
    { kind: "soil-yield", group: "Yield goal", label: "Soil survey yields at the field", who: "P", scopes: ["field"], crop: true,
      items: [it("yNon", "Dryland", "the survey's unit (row's unit)", null, [0, null]), it("yIrr", "Irrigated", "the survey's unit (row's unit)", null, [0, null])],
      file: "live (the soil survey at the point)", read: "yieldsHere() through liveRev('soilYield')",
      apply(c, r, lvl, v) { const L = c.live.soilYield = c.live.soilYield || {}, y = L[r.crop] = L[r.crop] || { unit: r.unit || "" }; c.set(r, lvl, y, r.item, v, null); } },
    { kind: "window", group: "Planting date", label: "Extension planting windows (plant from, best yields, latest)", who: "PE", scopes: ["district", "county", "field"], crop: true,
      sub: "the water the window is for: irrigated or dryland (empty: every regular window here)",
      items: DATES(["from", "bestFrom", "bestTo", "latest"], ["Plant from", "Best yields from", "Best yields to", "Latest"]),
      file: "<ST>/windows.json, TX agrilife_windows.json: windows[crop]", read: "windows(), defaultPlant(), mainWin() and the planting date card",
      apply(c, r, lvl, v) {
        const win = c.file("win"), W = win && win.windows && win.windows[r.crop];
        if (!W || !W.length || !c.asd) return "no planting window for this crop here";
        // the windows this place uses, as windows() picks them: a district row only those for the whole district
        const mine = lvl === "district" ? [] : W.filter(x => c.fips && (x.counties || []).includes(c.fips)), dist = W.filter(x => !x.counties && (x.asds || []).map(String).includes(c.asd));
        let L = mine.concat(dist.filter(x => !mine.includes(x)));
        if (!L.length) L = W.filter(x => (x.asdFallback || []).map(String).includes(c.asd));
        const reg = L.filter(x => !lateOf(x, win.refs) && (x.optimum || x.from)), irr = r.sub === "irrigated";
        const hit = r.sub ? [reg.find(x => fitsWater(x, irr) === true) || reg.find(x => fitsWater(x, irr) !== false)].filter(Boolean) : reg;
        if (!hit.length) return "no regular planting window here";
        hit.forEach(w => {
          if (r.item === "from") c.set(r, lvl, w, "from", v);
          else if (r.item === "latest") c.set(r, lvl, w, "latest", v, w.latest || w.to || null);
          else if (!w.optimum) { c.set(r, lvl, w, "optimum", [v, v], null, v); c.made.add(w.optimum); }
          else c.set(r, lvl, w.optimum, r.item === "bestFrom" ? 0 : 1, v);
        });
      } },
    { kind: "rma", group: "Planting date", label: "Crop insurance dates (USDA RMA), for your own plan only: USDA's legal dates", who: "P", scopes: ["county", "field"], crop: true,
      sub: "the practice as RMA writes it (empty: every row of the crop in the county)",
      items: DATES(["early", "final", "late"], ["Earliest planting", "Final planting", "Late planting to"]),
      file: "<ST>/rma_dates.json counties[fips][crop]", read: "windows(), mainRma(), defaultPlant()",
      apply(c, r, lvl, v) {
        const m = c.file("rma"), L = m && m.counties && c.fips && (m.counties[c.fips] || {})[r.crop];
        if (!L || !L.length) return "no insurance dates for this crop in this county";
        const hit = L.filter(x => !r.sub || String(x.practice || "").toLowerCase() === String(r.sub).toLowerCase());
        if (!hit.length) return "no such practice here";
        hit.forEach(x => c.set(r, lvl, x, r.item, v));
      } },
    { kind: "season", group: "Planting date", label: "Crop season (wheat harvest, hay green-up and end, days between cuttings)", who: "PE", scopes: ALL, crop: true,
      items: [...DATES(["plant", "harvest", "greenup", "firstCut", "lastCut", "end"], ["Planting", "Harvest", "Green-up", "First cutting", "Last cutting", "End of the season"]), it("cutEvery", "Days between cuttings", "days", [14, 60], [1, 120])],
      file: "crops.json crops[crop].season", read: "defaultPlant(), anchorHarvest(), hayDates(), haySeason()",
      apply(c, r, lvl, v) {
        const cr = c.file("P").crops[r.crop], sn = cr && cr.season;
        if (!sn || !(r.item in sn)) return "the crop table has no such season date for this crop";
        if (r.item === "cutEvery") c.set(r, lvl, sn, "cutEvery", [v, v], sn.cutEvery, v); else c.set(r, lvl, sn, r.item, v);
      } },
    { kind: "freeze", group: "Planting date", label: "Freeze threshold (the method: e.g. 28 °F for alfalfa)", who: "PE", scopes: ALL,
      items: [it("threshold", "A freeze is a low at or below", "°C", [-6, 2], [-15, 5])],
      file: "params.json values freezeC (a crop's own: live.freezeC)", read: "freezes(), hayDates(), the Your field card",
      apply(c, r, lvl, v) {
        if (r.crop) { const t = c.live.freezeC = c.live.freezeC || {}; c.set(r, lvl, t, r.crop, v, (c.guide.find("values", "key", "freezeC") || {}).value); return; }
        const x = prow(c, "values", "key", "freezeC");
        if (!x) return "no freeze threshold in params.json";
        c.set(r, lvl, x, "value", v);
      } },
    { kind: "freeze-dates", group: "Planting date", label: "My frost dates (this field's last spring and first fall freeze)", who: "P", scopes: ["field"],
      items: DATES(["spring", "fall"], ["Last spring freeze", "First fall freeze"]),
      file: "live (30 years of gridMET lows at the point)", read: "hayDates() through liveRev('freeze')",
      apply(c, r, lvl, v) { const f = c.live.freeze = c.live.freeze || {}; c.set(r, lvl, f, r.item, v, null); } },
    { kind: "soil", group: "Soil", label: "Soil water the roots can use, rooting limit, soil group (a field test or an NRCS visit)", who: "P", scopes: ["field"],
      items: [it("awc", "Available water", "in/in", [0, 0.5], [0, 1]), it("depth", "Rooting limit", "cm", [10, 300], [1, 1000]), it("group", "Hydrologic soil group", "group", null, null, ["A", "B", "C", "D"])],
      file: "live (the soil survey at the point)", read: "soilModel() through liveRev('soil')",
      apply(c, r, lvl, v) { const s = c.live.soil = c.live.soil || {}; c.set(r, lvl, s, r.item, v, null); } },
    { kind: "start", group: "Soil", label: "Soil water at planting (full, half, dry)", who: "PE", scopes: ALL,
      items: [it("full", "Full", "share", [0, 1], [0, 1]), it("half", "Half full", "share", [0, 1], [0, 1]), it("dry", "Dry", "share", [0, 1], [0, 1])],
      file: "params.json start", read: "compute() (f0), the Water card's list",
      apply(c, r, lvl, v) { const x = prow(c, "start", "key", r.item); if (!x) return "no such choice"; c.set(r, lvl, x, "f", v); } },
    { kind: "kc", group: "Water", label: "Crop water use (crop coefficients, stage lengths, root depth, allowed depletion, critical stages)", who: "PE", scopes: ALL, crop: true,
      sub: "critFrom, critTo: the critical stage's name as the crop table writes it",
      items: [it("kcIni", "Kc initial", "Kc", [0, 1.4], [0, 2]), it("kcMid", "Kc mid-season", "Kc", [0, 1.4], [0, 2]), it("kcEnd", "Kc end", "Kc", [0, 1.4], [0, 2]),
        it("stIni", "Initial stage", "days", [1, 200], [1, 365]), it("stDev", "Development stage", "days", [1, 200], [1, 365]), it("stMid", "Mid-season stage", "days", [1, 200], [1, 365]), it("stLate", "Late stage", "days", [1, 200], [1, 365]),
        it("zrIni", "Roots at planting", "m", [0.05, 3], [0.01, 5]), it("zrMax", "Deepest roots, irrigated", "m", [0.05, 3], [0.01, 5]), it("zrDry", "Deepest roots, dryland", "m", [0.05, 3], [0.01, 5]),
        it("p", "Allowed depletion (p)", "share", [0.1, 0.8], [0, 1]), it("critFrom", "Critical stage from", "days after planting", [0, 365], [0, 400]), it("critTo", "Critical stage to", "days after planting", [0, 365], [0, 400])],
      file: "crops.json crops[crop] (kc, stages, zr, zrMax, p, critical)", read: "compute(), runSeason(), kcAdj(), critOf()",
      apply(c, r, lvl, v) {
        const cr = c.file("P").crops[r.crop];
        if (!cr) return "no such crop in the crop table";
        const at = { kcIni: [cr.kc, 0], kcMid: [cr.kc, 1], kcEnd: [cr.kc, 2], stIni: [cr.stages, 0], stDev: [cr.stages, 1], stMid: [cr.stages, 2], stLate: [cr.stages, 3], zrIni: [cr.zr, 0], zrMax: [cr.zr, 1], zrDry: [cr.zrMax, 1], p: [cr, "p"] }[r.item];
        if (at) {
          if (!at[0]) return "the crop table has no such value for this crop";
          if (r.item.startsWith("st")) { const n = cr.stages.reduce((s, x, i) => s + (i === at[1] ? v : x), 0); if (n < 60 || n > 365) return `the stages would total ${n} days (60–365)`; }
          c.set(r, lvl, at[0], at[1], v); return;
        }
        const x = (cr.critical || []).find(q => q.name === r.sub && ok(q.from));
        if (!x) return "no such critical stage for this crop";
        c.set(r, lvl, x, r.item === "critFrom" ? "from" : "to", v);
      } },
    { kind: "runoff", group: "Water", label: "Runoff curve numbers (e.g. terraced or contoured rows, TR-55)", who: "E", scopes: ALL,
      sub: "the cover: row (row crops) or hay", subNeed: true, items: ["A", "B", "C", "D"].map(g => it(g, `Soil group ${g}`, "curve number", [30, 98], [1, 100])),
      file: "params.json curveNumbers", read: "compute() (cn), runSeason()",
      apply(c, r, lvl, v) { const x = prow(c, "curveNumbers", "cover", r.sub); if (!x) return "no such cover"; c.set(r, lvl, x, r.item, v); } },
    { kind: "efficiency", group: "Water", label: "Irrigation system efficiency (\"my pivot tested 82%\")", who: "PE", scopes: ALL, sub: "the system's key (lepa, lesa, mesa, impact, linear, drip, furrow, surge, border, solid, gun)", subNeed: true,
      items: [it("ea", "Efficiency", "share", [0.3, 1], [0.01, 1]), it("lo", "Sources' range, low", "share", [0.3, 1], [0.01, 1]), it("hi", "Sources' range, high", "share", [0.3, 1], [0.01, 1])],
      file: "params.json systems", read: "SYSTEMS and SYS (useParams), drawOut(), the Water card's list",
      apply(c, r, lvl, v) { const x = prow(c, "systems", "key", r.sub); if (!x) return "no such irrigation system"; c.set(r, lvl, x, r.item, v); } },
    { kind: "water-stat", group: "Water", label: "How the water answer is summed up (the dry year, the peak)", who: "PE", scopes: ALL,
      items: [it("dryYear", "Dry year: enough in this share of seasons", "share", [0.5, 0.95], [0.01, 0.99]), it("drylandDry", "Dryland dry year: this share of seasons drier", "share", [0.05, 0.5], [0.01, 0.99]), it("peakDays", "Peak use over", "days", [3, 14], [1, 60])],
      file: "params.json values", read: "drawOut() (PV)",
      apply(c, r, lvl, v) { const x = prow(c, "values", "key", r.item); if (!x) return "no such value in params.json"; c.set(r, lvl, x, "value", v); } },
    { kind: "lab", group: "Fertilizer", label: "Texas soil lab fertilizer lines (SWFTL)", who: "E", scopes: ["state"], crop: true, sub: "the lab's row as its tables name it", subNeed: true,
      items: LAB.map((k, i) => it(k, ["N at 0 ppm", "N slope", "P critical level", "P₂O₅ at 0 ppm", "P slope", "K critical level", "K₂O at 0 ppm", "K slope"][i],
        /Crit/.test(k) ? "ppm" : /0$/.test(k) ? "lb/ac" : "lb/ac per ppm", /Crit/.test(k) ? [0, 300] : /0$/.test(k) ? [0, 600] : [0, null], [0, null])),
      file: "TX/swftl.json calculator.formulas.recommendations.params[group][row]", read: "labRows(), fertilize()",
      apply(c, r, lvl, v) {
        const FT = c.file("fert"), key = FT && FT.keys && FT.keys[r.crop], cf = FT && FT.calculator && FT.calculator.formulas && FT.calculator.formulas.recommendations;
        const row = key && cf && cf.params && (cf.params[key.N[0]] || {})[r.sub];
        if (!row) return "no such lab row";
        c.set(r, lvl, row, LAB.indexOf(r.item), v);
      } },
    { kind: "n-credit", group: "Fertilizer", label: "Texas N credits (lb a ppm of nitrate; deeper samples; irrigation water; cotton's N a bale)", who: "E", scopes: ["state"],
      items: [it("soil", "Nitrate-N, 0–6 in", "lb N/ac per ppm", [0, null], [0, null]), ...["6-12", "6-18", "6-24", "6-36"].map(k => it(k, `Nitrate-N, ${k.replace("-", "–")} in`, "lb N/ac per ppm", [0, null], [0, null])),
        it("water", "Irrigation water's nitrate-N", "lb N/ac per ppm and inch", [0, null], [0, null]), it("cottonBale", "Cotton's N a bale", "lb N a bale", [0, null], [0, null])],
      file: "params.json txNCredits", read: "fertilize() (TXN), the soil test card's note",
      apply(c, r, lvl, v) { const x = prow(c, "txNCredits", "key", r.item); if (!x) return "no such credit in params.json"; c.set(r, lvl, x, "value", v); } },
    { kind: "lime", group: "Fertilizer", label: "Texas lime, zinc and soil pH (AgriLife)", who: "E", scopes: ["state"],
      subNeed: true, sub: "limeCell: table|texture|bin (grassesTable|sandyLoams|1); znCrit: cornSorghum or otherCrops; phLo, phHi: the crop as targetPh names it",
      items: [it("limeCell", "Limestone (100% ECCE)", "t/ac", [0, 6], [0, 20]), it("znCrit", "Zinc critical level (DTPA)", "ppm", [0, 5], [0, 20]), it("phLo", "Best pH, low", "pH", [3, 10], [0, 14]), it("phHi", "Best pH, high", "pH", [3, 10], [0, 14])],
      file: "TX/n_guidance.json lime, micro.zinc.critical", read: "drawFert() cautions and the buy card's lime",
      apply(c, r, lvl, v) {
        const NG = c.file("ng"), L = NG && NG.lime;
        if (!L) return "no lime guide here";
        if (r.item === "limeCell") { const [t, tex, k] = String(r.sub).split("|"), row = (L[t] || {})[tex]; if (!Array.isArray(row) || !(+k in row)) return "no such lime table cell"; c.set(r, lvl, row, +k, v); return; }
        if (r.item === "znCrit") { const z = ((NG.micro || {}).zinc || {}).critical; if (!z || !ok(z[r.sub])) return "no such zinc level"; c.set(r, lvl, z, r.sub, v); return; }
        const tp = (L.targetPh || {})[r.sub];
        if (!Array.isArray(tp)) return "no pH range for this crop";
        c.set(r, lvl, tp, r.item === "phLo" ? 0 : 1, v);
      } },
    { kind: "advice", group: "Fertilizer", label: "How-and-when advice and cautions (text, with a citation)", who: "E", scopes: ["state"], crop: true,
      items: [it("how", "How and when", "text"), it("caution", "Caution", "text")],
      file: "TX/n_guidance.json timing (cautions), <ST>/fert_recipe.json timing, cautions", read: "drawFert(), drawFertRecipe() (foldHow)",
      apply(c, r, lvl, v) {
        const R = c.here.recipe ? c.file("recipe") : null, NG = !R && c.here.ng ? c.file("ng") : null, F0 = R || NG;
        if (!F0) return "no fertilizer guide here";
        const src = refOf(r, F0.refs = F0.refs || {}), x = { text: v, src, rev: r.id };
        if (r.item === "how") { const t = F0.timing = F0.timing || {}; (t[r.crop] = t[r.crop] || []).push(x); }
        else (F0.cautions = F0.cautions || []).push({ ...x, crops: [r.crop] });
        c.mark(r, lvl, null, v);
      } },
    { kind: "fert-output", group: "Fertilizer", label: "A state guide's final rate (each state with its own guide in this app)", who: "PE", scopes: PLACES, crop: true,
      anyItem: it("", "the result's key in the guide (N, P2O5, K2O, S, Zn, Lime...)", "lb/ac", outMax, [0, null]),
      file: "<ST>/fert_recipe.json crops[crop].outputs[key]", read: "recipeRun() (spec.rev)",
      apply(c, r, lvl, v) {
        const R = c.file("recipe"), spec = R && R.crops && R.crops[r.crop] && (R.crops[r.crop].outputs || {})[r.item];
        if (!spec) return "no such result in this state's guide";
        c.set(r, lvl, spec, "rev", v, null);
      } },
    { kind: "fert-choice", group: "Fertilizer", label: "A state guide's choice values", who: "PE", scopes: PLACES, sub: "the choice's key", subNeed: true,
      anyItem: it("", "the option's id", "the guide's value", choiceRange, null), refuse: choiceRefused,
      unitOf: (c, r) => { const x = optOfRow(c.guide.here.recipe, r); return (x && x.ch.unit) || ""; },
      file: "<ST>/fert_recipe.json choices[key].options[id].value", read: "recipeRun()",
      apply(c, r, lvl, v) {
        const R = c.file("recipe"), ch = R && (R.choices || []).find(x => x.key === r.sub), o = ch && ch.options.find(x => x.id === r.item);
        if (!o) return "no such choice in this state's guide";
        const why = choiceRefused(c, r, v);
        if (why) return why;
        c.set(r, lvl, o, "value", v);
      } },
    /* a state guide's numbers and printed tables (above: coefOf, cellAt, keyAt). Shown and typed in the guide's own units,
       never converted (printed). A fitted equation's numbers (a "set") are revised together: the form asks for all of
       them and tools/check_revisions.py fails a suggestion without the rest; an approved row has passed it. */
    { kind: "fert-coef", group: "Fertilizer", label: "A number in a state guide's formulas (lb N a bushel, a credit, a limit, a critical level)", who: "PE", scopes: PLACES, printed: true,
      anyItem: it("", "the number's name (with a crop: the crop's own number; without: the guide's number for every crop)", "the number's own unit", coefRange, null),
      refuse: (c, r, v) => guideRefused(c.guide.here.recipe, { ...r, kind: "fert-coef" }, v), unitOf: (c, r) => unitOfRow(c.guide.here.recipe, { ...r, kind: "fert-coef" }),
      file: "<ST>/fert_recipe.json coef[name], crops[crop].coef[name]", read: "recipeRun() (env: the formulas name it)",
      apply(c, r, lvl, v) { return setGuide(c, r, lvl, v); } },
    { kind: "fert-cell", group: "Fertilizer", label: "A cell of a state guide's printed table", who: "PE", scopes: PLACES, sub: "the table's name", subNeed: true, printed: true,
      anyItem: it("", "the cell: the row's id, and in a table with columns | and the column's id", "the table's unit", cellRange, null),
      refuse: (c, r, v) => guideRefused(c.guide.here.recipe, { ...r, kind: "fert-cell" }, v), unitOf: (c, r) => unitOfRow(c.guide.here.recipe, { ...r, kind: "fert-cell" }),
      file: "<ST>/fert_recipe.json tables[name].cells", read: "lookup() in recipeRun()",
      apply(c, r, lvl, v) { return setGuide(c, r, lvl, v); } },
    { kind: "fert-key", group: "Fertilizer", label: "Where a row of a state guide's table starts (a soil test level, a class limit)", who: "PE", scopes: PLACES, sub: "the table's name", subNeed: true, printed: true,
      anyItem: it("", "rows|<row id>, cols|<column id>, or cols|<row id>|<column id> in a ragged table", "the axis's unit", keyRange, null),
      refuse: (c, r, v) => guideRefused(c.guide.here.recipe, { ...r, kind: "fert-key" }, v), unitOf: (c, r) => unitOfRow(c.guide.here.recipe, { ...r, kind: "fert-key" }),
      file: "<ST>/fert_recipe.json tables[name].rows.keys, cols.keys", read: "lookup() in recipeRun()",
      apply(c, r, lvl, v) { return setGuide(c, r, lvl, v); } },
    { kind: "crop-units", group: "Yield goal", label: "Bushel weights, yield goal units, hay cuttings", who: "E", scopes: ALL, crop: true,
      items: [it("buLb", "Bushel weight", "lb/bu", [40, 70], [1, 200]), it("cuttings", "Hay cuttings a season", "cuttings", [1, 7], [1, 12]),
        it("goalUnit", "Yield goal unit (the Texas lab's)", "unit", null, null, ["bu/A", "lb/A", "bales/A", "cwt/A", "t/A a year", "t/A a cutting"])],
      file: "params.json cropUnits", read: "BU_LB, GOAL_UNIT, CUTS0 (useParams): toGoal(), goalDefault(), cutsNow()",
      apply(c, r, lvl, v) { const x = prow(c, "cropUnits", "crop", r.crop); if (!x || (r.item === "buLb" && !ok(x.buLb))) return "no such value for this crop"; c.set(r, lvl, x, r.item, v); } },
    { kind: "product", group: "Products", label: "Fertilizer products to buy (a local grade)", who: "PE", scopes: ALL, sub: "the product's id (urea, dap, mop...)", subNeed: true,
      items: ["N", "P", "K", "S", "Zn", "Mn", "B", "Ca", "Cl"].map(k => it(k, k === "P" ? "P₂O₅" : k === "K" ? "K₂O" : k, "% by weight", [0, 100], [0, 100])),
      file: "params.json products", read: "PRODUCTS (useParams): offered(), allocate()",
      apply(c, r, lvl, v) { const x = prow(c, "products", "id", r.sub); if (!x) return "no such product"; c.set(r, lvl, x.pct, r.item, v, ok(x.pct[r.item]) ? x.pct[r.item] : 0); } },
    { kind: "weather", group: null, label: "Weather record", who: "", why: "read live each time (gridMET, NASA POWER as a backup) and never stored: too much to keep" },
    { kind: "place", group: null, label: "County, district and the crop map", who: "", why: "kept as the app has them (Census, NASS and the app's county-to-district lists)" },
  ];
  const KIND = Object.assign(Object.create(null), Object.fromEntries(KINDS.map(k => [k.kind, k])));
  const WHOLE = new Set(["days", "days after planting", "cuttings"]); // whole numbers only
  // a crop, sub-key or item a row may name: a short text that is no key of every object (__proto__, constructor...)
  const safeKey = x => typeof x === "string" && x.length <= 120 && String(x).split("|").every(p => !(p in {}) && p !== "prototype");
  const whereOf = r => (Array.isArray(r.where) ? r.where.map(String) : []);
  const itemOf = (k, r) => (k.items ? k.items.find(i => i.key === r.item) : k.anyItem && r.item ? { ...k.anyItem, key: r.item } : null);
  // a row's value as its unit wants it, else undefined: a real date MM-DD, a text, one of the choices, or a number
  function valueOf(i, x) {
    if (i.unit === "date") { const m = /^(\d\d)-(\d\d)$/.exec(String(x || "")); return m && +m[1] >= 1 && +m[1] <= 12 && +m[2] >= 1 && +m[2] <= DIM[+m[1] - 1] ? m[0] : undefined; }
    if (i.unit === "text") { const t = typeof x === "string" ? x.trim() : ""; return t && t.length <= TEXT_MAX ? t : undefined; }
    if (i.choices) return i.choices.find(c => String(c) === String(x));
    const n = num(x);
    return ok(n) && !(WHOLE.has(i.unit) && !Number.isInteger(n)) ? n : undefined;
  }
  const outside = (b, v) => !!b && ((ok(b[0]) && v < b[0]) || (ok(b[1]) && v > b[1]));
  // may this row be used: null, or the reason it is not (mine: a row of this browser's own)
  function checkRow(r, mine) {
    const k = r && typeof r === "object" && typeof r.kind === "string" ? KIND[r.kind] : null;
    if (!k) return `unknown kind ${r && r.kind}`;
    if (["crop", "sub", "item"].some(x => r[x] !== undefined && r[x] !== null && r[x] !== "" && !safeKey(r[x])) || !safeKey(r.item)) return "a crop, sub-key or item that is not a plain name";
    if (r.where !== undefined && !(Array.isArray(r.where) && r.where.every(x => typeof x === "string" || Number.isInteger(x)))) return "its places (where) are not a list of codes";
    if (r.at !== undefined && !(Array.isArray(r.at) && r.at.length === 2 && r.at.every(x => typeof x === "number" && isFinite(x)))) return "its point (at) is not two numbers";
    if (r.state !== undefined && typeof r.state !== "string") return "its state is not a code";
    if (!k.who) return `${k.label} cannot be revised: ${k.why}`;
    if (mine ? r.off : r.status !== "approved") return mine ? "turned off" : `not approved (${r.status || "no status"})`;
    if (mine ? !(k.who.includes("P") || (r.status === "sent" && k.who.includes("E"))) : !k.who.includes("E")) return mine ? "a value for everyone only, after review" : "a value for your own plan only";
    if (!(r.scope in LEVEL) || !k.scopes.includes(r.scope)) return `place ${r.scope} not used for ${r.kind}`;
    if (mine ? r.scope === "nation" : r.scope === "field") return mine ? "a row for all states is the owner's" : "a field's row stays on its device";
    if (r.scope !== "nation" && r.scope !== "field" && !r.state) return "no state";
    if (k.crop && !r.crop) return "no crop";
    if (k.subNeed && !r.sub) return "no sub-key";
    const i = itemOf(k, r);
    if (!i) return `unknown item ${r.item}`;
    const v = valueOf(i, r.value);
    if (v === undefined) return `not a valid ${i.unit === "date" || i.unit === "text" || i.choices ? i.unit : `number (${i.unit})`}: ${JSON.stringify(r.value)}`;
    if (typeof v === "number" && outside(i.hard, v)) return `impossible value ${v} ${i.unit}`;
    return null;
  }
  // the range for everyone of a row's item at this place (null: none)
  const rangeOf = (k, i, c, r) => (k.rangeOf ? k.rangeOf(r) : typeof i.range === "function" ? i.range(c, r) : i.range);
  // a point rounded to about 100 m: the only location a field's row keeps (it never leaves the device)
  const fieldPoint = (lat, lon) => [+lat.toFixed(3), +lon.toFixed(3)];
  function nearField(r, at, fips) {
    if (!at || !Array.isArray(r.at) || r.at.length !== 2) return false;
    if (fips && whereOf(r).length && !whereOf(r).includes(fips)) return false;
    const dy = (r.at[0] - at.lat) * 111320, dx = (r.at[1] - at.lon) * 111320 * Math.cos((at.lat * Math.PI) / 180);
    return Math.hypot(dx, dy) <= FIELD_M;
  }
  /* P: crops.json; here: place()'s files for the point; approved and personal: rows; opts: { params, at: {lat, lon},
     originals }. Returns { P, here, params, live, marks, skipped, used }: P, here and params are patched copies where
     a row changed them (the files' cached objects never change); live: this field's own soil, freeze and yield values;
     marks: slot -> { kind, crop, sub, item, level, original, value, row, mine, far, was } for each value changed (the
     guide's value it replaced, the row now in force; far: your value is outside the range for everyone; was: the guide
     has changed since the row was made); skipped: { row, mine, why } for the rows here that could not be used. */
  function applyRevisions(P, here, approved, personal, opts = {}) {
    const prm = opts.params || null, out = { P, here, params: prm, live: {}, marks: new Map(), skipped: [], used: [], originals: !!opts.originals };
    // opts.whole: each row as for its whole place (a county's own NASS average not kept under it): the form's original values
    if (opts.originals) return out;
    const h = out.here = { ...here }, done = new Set(), slots = new WeakMap();
    let n = 0;
    const fips = here.county ? here.county.fips : null, asd = here.asd ? String(here.asd) : null;
    // a file's copy, made the first time a row changes it
    const file = name => {
      if (!done.has(name)) {
        done.add(name);
        if (name === "P") out.P = P ? structuredClone(P) : P;
        else if (name === "params") out.params = prm ? structuredClone(prm) : prm;
        else { h[name] = here[name] ? structuredClone(here[name]) : here[name]; if (name === "crops") h.cc = h.crops && h.crops.counties && fips ? h.crops.counties[fips] || null : null; }
      }
      return name === "P" ? out.P : name === "params" ? out.params : h[name];
    };
    const guide = { here, find: (t, col, key) => ((prm && prm[t] && prm[t].rows) || []).find(x => x[col] === key) }; // the guide's own, read only
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    // the row in force for a value (cur: the row being applied, mine: this browser's own), and the guide's value it replaced
    const c = { here: h, fips, asd, st: here.st, live: out.live, guide, file, cur: null, mine: false, over: false, whole: !!opts.whole, made: new WeakSet(),
      mark(r, lvl, original, value, id) {
        const row = c.cur || r, k = KIND[row.kind], i = itemOf(k, row), rg = typeof value === "number" ? rangeOf(k, i, c, row) : null;
        out.marks.set(id || [row.kind, row.crop || "", row.sub || "", row.item, row.id || ""].join("|"), { kind: row.kind, crop: row.crop || null, sub: row.sub || null, item: row.item, level: lvl,
          original: original === undefined ? null : original, value, row, mine: c.mine, far: c.mine && outside(rg, value),
          was: row.original !== undefined && row.original !== null && original !== null && original !== undefined && !same(row.original, original) ? row.original : undefined });
      },
      /* obj[key] = v (undefined: removed); the guide's value there is kept the first time the slot changes (original:
         as the form shows it, when not the value itself; a value a revision made has none), shown: the new value as shown */
      set(r, lvl, obj, key, v, original, shown) {
        let m = slots.get(obj);
        if (!m) slots.set(obj, (m = new Map()));
        if (!m.has(key)) m.set(key, { id: `${r.kind}|${r.crop || ""}|${r.sub || ""}|${r.item}|${++n}`, original: c.made.has(obj) ? null : original !== undefined ? original : obj[key] === undefined ? null : structuredClone(obj[key]) });
        const s = m.get(key);
        if (v === undefined) delete obj[key]; else obj[key] = v;
        c.mark(r, lvl, s.original, shown !== undefined ? shown : v, s.id);
      } };
    const covers = r => {
      const w = whereOf(r);
      return r.scope === "nation" ? true : r.scope === "state" ? r.state === here.st : r.scope === "district" ? r.state === here.st && !!asd && w.includes(asd)
        : r.scope === "county" ? !!fips && w.includes(fips) : r.scope === "field" ? nearField(r, opts.at, fips) : false;
    };
    const rows = [...(approved || []).map((r, i) => ({ r, i, mine: false })), ...(personal || []).map((r, i) => ({ r, i, mine: true })).filter(x => !(opts.skipMine && opts.skipMine(x.r)))]; // opts.skipMine: your own rows of a suggestion now approved (approvedNow)
    const use = [];
    rows.forEach(x => {
      // a row whose place cannot be read is listed wherever the plan is drawn, so it can be seen and deleted
      const why = checkRow(x.r, x.mine), here1 = x.r && x.r.scope in LEVEL && (x.r.where === undefined || Array.isArray(x.r.where)) && (x.r.at === undefined || Array.isArray(x.r.at)) ? covers(x.r) : true;
      if (why) { if (here1 && why !== "turned off" && !/^not approved \((retired|rejected|pending)\)/.test(why)) out.skipped.push({ row: x.r, mine: x.mine, why }); return; }
      if (here1) use.push(x);
    });
    // the guide's, then approved rows, then your own; within each the broadest place first, so the most specific wins
    use.sort((a, b) => a.mine - b.mine || LEVEL[a.r.scope] - LEVEL[b.r.scope] || a.i - b.i);
    const shared = new Map(); // a value's approved rows applied here, which your own reach too when they are more specific
    for (const x of use) {
      const r = x.r, k = KIND[r.kind], i = itemOf(k, r), v = valueOf(i, r.value), tg = [r.kind, r.crop || "", r.sub || "", r.item].join("|");
      c.cur = r; c.mine = x.mine; c.over = x.mine && (shared.get(tg) || []).some(a => LEVEL[a.scope] > LEVEL[r.scope]); // your row is laid over an approved one there
      if (!x.mine && typeof v === "number") { const rg = rangeOf(k, i, c, r); if (outside(rg, v)) { out.skipped.push({ row: r, mine: false, why: `outside the range for everyone (${rg.map(b => (ok(b) ? b : "")).join("–")}${(u => (u ? ` ${u}` : ""))(k.unitOf ? k.unitOf(c, r) : i.unit)})` }); continue; } }
      const why = k.apply(c, r, r.scope, v);
      if (why) { out.skipped.push({ row: r, mine: x.mine, why }); continue; }
      out.used.push(r);
      if (!x.mine) { if (!shared.has(tg)) shared.set(tg, []); shared.get(tg).push(r); continue; }
      for (const a of shared.get(tg) || []) if (LEVEL[a.scope] > LEVEL[r.scope]) k.apply(c, { ...r, scope: a.scope, where: a.where, state: a.state }, a.scope, v);
    }
    return out;
  }
  // REV-BLOCK-END
  // this browser's own revised values (fg.fieldplan.rev: { format, rows }): never sent anywhere
  const REV_MEM = "fg.fieldplan.rev";
  const mineRows = () => { try { const j = JSON.parse(localStorage.getItem(REV_MEM)); return j && Array.isArray(j.rows) ? j.rows : []; } catch (e) { return []; } };
  const keepMine = rows => { try { localStorage.setItem(REV_MEM, JSON.stringify({ format: 1, rows })); return true; } catch (e) { return false; } }; // false: storage full or off
  // a value of this field read live at the point (soil, freeze dates, a crop's freeze threshold, this soil's yields), as revised
  const liveRev = k => (view && view.rev && view.rev.live[k]) || null;
  // the revised values for the place on show: patched copies of its files (approved rows, then this browser's own), the
  // tables from params.json; Show original (S.orig) uses none
  function useRev() {
    const v = view, b = v.base, { lat, lon } = WG.state.site;
    const apr = withLocal(b.here.revs); // the published approved rows and those accepted on this browser's Reviewer page
    const rev = applyRevisions(b.P, b.here, apr, mineRows(), { params: b.prm, at: { lat, lon }, originals: S.orig, skipMine: (L => r => approvedNow(r, L))(new Set(apr.filter(r => r && r.status === "approved" && typeof r.suggestion === "string").map(r => r.suggestion))) });
    if (rev.skipped.length) console.info("field plan: revised values not used here", rev.skipped);
    v.P = rev.P; v.here = rev.here; v.rev = rev; useParams(rev.params); // SYSTEMS, SYS and the rest from the (revised) tables
  }
  /* how much of the crop here is irrigated, for information only (the hint beside the Water choice and the yield goal's
     all-fields notes): it does not set the water, which starts at dryland (rain only) in every state, Texas too (the
     owner's choice of 2026-12-14; useWater). USDA NASS's 2022 Census of Agriculture: irrigated acres harvested, as a share
     of the crop's acres (county_crops.json irrPct; potato: the 2002 Census's, the last with county irrigated potato acres,
     "irrOf" its acres harvested that year), else over the state's counties with both figures (NASS's own counties only:
     Connecticut's planning regions, made from them, "from", would count them twice); null for rice and a crop with no
     figures. Returns { pct, yr, of, county } */
  function irrShare(k, here) {
    if (!here || k === "rice") return null;
    const x = here.cc && here.cc.crops ? here.cc.crops[k] : null;
    if (x && ok(x.irrPct) && !x.irrD) return { pct: Math.min(100, x.irrPct), yr: x.irrYr, of: ctyName(here.cc), county: true };
    const C = here.crops && here.crops.counties;
    if (!C) return null;
    let a = 0, i = 0, yr = null;
    /* a share from an older census than the acres (irrOf: that census's acres harvested) is applied to the acres, and so
       is a county's own census share (irrPct), as othersIrr does: the acres are mostly NASS's survey acres (planted, the
       latest years), the irrigated acres the census's harvested ones, so irr ÷ acres alone read Idaho's corn as 40%
       irrigated where its counties' census shares give 100% (2026-12-13) */
    const irrAc = q => (ok(q.irrOf) && q.irrOf > 0 ? Math.min(1, q.irr / q.irrOf) * q.acres : ok(q.irrPct) ? (Math.min(100, q.irrPct) / 100) * q.acres : Math.min(q.irr, q.acres));
    Object.values(C).forEach(c => { const q = !c.from && c.crops && c.crops[k]; if (q && ok(q.irr) && ok(q.acres) && q.acres > 0 && !q.irrD) { a += q.acres; i += irrAc(q); yr = yr || q.irrYr; } });
    if (!(a > 0)) return null;
    const pct = Math.round((100 * i) / a); // the whole percent, as the hint shows it and the all-fields notes compare it
    return { pct, yr, of: here.stName || here.st, county: false };
  }
  /* the county's other crops' irrigated share, for a crop with none of its own: each one's census share (irrPct) weighed
     by its acres, one with no irrigated acres published counted as none irrigated (county_crops.json: "absent if not
     published, often none irrigated"); null where any is withheld (irrD, or acres withheld with no share), as the share
     is then unknown. { pct, n } */
  function othersIrr(k, here) {
    const C = here && here.cc && here.cc.crops ? here.cc.crops : null;
    if (!C) return null;
    let a = 0, i = 0, n = 0;
    for (const [j, q] of Object.entries(C)) {
      if (j === k || !q) continue;
      if (q.irrD) return null;
      if (!(ok(q.acres) && q.acres > 0)) { if (ok(q.irrPct)) continue; return null; }
      a += q.acres; i += ((ok(q.irrPct) ? Math.min(100, q.irrPct) : 0) / 100) * q.acres; n++;
    }
    return a > 0 ? { pct: Math.round((100 * i) / a), n } : null;
  }
  /* the yield goal's note where it is an all-fields average (NASS's, irrigated and dryland fields together), the goal
     left empty (typed: the goal typed, dg: goalDefault's); "" where it is not. The fertilizer card's headline: a state
     guide's (drawFertRecipe) and Texas's lab (drawFert) */
  function allFieldsNote(crop, dg, typed, here) {
    // an all-fields average as an irrigated plan's goal: how much of this crop here is irrigated, where NASS says (irrShare)
    const allAvg = !ok(typed) && dg && dg.all && S.irr, wsh = allAvg ? irrShare(crop, here) : null;
    /* no share for this crop, here or over the state (withheld, or not counted): "irrigated and dryland fields together"
       is said only where dryland fields may be. Where the county's other crops are (nearly) all irrigated, 95% or more of
       their acres by the 2022 Census (othersIrr; Maricopa County, Arizona: its potato figures are withheld, every other
       crop is 100% irrigated), this crop is too, and the average is an irrigated one. Rice (no share: irrShare) is all
       irrigated, as goalDefault reads it: its average is an irrigated one everywhere (Dunklin County, Missouri; Colusa
       County, California). (A NASS yield split by practice gives an irrigated goal itself, goalDefault: no all-fields
       average there.) */
    const oth = allAvg && !wsh && crop !== "rice" ? othersIrr(crop, here) : null;
    /* and as a dryland plan's goal where most of this crop here is irrigated (irrShare: 50% or more, by NASS), as the plan
       starts at dryland everywhere, nearly all-irrigated places too (Reagan County, Texas, cotton): that average is mostly
       irrigated fields' */
    const dryAvg = !ok(typed) && dg && dg.all && !S.irr && crop !== "rice", wshD = dryAvg ? irrShare(crop, here) : null;
    /* a share over the state's counties (the county's own withheld or not counted: irrShare county false) is named as the
       state's, as the hint beside the Water choice names it (Bell County, Texas, corn: 40% of the corn in Texas) */
    const cw = esc(irrWord(crop)), st = w => ` (the all-fields average here; ${w.pct}% of the ${cw} in ${esc(w.of)} is irrigated`;
    return !allAvg ? (wshD && wshD.pct >= 50 ? (wshD.county ? ` (the all-fields average here, mostly irrigated: ${wshD.pct}% of the ${cw} is irrigated` : st(wshD)) + "; set your dryland goal above)" : "") : !wsh ? (crop === "rice" ? " (the all-fields average here: all rice is irrigated)" : oth && oth.pct >= 95 ? ` (the all-fields average here, where the county's other crops are ${oth.pct}% irrigated, 2022 Census)` : " (the all-fields average here, irrigated and dryland fields together: set your irrigated goal above)")
      : wsh.pct >= 50 ? (wsh.county ? ` (the all-fields average here, where ${wsh.pct}% of the ${cw} is irrigated)` : `${st(wsh)})`) : (wsh.county ? ` (the all-fields average here, mostly dryland: ${wsh.pct}% irrigated` : st(wsh)) + "; set your irrigated goal above)";
  }
  /* the water for this place and crop: dryland (rain only) to start, for every crop and place in every state, Texas too
     (the owner's choices of 2026-12-14: "we can always begin with dryland/rainfed", and "always dryland" for a returning
     visitor). No irrigated start from USDA NASS's census share (irrShare gives it beside the choice) nor from a choice
     made before: your choice counts for that crop at that place during this visit only (S.irrMine, in memory, by the
     place's point as the page's link writes it, irrKey), so another crop or place starts at dryland, the same place and
     crop opened again in this visit keeps it, and a reload starts at dryland. The water is not kept on this device (until
     2026-12-14 the last choice was, mem.irr: a value saved then is dropped). Rice is always flooded (irrigated: its
     fertilizer, yield goal and revise form read S.irr) */
  const irrKey = () => `${view.at}|${S.crop}`;
  function useWater() {
    const wk = `${view.tok}|${S.crop}`;
    if (S.irrFor === wk) return;
    S.irr = S.crop === "rice" || S.irrMine[irrKey()] === true;
    S.irrFor = wk;
  }
  /* the Fertigation tab shows only while the water is irrigated (the owner, 2026-12-21: "Ferigation option should appear
     only if the user inputs that the planting system is irrigated in Fertilizer / water"; rice, always flooded, counts):
     js/app.js asks irrigated() whenever it draws the tab row and is told after each drawing of the choices (tellWater:
     WG.app.fpWater), the only times the water can change (useWater, the water list). irrigated(): the water of the plan
     on show; at a new place whose plan is not drawn yet (another token), the water useWater will start it at, the crop
     staying (every crop but a regional one is on every place's list): rice, or a crop chosen irrigated at that point
     earlier in the visit, else dryland, so the tab goes at once where the new place starts at dryland and stays for
     rice (the plan, once drawn, says if the crop changed); false before any plan. keep: the list just changed, which
     keeps its place on the screen and the focus when the tab on show changes (y0: its top before it was drawn again).
     Each call says a plan is drawn (fpWater's drawn), when a link's note on the Fertigation tab may be given */
  function irrigated() {
    const s = WG.state.site;
    if (!view || !s) return false;
    if (view.tok === WG.state.token) return !!S.irr;
    return S.crop === "rice" || S.irrMine[`${s.lat.toFixed(5)},${s.lon.toFixed(5)}|${S.crop}`] === true;
  }
  const tellWater = (keep, y0) => { if (WG.app && WG.app.fpWater) WG.app.fpWater(keep || null, y0, true); };
  // the choices: a crop grown here first; the water; a planting date from this crop's windows
  function pick() {
    const v = view, L = cropList(v.P, v.here, soilModel()), can = k => !!k && !!v.P.crops[k] && [L.grown, L.surveyed, L.other].some(x => x.includes(k)); // a crop on this place's list (spring wheat is not on every state's)
    if (!can(S.crop)) S.crop = (can(mem.crop) ? mem.crop : null) || L.grown[0] || L.surveyed[0] || Object.keys(v.P.crops)[0];
    useWater();
    if (!S.plant || S.plantFor !== `${v.tok}|${S.crop}|${S.irr}`) { S.plant = defaultPlant(S.crop, v.P, windows(S.crop, v.here), S.irr); S.plantFor = `${v.tok}|${S.crop}|${S.irr}`; }
  }
  // the plan drawn again with the revised values as they are now (saved, switched off, Show original); a crop or a date
  // the visitor chose stays, the defaults follow the values (a revision may put another crop first)
  function refresh() {
    if (!view || !view.live()) return;
    useRev();
    if (!mem.crop) S.crop = null;
    if (!S.plant || S.plant.why !== "you") S.plantFor = null;
    pick();
    drawRevBar(); drawPlace(); drawChoose(); drawOut(); drawFert(); drawStages();
    tellWater(); // a revision may put another crop first, whose water starts at dryland
  }

  /* ---------- the tab ---------- */
  // the choices on show (orig: Show original, no revised values); to start: dryland, soil half full at planting, FAO-56's crop curve
  // (Texas: TexasET's on choice, for this visit only: every visit starts at FAO-56's, the owner's choice of 2026-12-15)
  const S = { crop: null, plant: null, irr: false, irrFor: null, irrMine: {}, sys: mem.sys || "lepa", start: mem.start || "half", kc: "fao", orig: false, gSeason: "now" };
  let view = null; // { tok, at, el, base, P, here, w, rev, ans } for the location on show (at: its point as the page's link writes it; base: the guide's files; P and here as revised: applyRevisions; ans: each tab's answer as one line, drawAns)
  const RETRY = `<button type="button" class="wx-retry" data-wx-retry title="Reload this part" aria-label="Reload this part"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/></svg></button>`;
  // the closing note (2026-12-22: where the estimate comes from is in the Methods sheet, Field plan, and on the cards themselves)
  const NOTE = `<div class="card fp-note"><p class="fine" data-nofold><b>A planning estimate.</b> Your county Extension agent, your crop adviser and your groundwater district's rules come first.</p></div>`;

  Wx.RENDER.fieldplan = async (el, live) => {
    const { lat, lon } = WG.state.site, tok = WG.state.token;
    el.setAttribute("data-nofold", ""); // its notes sit in the (i), a fold or the sources, not behind the panel's automatic More
    /* one plan, three tabs (the owner's choices of 2026-12-15): Fertilizer shows the soil test, the fertilizer and what
       to buy, Irrigation the water answer and the crop stages, Fertigation the N through the water (data-fp-for "fert",
       "water", "fertig"); the answer's line (#fpAns, drawAns), the revised values in use (#fpRevNote), Your field, the
       choices (1-3), the contributors' buttons (#fpRevBar, at the foot since 2026-12-22) and the note show on all, less the
       choices' own parts for some tabs (drawChoose: the water card's soil water at planting, crop water curve and revised
       water values are Irrigation's, its irrigation system Irrigation's and Fertigation's; Your field's jumps follow the
       tab). js/app.js showTab writes the tab on show on the panel (data-fp-view) and
       css/app.css hides the other tab's parts, so every part is drawn and kept in step whichever tab is on show. Drawn
       with no tab named: the first tab's parts, Fertilizer (the css does the same) */
    if (!el.dataset.fpView) el.dataset.fpView = "fert";
    el.innerHTML = `<div id="fpAns"></div><div id="fpRevNote" class="fp-revui"></div><div id="fpPlace">${Wx.wait("this place's county and crops")}</div><div id="fpChoose"></div><div id="fpTest" data-fp-for="fert"></div><div id="fpFert" data-fp-for="fert"></div><div id="fpBuy" data-fp-for="fert"></div><div id="fpOut" data-fp-for="water"></div><div id="fpStages" data-fp-for="water"></div><div id="fpFertig" data-fp-for="fertig"></div><div id="fpRevBar" class="fp-revui fp-revfoot"></div>${NOTE}`;
    const put = (id, html) => { const x = el.querySelector(`#${id}`); if (x && live()) x.innerHTML = html; return x; };
    let P, here, prm;
    try { [P, here, prm] = await Promise.all([CROPS(), place(lat, lon), PARAMS()]); }
    catch (e) { put("fpPlace", Wx.failed("the field plan's crop table", e)); return; }
    if (!live()) return;
    if (!P || !P.crops) { put("fpPlace", `<div class="card"><p class="fine">The crop table (data/fieldplan/crops.json) is not on this site yet. ${RETRY}</p></div>`); return; }
    if (!prm) { put("fpPlace", `<div class="card"><p class="fine">The Field plan's values (data/fieldplan/params.json) are not on this site yet. ${RETRY}</p></div>`); return; }
    // revised values: patched copies of the files for this place, approved rows then this browser's own (the cached files never change)
    P = forState(P, here && here.st); // a crop's own row for this state, where the crop table has one
    view = { tok, at: `${lat.toFixed(5)},${lon.toFixed(5)}`, el, base: { P, here, prm }, w: null, wErr: null, live, ans: { fert: null, water: "working out the water…", fertig: null } };
    useRev();
    pick();
    drawRevBar();
    drawPlace();
    drawChoose();
    drawFert();
    drawStages(); // this season's heat units: its own weather and the normals, not the 30 seasons below
    tellWater(); // the place's water (dryland to start): the Fertigation tab follows it
    // the soil may come at any time: the field, the crop list, the water and the fertilizer are drawn again with it
    const soilIn = () => { if (!live()) return document.removeEventListener("wg-soil", soilIn); drawPlace(); drawChoose(); drawOut(); drawFert(); };
    document.addEventListener("wg-soil", soilIn);
    put("fpOut", Wx.wait("30 years of daily weather here (rain, reference ET, lows, humidity and wind; about 10 s, once)"));
    try { view.w = await weather(lat, lon); }
    /* the weather not read: the water part (Irrigation) says so with its reload; Your field (on the Fertilizer tab) and the
       fertilizer (Texas's irrigation-water nitrate, which waits for the typical irrigation) say so too, so the Fertilizer
       tab does not wait without a word (2026-12-15) */
    catch (e) { console.warn("field plan: 30 years of weather", e); view.wErr = e; view.ans.water = null; if (live()) { put("fpOut", Wx.failed("30 years of daily weather here", e)); drawPlace(); drawFert(); } return; }
    if (!live()) return;
    if (HAY.has(S.crop) && S.plant.why !== "you") S.plant = defaultPlant(S.crop, view.P, windows(S.crop, view.here), S.irr); // green-up at this place's last freeze
    drawPlace();
    drawChoose();
    drawOut();
    drawFert(); // the typical irrigation and the hay cuttings are known now
    drawStages(); // the typical first fall freeze is known now
  };

  /* the answer of the tab on show in one line at the top of the panel (2026-12-22, the design round), so that a change of
     the crop, the water or the soil test shows at once: on a phone the answer itself starts 1,000 px or more down. Each card
     gives its line as it draws (view.ans: fert, water, fertig), in words and numbers it has already worked out; nothing is
     worked out here. A line is a button to its card (data-fp-jump); it is away (class seen, css/app.css) while that card's
     headline is on the screen, and its arrow points to where the card is. No line where there is no answer: weather that
     could not be read, a crop with no rule, a Fertigation card whose lead is not the usual one (fertigCard) */
  let ansIO = null;
  const ANS = [["fert", "fpFert"], ["water", "fpOut"], ["fertig", "fpFertig"]];
  function drawAns() {
    const v = view, el = v && v.el.querySelector("#fpAns");
    if (!el || !v.live()) return;
    const who = `${cropShort(S.crop)}, ${S.crop === "rice" ? "flooded" : S.irr ? "irrigated" : "dryland"}: `;
    const h = ANS.map(([f, id]) => (v.ans[f] ? `<button type="button" class="fp-ans-bar" data-fp-for="${f}" data-fp-jump="${id}" aria-label="The answer: ${esc(who)}${esc(v.ans[f])}. Go to it"><span><span class="fp-ans-w">${esc(who)}</span><b>${esc(v.ans[f])}</b></span><i aria-hidden="true">↓</i></button>` : "")).join("");
    if (el.fpWas !== h) {
      const f = el.contains(document.activeElement) ? document.activeElement.dataset.fpFor : null;
      el.innerHTML = h; el.fpWas = h;
      const b = f && el.querySelector(`[data-fp-for="${f}"]`);
      if (b) b.focus({ preventScroll: true });
    }
    if (ansIO) ansIO.disconnect();
    const heads = ANS.map(([, id]) => v.el.querySelector(`#${id} .fp-hero`)).filter(Boolean), on = new Set();
    // Your field all in view: the bar is at its own place over it, so it stays there (away, it left a gap on a tall screen)
    const place = v.el.querySelector("#fpPlace");
    let atTop = false;
    if (!heads.length || !window.IntersectionObserver) { el.classList.remove("seen"); return; }
    // on the screen: half of the headline card, or half of a low window filled by it (a phone, the text at its largest)
    ansIO = new IntersectionObserver(es => {
      es.forEach(e => {
        const box = e.rootBounds;
        if (e.target === place) { atTop = e.intersectionRatio > .99; return; }
        if (e.isIntersecting && (e.intersectionRatio >= .5 || (box && e.intersectionRect.height >= box.height / 2))) on.add(e.target); else on.delete(e.target);
        if (!box || !e.boundingClientRect.height) return; // the other tabs' headlines
        const id = e.target.closest("[id^=fp]").id, i = el.querySelector(`[data-fp-jump="${id}"] > i`);
        if (i) i.textContent = e.boundingClientRect.top < box.top ? "↑" : "↓";
      });
      el.classList.toggle("seen", on.size > 0 && !atTop);
    }, { root: $("#panelBody"), threshold: [0, .1, .2, .3, .4, .5, .6, .7, .8, .9, 1] });
    heads.concat(place || []).forEach(x => ansIO.observe(x));
  }

  function drawPlace() {
    const v = view, el = v && v.el.querySelector("#fpPlace");
    if (!el || !v.live()) return;
    const h = v.here, soil = soilModel(), C = citer(revRefs(K_FIELD)), inl = new Set();
    const asdName = h.asd && h.crops && h.crops.asds ? h.crops.asds[h.asd] : null;
    const rows = [];
    if (!h.county || h.county.from === "survey") rows.push(["County", h.county ? `${esc(h.county.name)}${h.county.from === "survey" ? " <small>(the soil survey's county; the Census map did not answer)</small>" : ""}` : `<span class="fine">not found ${RETRY}</span>`]);
    if (asdName) rows.push(["Crop district", `${esc(titleCase(asdName))} <small>(USDA NASS)</small>`]);
    if (soil.ok) {
      const z = Math.min(soil.depth, 150);
      rows.push(["Soil", `${esc(soil.name)} <small>(${esc(String(soil.pct))}% of the map unit)</small>`]);
      // the water the soil holds for a crop when wet (available water) over the depth roots can reach, in plain words
      const dz = x => (isIn() ? `${fmt(x / 30.48, 1)} ft` : `${fmt(x / 100, 1)} m`);
      rows.push(["Water when wet", `<b>${dep(soil.taw(z))}</b> the crop can use${soil.revised ? ` <span class="fp-rvd">revised: your field's values</span>` : ""}${soil.restr && soil.restr.depth <= 150 ? ` <small>(Below ${dz(soil.restr.depth)}, ${esc((soil.restr.kind || "a hard layer").toLowerCase())} stops the roots.)</small>` : ""}`]);
    } else rows.push(["Soil", `<span class="fine">${esc(soil.why)}; until then a loam's water is assumed.</span>`]);
    let frz = ""; // the freezes' note under the table: said once for both rows (2026-12-22)
    if (v.w) {
      /* a year with no spring freeze counts as the earliest, one with no fall freeze as the latest; a year's rank, not
         a value between years, so "none" can be the answer */
      const F = freezes(v.w), rank = (a, q) => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.max(0, Math.ceil(q * a.length) - 1))];
      if (F.length) {
        const sp = F.map(x => (ok(x.spring) ? x.spring : -1)), fa = F.map(x => (ok(x.fall) ? x.fall : 999)), noS = sp.filter(x => x < 0).length, noF = fa.filter(x => x > 900).length;
        const s50 = rank(sp, 0.5), s90 = rank(sp, 0.9), f50 = rank(fa, 0.5), f10 = rank(fa, 0.1);
        // this field's own freeze dates, given by the farmer, in place of the record's (which the mark gives beside)
        const my = liveRev("freeze") || {}, mine = it => { const m = marksOf(["freeze-dates"]).find(x => x.item === it); if (m) inl.add(m); return m ? `<b>${mdText(my[it])}</b> ${revTag(m, C)}` : ""; };
        rows.push(["Last spring freeze", (mdOf(my.spring) && mine("spring")) || `${s50 < 0 ? "none in a typical year" : doyLabel(s50)}; ${s90 < 0 ? "none in 9 years out of 10" : `1 year in 10 after ${doyLabel(s90)}`}${noS ? ` <small>(none in ${noS} of ${F.length} years)</small>` : ""}`]);
        rows.push(["First fall freeze", (mdOf(my.fall) && mine("fall")) || `${f50 > 900 ? "none in a typical year" : doyLabel(f50)}; ${f10 > 900 ? "none in 9 years out of 10" : `1 year in 10 before ${doyLabel(f10)}`}${noF ? ` <small>(none in ${noF} of ${F.length} years)</small>` : ""}`]);
        if (!mdOf(my.spring) || !mdOf(my.fall)) frz = `<p class="fine">Freezes: ${freezeF()} °F, typical year, ${F[0].y}–${F[F.length - 1].y}</p>`;
      }
    } else if (v.wErr) {
      /* the weather could not be read: no freeze dates, and the Fertilizer tab's one sign of it, with a reload (a third
         value: the row's tab, data-fp-for). The Irrigation tab has the water part's own card for it (2026-12-15) */
      rows.push(["Freezes", `<span class="fine">30 years of daily weather here could not be read just now: ${whyTxt(v.wErr)}. ${RETRY}</span>`, "fert"]);
    }
    // the jumps of the tab on show (data-fp-for, as the parts: css/app.css hides the other tabs'): Fertilizer: crop, planting date, soil test, fertilizer; Irrigation: crop, planting date, water, stages; Fertigation: crop, planting date, N through the water
    const jump = `<nav class="fp-jump" aria-label="Go to a part of the plan">${[["fpCrop", "Crop"], ["fpDate", "Planting date"], ["fpTest", "Soil test", "fert"], ["fpFert", "Fertilizer", "fert"], ["fpOut", "Water", "water"], ["fpStages", "Stages", "water"], ["fpFertig", "N through the water", "fertig"]].map(([id, t, f]) => `<button type="button" data-fp-jump="${id}"${f ? ` data-fp-for="${f}"` : ""}>${t}</button>`).join("")}</nav>`;
    el.innerHTML = `<div class="risk-card fp-hero fp-field"><div class="fp-hero-top"><div><div class="eyebrow">Your field${h.st ? ` · ${esc(h.stName || h.st)}` : ""}</div><div class="risk-level">${h.county ? esc(h.county.name) : "This place"}</div></div><span class="fp-hero-r">${rvLink("Soil")}</span></div>
      <table class="fp-kv">${rows.map(([k, x, f]) => `<tr${f ? ` data-fp-for="${f}"` : ""}><th>${k}</th><td>${x}</td></tr>`).join("")}</table>${frz}
      ${revLine(K_FIELD, C, inl)}${C.list()}
      ${h.failed ? `<p class="fine">${h.failed} of this state's crop and planting files could not be read just now. ${RETRY}</p>` : !h.crops ? `<p class="fine">This state's crop lists and planting dates are not built yet: the crops below are all those in the crop table, and the water and stages still work here.</p>` : ""}${jump}</div>`;
  }

  // a small (i) that opens a note in place: the longer explanations, out of the way
  /* 2026-12-22 (the owner): an open (i) box closes on a click anywhere outside it, and on Esc (the focus back on its i);
     a click inside it (a link, a selection) leaves it open, and opening another closes it */
  const shutInfo = keepOne => document.querySelectorAll("details.fp-i[open]").forEach(d => { if (d !== keepOne) d.open = false; });
  document.addEventListener("pointerdown", e => shutInfo(e.target.closest ? e.target.closest("details.fp-i") : null));
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    const d = document.querySelector("details.fp-i[open]");
    if (d) { d.open = false; const s = d.querySelector("summary"); if (s) s.focus(); }
  });
  const whyTxt = e => esc(WG.util.why(e)); // why a read failed, in plain words (js/util.js, 2026-12-22); the error itself is in the console
  const info = (html, label = "More about this") => `<details class="fp-i"><summary title="${label}" aria-label="${label}">i</summary><div class="fp-i-box">${html}</div></details>`;
  /* numbered sources: cite(id) gives [n] for a ref id (the first time it is cited, the next number), list() the
     sources folded under a Sources summary, each with its link */
  function citer(refs) {
    const ids = [];
    const cite = src => [].concat(src || []).filter(id => id && refs && refs[id]).map(id => { let i = ids.indexOf(id); if (i < 0) { ids.push(id); i = ids.length - 1; } return `<sup class="fp-cn">[${i + 1}]</sup>`; }).join("");
    const list = (extra = "", title = "Sources") => (ids.length || extra ? `<details class="fp-more fp-srcs"><summary>${title}${ids.length ? ` (${ids.length} source${ids.length > 1 ? "s" : ""})` : ""}</summary>${ids.length ? `<ol class="fp-src">${ids.map(id => { const r = refs[id]; return `<li>${esc(r[0])}${r[1] ? ` <a href="${esc(r[1])}" target="_blank" rel="noopener">link</a>` : ""}</li>`; }).join("")}</ol>` : ""}${extra}</details>` : "");
    return { cite, list };
  }

  /* ---------- revised values on show (plan §7) ----------
     Each value a row changed carries the word "revised" with the guide's value beside it ("revised; AgriLife 15 Apr"),
     your own "your value"; an approved row's credit sits in the (i) and is numbered under the card's Sources. A card
     lists its revised values in one box, less those already marked in place (a tile, a row of Your field). */
  const K_FIELD = ["soil", "freeze-dates", "freeze"], K_CROP = ["crops-grown"], K_WATER = ["efficiency", "start", "kc", "runoff", "water-stat"], K_DATE = ["window", "rma", "season"],
    K_TEST = ["yield", "soil-yield", "crop-units"], K_FERT = ["lab", "n-credit", "lime", "advice", "fert-output", "fert-choice", "fert-coef", "fert-cell", "fert-key"], K_BUY = ["product"];
  // a unit the app never converts: a state guide's number, cell or key, shown as the guide prints it ("as printed: lb N/bu")
  const PRINTED = "as printed: ", printedU = u => PRINTED + (u || ""), plainU = u => String(u || "").replace(PRINTED, "");
  const numTxt = x => String(+(+x).toPrecision(4));
  // a number as the guide prints it, every digit, never in exponent form ("0.000000612", not "6.12e-7")
  const fullTxt = x => { const s = String(x); if (!/e/i.test(s) || !Number.isFinite(+x) || +x === 0) return s; const d = Math.min(20, Math.max(0, 6 - Math.floor(Math.log10(Math.abs(+x))))); return (+x).toFixed(d).replace(/(\.\d*?)0+$/, "$1").replace(/\.$/, ""); };
  const nutTxt = t => String(t).replace(/P2O5/g, "P₂O₅").replace(/K2O/g, "K₂O");
  const sameV = (a, b) => (typeof a === "number" && typeof b === "number" ? Math.abs(a - b) < 1e-9 : JSON.stringify(a ?? null) === JSON.stringify(b ?? null));
  // a table's unit as the app shows it: the unit chosen in js/units.js where it has one, a share as %; to: the table's number as shown, from: back
  function unitOf(u) {
    if (typeof u === "string" && u.startsWith(PRINTED)) return { sym: u.slice(PRINTED.length), to: v => v, from: x => x, raw: true };
    const q = { "°C": ["temp", 1], "in/in": ["awc", 1], cm: ["depth", 1], m: ["depth", 100], "lb/ac": ["massArea", 1], "t/ac": ["massAreaHeavy", 1], "lb/ac per ppm": ["massArea", 1, " per ppm"], "lb N/ac per ppm": ["massArea", 1, " per ppm", 1] }[u];
    if (q) return { sym: (q[3] ? UN.sym(q[0]).replace("/", " N/") : UN.sym(q[0])) + (q[2] || ""), to: v => UN.conv(q[0], v * q[1]), from: x => UN.back(q[0], x) / q[1] };
    if (u === "share") return { sym: "%", to: v => v * 100, from: x => x / 100 };
    return { sym: u === "% by weight" ? "%" : u || "", to: v => v, from: x => x };
  }
  const NO_SYM = new Set(["", "Kc", "curve number", "pH", "group", "unit", "yes/no", "the guide's value", "date", "text"]);
  const sfx = U => (U.sym === "%" ? "%" : NO_SYM.has(U.sym) ? "" : ` ${U.sym}`);
  // a value as text in its unit: "15 Apr", "82%", "0.18 in/in", "yes"
  function valTxt(u, v) {
    if (v === null || v === undefined || v === "") return "—";
    if (u === "date") return Array.isArray(v) ? v.map(mdText).join(" – ") : mdText(v);
    if (u === "yes/no") return +v ? "yes" : "no";
    if (u === "text") { const t = String(v); return `“${t.length > 70 ? `${t.slice(0, 67)}…` : t}”`; }
    const U = unitOf(u), t = x => (U.raw ? fullTxt(x) : numTxt(U.to(x))); // as printed: every digit the guide gives
    if (Array.isArray(v)) return `${v.map(t).join("–")}${sfx(U)}`;
    return typeof v === "number" ? `${t(v)}${sfx(U)}` : String(v);
  }
  const rangeTxt = (u, rg) => (ok(rg[0]) && ok(rg[1]) ? `${valTxt(u, rg[0])} to ${valTxt(u, rg[1])}` : ok(rg[0]) ? `${valTxt(u, rg[0])} or more` : `up to ${valTxt(u, rg[1])}`);
  // a row's unit: the kind's, or the NASS or soil survey unit the row keeps
  const rowUnit = (r, i) => (KIND[r.kind] && KIND[r.kind].printed ? printedU(guideUnit(r) || r.unit) : i && /^the (crop's NASS|survey's) unit/.test(i.unit || "") ? yUnit(r.unit) || "" : (i && i.unit) || r.unit || "");
  /* the state guide a row of a guide's kinds is named from: the one on show for its own state, else that state's guide,
     read once (a row for another state in the list of your values, or the Methods sheet's approved list); null until
     it is read, and the list of your values is drawn again then */
  const RECS = new Map();
  function rowRecipe(r) {
    const h = view && view.base && view.base.here;
    if (h && h.recipe && (!r.state || r.state === h.st)) return h.recipe;
    const st = r.state;
    if (typeof st !== "string" || !/^[A-Z]{2}$/.test(st)) return null;
    if (!RECS.has(st)) {
      RECS.set(st, null);
      data(`${st}/fert_recipe.json`).then(R => { RECS.set(st, R || null); if (R && rvSheet && !rvSheet.hidden && (RV.view === "mine" || RV.view === "review")) drawRev(); }, () => RECS.delete(st));
    }
    return RECS.get(st) || null;
  }
  // a state's name ("Kansas"; the code where the app has no name for it), and a row's guide by it ("the Kansas guide")
  const stNameOf = st => { const s = ((window.WG_STATES || {}).list || []).find(x => x.c === st); return s ? s.n : st; };
  const stGuide = st => (st ? `the ${stNameOf(st)} guide` : "a state guide");
  // a guide number's, cell's or key's unit in the row's own state guide (none until that guide is read)
  const guideUnit = r => { const R = rowRecipe(r); return R ? unitOfRow(R, r) : ""; };
  // the marks of the place on show for some kinds: a crop's own (crop "*": every crop's) and those for every crop
  const marksOf = (kinds, crop = S.crop) => (view && view.rev ? [...view.rev.marks.values()].filter(m => kinds.includes(m.kind) && (crop === "*" || !m.crop || m.crop === crop)) : []);
  const KSHORT = { rma: "Insurance: ", season: "Season: ", start: "Soil water at planting: ", runoff: "Curve number, ", "water-stat": "", lab: "Lab line: ", "n-credit": "N credit: ", yield: "NASS average, ", "soil-yield": "This soil's yield, ", "crop-units": "",
    "fert-coef": "Guide number: ", "fert-cell": "Guide table: ", "fert-key": "Guide table limit: " };
  /* a state guide's number, cell or key in words, from the guide on show: "N use efficiency ie, irrigated",
     "Chloride by profile Cl: 4-6", "P2O5 by soil test P and yield goal: 20 ppm, 150 bu/A", "Chloride by profile Cl: the
     under 4 class limit" (a line axis's key: "the 20 ppm level") */
  const axTxt = (ax, id) => (/^-?\d+(\.\d+)?$/.test(id) && ax && ax.unit ? (/^ph$/i.test(ax.unit) ? `pH ${id}` : `${id} ${ax.unit}`) : id);
  /* a row's or column's name as the guide prints it: the axis's "names" entry where its ids are code words (the ids stay
     the addresses: "alf_ex" is "Alfalfa, excellent stand"), else the id; a number with the axis's unit ("20 ppm", "pH 5.9") */
  const axName = (ax, id) => { const i = ax && Array.isArray(ax.ids) ? ax.ids.indexOf(String(id)) : -1; return nutTxt(axTxt(ax, i >= 0 && Array.isArray(ax.names) && ax.names[i] ? String(ax.names[i]) : id)); };
  /* never a row's sub, item or ids as words: where the row's guide is not read yet (or has no such number or table any
     more), the guide's name alone ("in the Kansas guide") */
  const hasId = (ax, id) => !!ax && Array.isArray(ax.keys) && idsOf(ax).includes(String(id));
  function guideWhat(r) {
    const R = rowRecipe(r), gone = `${stGuide(r.state)} no longer has`;
    if (!R) return `in ${stGuide(r.state)}`;
    if (r.kind === "fert-coef") { const co = coefOf(R, r); return co ? nutTxt(co.label || "a number") : `a number ${gone}`; } // a crop's own: the callers name the crop where it is not the one on show
    const t = tabOf(R, r), p = String(r.item).split("|");
    if (!t) return `a table ${gone}`;
    const lab = nutTxt(t.label || "a table");
    if (r.kind === "fert-cell") {
      const i = idsOf(t.rows).indexOf(p[0]), cax = p.length > 1 && i >= 0 ? colsAt(t, i) : null;
      if (i < 0 || (p.length > 1 && !hasId(cax, p[1]))) return `${lab}: a cell ${gone}`;
      return `${lab}: ${axName(t.rows, p[0])}${p.length > 1 ? `, ${axName(cax, p[1])}` : ""}`;
    }
    const ax = p[0] === "rows" ? t.rows : p.length === 3 ? colsAt(t, idsOf(t.rows).indexOf(p[1])) : t.cols, id = p[p.length - 1];
    if (!hasId(ax, id)) return `${lab}: a limit ${gone}`;
    return `${lab}: the ${axName(ax, id)} ${ax && ax.read === "step" ? "class limit" : "level"}${p.length === 3 ? ` (row ${axName(t.rows, p[1])})` : ""}`;
  }
  // what a row changes, in words ("Latest", "Center pivot, LESA…: Efficiency", "Insurance: Final planting")
  function markName(m) {
    const r = m.row, k = KIND[m.kind] || {}, i = itemOf(k, r) || {}, R = m.kind === "fert-output" || m.kind === "fert-choice" ? rowRecipe(r) : null;
    const q = m.kind === "product" ? PRODUCTS.find(x => x[0] === r.sub) : null, ch = m.kind === "fert-choice" && R ? (R.choices || []).find(x => x.key === r.sub) : null;
    const sub = m.kind === "kc" && r.sub ? `${r.sub}, ` : m.kind === "runoff" ? `${r.sub === "hay" ? "hay" : "row crops"}, ` : m.kind === "crops-grown" ? `${cropShort(r.crop)}: ` : "";
    const of = m.kind === "efficiency" ? ` of ${(SYS[r.sub] || {}).name || r.sub}` : q ? ` in ${pname(q)}` : ""; // "Efficiency of Center pivot, LESA…", "N in Urea"
    if (KIND[m.kind] && KIND[m.kind].printed) return `${KSHORT[m.kind]}${guideWhat(r)}`;
    // a state guide's result or choice by its label in the row's own guide (never its key or option id)
    const spec = m.kind === "fert-output" ? ((((R && R.crops) || {})[r.crop] || {}).outputs || {})[r.item] : null;
    const lab = m.kind === "fert-output" ? (spec ? nutTxt(spec.label || "a final rate") : R ? `a result ${stGuide(r.state)} no longer has` : `a final rate in ${stGuide(r.state)}`)
      : m.kind === "fert-choice" ? (ch ? `${ch.label}: ${((ch.options || []).find(o => o.id === r.item) || {}).label || "an option the guide no longer has"}` : R ? `a choice ${stGuide(r.state)} no longer has` : `a choice in ${stGuide(r.state)}`)
      : i.label || r.item;
    return `${KSHORT[m.kind] || ""}${sub}${lab}${of}`;
  }
  // whose value a row replaced ("AgriLife", "USDA NASS", "the soil survey")
  // a window's body: its own "org" where its dates are not the file's body's (New York's USDA NASS dates), else the file's
  const winOrg = (h, a) => (h && h.win ? String((a && a.org) || h.win.org || "Texas A&M AgriLife Extension").replace(/\s*\([^()]*\)$/, "") : ""); // as the date card names it
  const markWin = m => { const h = view && view.here, k = m.crop || S.crop; return h && h.win ? mainWin(windows(k, h), S.irr || k === "rice") : null; }; // the window a window row patches
  const guideName = m => ({ window: winOrg(view.here, m.kind === "window" ? markWin(m) : null).replace(/^Texas A&M /, "") || "the guide", rma: "USDA RMA", yield: "USDA NASS", "crops-grown": "USDA NASS",
    soil: "the soil survey", "soil-yield": "the soil survey", "freeze-dates": "the weather record", kc: "the crop table", season: "the crop table", runoff: "TR-55", lab: "the lab" }[m.kind] || "the guide");
  // the guide's value under a mark: the row's slot, or read live (this field's soil, freezes and soil yields; a guide's formula)
  function guideOf(m) {
    if (m.original !== null && m.original !== undefined) return m.original;
    const r = m.row;
    if (m.kind === "soil") { const s = soilSurvey(); return r.item === "awc" ? +(s.taw(s.depth) / (s.depth * 10)).toFixed(3) : r.item === "depth" ? s.depth : s.group; }
    if (m.kind === "freeze-dates") { const t = typicalFreeze(); return t ? t[r.item] : null; }
    if (m.kind === "soil-yield") return surveyYield(r.crop).g[r.item] ?? null;
    if (m.kind === "fert-output") return view.fertOut && view.fertOut.crop === r.crop ? view.fertOut.out0[r.item] ?? null : null;
    return null;
  }
  const ROLES = [["extension", "Extension staff"], ["faculty", "University faculty"], ["researcher", "Researcher"], ["grower", "Grower"], ["adviser", "Crop adviser"]];
  // a source as text ("Corn guide, Table 2"); an expert's own judgement has none
  const srcTxt = s => (!s ? "" : typeof s === "string" ? s : /^expert judgement$/i.test(s.title || "") ? "" : [s.title, s.where].filter(Boolean).join(", ") || (s.doi ? `doi:${s.doi}` : s.url || ""));
  const srcUrl = s => (s && typeof s === "object" ? webUrl(s.url) || (s.doi ? `https://doi.org/${s.doi}` : "") : "");
  // "Revised by A. B., Extension staff, Texas A&M AgriLife Extension, citing Corn guide, Table 2; approved 2027-01-10."
  function creditOf(r) {
    const b = r.by || {}, who = b.consent && b.name ? [b.name, (ROLES.find(x => x[0] === b.role) || [0, b.role])[1], b.institution].filter(Boolean).join(", ") : "a contributor";
    const s = r.source, t = srcTxt(s), expert = s && typeof s === "object" && /^expert judgement$/i.test(s.title || ""), d = (r.reviewed || {}).date;
    return `Revised by ${who}${expert ? ", on expert judgement" : t ? `, citing ${t}` : ""}${d ? `; approved ${d}` : ""}.`;
  }
  // the mark beside a revised value: the word, whose value it is, the guide's value (or "the guide now says Y (was X)"),
  // and an approved row's credit in the (i) and its number under the card's Sources (C). The reader's own value: "revised:
  // your value" (", sent for review") alone, the guide's value only on hover (the owner, 2026-12-16: "do not add later
  // part of text. this will save space and make the leafs symmetrical sized")
  function revTag(m, C) {
    const u = rowUnit(m.row, itemOf(KIND[m.kind], m.row)), g = guideName(m);
    const g0 = guideOf(m), what = m.kind === "advice" ? "a line added" : m.was !== undefined ? `${g} now says ${valTxt(u, m.original)} (was ${valTxt(u, m.was)})` : g0 === null || g0 === undefined || g0 === "" ? `${g} gives none` : u === "yes/no" ? `${g}: ${valTxt(u, g0)}` : `${g} ${valTxt(u, g0)}`;
    if (m.mine) return `<span class="fp-rvd" title="${esc(what)}">revised: your value${m.row.status === "sent" && !rowDec(m.row) ? ", sent for review" : ""}</span>`;
    if (m.row.status === "approved") return ""; // an approved value: no mark beside it; who revised it is in the (i) beside its card's Revise (the owner, 2026-12-17)
    return `<span class="fp-rvd">revised; ${esc(what)}</span>${m.mine ? "" : `${C ? C.cite(`rev:${m.row.id}`) : ""}${info(`<p>${esc(creditOf(m.row))}</p>${srcUrl(m.row.source) ? `<p><a href="${esc(srcUrl(m.row.source))}" target="_blank" rel="noopener">The source</a></p>` : ""}`)}`}`;
  }
  // a card's references with the approved rows' credits added, for its Sources fold
  function revRefs(kinds, refs) {
    const out = { ...(refs || {}) };
    // approved values' credits are in the (i) beside the card's Revise (revInfo), not numbered under Sources
    return out;
  }
  // a card's box of revised values (skip: the marks it shows in place; note(m): words after a mark, such as "not used here")
  function revLine(kinds, C, skip, crop, note) {
    const seen = new Set(), out = [];
    marksOf(kinds, crop).forEach(m => {
      if (skip && skip.has(m)) return;
      if (!m.mine) return; // approved values: in the (i) beside the card's Revise
      const u = rowUnit(m.row, itemOf(KIND[m.kind], m.row)), t = `${markName(m)}|${valTxt(u, m.value)}|${m.row.id}`;
      if (seen.has(t)) return;
      seen.add(t);
      const nt = note ? note(m) : "";
      out.push(`<li>${esc(markName(m))}: <b>${esc(valTxt(u, m.value))}</b> ${revTag(m, C)}${nt ? ` <small>(${esc(nt)})</small>` : ""}</li>`);
    });
    return out.length ? `<div class="fp-revd"><p class="fp-gl">Revised values used here</p><ul class="fp-list">${out.join("")}</ul></div>` : "";
  }
  // the box, and a Sources fold for the credits, in a card without sources of its own
  const revCard = (kinds, crop) => { const C = citer(revRefs(kinds)); return revLine(kinds, C, null, crop) + C.list(); };
  // a card's Revise link: the form opens at its group
  const rvLink = g => `<button type="button" class="fp-revise fp-revui" data-fp-rv="${g}" aria-label="Revise values: ${g}">Revise</button>${revInfo(g)}`;
  // the approved values used in a card (its group's kinds) and who revised them, in an (i) beside its Revise
  function revInfo(g) {
    if (!view || !view.rev) return "";
    const kinds = { "Crops grown": K_CROP, Water: K_WATER, "Planting date": K_DATE, "Yield goal": K_TEST, Fertilizer: K_FERT, Products: K_BUY }[g] || KINDS.filter(k => k.group === g).map(k => k.kind), seen = new Set();
    const ap = marksOf(kinds, g === "Crops grown" ? "*" : undefined).filter(m => !m.mine && m.row.status === "approved" && !seen.has(m.row.id) && seen.add(m.row.id));
    if (!ap.length) return "";
    return `<details class="fp-i fp-rev-i"><summary title="Revised values here, and who revised them" aria-label="Revised values here, and who revised them">i</summary><div class="fp-i-box"><p><b>Revised values used here</b></p><ul class="fp-list">${ap.map(m => { const u = rowUnit(m.row, itemOf(KIND[m.kind], m.row)), url = srcUrl(m.row.source);
      return `<li>${esc(markName(m))}${m.row.crop && m.row.kind !== "crops-grown" ? ` (${esc(cropShort(m.row.crop).toLowerCase())})` : ""}: <b>${esc(valTxt(u, m.value))}</b>. ${esc(creditOf(m.row))}${url ? ` <a href="${esc(url)}" target="_blank" rel="noopener">The source</a>` : ""}</li>`; }).join("")}</ul></div></details>`;
  }
  // this place's typical last spring and first fall freeze as MM-DD (the Your field card's typical year); null before the weather
  function typicalFreeze() {
    const w = view && view.w, F = w ? freezes(w) : [];
    if (!F.length) return null;
    const rank = a => a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.max(0, Math.ceil(0.5 * a.length) - 1))];
    const s = rank(F.map(x => (ok(x.spring) ? x.spring : -1))), f = rank(F.map(x => (ok(x.fall) ? x.fall : 999)));
    const at = doy => { const x = new Date(Date.UTC(2001, 0, 1 + Math.round(doy))); return mdStr({ m: x.getUTCMonth(), d: x.getUTCDate() }); };
    return { spring: s < 0 ? null : at(s), fall: f > 900 ? null : at(f) };
  }
  // the soil survey's yields of a crop at this soil (g), and as the farmer revised them
  function surveyYield(k) {
    const s = soilSurvey(), y = s.ok ? s.yields.find(x => SURVEY_NAME[k] && SURVEY_NAME[k].test(x.cropname || "")) : null, my = (liveRev("soilYield") || {})[k] || {};
    const g = y ? { yNon: num(y.nonirryield_r), yIrr: num(y.irryield_r) } : {};
    return { g, yNon: ok(my.yNon) ? my.yNon : g.yNon ?? null, yIrr: ok(my.yIrr) ? my.yIrr : g.yIrr ?? null, unit: String(my.unit || (y && y.yldunits) || "").toLowerCase() };
  }
  /* folds the reader opens when wanted (how and when, the buy tables, the cost calculator): an open one stays open
     when the card is drawn again (OPEN, by its data-fp-keep name) */
  const OPEN = new Set();
  const keep = key => `data-fp-keep="${key}"${OPEN.has(key) ? " open" : ""}`;
  /* how and when, in one fold: the cautions first in their warning box, then how and when, each under its name with its count,
     then the lines for the other water (other: { title, lines }; Texas's, fertCard); a line that starts with its subject
     ("Zinc: ...") has it in bold. Nothing is left out or reworded (2026-12-22: 8 to 16 lines in one flat list). The callers
     make the cautions' lines first, so that the sources are numbered as shown */
  const subj = h => h.replace(/^[A-Z][^:.<]{2,45}: /, t => `<b>${t.slice(0, -2)}:</b> `);
  const foldHow = (how, warn, other) => {
    const o = other && other.lines.length ? other : null, n = how.length + warn.length + (o ? o.lines.length : 0);
    const part = (t, L, c = "") => (L.length ? `${t ? `<p class="fp-gl">${t}</p>` : ""}<ul class="fp-list${c}">${L.map(h => `<li>${subj(h)}</li>`).join("")}</ul>` : "");
    return n ? `<details class="fp-more fp-fold" ${keep("how")}><summary>How and when${warn.length ? ", cautions" : ""} (${n})</summary>${part(`Cautions (${warn.length})`, warn, " fp-warn")}${part(warn.length ? `How and when (${how.length})` : "", how)}${o ? part(`${o.title} (${o.lines.length})`, o.lines) : ""}</details>` : "";
  };
  document.addEventListener("toggle", e => { const d = e.target; if (!d || !d.matches || !d.matches("details[data-fp-keep]")) return; if (d.open) OPEN.add(d.dataset.fpKeep); else OPEN.delete(d.dataset.fpKeep); }, true);
  // a printed Field plan keeps its crop stages, as before they were folded: their fold opens for the print, and shuts after if it was shut
  // (after the print the card on show is shut, and kept shut, even if the part was drawn again while printing). A print is of the
  // tab on show, so only when the stages are on it: the Irrigation tab (the Fertilizer tab prints without them; 2026-12-15)
  let printOpen = false;
  addEventListener("beforeprint", () => { const f = document.querySelector('#tab-fieldplan[data-fp-view="water"] #fpStagesCard details[data-fp-keep="stages"]:not([open])'); if (f) { f.open = true; printOpen = true; } });
  addEventListener("afterprint", () => { if (!printOpen) return; printOpen = false; OPEN.delete("stages"); const f = document.querySelector('#fpStagesCard details[data-fp-keep="stages"][open]'); if (f) f.open = false; });
  // a guide's best dates as text
  const bestOf = x => (x && x.optimum ? (x.optimum[0] === x.optimum[1] ? `about ${mdText(x.optimum[0])}` : `${mdText(x.optimum[0])} – ${mdText(x.optimum[1])}`) : "—");
  // the window the plan goes by (as defaultPlant: the first regular one that suits the water) and RMA's row for the water
  const mainWin = (W, irrigated) => { const c = W.agrilife.filter(x => !lateOf(x, W.refs) && (x.optimum || x.from)); return c.find(x => fitsWater(x, irrigated) === true) || c.find(x => fitsWater(x, irrigated) !== false) || null; };
  const mainRma = (W, irrigated) => { // a spring type's row is the main one for spring wheat only (Texas's winter-sown Spring type stays in wheat's table)
    const R = (W.rma || []).filter(r => r.final && (W.crop === "wheat_spring" || !/spring/i.test(r.type || ""))), whole = R.filter(r => !r.sub), pool = whole.length ? whole : R;
    const irr = r => /irrig/i.test(r.practice || "") && !/non/i.test(r.practice || "");
    return (irrigated ? pool.find(irr) : pool.find(r => /non/i.test(r.practice || ""))) || pool.find(r => !r.practice) || pool.find(r => irr(r) === !!irrigated) || pool[0] || null;
  };
  /* a guide's name for the yield goal inside a sentence (the callers write "the" before it): its first word in small
     letters unless it is an abbreviation or a name ("Yield goal" -> "yield goal", "Expected yield (eastern Oregon
     dryland)" -> "expected yield (eastern Oregon dryland)"), and "RYE, realistic yield expectation" -> "realistic yield
     expectation (RYE)" */
  const goalWord = c => { const t = String((c && c.goalLabel) || "yield goal").replace(/^([A-Z]{2,}), (.+)$/, "$2 ($1)"); return /^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t; };
  // a goal's unit as the app writes units ("bu/A" -> "bu/ac", "t/A a year" -> "t/ac a year")
  const uTxt = u => String(u || "").replace(/\/A\b/g, "/ac");
  // a crop's short name for headings and sentences ("Corn", "Rice"); outside Texas "other hay" is any grass hay; wheat is "Winter wheat" where spring wheat is grown too
  const cropShort = k => (k === "bermuda" ? (view && view.here && view.here.st && view.here.st !== "TX" ? "Other hay" : "Bermudagrass hay") : k === "wheat" && view && springHere(view.here) ? "Winter wheat" : String(((view && view.P.crops[k]) || {}).name || k).replace(/\s*\(.*\)$/, ""));
  /* the crop as USDA NASS counts its irrigated acres, in small letters, for the irrigated share (irrShare, othersIrr):
     Texas's bermudagrass hay is NASS's "Hay (other than alfalfa)" (tools/build_county_crops.py), all hay but alfalfa */
  const irrWord = k => (k === "bermuda" && view && view.here && view.here.st === "TX" ? "hay other than alfalfa" : cropShort(k).toLowerCase());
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
    view.ans.fert = big ? `${big} ${UN.sym("massArea")}` : null; // the same line at the top of the panel (drawAns)
    view.rates = items.map(([t, x, up]) => ({ t, lb: ok(x) ? x : null, up: !!up })); // the same as numbers, lb an acre (plan(), for the Ask box); up: the most the crop could need
    view.tested = !!tested;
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
    const county = here.cc ? ctyName(here.cc) : "";
    const Cc = citer(revRefs(K_CROP)), Cw = citer(revRefs(K_WATER));
    // the NASS wheat classes in this state's wheat keys (county_crops.json "classes", where not winter wheat alone)
    const wcl = (here.crops && here.crops.classes) || {}, durum = k => (wcl[k] || []).some(x => /DURUM/.test(x));
    const wheatNote = (springHere(here) ? ` Wheat here is winter wheat, sown in fall; spring wheat${durum("wheat_spring") ? " (durum included, as it is sown in spring here)" : ""} is a crop of its own.` : "")
      + (durum("wheat") ? " Wheat here includes durum, which this state sows in winter." : "");
    const estC = Object.keys((here.crops && here.crops.estimates && here.crops.estimates.crops) || {}).map(k => esc(cropShort(k).toLowerCase()));
    const estTxt = ` A crop whose county acres NASS withholds (to protect individual farms) comes after those with figures${estC.length ? `; for ${andList(estC)}, where USDA NASS's Cropland Data Layer maps enough of it in the county, its acres there are given under the list: an estimate from satellite images, which does not change the order or the crop chosen first` : ""}.`;
    const cropCard = `<div class="card" id="fpCrop"><div class="card-h"><h3>1. Select your crop</h3>${rvLink("Crops grown")}${info(`Crops grown in the county come first, most acres first (USDA NASS: its latest survey years, else the 2022 Census of Agriculture); then the crops the soil survey rates for this soil, then the rest.${estTxt}${wheatNote}`)}</div>
        <div class="fp-row"><label><span class="vh">Crop</span><select data-fp="crop">${og(county ? `Grown in ${county}` : "Crops", L.grown.length ? L.grown : L.other)}${og("Rated for this soil by the soil survey", L.surveyed)}${L.grown.length ? og("Other crops", L.other) : ""}</select></label></div>
        ${estNote(S.crop, here)}${revLine(K_CROP, Cc, null, "*")}${Cc.list()}
      </div>`;
    /* 2. the water: dryland or irrigated as two buttons (2026-12-22: it changes the plan most, and was one of two lines in a
       list), the rest lists, the longer notes behind the (i). Dryland or irrigated shows on both tabs (it sets the fertilizer's
       yield goal and rows too); the irrigation system, the soil water at planting and the crop water curve, their notes,
       rice's note on the water answer and the revised water values (efficiency, soil water at planting, crop water use,
       curve numbers, the dry year and the peak) on the Irrigation tab only (data-fp-for "water", the owner's choice of
       2026-12-15) */
    const sel = (k, label, opts, on, f) => `<label${f ? ` data-fp-for="${f}"` : ""}>${label}<select data-fp="${k}">${opts.map(([val, t]) => `<option value="${esc(val)}" ${String(val) === String(on) ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
    const rice = S.crop === "rice", irr = S.irr && !rice, cropW = esc(irrWord(S.crop));
    // the water starts at dryland everywhere (useWater); how much of the crop here is irrigated is shown beside it, for information (irrShare)
    const W0 = rice ? null : irrShare(S.crop, here);
    const waterNote = [rice ? "Rice is grown flooded." : "",
      rice ? ["The water answer is the water the crop itself uses on top of the rain. Filling the field and keeping the flood (seepage, percolation) take more, and are not worked out here.", "water"] : "",
      rice ? "" : "The plan starts at dryland (rain only); choose Irrigated for an irrigated field.",
      W0 ? `${W0.pct}% of the ${cropW} acres in ${esc(W0.of)}${W0.county ? "" : " (no figure for this county)"} were irrigated (USDA NASS, ${W0.yr || 2022} Census of Agriculture). This is shown for what is grown here; it does not change the water the plan starts at.` : "",
      !W0 && !rice ? `This app has no USDA NASS count of the ${cropW} acres irrigated here.` : "",
      // the efficiency note on both tabs that show the system; the range is in the water answer's fold, on Irrigation only
      irr ? [`The percent after each system is the share of the water pumped that the crop's roots get (application efficiency, a planning value: ${esc(SYS[S.sys].src)}). Sources differ; the range is under How it is worked out, with the answer.`, "water"] : "",
      irr ? [`The percent after each system is the share of the water pumped that the crop's roots get (application efficiency, a planning value: ${esc(SYS[S.sys].src)}). Sources differ; the range is on the Irrigation tab, under How it is worked out.`, "fertig"] : "",
      hasTx(v, c) ? ["Crop water curve: FAO-56's four stages with its Texas or US row and the wind and dryness of each season here (to start), or TexasET's crop coefficients by days after planting (the Grower's Guide, North High Plains; within about 10% elsewhere in Texas, it says). They can differ a good deal: FAO-56's season is longer and starts higher.", "water"] : ""]
      .filter(Boolean).map(t => (Array.isArray(t) ? `<p class="fine" data-fp-for="${t[1]}">${t[0]}</p>` : `<p class="fine">${t}</p>`)).join(""); // [note, tab]: a note for one tab's choices only
    const sysRev = k => marksOf(["efficiency"]).some(m => m.mine && m.row.sub === k && m.item === "ea") ? ", revised" : "";
    // under the choice: how much of the crop here is irrigated (the (i) says more)
    const wHint = W0 ? `<small class="fp-hint">${W0.pct}% of the ${cropW} ${W0.county ? "here" : `in ${esc(W0.of)}`} is irrigated (${W0.county ? `${esc(W0.of)}, ` : ""}USDA NASS ${W0.yr || 2022})</small>` : "";
    // the revised water values and their sources: the water answer's own, so the Irrigation tab's (the box first: it numbers the sources)
    const wRev = revLine(K_WATER, Cw) + Cw.list();
    const waterCard = `<div class="card"><div class="card-h"><h3>2. Water</h3>${rvLink("Water")}${waterNote ? info(waterNote) : ""}</div>
        <div class="fp-row">${rice ? sel("irr", "Water", [["1", "Flooded (irrigated)"]], "1") : `<div class="fp-water" role="group" aria-label="Water"><div class="seg fp-test">${[["0", "Dryland (rain only)"], ["1", "Irrigated"]].map(([k, t]) => { const on = (k === "1") === !!S.irr; return `<button type="button" data-fp-irr="${k}" class="${on ? "on" : ""}" aria-pressed="${on}">${t}</button>`; }).join("")}</div>${wHint}</div>`}
          ${irr ? sel("sys", "Irrigation system", SYSTEMS.map(s => [s[0], `${s[1]} (${Math.round(s[2] * 100)}%${sysRev(s[0])})`]), S.sys, "water fertig") : ""}
          ${sel("start", "Soil water at planting", START.map(s => [s[0], s[1]]), S.start, "water")}
          ${hasTx(v, c) ? sel("kc", "Crop water curve", [["fao", "FAO-56"], ["tx", "TexasET (Texas A&M AgriLife)"]], S.kc === "tx" ? "tx" : "fao", "water") : ""}</div>
        ${wRev ? `<div data-fp-for="water">${wRev}</div>` : ""}
      </div>`;
    // 3. the planting date: the date to plan with, the guide's windows (plant from, best, latest) and the insurance dates
    const W = windows(S.crop, here), refs = revRefs(K_DATE, W.refs), C = citer(refs), inl = new Set();
    const hay = HAY.has(S.crop), water = S.irr || S.crop === "rice", aMain = mainWin(W, water), rMain = mainRma(W, water);
    const wLabel = a => { const t = lateOf(a, refs) ? "After a failed crop" : [a.variant, a.region].filter(Boolean).join(", ") || "Recommended"; return t.charAt(0).toUpperCase() + t.slice(1); };
    const dTile = (k, val, sub) => `<div class="stat"><div class="k">${k}</div><div class="v">${val}</div>${sub ? `<div class="s">${sub}</div>` : ""}</div>`;
    // a tile's value a row changed: its mark in the tile (the box below lists the rest)
    const tag = (kind, item, val) => { const m = val ? marksOf([kind]).find(x => x.item === item && sameV(x.value, val)) : null; if (!m) return ""; inl.add(m); return revTag(m, C); };
    const dTiles = [];
    // a window taken from another state's guide (the state publishes none for it) says so, as a rate from one does
    const other = a => (a && a.nonState ? " <small>(another state's guide)</small>" : "");
    if (aMain) {
      const ns = other(aMain);
      dTiles.push(dTile(hay ? "New stand: plant from" : "Plant from", aMain.from ? mdText(aMain.from) : "—", tag("window", "from", aMain.from) + ns));
      if (aMain.optimum) dTiles.push(dTile("Best yields", bestOf(aMain), [tag("window", "bestFrom", aMain.optimum[0]), tag("window", "bestTo", aMain.optimum[1])].filter(Boolean).join(" ") + ns));
      if (aMain.latest || aMain.to) dTiles.push(dTile("Latest", mdText(aMain.latest || aMain.to), tag("window", "latest", aMain.latest || aMain.to) + ns));
    }
    if (rMain) dTiles.push(dTile("Insurance: final planting date", mdText(rMain.final), [rMain.late ? `late planting to ${mdText(rMain.late)}` : "", tag("rma", "final", rMain.final), tag("rma", "late", rMain.late)].filter(Boolean).join(" ")));
    // a table cell a row changed: the word "revised" (its tile or the box below gives the guide's value)
    const cell = (kind, item, val) => (val && marksOf([kind]).some(m => m.mine && m.item === item && sameV(m.value, val)) ? ` <span class="fp-rvd">revised</span>` : ""); // an approved value: plain (its credit in the (i) beside Revise)
    const winRows = W.agrilife.map(a => {
      const end = a.latest || a.to, o = a.optimum || [];
      return `<tr><td>${esc(wLabel(a))}${C.cite(winSrcs(a))}${other(a)}</td><td>${a.from ? mdText(a.from) : "—"}${cell("window", "from", a.from)}</td><td>${bestOf(a)}${cell("window", "bestFrom", o[0]) || cell("window", "bestTo", o[1])}</td><td>${end ? mdText(end) : "—"}${cell("window", "latest", end)}</td></tr>`; }).join("");
    // RMA's rows: type "" and practice "" mean every type and practice in the county (as does RMA's own type "All Types"); sub: an area of the county drawn on RMA's map
    const rmaRows = W.rma.map(r => { const who = [r.type && !/no type|^all types?$/i.test(r.type) ? r.type : "", r.practice ? r.practice.toLowerCase() : ""].filter(Boolean).join(", ");
      return `<tr><td>${who ? esc(who.charAt(0).toUpperCase() + who.slice(1)) : "All"}${r.sub ? " <small>(part of the county)</small>" : ""}</td><td>${r.early ? mdText(r.early) : "—"}${cell("rma", "early", r.early)}</td><td>${mdText(r.final)}${cell("rma", "final", r.final)}</td><td>${r.late ? mdText(r.late) : "—"}${cell("rma", "late", r.late)}</td></tr>`; }).join("");
    const org = here.win ? (here.win.org || "Texas A&M AgriLife Extension").replace(/\s*\([^()]*\)$/, "") : ""; // "X (its lab)" -> "X" in the heading
    const dateNote = [S.crop === "bermuda" && here.st && here.st !== "TX" ? "NASS's “other hay” here can be any hay but alfalfa; its water is worked out as bermudagrass hay, a warm-season grass (FAO-56). A cool-season grass hay grows and uses water on another calendar." : "",
      c.season && c.season.why ? `The crop table's ${HAY.has(S.crop) ? "hay season" : "season"} (${esc(c.season.region || "Texas")}) and its basis: ${esc(c.season.why)}` : "",
      winRows ? ["Plant from: the first day of the guide's window. Best yields: the guide's best dates; yields usually fall after them. Latest: the last planting date the guide gives (for good yields, or the last practical one, when yields are already well down), else the end of its window.", "fert"] : ""].filter(Boolean);
    // the windows' note is the Fertilizer tab's, as the windows are; an (i) holding only it is the Fertilizer tab's too
    const dateInfo = dateNote.length ? info(dateNote.map(t => (Array.isArray(t) ? `<p class="fine" data-fp-for="${t[1]}">${t[0]}</p>` : `<p class="fine">${t}</p>`)).join(""))
      .replace(/^<details /, dateNote.every(Array.isArray) ? `<details data-fp-for="fert" ` : "<details ") : "";
    const district = here.asd && here.crops ? titleCase(here.crops.asds[here.asd] || "") : "";
    // the heading credits the state's own guide only for its own rows: rows from another state's guide say so on the row,
    // and a window with its own body (New York's USDA NASS dates) names that body instead
    const nsAll = W.agrilife.length > 0 && W.agrilife.every(a => a.nonState), nsSome = !nsAll && W.agrilife.some(a => a.nonState);
    const whoHere = [...new Set(W.agrilife.filter(a => !a.nonState).map(a => winOrg(here, a)))].join(" and ") || org;
    const winWho = nsAll ? "another state's guide" : `${esc(whoHere)}${nsSome ? " and another state's guide where marked" : ""}`;
    const allDates = (winRows ? `<p class="fp-gl">${hay ? "Establishing a new stand" : "Every window here"} (${winWho}${district ? `, ${esc(district)}` : ""})</p>
          <table class="fp-y fp-dates"><thead><tr><th></th><th>Plant from</th><th>Best yields</th><th>Latest</th></tr></thead><tbody>${winRows}</tbody></table>` : "")
      + (rmaRows ? `<p class="fp-gl">Crop insurance dates, ${esc(here.county ? here.county.name : "this county")} (USDA RMA ${esc(String((here.rma.source || {}).year || ""))})</p>
          <table class="fp-y fp-dates"><thead><tr><th></th><th>Earliest</th><th>Final</th><th>Late planting to</th></tr></thead><tbody>${rmaRows}</tbody></table>
          <p class="fine">Insurance dates say when a crop is still insurable, not when it yields best: planting after the final date reduces the coverage, and after the late planting period ends it; before the earliest date a replanted crop gets no replant payment.</p>` : "");
    /* the Irrigation tab shows the date only (the owner, 2026-12-15: "Target planting date on irrigation does not need to
       show the plant from, best yields, latest, insurance"): the windows' tiles, the soil temperature to plant, the notes on
       the windows, the revised dates, every window and the insurance tables with their sources, and the card's Revise
       link are the Fertilizer tab's (data-fp-for "fert"); on Irrigation one line points to them there, where there are any */
    const otherWater = !aMain && here.win && W.agrilife.some(a => !lateOf(a, refs) && fitsWater(a, water) === false); // windows here for the other water only
    // the guide's soil temperature: in view to its first semicolon (one inside brackets aside), the rest folded (2026-12-22)
    const soilT = (t => { let d = 0; for (let i = 0; i < t.length; i++) { if (t[i] === "(") d++; else if (t[i] === ")") d--; else if (t[i] === ";" && d <= 0) { const x = t.slice(i + 1).trim(); return [t.slice(0, i), x.charAt(0).toUpperCase() + x.slice(1)]; } } return [t, ""]; })(String((aMain && aMain.soilTemp) || ""));
    /* no window here (2026-12-22): one line that there is none, unless the line under the date says so (tableNote, or the date
       with no window at all), then who can guide the date; whose windows the state's others are is with the sources */
    const noWin = !aMain && here.win && !otherWater, saidNone = S.plant.why === "none" || (S.plant.why === "table" && !hay && !c.season && !W.agrilife.some(a => !lateOf(a, refs)));
    const moreDates = allDates + (noWin && org ? `<p class="fine">The planting windows this app has for this state come from ${esc(org)}.</p>` : "");
    const winBits = [dTiles.length ? `<div class="stat-grid fp-dtiles">${dTiles.join("")}</div>` : "",
      aMain && aMain.soilTemp ? `<p class="fine">Soil temperature to plant (the guide's): ${esc(soilT[0])}${C.cite(aMain.srcSoil || aMain.src)}${other(aMain)}</p>${soilT[1] ? `<details class="fp-more"><summary>More on soil temperature</summary><p class="fine">${esc(soilT[1])}</p></details>` : ""}` : "",
      !aMain && here.win ? (otherWater
        ? `<p class="fine">This app's ${esc(c.name.toLowerCase())} windows in this district are for ${water ? "dryland" : "irrigated"} fields only (under “Every window” below); for ${water ? "an irrigated" : "a dryland"} field the crop insurance dates and your county agent can guide the date${S.plant.why === "table" ? ", and the date above is the month of the FAO-56 stage lengths used, a starting point only" : ""}.</p>`
        : `<p class="fine">${saidNone ? "" : "No regular planting window is in this app for here yet. "}Your county agent${rmaRows ? " and the insurance dates below" : ""} can guide the date.</p>`) : "",
      revLine(K_DATE, C, inl), C.list(moreDates, allDates ? "Every window, insurance dates and sources" : "Sources")].join("");
    /* a date from the crop table (FAO-56's stage row): where this app has no window here, one short line on both tabs (the
       owner, 2026-12-16: "No regular planting window is in this app for here yet", the stage row and the starting-point
       words cut); where windows here are for the other water only, the Fertilizer tab says it is a starting point in that
       note and Irrigation in a line of its own */
    const tableNote = S.plant.why !== "table" ? ""
      : !hay && !c.season && !W.agrilife.some(a => !lateOf(a, refs)) ? `<p class="fine">No regular planting window is in this app for here yet.</p>`
      : otherWater ? `<p class="fine" data-fp-for="water">The date above is the month of the FAO-56 stage lengths used, a starting point only.</p><p class="fine" data-fp-for="fertig">The date above is the month of the crop table's FAO-56 stage row, a starting point only.</p>` : "";
    /* the line to the Fertilizer tab names what is there: the windows, the insurance dates and the card's revised values
       (windows, insurance dates, the crop's season), as each is here; its link opens the tab at this card */
    const fWhat = andList([winRows ? "planting windows" : "", rmaRows ? "crop insurance dates" : "", marksOf(K_DATE).length ? `this card's <span class="fp-rvd">revised</span> values` : ""].filter(Boolean));
    const toFert = fWhat ? `<p class="fine" data-fp-for="water fertig">${fWhat.charAt(0).toUpperCase() + fWhat.slice(1)}: <button type="button" class="link" data-goto="fertilizer" data-fp-jump="fpDate">on the Fertilizer tab →</button></p>` : "";
    const dateCard = `<div class="card" id="fpDate"><div class="card-h"><h3>3. Target planting date</h3>${rvLink("Planting date").replace(/^<button /, `<button data-fp-for="fert" `)}${dateInfo}</div>
        <div class="fp-row"><div class="fp-field" role="group" aria-label="Target planting date">${hay ? "<span>Hay: when growth starts in spring</span>" : ""}
          <span class="fp-md"><select data-fp="pm" aria-label="Month">${MONTHS.map((t, i) => `<option value="${i}" ${i === S.plant.m ? "selected" : ""}>${t}</option>`).join("")}</select><select data-fp="pd" aria-label="Day">${dayOpts(DIM[S.plant.m], S.plant.d)}</select></span></div></div>
        ${S.plant.why === "none" ? `<p class="fine">No planting window is in this app for this crop here: choose your usual date.</p>` : ""}${tableNote}
        ${winBits.trim() ? `<div data-fp-for="fert">${winBits}</div>` : ""}${toFert}
      </div>`;
    el.innerHTML = cropCard + waterCard + dateCard;
    drawTest();
  }
  // the soil test card, drawn into its own box: not while one of its fields has the focus (the soil or the weather arriving)
  function drawTest(force) {
    const v = view, el = v && v.el.querySelector("#fpTest");
    if (!el || !v.live()) return;
    if (!force && el.contains(document.activeElement) && document.activeElement.matches("input")) {
      /* the number boxes keep the focus, but the choices (and their "Set for" notes) follow the place, as the rates do: the
         soil survey's land resource area may arrive while you type and change an option the guide sets by place */
      const tmp = document.createElement("div");
      tmp.innerHTML = testCard(v, v.P.crops[S.crop]);
      el.querySelectorAll("select[data-fp-f]").forEach(s => {
        const n = [...tmp.querySelectorAll("select[data-fp-f]")].find(x => x.dataset.fpF === s.dataset.fpF), L = s.closest("label"), NL = n && n.closest("label");
        if (L && NL && L.innerHTML !== NL.innerHTML) L.replaceWith(NL);
      });
      return;
    }
    el.innerHTML = testCard(v, v.P.crops[S.crop]);
  }

  /* the soil test card: with a test, its numbers (the Texas A&M lab's tests: nitrate-N in 1 M KCl, P and K by Mehlich
     III); without, the plan uses none; the yield goal and the crop's own choices either way */
  // the two buttons of the card, and with no soil test the line that says what one is for (2026-12-22)
  const testBtns = () => `<div class="seg fp-test"><button type="button" data-fp-test="1" class="${F.has ? "on" : ""}" aria-pressed="${F.has}">I have a soil test</button><button type="button" data-fp-test="0" class="${!F.has ? "on" : ""}" aria-pressed="${!F.has}">No soil test</button></div>${F.has ? "" : `
      <p class="fp-hint">Have a report? Tap “I have a soil test” for rates that fit this field.</p>`}`;
  /* the values a report may not have (an input the guide marks optional or no soil test value; Texas's zinc and deeper
     nitrate), under their own fold, open while one of them holds a value (2026-12-22: 5 of Nebraska corn's 13 boxes) */
  const moreTests = (n, typed, boxes) => `<details class="fp-more fp-fold" ${typed ? `data-fp-keep="moreTests" open` : keep("moreTests")}><summary>More values, if you have them (${n})</summary><div class="fp-row fp-test-in">${boxes}</div></details>`;
  function testCard(v, c) {
    const FT = v.here.fert, crop = S.crop;
    if (!FT && v.here.recipe) return recipeCard(v);
    if (!FT) return `<div class="card"><div class="card-h"><h3>4. Soil test and fertilizer</h3>${rvLink("Yield goal")}</div><p class="fine">Fertilizer from a soil test is worked out for Texas and the states whose land-grant guide is in this app so far. Elsewhere, your state's land-grant university soil lab gives recommendations with its tests.</p></div>`;
    if (F.tok !== v.tok) { F.v = {}; F.tok = v.tok; } // a soil test belongs to a field: a new place starts empty
    if (F.deep === "6-36" && crop !== "sunflower") F.deep = "6-24"; // 36 in is sunflower's only
    const inp = (k, label, step, ph, hint) => `<label>${label}<input type="number" inputmode="decimal" min="0" step="${step}" data-fp-f="${k}" value="${esc(F.v[k] ?? "")}"${ph ? ` placeholder="${esc(ph)}"` : ""}>${hint ? `<small class="fp-hint">${hint}</small>` : ""}</label>`;
    const sel = (k, label, opts) => `<label>${label}<select data-fp-f="${k}">${opts.map(([val, t]) => `<option value="${val}" ${String(F[k]) === String(val) ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
    const dg = goalDefault(crop, v.here, soilModel()), unit = GOAL_UNIT[crop];
    const extra = crop === "wheat" ? sel("wheat", "Wheat for", [["grain", "Grain only"], ["grazing", "Grazing and grain"]])
      : crop === "rice" ? sel("rice", "Rice variety height", [["short", "Short"], ["medium", "Medium height"], ["tall", "Tall"]])
      : crop === "alfalfa" ? sel("alf", "Stand", [["est", "Established stand"], ["new", "New stand (establishment)"]])
      : crop === "potato" ? sel("potato", "Potato variety (the lab's two rows; set yours)", [["early", "Early variety"], ["late", "Late variety"]])
      : crop === "bermuda" ? inp("cuts", "Hay cuttings a season", 1, String((view && view.cuts) || CUTS0)) : "";
    const about = `<p class="fine">Use the numbers on your soil test report, from a 0–6 in sample. The rates follow the Texas A&amp;M AgriLife Soil, Water and Forage Testing Laboratory's recommendations, made for its own tests: Mehlich III for P and K, nitrate-N in 1 M KCl.</p>
      <p class="fine">Without a soil test the plan can give nitrogen for the yield goal (with no credit for nitrate already in the soil) and only the most P and K the crop could need. A soil test from your county Extension office or the Texas A&amp;M soil lab costs little and pays back.${FT.source && FT.source.index ? ` <a href="${esc(FT.source.index)}" target="_blank" rel="noopener">Texas A&amp;M soil lab</a>` : ""}</p>
      ${GOAL_UNIT[crop] ? `<p class="fine">Yield goal: set it to what your field really makes; more N for a goal it cannot reach is wasted.</p>` : ""}
      ${S.irr && crop !== "rice" ? `<p class="fine">Irrigation water's nitrate: as nitrate-N (a report giving nitrate, NO₃, × 0.23 first). It is credited at ${nTxt(TXN.water)} lb N an acre for each ppm and inch of this plan's typical irrigation (the water pumped in a typical year with the system chosen, worked out on the Irrigation tab), in full for water put on during the crop's growth; a pre-plant watering of 4 in or more counts for half or less.</p>` : ""}`;
    const goalHint = GOAL_UNIT[crop] && dg ? `Left empty: ${esc(String(dg.g))} ${esc(uTxt(unit))} (${esc(dg.from.replace(/ \(.*$/, "").replace(/^This /, "this "))}${crop === "bermuda" ? "" : dg.all ? ", all fields" : `, ${S.irr || crop === "rice" ? "irrigated" : "dryland"}`})` : "";
    return `<div class="card"><div class="card-h"><h3>4. Soil test and fertilizer</h3>${rvLink("Yield goal")}${info(about)}</div>
      ${testBtns()}
      ${F.has ? `<div class="fp-row fp-test-in">
          ${inp("no3", "Nitrate-N, 0–6 in (ppm)", 0.1)}${inp("p", "Phosphorus P (ppm)", 1)}${inp("k", "Potassium K (ppm)", 1)}${inp("ph", "pH", 0.1)}
          ${sel("method", "P and K test", [["m3", "Mehlich III (Texas A&M lab)"], ["other", "Another (Olsen, Bray, Mehlich 1…)"]])}</div>
        ${F.method === "other" ? `<p class="fp-hint"><b>Another lab's P or K test reads differently:</b> use that lab's own recommendation for P and K; nitrogen is still worked out.</p>` : ""}` : ""}
      <div class="fp-row">${GOAL_UNIT[crop] ? inp(`goal:${crop}`, `Yield goal (${uTxt(unit)})`, crop === "cotton" || crop === "bermuda" || crop === "alfalfa" ? 0.1 : 1, dg ? String(dg.g) : "", goalHint) : ""}${extra}
        ${S.irr && crop !== "rice" ? inp("wno3", "Nitrate-N in the irrigation water (ppm, if tested)", 0.1, "", "Its credit uses the typical irrigation worked out on the Irrigation tab") : ""}</div>
      ${F.has ? moreTests(3, ok(fv("zn")) || ok(fv("no3d")), `${inp("zn", "Zinc, DTPA (ppm, if tested)", 0.01)}${inp("no3d", "Nitrate-N deeper (ppm, if sampled)", 0.1)}${sel("deep", "Deeper sample", [["6-12", "6–12 in"], ["6-18", "6–18 in"], ["6-24", "6–24 in"], ...(crop === "sunflower" ? [["6-36", "6–36 in"]] : [])])}`) : ""}
      ${revCard(K_TEST)}
    </div>`;
  }

  /* ---------- the answer ---------- */
  const hasTx = (v, P0) => v.here.st === "TX" && Array.isArray(P0.texaset) && P0.texaset.length > 3;
  function compute() {
    const v = view, P0 = v.P.crops[S.crop], soil = soilModel();
    let P = hasTx(v, P0) && S.kc === "tx" ? texasetCrop(P0) : P0;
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
    /* the typical irrigation (v.irrIn, Texas's irrigation-water nitrate credit on the Fertilizer tab, drawn after this) and
       bermudagrass's hay cuttings (v.cuts, the Fertilizer tab's default cuttings: cutsNow, the lab row and its N) are this
       draw's own: none until they are worked out below, so a draw that stops early leaves no earlier crop's or date's
       behind (the cuttings then are the crop table's, CUTS0, as before the weather is read; the review's fix of
       2026-12-15). v.irrFew: the seasons counted when too few for this planting date, so the fertilizer card says the
       credit is not counted, not that it waits (2026-12-15, the owner: use the lead's recommendations) */
    v.irrIn = null; v.irrFew = null; v.cuts = null; v.ans.water = null; v.waterEnd = null; v.water = null;
    const { P, soil, cn, all } = compute(), rice = S.crop === "rice", irrd = S.irr || rice, name = cropShort(S.crop);
    const sys = rice ? { ea: 1, range: [1, 1], name: "a flooded field (the flood's own losses not included)" } : SYS[S.sys];
    if (all.length < 10) { v.irrFew = all.length; el.innerHTML = `<div class="card"><p class="fine">Too few whole seasons in the weather record for this planting date (${all.length}). ${RETRY}</p></div>`; return; }
    const L = P.stages, n = L.reduce((s, x) => s + x, 0), y0 = all[0].y, y1 = all[all.length - 1].y;
    const med = f => median(all.map(f)), q80 = f => quant(all.map(f), PV.dryYear), q20 = f => quant(all.map(f), PV.drylandDry); // the dry year (params: 8 in 10; dryland 2 in 10)
    /* the typical season: the middle one by irrigation (irrigated) or by the share of needs met (dryland); its own
       numbers make the sentence and the Whole season row, so they add up: water use = rain used + soil water used + irrigation */
    const byKey = f => all.slice().sort((a, b) => f(a) - f(b))[Math.floor((all.length - 1) / 2)];
    const ty = irrd ? byKey(s => s.irr.irr) : byKey(s => s.dry.eta / s.dry.etc), run = irrd ? ty.irr : ty.dry;
    const etc = run.etc, rain = run.rain, used = run.rainUse, soilUse = run.soil;
    const net = ty.irr.irr, net80 = q80(s => s.irr.irr), shareT = (100 * ty.dry.eta) / ty.dry.etc;
    v.irrIn = irrd ? net / sys.ea / 25.4 : null; // inches pumped in a typical year: the cotton N calculator's irrigation water
    const share20 = q20(s => (100 * s.dry.eta) / s.dry.etc);
    // the peak: each season's highest mean crop water use over PV.peakDays days (a week), the typical season's
    const nd = PV.peakDays, peak = med(s => { let best = 0; const d = s.irr.daily; for (let i = 0; i + nd <= d.length; i++) { let x = 0; for (let j = i; j < i + nd; j++) x += d[j].etc; best = Math.max(best, x / nd); } return best; });
    const plantDay = Wd.epochDay(2001, S.plant.m, S.plant.d), dOf = t => plantDay + t;
    /* the sentence under the headline (2026-12-22, the design round: it was one of six lines, the water to pump at its end):
       the typical season, whose own numbers add up (use = rain + soil water + irrigation), then the dry year. The irrigation
       here is the net, what must reach the roots; the headline gives what to pump for it */
    const planted = `Typical year, ${HAY.has(S.crop) ? "from green-up on" : "planted"} ${md(plantDay)}: the crop`, soilTx = soilUse >= 2.5 ? ` and the soil ${dep(soilUse)}` : "", more = `${inTen(PV.dryYear)} years in 10 need no more`, eaT = Math.round(sys.ea * 100);
    const sentence = rice
      ? `${planted} uses <b>${dep(etc)}</b> and rain gives ${dep(used)}${soilTx}. Dry year: add <b>${dep(net80)}</b>; ${more}. Filling the field and keeping the flood take more.`
      : S.irr
      ? (net > 0 ? `${planted} uses <b>${dep(etc)}</b> and rain gives ${dep(used)}${soilTx}, so <b>${dep(net)}</b> must reach the roots (${eaT}% of the water pumped does). Dry year: <b>${dep(net80)}</b> to the roots; ${more}.`
        : `${planted} uses <b>${dep(etc)}</b>, and rain gives ${dep(used)}${soilTx}: enough. Dry year: ${net80 > 0 ? `<b>${dep(net80)}</b> must reach the roots (${eaT}% of the water pumped does); ${more}` : `none needed either (${inTen(PV.dryYear)} years in 10)`}.`)
      : `${planted} could use <b>${dep(etc)}</b>. Dry year: about <b>${pctTxt(share20)}</b>; ${inTen(PV.drylandDry)} years in 10 are drier.`;
    // the whole season (the table's first row): the typical season's crop water use with full water, the average rain over all the seasons, and the share of the crop's water the rain and the stored soil water meet (dryland: as the headline)
    const avgRain = all.reduce((a, s) => a + s.irr.rain, 0) / all.length;
    const met = irrd ? (etc > 0 ? (100 * (used + soilUse)) / etc : null) : shareT, wc = !ok(met) ? 0 : met >= 75 ? 1 : met >= 50 ? 2 : met >= 25 ? 3 : 4;
    const gpm = (peak / 25.4 / sys.ea) * GPM;
    // needed, average rain and the share met; the water to pump and the dry year are the headline's, the peak use a line under the table (2026-12-22)
    const whole = [`<b>${dep(etc)}</b> needed`, `${dep(avgRain)} average rain`, ok(met) ? `<b>${pctTxt(met)}</b> met` : ""].filter(Boolean).join("; ");
    const peakP = S.irr && !rice ? `<p class="fp-peak">Peak use <b>${UN.fmt("precip", peak, isIn() ? 2 : 1)}</b> a day: the system needs about <b>${fmt(gpm, 1)} gpm an acre</b> to keep up.</p>` : "";
    // the stages and the critical windows
    const st = [["Start (initial)", 0, L[0]], ["Growing (development)", L[0], L[0] + L[1]], ["Full cover (mid-season)", L[0] + L[1], L[0] + L[1] + L[2]], ["Ripening (late season)", L[0] + L[1] + L[2], n]];
    const crit = critOf(P, plantDay, n);
    if (P.cut) v.cuts = crit.filter(x => /cutting \d+/.test(x.name) && (x.rank || 1) === 1).length || null; // the fertilizer card's default cuttings
    const pos = t => `${((100 * t) / n).toFixed(2)}%`;
    const bar = `<div class="fp-bar" role="img" aria-label="The season's stages and its critical windows">${st.map((s, i) => `<i class="fp-st s${i}" style="left:${pos(s[1])};width:${pos(s[2] - s[1])}" title="${esc(s[0])}: ${md(dOf(s[1]))} – ${md(dOf(s[2] - 1))}"></i>`).join("")}
      ${crit.map(x => `<b class="fp-cr${x.rank > 1 ? " r2" : ""}" style="left:${pos(x.from)};width:${pos(Math.max(1, x.to - x.from))}" title="${esc(x.name)}: ${md(dOf(x.from))} – ${md(dOf(x.to))}"></b>`).join("")}</div>
      <div class="fp-axis"><span>${md(plantDay)}</span><span>${md(dOf(n - 1))}</span></div>`;
    const critRows = crit.map(x => { const e = median(all.map(s => s.irr.daily.slice(x.from, x.to + 1).reduce((a, d) => a + d.etc, 0))); const r = median(all.map(s => (irrd ? s.irr : s.dry).daily.slice(x.from, x.to + 1).reduce((a, d) => a + d.use, 0)));
      // the stage's swatch as in the bar above, and its words for a screen reader (2026-12-22)
      return `<tr><td>${x.rank > 1 ? `<b class="fp-cr r2"></b><span class="vh">also sensitive: </span>${esc(x.name)}` : `<b class="fp-cr"></b><span class="vh">most sensitive: </span><b>${esc(x.name)}</b>`}</td><td>${md(dOf(x.from))} – ${md(dOf(x.to))}</td><td>${dep(e)} needed; ${dep(Math.max(0, r))} rain</td></tr>`; }).join("");
    const wholeRow = `<tr style="background:var(--surface-2)"><td>Whole season</td><td>${md(plantDay)} – ${md(dOf(n - 1))}</td><td>${whole}</td></tr>`;
    // the sources of the crop's values, a line each with its link
    const refs = v.P.refs || {}, srcUl = (title, ids) => { const L = [...new Set(ids || [])]; return L.length ? `<p class="fp-gl">${title}</p><ul class="fp-list">${L.map(id => `<li>${esc(refs[id] ? refs[id][0] : id)}${refs[id] && refs[id][1] ? ` <a href="${esc(refs[id][1])}" target="_blank" rel="noopener">link</a>` : ""}</li>`).join("")}</ul>` : ""; };
    const dep2 = mm => (isIn() ? UN.num("precip", mm, 1) : dep(mm)); // the second depth of a pair: "33.5 in a dry year"; in mm with its unit, so that the word "in" is not read as one
    const head = rice ? `Add about ${dep(net)} of water`
      : S.irr ? (net > 0 ? `Pump about ${dep(net / sys.ea)}; ${dep2(net80 / sys.ea)} in a dry year` : net80 > 0 ? `No irrigation needed in a typical year; ${dep2(net80 / sys.ea)} in a dry year` : "No irrigation needed, even in a dry year")
      : `Rain and soil water meet about ${pctTxt(shareT)} of the need`;
    v.ans.water = rice ? `add about ${dep(net)} of water, ${dep2(net80)} in a dry year` // the line at the top of the panel (drawAns)
      : S.irr && net > 0 ? `pump about ${dep(net / sys.ea)}, ${dep2(net80 / sys.ea)} in a dry year` : head.charAt(0).toLowerCase() + head.slice(1);
    /* How it is worked out: this field's own values, a line each (2026-12-22: they were lost in 300 to 600 words; the method's
       sentences are in the Methods sheet, Field plan, the link under them) */
    const rng = !rice && S.irr ? sys.range : null, rootD = z => UN.fmt("depth", Math.min(z * 100, soil.depth), 0);
    const vals = [["Weather", `${all.length} seasons, ${y0}–${y1}: ${esc(wxName(v.w))}`],
      ["Crop water use", P.curve ? "grass reference ET × TexasET's crop coefficient for each day after planting (Texas A&amp;M AgriLife, Grower's Guide)" : `grass reference ET × FAO-56's crop coefficient by stage, the mid and late values adjusted to each season's wind${v.w.src === "gridmet" ? " and dryness" : " only: NASA POWER gives no daily minimum humidity"}`],
      ["Runoff", cn ? `SCS curve number ${cn} (TR-55, ${HAY.has(S.crop) ? "pasture or hay, good" : "row crops, straight row, good"}; soil group ${soil.group})` : "none: a rice field holds its water"],
      ["Roots reach", `${rootD(P.zr[1])}${P.zrMax && ok(P.zrMax[1]) ? ` irrigated; ${rootD(P.zrMax[1])} dryland, where roots go deeper` : ""}`],
      ["Soil water at planting", esc((START.find(s => s[0] === S.start) || START[1])[1].toLowerCase())],
      irrd ? ["Irrigation", `the root zone is refilled when the crop has used ${Math.round(P.p * 100)}% of the water it can reach (adjusted daily)`]
        : ["Water stress", `the crop uses less once it has used ${Math.round(P.p * 100)}% of the water it can reach (adjusted daily)`],
      ["Soil", soil.ok ? `${esc(soil.name)}, the soil survey's dominant soil here${soil.awcAssumed ? ` (no available water in the survey: a loam's ${nTxt(FALLBACK_AWC)} in/in assumed)` : ""}` : `${esc(soil.why)}; a loam's available water (${nTxt(FALLBACK_AWC)} in/in) and 2 m depth assumed`],
      ["Typical year", `the middle season ${irrd ? "by the irrigation it needs" : "by the share of the crop's water met"}: ${dep(rain)} of rain fell and the crop used ${dep(used)}${ok(met) ? `; rain and soil water met ${pctTxt(met)} of its water use` : ""}${irrd ? "" : `; it went ${dep(ty.dry.etc - ty.dry.eta)} short`}`],
      ["Dry year", irrd ? `the ${rice ? "water to add" : "irrigation"} enough in ${inTen(PV.dryYear)} years out of 10` : `the share of the crop's water met that ${inTen(PV.drylandDry)} years in 10 fall below`],
      rng ? ["Pumped", `net ÷ ${eaT}% (${esc(sys.name)}); at the sources' range, ${Math.round(rng[0] * 100)}–${Math.round(rng[1] * 100)}%, ${dep(net)} net is ${UN.num("precip", net / rng[1], isIn() ? 1 : 0)}–${dep(net / rng[0])}`] : null,
      rng ? ["Peak use", `the highest ${PV.peakDays === 7 ? "week's" : `${nTxt(PV.peakDays)} days'`} mean in a typical season; the gpm an acre is the well or canal flow this system needs for it`] : null,
      P.cut ? null : ["Season's end", `${md(dOf(n - 1))}, ${P.curve ? "the length of TexasET's crop curve" : ok(P.anchored) ? "the crop table's harvest date" : "FAO-56's stage lengths"}; a maturity date under Crop stages by heat units comes from the guide's growing degree days instead`]].filter(Boolean);
    // the last day of the water's season, for the maturity line under Crop stages by heat units (stagesCard)
    v.water = { etc, rain: avgRain, met, net, net80, pump: irrd ? net / sys.ea : null, pump80: irrd ? net80 / sys.ea : null, share: shareT, share20, peak, gpm, y0, y1, n: all.length, from: plantDay, to: dOf(n - 1), crit: crit.map(x => ({ name: x.name, rank: x.rank, from: dOf(x.from), to: dOf(x.to), why: x.why || "" })) }; // mm, %, days (plan(), for the Ask box)
    v.waterEnd = { crop: S.crop, n, by: P.curve ? "TexasET's crop curve" : ok(P.anchored) ? "the crop table's harvest date" : "FAO-56's stage lengths" };
    el.innerHTML = `<div class="risk-card fp-hero w${wc}"><div class="eyebrow">Water for ${esc(name.toLowerCase())} · ${y0}–${y1}, ${all.length} seasons</div>
        <div class="risk-level">${head}</div><p class="risk-text" data-nofold>${sentence}</p></div>
      <div class="card"><div class="card-h"><h3>When water matters most</h3>${rvLink("Water")}</div>
        ${bar}
        <div class="fp-leg"><span><i class="fp-st s0"></i>Start</span><span><i class="fp-st s1"></i>Growing</span><span><i class="fp-st s2"></i>Full cover</span><span><i class="fp-st s3"></i>Ripening</span><span><b class="fp-cr"></b>Most sensitive to drought</span>${crit.some(x => x.rank > 1) ? '<span><b class="fp-cr r2"></b>Also sensitive</span>' : ""}</div>
        <div class="fp-scroll"><table class="fp-y fp-crit"><thead><tr><th>Stage</th><th>Dates</th><th>Typical year</th></tr></thead><tbody>${wholeRow}${critRows}</tbody></table></div>${peakP}
        ${crit.length ? "" : `<p class="fine">No critical stage is listed for this crop in the table.</p>`}
        <details class="fp-more fp-fold" ${keep("why")}><summary>Why these stages, and their dates</summary>
        ${crit.length ? `<p class="fine">${[...new Map(crit.map(x => [x.name.replace(/ \(cutting \d+\)$/, ""), x.why])).entries()].filter(([, w]) => w).map(([nm, w]) => `<b>${esc(nm)}:</b> ${esc(w)}`).join(" ")}</p>` : ""}
        ${(P.critical || []).filter(x => x.afterSeeding).map(x => `<p class="fine"><b>${esc(x.name)}:</b> the first ${x.afterSeeding[1]} days after seeding a new stand. ${esc(x.why || "")}</p>`).join("")}
        ${ok(P.anchored) ? `<p class="fine">Winter wheat: the season ends near ${mdText(P.season.harvest)} (${esc(P.season.region || "")}); a later planting shortens its winter stage, down to 30 days for a planting after early February.</p>` : ""}
        ${P.cut ? `<p class="fine">The hay season here: green-up ${md(plantDay)} to ${md(dOf(n - 1))}${P.hayLocal ? ", this place's typical last spring and first fall freeze" : ", the crop table's central Texas dates (this place's freezes are not read yet, or most years have none)"}; a cutting every ${P.cut.every} days from day ${P.cut.first} after green-up, the last about ${n - 1 - P.cut.last} days before the end.</p>` : ""}
        <p class="fine">${P.curve ? `Season length from TexasET's crop curve (${n} days to harvest), with FAO-56's four stages (${esc(P.stageRow || "")}) fitted to it: ${L.join(", ")} days.` : `Stages from FAO-56 Table 11 (${esc(P.stageRow || "the row used")}): ${L.join(", ")} days; ${n} days from planting to harvest.`} Real stages move with the variety, the weather and the planting date: check the crop in the field.</p>${srcUl("Critical stage sources", crit.flatMap(x => x.src || []))}
        </details>
        <details class="fp-more fp-fold" ${keep("waterHow")}><summary>How it is worked out</summary><table class="fp-kv fp-vals">${vals.map(([k, t]) => `<tr><th>${k}</th><td>${t}</td></tr>`).join("")}</table>
        ${srcUl("Crop value sources", P.src)}
        ${rice ? `<p class="fine"><b>Rice:</b> the flood itself (filling the field, seepage and percolation) is not included; this is the crop's own water use only.</p>` : ""}${HAY.has(S.crop) ? `<p class="fine"><b>Hay:</b> the crop factors are FAO-56's averages over cuttings; the water use right after each cutting is lower.</p>` : ""}
        <p class="linkrow"><button type="button" class="link" data-methods="m-fieldplan">The equations, in Methods →</button></p></details>
      </div>`;
  }

  /* ---------- crop stages by growing degree days (#fpStages) ----------
     For the crop and planting date on show, the day each stage is reached by heat units: the land-grant guides' GDD
     from planting (rice: from emergence) to each stage, with their methods and maturity choices
     (data/fieldplan/gdd_stages.json, every value with its source). The days are this season's daily highs and lows at
     the point, from the source chosen with Data on the Rain and Temperature tabs (PRISM through ACIS, or gridMET; one
     request for the place: the last 400 days to the latest day out), and after its last day the 1991-2020 normal highs
     and lows (PRISM's monthly normals, WG.weather.normals, as on those tabs). A season not started yet: normals only.
     Nothing is stored. */
  const GDDS = () => data("gdd_stages.json");
  const wxSrc = () => { try { return localStorage.getItem("fg.wxsrc") === "gridmet" ? "gridmet" : "prism"; } catch (e) { return "prism"; } };
  const WX_SRC = { prism: "PRISM (Oregon State University, 4 km), read through ACIS", gridmet: "gridMET (University of Idaho, 4 km)" };
  function seasonWx(lat, lon, src) {
    return Wx.once(`fp:gdd:${src}`, async () => {
      const b = Wd.today() - 1, a = b - 400;
      const w = await Wd.dailyWeather(lat, lon, a, b, src, null, src === "gridmet" ? ["tmmx", "tmmn"] : true);
      let last = null;
      for (let i = w.days.length - 1; i >= 0 && last === null; i--) if (ok(w.tmax[i]) && ok(w.tmin[i])) last = w.days[i];
      if (last === null) throw new Error("no days with highs and lows at this point");
      return { d0: w.days[0], tmax: w.tmax, tmin: w.tmin, last, src };
    });
  }
  // a day's GDD (°F) by a guide's method: the high and low capped and floored as the guide says, their mean less the base, never below 0
  function gddDay(M, txC, tnC, cum) {
    let hi = txC * 1.8 + 32, lo = tnC * 1.8 + 32;
    const cap = M.phase && cum < M.phase.until ? M.phase.maxCap : M.maxCap;
    if (ok(cap)) hi = Math.min(hi, cap);
    if (ok(M.minCap)) lo = Math.min(lo, M.minCap);
    if (ok(M.floor)) { hi = Math.max(hi, M.floor); lo = Math.max(lo, M.floor); }
    return Math.max(0, (hi + lo) / 2 - M.base);
  }
  const yearOf = d => new Date(d * 864e5).getUTCFullYear();
  // this season's planting day (the latest on or before today) and the next season's
  function seasonDays(plant) {
    const T = Wd.today();
    let p = Wd.epochDay(yearOf(T), plant.m, plant.d);
    if (p > T) p = Wd.epochDay(yearOf(T) - 1, plant.m, plant.d);
    return { now: p, next: Wd.epochDay(yearOf(p) + 1, plant.m, plant.d) };
  }
  // the maturity on show for a crop: yours (kept on this device), else the guide's for this state, else its default
  function gOpt(k, C, here, fitted) {
    const ch = C.choice;
    if (!ch) return null;
    const has = x => (ch.kind === "scale" ? (ch.opts || []).includes(+x) : (ch.opts || []).some(o => o.id === x));
    const mine = (mem.gOpt || {})[k];
    if (mine !== undefined && has(mine)) return ch.kind === "scale" ? +mine : mine;
    const at = Object.entries(ch.defAt || {}).find(([, sts]) => here && sts.includes(here.st));
    return at ? at[0] : ok(fitted) ? fitted : ch.def;
  }
  /* a hybrid rating that fits this place ("fit": { stage, days }; corn): the longest in the list, up to the guide's own
     (def), whose stage (black layer) comes at least that many days before the typical first fall freeze here (32 °F,
     the 30 seasons of weather), planted on the target date in a normal year; the shortest if none does. null before the
     weather or the normals */
  function fitOpt(C, p0, N) {
    const ch = C.choice, F = ch && ch.fit, tf = F && N ? typicalFreeze() : null, fz = tf && tf.fall ? mdOf(tf.fall) : null;
    if (!fz || ch.kind !== "scale") return null;
    const need = Wd.epochDay(yearOf(p0), fz.m, fz.d) - F.days, L = ch.opts.filter(g => g <= ch.def).sort((a, b) => b - a);
    for (const g of L) {
      const r = stageRun(C, stageList(C, g), p0, null, N).rows.find(x => x.id === F.stage);
      if (r && r.date !== null && r.date <= need) return { g, fits: true };
    }
    return L.length ? { g: L[L.length - 1], fits: false } : null;
  }
  /* the crop's stages with the maturity chosen: a hybrid rating stretches the stages after emergence in proportion
     (scale); a variety's own values replace the table's (pick; null drops a stage the guide does not give for it) */
  function stageList(C, opt) {
    const ch = C.choice, list = (C.stages || []).map(s => ({ ...s }));
    if (ch && ch.kind === "scale" && ok(+opt)) {
      const ve = (list.find(s => s.id === ch.from) || {}).gdd || 0, k = (+opt - ve) / (ch.ref - ve);
      list.forEach(s => { if (ok(s.gdd) && s.gdd > ve) s.gdd = Math.round(ve + (s.gdd - ve) * k); });
      return list;
    }
    if (ch && ch.kind === "pick") {
      const o = (ch.opts || []).find(x => x.id === opt) || {};
      const dv = o.derived || ch.derived;
      list.forEach(s => { if (o.gdd && s.id in o.gdd) { s.gdd = o.gdd[s.id]; if (dv) s.derived = dv; } if (o.hi && s.id in o.hi) s.hi = o.hi[s.id]; s.grain = o.grain; });
      return list.filter(s => s.gdd !== null);
    }
    return list;
  }
  /* GDD day by day from the start (the day after planting; rice: its emergence), this season's days to the last one
     out (a day missing there takes the normal), then normal days; each stage's day is the first the sum reaches its GDD */
  function stageRun(C, list, p0, W, N) {
    const M = C.method, last = W && ok(W.last) ? W.last : null;
    const day = d => {
      if (last !== null && d <= last && d >= W.d0) { const i = d - W.d0, x = W.tmax[i], n = W.tmin[i]; if (ok(x) && ok(n)) return [x, n, true]; }
      if (N) return [Wx.normalTemp(N, d, "tx"), Wx.normalTemp(N, d, "tn"), false];
      return null;
    };
    const out = { p0, last, start: p0 + 1, missing: 0, rows: [], cumNow: null, emerge: null, early: 0, cums: [] }; // cums[d - start]: the sum through day d
    if (M.start === "emergence" && C.emerge) {
      let s = 0, n = 0;
      for (let d = p0 + 1; d <= p0 + C.emerge.days; d++) { const t = day(d); if (t) { s += ((t[0] + t[1]) / 2) * 1.8 + 32; n++; } }
      if (!n) return out;
      const R = C.emerge.rule, f = s / n;
      let days = f >= R[0][0] ? R[0][1] : R[R.length - 1][1];
      for (let i = 1; i < R.length; i++) if (f < R[i - 1][0] && f >= R[i][0]) { days = R[i][1] + ((f - R[i][0]) / (R[i - 1][0] - R[i][0])) * (R[i - 1][1] - R[i][1]); break; }
      out.emerge = { day: p0 + Math.round(days), meanF: f, days: Math.round(days) };
      out.start = out.emerge.day;
    }
    // rice emerging before 1 May: more DD50 to each stage up to ½-in internode elongation (MP192 ch. 6)
    const E = C.early, eDay = E ? mdOf(E.before) : null;
    if (E && eDay && out.start < Wd.epochDay(yearOf(out.start), eDay.m, eDay.d)) { out.early = E.add; list.forEach(s => { if (ok(s.gdd) && E.upTo.includes(s.id)) s.gdd += E.add; }); }
    list.forEach(s => { if (s.rel) { const b = list.find(x => x.id === s.rel.to); s.gdd = b && ok(b.gdd) ? b.gdd + s.rel.add : null; } });
    const want = [...new Set(list.flatMap(s => [s.gdd, s.lo, s.hi]).filter(ok))].sort((a, b) => a - b), hit = new Map();
    let cum = 0, wi = 0;
    for (let d = out.start; d <= out.start + 400; d++) {
      const t = day(d);
      if (!t) break;
      if (!t[2] && last !== null && d <= last) out.missing++;
      cum += gddDay(M, t[0], t[1], cum);
      out.cums.push(cum);
      if (d === last) out.cumNow = cum;
      while (wi < want.length && cum >= want[wi]) hit.set(want[wi++], d);
      if (wi >= want.length && (last === null || d >= last)) break;
    }
    const at = g => (ok(g) && hit.has(g) ? hit.get(g) : null);
    list.forEach(s => {
      let date = null;
      if (s.days) {
        const h = out.rows.find(r => r.id === s.days.after), L = s.days.late, lm = L ? mdOf(L.after) : null;
        if (h && h.date !== null) date = h.date + (s.days[s.grain || "long"] || 0) + (lm && h.date > Wd.epochDay(yearOf(h.date), lm.m, lm.d) ? L.add : 0);
      } else date = at(s.gdd);
      out.rows.push({ ...s, date, dLo: at(s.lo), dHi: at(s.hi), past: date !== null && last !== null && date <= last });
    });
    return out;
  }

  /* winter, for a fall stage the guide wants reached before it (winter wheat's 5 to 6 leaves and 2 to 3 tillers): the
     first day after planting (from July on) whose normal mean is at or under the method's base, so the crop stops
     growing (32 °F for wheat), else 1 January. The app's own cut-off: the guides give no date for "winter". */
  function winterStart(M, p0, N) {
    const end = Wd.epochDay(yearOf(p0) + 1, 0, 1);
    if (N) for (let d = Math.max(p0 + 1, Wd.epochDay(yearOf(p0), 6, 1)); d < end; d++) {
      const f = ((Wx.normalTemp(N, d, "tx") + Wx.normalTemp(N, d, "tn")) / 2) * 1.8 + 32;
      if (f <= M.base) return { day: d, byMean: true };
    }
    return { day: end, byMean: false };
  }

  // stDrawn: the last draw finished (a draw is under way while it is not stTok); stJump: Stages pressed while one was
  let stTok = 0, stDrawn = 0, stJump = false;
  async function drawStages() {
    const v = view, el = v && v.el.querySelector("#fpStages");
    if (!el || !v.live()) return;
    const my = ++stTok, crop = S.crop, here = v.here, { lat, lon } = WG.state.site, src = wxSrc();
    const slow = setTimeout(() => { if (my === stTok && v.live()) el.innerHTML = Wx.wait("this season's daily highs and lows and the 1991–2020 normals (10–20 s the first time)"); }, 80);
    let G = null, gErr = null;
    try { G = await GDDS(); } catch (e) { gErr = e; }
    const C = G && G.crops ? G.crops[crop] : null, sd = seasonDays(S.plant), p0 = S.gSeason === "next" ? sd.next : sd.now;
    const only = C && C.only && !C.only.includes(here.st);
    const needWx = !!(C && C.method && !only && p0 < Wd.today() - 1), needN = !!(C && C.method && !only);
    const [wr, nr] = await Promise.allSettled([needWx ? seasonWx(lat, lon, src) : Promise.resolve(null),
      needN ? (Wx.normals ? Wx.normals(lat, lon) : Promise.reject(new Error("this page has no normals"))) : Promise.resolve(null)]);
    clearTimeout(slow);
    if (my !== stTok || !v.live()) return;
    const jump = stJump; stJump = false; stDrawn = my;
    if (gErr || !G) { el.innerHTML = gErr ? Wx.failed("the crop stage table", gErr) : `<div class="card"><p class="fine">The crop stage table (data/fieldplan/gdd_stages.json) is not on this site yet.</p></div>`; return; }
    const W = wr.status === "fulfilled" ? wr.value : null, N = nr.status === "fulfilled" ? nr.value : null;
    if (wr.status === "rejected") console.warn("field plan: this season's weather", wr.reason);
    if (nr.status === "rejected") console.warn("field plan: normals", nr.reason);
    // a crop the table has no entry for still gets the card, saying it has no stages (so Your field's "Stages" link leads somewhere)
    el.innerHTML = stagesCard(v, G, C || { stages: [] }, { p0, sd, src, W, N, wErr: wr.status === "rejected" ? wr.reason : null, nErr: nr.status === "rejected" ? nr.reason : null, only, needWx });
    const f = jump && el.querySelector('details[data-fp-keep="stages"]');
    if (f) { f.open = true; OPEN.add("stages"); }
  }

  function stagesCard(v, G, C, o) {
    const crop = S.crop, hay = HAY.has(crop), M = C.method, Cs = citer(G.refs || {});
    // GDD in °F, the guides' and seed bags' unit, as the rest of the Field plan writes temperatures, unless you chose °C
    // yourself (All metric, or °C in your own units); the default units chosen before 2026-12-23, with °C, keep °F here (js/units.js)
    const F = UN.gddF, gU = F ? "°F" : "°C", gv = x => (F ? x : (x * 5) / 9), gTxt = x => fmt(Math.round(gv(x)), 0);
    const tTxt = f => (F ? `${nTxt(f)} °F` : `${nTxt(+((f - 32) / 1.8).toFixed(1))} °C`);
    const word = hay ? "green-up" : "planting", p0 = o.p0;
    const dl = d => (yearOf(d) === yearOf(p0) ? md(d) : Wd.dayLabel(d));
    const ch = C.choice, fit = ch && ch.fit && !o.only ? fitOpt(C, o.sd.next, o.N) : null, opt = gOpt(crop, C, v.here, fit ? fit.g : null);
    const byFit = !!fit && opt === fit.g && (mem.gOpt || {})[crop] === undefined; // the rating on show was set for this place
    // the choices: the season and, where the guide gives one, the maturity
    const sel = (k, label, opts, on) => `<label>${label}<select data-fp-g="${k}">${opts.map(([val, t]) => `<option value="${esc(String(val))}" ${String(val) === String(on) ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
    const seasons = [["now", `${hay ? "Green-up" : "Planted"} ${Wd.dayLabel(o.sd.now)}${o.sd.now < Wd.today() - 1 ? ": this season" : ""}`], ["next", `${hay ? "Green-up" : "Planted"} ${Wd.dayLabel(o.sd.next)}: next season, normals only`]];
    const crm = g => (ch && ch.crm ? ` (about ${Math.round((g - ch.crm[1]) / ch.crm[0])} CRM)` : "");
    const wk = `about ${Math.round(ch && ch.fit ? ch.fit.days / 7 : 3)} weeks before the typical first fall freeze (32 °F) in a normal year, planted on your target date`;
    const fitHint = !byFit ? "" : `<small class="fp-hint">Set for this place: ${!fit.fits ? `the shortest rating in the list; none reaches black layer ${wk}` : opt < ch.def ? `the longest rating that reaches black layer ${wk}` : `the guide's own hybrid, which reaches black layer ${wk}`}${Cs.cite(ch.fit.src)}. Use your seed's rating.</small>`;
    const optSel = !ch || o.only ? "" : ch.kind === "scale" ? sel("opt", ch.label, ch.opts.map(g => [g, `${gTxt(g)} GDD ${gU}${crm(g)}`]), opt).replace(/<\/label>$/, `${fitHint}</label>`) : sel("opt", ch.label, ch.opts.map(x => [x.id, x.label]), opt);
    // the card's heading (with its "i"), and the row of choices (under the fold below)
    const head = `<div class="card-h"><h3>Crop stages by heat units</h3>${info(`<p>Growing degree days (GDD), or heat units, add up each day's warmth above the temperature a crop grows from. The guides give the GDD a crop needs from ${word} to each stage, so the stages can be dated: this season's days so far, then normal days.</p>`)}</div>`;
    const choices = `<div class="fp-row">${sel("season", `Season (target ${word} date above)`, seasons, S.gSeason === "next" ? "next" : "now")}${optSel}</div>`;
    const caution = `<p class="fine fp-gwarn"><b>A guide, not a forecast.</b> Heat units count only the air's warmth. Drought, day length, the variety, the seedbed and planting depth, soil temperature, hail, disease and the difference between the 4 km weather cell and your field all move the real stages. Check the crop in the field before acting on a date.</p>`;
    // a crop the guides give no stages for here: its line in view, its sources in their own fold as before (nothing else to fold)
    if (!M || o.only || (!(C.stages || []).length && !C.method)) {
      return `<div class="card" id="fpStagesCard">${head}<p class="fine">${esc(C.none || "No heat-unit stages are in this app for this crop.")}${Cs.cite(C.noneSrc)}</p>${Cs.list()}</div>`;
    }
    const list = stageList(C, opt), R = stageRun(C, list, p0, o.W, o.N), last = R.last;
    const srcName = WX_SRC[o.src];
    // a fall stage the guide wants reached before winter (beforeWinter) that the count reaches only after winter starts here
    const wS = R.rows.some(r => r.beforeWinter) ? winterStart(M, p0, o.N) : null, wDay = wS ? wS.day : null;
    const lateW = r => wDay !== null && r.beforeWinter && r.date !== null && r.date >= wDay;
    const wTxt = wS ? `winter here starts about ${md(wDay)} (${wS.byMean ? `the normal day's mean falls to ${tTxt(M.base)}, the crop's base: no growth` : "the end of the year"})` : "";
    // the lead: the GDD so far, the last stage reached and the next one; or why the dates are normals only
    const done = R.rows.filter(r => r.past && !lateW(r)), nxt = R.rows.find(r => !r.past && r.date !== null && !lateW(r) && !(C.frost && yearOf(r.date) > yearOf(p0)));
    // every stage reached: the count stops at the last one (a crop harvested in summer does not run on to the latest day out)
    const endRow = R.rows.length && R.rows.every(r => r.past) ? R.rows[R.rows.length - 1] : null, endCum = endRow ? R.cums[endRow.date - R.start] : null;
    const ended = !!endRow && !lateW(endRow) && ok(endCum) && last !== null && endRow.date < last;
    const base = `base ${tTxt(M.base)}`;
    let lead;
    if (o.only) lead = "";
    else if (o.nErr && (!o.needWx || o.wErr)) lead = `${o.wErr ? `Neither this season's days from ${esc(srcName)} (${whyTxt(o.wErr)}) nor the 1991–2020 normals (${whyTxt(o.nErr)}) could be read` : `The 1991–2020 normals could not be read (${whyTxt(o.nErr)})`}, so no stage can be dated just now. ${RETRY}`;
    else if (!o.needWx) lead = `${p0 > Wd.today() ? `${word === "planting" ? "Planting" : "Green-up"} on ${Wd.dayLabel(p0)}` : `${word === "planting" ? "Planted" : "Green-up"} ${Wd.dayLabel(p0)}`}: every date below is expected from the ${Wx.NORM ? Wx.NORM.join("–") : "1991–2020"} normal highs and lows here.`;
    else if (o.wErr) lead = `This season's days could not be read from ${esc(srcName)} (${whyTxt(o.wErr)}): every date below is expected from the normals instead. ${RETRY}`;
    else if (ended) lead = `<b>${gTxt(endCum)} GDD</b> (${gU}, ${base}) from ${R.emerge ? `emergence on ${dl(R.start)}` : `${word} on ${Wd.dayLabel(p0)}`} to ${dl(endRow.date)}, this season's days, when the last stage here was reached: <b>${esc(endRow.name)}</b>. The count stops there.`;
    else if (ok(R.cumNow)) lead = `<b>${gTxt(R.cumNow)} GDD</b> (${gU}, ${base}) from ${R.emerge ? `emergence on ${dl(R.start)}` : `${word} on ${Wd.dayLabel(p0)}`} to ${dl(last)}, this season's days.${done.length ? ` Last stage reached: <b>${esc(done[done.length - 1].name)}</b>, ${dl(done[done.length - 1].date)}.` : ""}${nxt ? ` Next: <b>${esc(nxt.name)}</b>, expected about ${dl(nxt.date)}.` : ""}`;
    else lead = `${R.emerge ? `Emergence is expected ${dl(R.start)}` : `The count starts the day after ${word}`}; this season's days end ${last !== null ? dl(last) : "before then"}, so the dates below are expected from the normals.`;
    const nNote = o.nErr && !o.only && o.needWx && !o.wErr ? ` The 1991–2020 normals could not be read (${whyTxt(o.nErr)}), so stages after ${last !== null ? dl(last) : "the last day read"} cannot be dated. ${RETRY}` : "";
    // a frost-tender crop's stage expected after this place's typical first fall freeze (the 30-season record)
    const tf = C.frost ? typicalFreeze() : null, fz = tf && tf.fall ? mdOf(tf.fall) : null, fzDay = fz ? Wd.epochDay(yearOf(p0), fz.m, fz.d) : null;
    const status = r => (r.date === null ? "" : r.past ? `<span class="fp-gtag past">reached</span>` : `<span class="fp-gtag exp">expected</span>`);
    const dCell = r => {
      if (r.date === null) return o.nErr && !r.past ? "not yet" : r.days ? "—" : "not within a year";
      if (C.frost && !r.past && yearOf(r.date) > yearOf(p0)) return `not before winter${fzDay ? `<small class="fp-hint fp-gfz">the typical first fall freeze is ${md(fzDay)}</small>` : ""}`;
      if (lateW(r)) return `not before winter<small class="fp-hint fp-gfz">${wTxt}; the count ${r.past ? "reached" : "reaches"} it ${r.past ? "" : "about "}${dl(r.date)}, after winter</small>`;
      let t = `${dl(r.date)} ${status(r)}`;
      if (r.dLo !== null && r.dHi !== null && ok(r.lo)) { if (r.dHi > r.dLo) t += `<small class="fp-hint">range ${dl(r.dLo)} – ${dl(r.dHi)}</small>`; }
      else if (ok(r.hi) && r.beforeWinter && wDay !== null && (r.dHi === null || r.dHi >= wDay)) t += `<small class="fp-hint fp-gfz">the top of the range, ${gTxt(r.hi)} GDD, not before winter: ${wTxt}</small>`;
      else if (ok(r.hi) && r.dHi !== r.date) t = `${dl(r.date)} – ${r.dHi !== null ? dl(r.dHi) : "later"} ${status(r)}`;
      if (fzDay && !r.past && r.date > fzDay) t += `<small class="fp-hint fp-gfz">after the typical first fall freeze (${md(fzDay)})</small>`;
      return t;
    };
    const gCell = r => {
      if (r.days) return `${r.days[r.grain || "long"]} days after heading`;
      if (!ok(r.gdd)) return "—";
      const range = ok(r.lo) && ok(r.hi) ? ` <small>(${gTxt(r.lo)}–${gTxt(r.hi)})</small>` : ok(r.hi) ? `–${gTxt(r.hi)}` : "";
      return `${gTxt(r.gdd)}${range}${!F ? ` <small>${fmt(r.gdd, 0)}${ok(r.hi) && !ok(r.lo) ? `–${fmt(r.hi, 0)}` : ""} °F</small>` : ""}${r.derived ? ` <small>worked out here</small>` : ""}`;
    };
    const rows = (R.emerge ? [`<tr><td>Emergence (estimated)</td><td>${dl(R.emerge.day)} ${R.emerge.day <= (last ?? -Infinity) ? `<span class="fp-gtag past">reached</span>` : `<span class="fp-gtag exp">expected</span>`}</td><td>${hay ? "" : "seeding"} + ${R.emerge.days} days</td></tr>`] : [])
      .concat(R.rows.map(r => `<tr class="${r.past ? "fp-gpast" : ""}"><td>${esc(r.name)}${Cs.cite(r.src || C.stageSrc)}</td><td>${dCell(r)}</td><td>${gCell(r)}</td></tr>`)).join("");
    const table = R.rows.length ? `<div class="fp-scroll"><table class="fp-y fp-gdd"><thead><tr><th>Stage</th><th>Date</th><th>GDD ${gU}${R.emerge ? " from emergence" : ` from ${word}`}</th></tr></thead><tbody>${rows}</tbody></table></div>` : "";
    /* the crop's maturity in one line above the table: the stage its guide calls maturity (gdd_stages.json "maturity":
       black layer, R8, ready to harvest and the like), on the date the table gives it, and its days after planting (hay:
       green-up; rice: seeding, though its heat units count from emergence); a range's dates and days where the guide gives
       one; winter wheat, whose guides stop before winter, is not dated (its note, "none", and the day the water part's
       season ends, the crop table's harvest date: anchorHarvest, as compute() has it); none for a crop with no maturity
       stage (hay, potato) */
    const MT = C.maturity, mRow = MT && MT.stage ? R.rows.find(r => r.id === MT.stage) : null, NORMS = Wx.NORM ? Wx.NORM.join("–") : "1991–2020";
    const aft = (a, b) => `${b !== undefined && b !== a ? `${a}–${b}` : a} days after ${R.emerge && !hay ? "seeding" : word}`;
    let matLine = "";
    if (MT && !MT.stage && MT.none) {
      const Pw = v.P && v.P.crops ? v.P.crops[crop] : null, hv = !hay && Pw && Pw.season && Pw.season.harvest && S.plant ? anchorHarvest(Pw, S.plant) : null;
      const end = hv && hv !== Pw ? p0 + hv.stages.reduce((a, b) => a + b, 0) - 1 : null;
      matLine = `<b>Crop maturity: not dated here</b> <small>· ${esc(MT.none)}${end !== null ? `; the water part's season ${end < Wd.today() ? "ended" : "ends"} ${dl(end)}, the crop table's harvest date` : ""}</small>`;
    } else if (mRow && !(mRow.date === null && o.nErr)) {
      const r = mRow, d = r.date, from = r.past ? "this season's days" : o.needWx && !o.wErr && last !== null ? `this season's days to ${dl(last)}, then the ${NORMS} normals` : `the ${NORMS} normals`;
      if (d === null) matLine = `<b>Expected crop maturity: not within a year</b> <small>· the heat units here do not reach ${esc(MT.word)} within a year of ${R.emerge && !hay ? "seeding" : word}</small>`;
      else if (C.frost && !r.past && yearOf(d) > yearOf(p0)) matLine = `<b>Expected crop maturity: not before winter</b> <small>· ${esc(MT.word)}: the heat units reach it only next year${fzDay ? `, after the typical first fall freeze here (${md(fzDay)})` : ""}</small>`;
      else {
        // as the table's cell (dCell): the guide's range where both its ends are dated, else from the date to the top's date or "later"
        const both = r.dLo !== null && r.dHi !== null && ok(r.lo), rg = both && r.dHi > r.dLo, open = !both && ok(r.hi) && r.dHi !== d;
        const when = open ? `${dl(d)} – ${r.dHi !== null ? dl(r.dHi) : "later"} (${r.dHi !== null ? aft(d - p0, r.dHi - p0) : `${aft(d - p0)} or later`})` : `${dl(d)} (${aft(d - p0)})`;
        // under it, small (2026-12-22): the stage, the guide's range, what the date comes from, and the water part's last day where it is over 21 days from it
        const we = v.waterEnd && v.waterEnd.crop === crop ? p0 + v.waterEnd.n - 1 : null;
        const what = `<small class="fp-hint">${esc(MT.word)}${rg ? `; the guide's range ${dl(r.dLo)} – ${dl(r.dHi)}, ${r.dLo - p0}–${r.dHi - p0} days` : ""}; dated from ${from}.${we !== null && Math.abs(we - d) > 21 ? ` The water above runs to ${dl(we)}: ${v.waterEnd.by}.` : ""}</small>`;
        matLine = `<b>${r.past ? "Crop maturity reached" : "Expected crop maturity:"} ${when}</b>${what}${fzDay && !r.past && d > fzDay ? ` <small class="fp-gfz">after the typical first fall freeze (${md(fzDay)}): a freeze would likely end the season first</small>` : ""}`;
      }
    }
    const how = [
      `Each day's GDD: ${esc(M.how)}${Cs.cite(M.src)}. ${F ? "" : `The guides count in °F; in °C each GDD is 5/9 as many and the base ${tTxt(M.base)} (the guide's ${nTxt(M.base)} °F). `}${R.rows.length ? "A stage's date is the first day the sum reaches the guide's GDD for it." : ""}`,
      R.emerge ? `${esc(C.emerge.how)}${Cs.cite(C.emerge.src)} The first week after seeding averaged ${tTxt(+R.emerge.meanF.toFixed(1))} here, so emergence is taken ${R.emerge.days} days after seeding.` : "",
      R.early ? `This rice emerges before 1 May, so each stage up to ½-in internode elongation takes ${R.early} DD50 more, as the DD50 program does.${Cs.cite(C.early.src)}` : "",
      `The days: ${o.needWx && !o.wErr ? `this season's daily highs and lows at the point, ${esc(srcName)} (chosen with Data on the Rain and Temperature tabs' Period card), from ${R.emerge ? "emergence" : word} to the latest day out, ${dl(last)}${R.missing ? `; ${R.missing} day${R.missing > 1 ? "s" : ""} missing there took the normal` : ""}; after it, ` : ""}each day's normal high and low: PRISM's 1991–2020 monthly normals at the point (the Rain and Temperature tabs' normals), in a straight line between the middles of the months. Normal days are smooth: in spring and fall, when real days swing across the base, they can count a few heat units fewer than a real season, so expected dates are a middle estimate. ${esc(Wd.prismCredit())}.${o.src === "gridmet" && o.needWx ? " gridMET: Abatzoglou (2013), University of Idaho, https://www.climatologylab.org/gridmet.html." : ""}`,
      ch && !o.only ? `${esc(ch.how || "")}${Cs.cite(ch.src)}` : "",
      ...R.rows.filter(r => r.note).map(r => `${esc(r.name)}: ${esc(r.note)}.${Cs.cite(r.noteSrc)}`),
      ...R.rows.filter(r => typeof r.derived === "string").map(r => `${esc(r.name)}: ${esc(r.derived)} (worked out here).`),
      ...(C.notes || []).map(esc),
      fzDay ? `A frost-tender crop's stage expected after this place's typical first fall freeze (${md(fzDay)}, from the 30 seasons of weather above) is marked: a freeze would likely end the season first.` : "",
      wS ? `A fall stage the guide wants reached before winter counts only until winter: ${wTxt}. The guides give no date for winter, so this is the app's own cut-off, from the normals; a stage the count reaches only after it reads "not before winter", as the guide's point is to plant early enough to reach it in the fall.` : "",
      ended ? "Every stage here was reached this season, so the count stops at the last one." : ""].filter(Boolean);
    // the parts in the order (and so with the source numbers) they always had
    const say = lead || nNote ? `<p class="fp-say" data-nofold>${lead}${nNote}</p>` : "", mat = matLine ? `<p class="fp-say" data-nofold>${matLine}</p>` : "";
    const after = C.after ? `<p class="fine">${esc(C.after)}${Cs.cite(C.stageSrc)}</p>` : "", onlyP = C.onlyNote && !o.only ? `<p class="fine">${esc(C.onlyNote)}${Cs.cite(C.noneSrc)}</p>` : "";
    const none = !R.rows.length && C.none ? `<p class="fine">${esc(C.none)}${Cs.cite(C.noneSrc)}</p>` : "";
    const howFold = `<details class="fp-more fp-fold" ${keep("gddHow")}><summary>How the dates are worked out</summary>${how.map(t => `<p class="fine">${t}</p>`).join("")}</details>`;
    /* folded by default (the owner's of 2026-12-14: not a lot at once): in view the heading, a line that could not be
       read (with its Reload button), the maturity line, and for a crop with no stages its line saying so; the choices,
       the GDD so far, the table, the notes, the caution, how and the sources wait under one fold, which the reader opens
       (kept open for this visit as the other folds, OPEN "stages"; the jump bar's Stages opens it too) */
    const errSay = !!(o.wErr || o.nErr), nT = R.rows.length + (R.emerge ? 1 : 0);
    // the summary says what is under the fold: the stages (dated, or not dated just now when the normals could not be
    // read and no stage has a date), else the heat units so far (alfalfa), and the choices: the maturity choice is its
    // label without the brackets ("Hybrid maturity", "Market type and variety")
    const chW = ch && !o.only ? String(ch.label || "maturity").replace(/\s*\(.*\)\s*$/, "").toLowerCase() : "";
    const chs = chW ? `season${/ and /.test(chW) ? "," : " and"} ${chW} choices` : "season choice";
    const undated = !!o.nErr && !R.emerge && !R.rows.some(r => r.date !== null), fallS = R.rows.some(r => r.beforeWinter) ? "Fall stage" : "Stage";
    const inside = !nT ? (!errSay && o.needWx && ok(R.cumNow) ? `Heat units since ${word}` : "")
      : undated ? `${fallS}s (${nT}, not dated just now)` : `${fallS} ${nT > 1 ? "dates" : "date"} (${nT} stage${nT > 1 ? "s" : ""})`;
    const sum = !inside ? `${chs[0].toUpperCase()}${chs.slice(1)}${chW ? "," : ""} and how the count works` : `${inside}${chW ? "," : " and"} ${chs}`;
    // the sources sit under the fold, or after it where a line in view cites them (alfalfa's)
    const srcIn = !none;
    return `<div class="card" id="fpStagesCard">${head}
      ${errSay ? say : ""}
      ${mat}
      ${none}
      <details class="fp-more fp-fold" ${keep("stages")}><summary>${sum}</summary>
      ${choices}
      ${errSay ? "" : say}
      ${o.only ? `<p class="fine">${esc(C.none)}${Cs.cite(C.noneSrc)}</p>` : table}
      ${after}
      ${onlyP}
      ${caution}
      ${howFold}
      ${srcIn ? Cs.list() : ""}</details>${srcIn ? "" : Cs.list()}</div>`;
  }


  /* ---------- Fertigation: N through the irrigation water (the Fertigation tab) ----------
     The owner's choice of 2026-12-15 ("N split by crop stage") and decisions of 2026-12-21 (docs/PLAN_fertigation.md;
     docs/METHODS.md §17). For an irrigated field, the season's N from the Fertilizer tab (after its credits: view.nSeason,
     written by drawFert) split as the state's guide splits it (data/fieldplan/<ST>/fertigation.json, one or more patterns a
     crop, each for the irrigation systems it names): a part before or at planting, then the injections at the stages the
     guide names, each dated at this field and planting date by the crop stage table's heat units (gdd_stages.json, as the
     Irrigation tab's Crop stages part: the same season, hybrid maturity, weather and normals), with the stages the table
     lacks from the state's file (corn about V8, between V6 and V9; V15 and tasseling from Ohio State AGF-101, stretched with
     the hybrid as the table's other corn stages; cotton peak bloom, first flower plus 3 to 4 weeks), a frost-tender crop's
     stage after the typical first fall freeze marked and one reached only next year "not before winter", as there; winter
     wheat by its stage only. Each step's N in lb an acre (rounded so the rows add up to the season's N) and, through the
     water, in gallons of UAN 32 and UAN 28 (the file's products); the last stage, the systems, the state's chemigation
     rules and the sources, each line cited (a source from another state marked so, also beside one from this state) and
     the sources numbered in the order the card shows them (2026-12-21). Dryland: one line to choose Irrigated; a state whose file is
     missing: a line that it could not be read, with a Reload (each state on the map has one since 2026-12-22; a place in none
     of them: a line that the app has no guidance there); a crop its file has no split
     for (every crop of a state whose guides give none: Oklahoma): a line saying so, with the guides' lines that name the
     crop, the file's lines for every crop and the state's rules (2026-12-21), a paragraph a line, and the products'
     N a gallon on every card (2026-12-22); a
     file that could not be read: a line saying so, with a Reload; this season's days or the normals that could not be
     read: a line saying what that does to the dates, with a Reload; grazed wheat: the crop's lines saying the split is
     for grain-only wheat. Since 2026-12-22 (the third round, FL to KY): a split's step shares of the N after its preplant
     (sharesOf), a share held to the guide's most for a Fertilizer tab choice (cap), a split for a typed Fertilizer tab input
     (input, nWord: a pre-sidedress nitrate test), a step dated by days after planting (when or last plant), a step's ways
     as the guide names them (viaText), a dose's days as alternatives (daysOr), a point so many days from its stage (also
     days) and a guide's limit on the share of the N through the water (waterCap). Since the fourth round (2026-12-22, NC
     to CT): a split for the Fertilizer tab's results (outs), a step after a stage, with no end given (when after), a step
     through the water whose amount the guide does not give (none) named so in the lead, and a missing file read as one
     that could not be read. Since v=167, a preplant share of the N before one of the Fertilizer tab's N credits, that
     credit taken off the row at planting (nCredit: Arkansas corn's deep nitrate test). Nothing is stored. */
  let fgTok = 0, fgDrawn = 0; // fgDrawn: the last draw finished (a draw is under way while it is not fgTok)
  /* the guide's split chosen for a crop on this visit (data-fp-fg="pat"), by state and crop ("NE|corn"); it gives way when a
     Fertilizer tab choice that one of the crop's splits names is changed (the data-fp-f change handler below), and when the
     irrigation system is changed to one it is not written for and another of the crop's splits is (the data-fp change
     handler, 2026-12-21) */
  const FG_PAT = {};
  const fgChs = p => [].concat((p && p.choice) || []); // a split's choices: one {key, id} or a list, all of which must match
  // a choice of a split met by an option: its id, or one of its ids (2026-12-21: North Dakota's potato splits for mid- and late-season varieties)
  const fgChIs = (c, id) => (Array.isArray(c.ids) ? c.ids.includes(id) : c.id === id);
  // a step that puts N through the water: "water", or "either" (the guide names a side-dress as the other way: Arizona's 1991 guide)
  const fgWet = s => s.via === "water" || s.via === "either";
  /* a split for the Fertilizer tab's results (2026-12-22, outs: {P2O5: 0, K2O: 0}: Maryland corn's table bands no N with the
     planter where no P and K is recommended): met while that tab gives them so (whole pounds), and then the first for the
     irrigation system; FG_OUT: the split so met when the card was last drawn, by state and crop (drawFertig) */
  const FG_OUT = {};
  const fgOut = (v, p) => { const X = v.nSeason && v.nSeason.crop === S.crop ? v.nSeason.out : null; return !!(p.outs && X) && Object.entries(p.outs).every(([k, x]) => ok(X[k]) && Math.round(X[k]) === x); };
  /* the guide's split shown (drawFertig and fertigCard pick the same one): the one chosen on this visit, else the one for the
     Fertilizer tab's choices it names (the state recipe's choice keys and option ids: Idaho potato's soil texture, Colorado's
     San Luis Valley potato area and cultivar), else the one for the Fertilizer tab's results it names (outs, 2026-12-22),
     else the first for the irrigation system chosen, else the first. A split
     with "unless": {input} is not picked by its choices when that input of the Fertilizer tab is typed above 0 (2026-12-21:
     Oregon wheat's 20-30 lb at planting, where the N put on last fall is typed). skip: that split, passed over so (its
     choices met, no split chosen on the card), whose unless {text, src} the card shown says (2026-12-21, the re-check: the
     line that explained the switch was the passed-over split's own, never shown once the switch was made). off: a crop
     marked strict (its guide gives N through the water only with the systems it names: California sunflower's drip line)
     with a system none of its splits names, so no split is shown */
  function fgPick(v, FC) {
    const RC = v.here.recipe, key = `${v.here.st}|${S.crop}`;
    /* 2026-12-22: a split for a Fertilizer tab input (input: its key) is the crop's only split while that input is typed,
       and none while it is not: Kentucky's and Illinois's corn with a pre-sidedress nitrate test typed, whose N on that tab
       is then the N after the test, not the season's (a split chosen on the card waits until the input is cleared, or, where
       it has a pair among the splits on offer, that one is shown: pair, the same word on a guide's split with the input and
       its split without, so that typing the test or clearing it keeps the guide chosen, Tennessee corn's W 303 or W 368) */
    const inOn = p => !!p.input && F.has && ok(rInput(p.input));
    const pats = FC.patterns.some(inOn) ? FC.patterns.filter(inOn) : FC.patterns.filter(p => !p.input);
    const chOf = c => (RC && (RC.choices || []).find(x => x.key === c.key)) || null;
    const unl = p => { const k = p.unless && p.unless.input, x = k && F.has ? rInput(k) : null; return ok(x) && x > 0; };
    const chMet = p => { const cs = fgChs(p); return cs.length > 0 && cs.every(c => { const ch = chOf(c); return !!ch && fgChIs(c, rChoice(RC, ch).id); }); };
    const byCh = p => chMet(p) && !unl(p);
    const want = FC.patterns.find(p => p.id === FG_PAT[key]) || null;
    const sysOk = p => (p.sys || []).includes(S.sys), fits = pats.some(sysOk), cho = pats.find(p => p === want) || pats.find(p => want && want.pair && p.pair === want.pair);
    const P = cho || pats.find(byCh) || pats.find(p => fgOut(v, p) && sysOk(p)) || pats.find(p => !p.outs && sysOk(p)) || pats.find(sysOk) || pats[0];
    const skip = cho ? null : pats.find(p => p !== P && p.unless && chMet(p) && unl(p)) || null;
    return { P, pats, RC, chOf, byCh, fits, off: !!FC.strict && !fits, skip };
  }
  // a split with a step dated by a stage (not one whose steps are all by stage name only, or by days after planting: 2026-12-22)
  const fgDated = P => P.steps.some(s => s.when && !s.when.none && !s.when.plant && !s.when.cal);
  const fgCal = P => P.steps.some(s => s.when && s.when.cal); // a step on the guide's own calendar days (2026-12-22; no file has one yet: Texas cotton's drip split counts its 45 days from first square)
  const fgPlant = P => P.steps.some(s => s.when && s.when.plant) || !!(P.last && P.last.plant); // a step or the last N dated by days after planting (2026-12-22: Pennsylvania, New Jersey and Florida potato)
  async function drawFertig() {
    const v = view, el = v && v.el.querySelector("#fpFertig");
    if (!el || !v.live()) return;
    /* the bar's count on this tab takes your own revised values of the N only where the card's lead marks them
       "revised" (v.fgRevN, set by fertigCard): the bar is drawn again when that changes (drawRevBar keeps v.fgRevBar) */
    v.fgRevN = false;
    v.ans.fertig = null; // the line at the top of the panel (drawAns): set by fertigCard with its headline
    const put = h => { fgDrawn = fgTok; el.innerHTML = h; if (!!v.fgRevN !== !!v.fgRevBar) drawRevBar(); drawAns(); };
    const my = ++fgTok, crop = S.crop, FG = v.here.fg, stName = esc(v.here.stName || v.here.st || "this state");
    // (2026-12-21: "where the state's guides give one": a card with no split, as for every crop in Oklahoma, says what they give instead)
    const head = `<div class="card-h"><h3>N through the water</h3>${info(`<p>Fertigation puts part of the crop's nitrogen through the irrigation system, in step with the crop's uptake: a part before or at planting, the rest at the crop stages the state's guide names. The season's N is the Fertilizer tab's; where the state's guides give a split for the crop, this card splits it, dates each stage at this field and planting date by heat units (as the Irrigation tab's crop stages), and gives the gallons of UAN solution; where they give none, it says so, with what they do give and the state's rules.</p>`)}</div>`;
    const one = t => `<div class="card" id="fpFertigCard">${head}<p class="fine">${t}</p></div>`;
    if (!S.irr) { put(one("Fertigation is for irrigated fields: choose Irrigated under 2. Water.")); return; }
    if (!FG && v.here.fgFailed) { put(one(`The fertigation guidance for ${stName} could not be read just now. ${RETRY}`)); return; }
    /* 2026-12-22: each state on the map has a fertigation file, so "yet" is gone: a state's file that is missing is fgFailed
       (place(), above, with the Reload), and a place in no state of the map has no guidance here */
    if (!FG || !FG.crops) { put(one(`This app has no fertigation guidance for ${stName}: the fertilizer and the water are on the Fertilizer and Irrigation tabs.`)); return; }
    const FC = FG.crops[crop];
    // a crop the state's file has no split for: a line saying so, with the guides' own lines that name the crop (notFound)
    if (!FC || !(FC.patterns || []).length) { put(fertigCard(v, FG, null, null, null, { head, absent: true })); return; }
    // wheat grazed, then grown for grain (the Fertilizer tab's "Wheat for"): the guides' split is for grain-only wheat, so
    // it is not applied; the card says so, with the soil lab's note for that row (the crop's "grazing" lines)
    if (FC.grazing && F.wheat === "grazing") { put(fertigCard(v, FG, FC, null, null, { head, graze: true })); return; }
    // a split chosen on the card gives way when the Fertilizer tab's results come to name another split, or no longer name one (outs, 2026-12-22)
    if (FC.patterns.some(p => p.outs)) {
      const k = `${v.here.st}|${crop}`, id = (FC.patterns.find(p => fgOut(v, p)) || {}).id || "";
      if (k in FG_OUT && FG_OUT[k] !== id) delete FG_PAT[k];
      FG_OUT[k] = id;
    }
    // a strict crop with a system none of its splits names: no split, so nothing to date
    const pk = fgPick(v, FC);
    if (pk.off) { put(fertigCard(v, FG, FC, null, null, { head })); return; }
    /* this season's weather and the normals are read only for a split dated by its stages (not Nebraska's winter wheat or
       sorghum, or Texas's winter wheat, whose steps go by the crop's stage name or height alone) */
    const { lat, lon } = WG.state.site, src = wxSrc(), datedP = fgDated(pk.P);
    const slow = datedP ? setTimeout(() => { if (my === fgTok && v.live()) { el.innerHTML = `<div class="card" id="fpFertigCard">${head}${Wx.wait("this season's daily highs and lows and the 1991–2020 normals, to date the stages")}</div>`; drawAns(); } }, 80) : null;
    let G = null, gErr = null; // the crop stage table could not be read: the stages are "not dated just now", with a Reload
    try { G = await GDDS(); } catch (e) { gErr = e; console.warn("field plan: crop stages for fertigation", e); }
    const C = G && G.crops ? G.crops[crop] : null, sd = seasonDays(S.plant), p0 = S.gSeason === "next" ? sd.next : sd.now;
    const only = !!(C && C.only && !C.only.includes(v.here.st)), dated = !!(C && C.method && !only && datedP);
    const needWx = dated && p0 < Wd.today() - 1;
    const [wr, nr] = await Promise.allSettled([needWx ? seasonWx(lat, lon, src) : Promise.resolve(null),
      dated ? (Wx.normals ? Wx.normals(lat, lon) : Promise.reject(new Error("this page has no normals"))) : Promise.resolve(null)]);
    clearTimeout(slow);
    if (my !== fgTok || !v.live() || crop !== S.crop) return;
    put(fertigCard(v, FG, FC, C, G, { p0, sd, src, W: wr.status === "fulfilled" ? wr.value : null, N: nr.status === "fulfilled" ? nr.value : null,
      wErr: needWx && wr.status === "rejected" ? wr.reason : null, nErr: dated && nr.status === "rejected" ? nr.reason : null, gErr: datedP ? gErr : null, dated, needWx, head }));
  }

  function fertigCard(v, FG, FC, C, G, o) {
    const crop = S.crop, refs = {}, xs = (FG.stages || {})[crop] || [], stN = esc(v.here.stName || v.here.st || "this state");
    // the sources: the guide's, with its pages; one not from this state is marked (another state's guide)
    Object.entries(FG.refs || {}).forEach(([k, r]) => { refs[k] = [`${r.title}${r.pages ? `; ${r.pages}` : ""}${r.state && r.state !== FG.state ? " (another state's guide)" : ""}`, r.url || ""]; });
    Object.entries((G && G.refs) || {}).forEach(([k, r]) => { if (!refs[k]) refs[k] = r; });
    // a cite is marked where a source in it is not from this state: "another state's guide", or "partly …" beside this state's own
    const Cs = citer(refs), away = k => !!(FG.refs && FG.refs[k] && FG.refs[k].state && FG.refs[k].state !== FG.state);
    const ct = s => { const ks = [].concat(s || []).filter(k => FG.refs && FG.refs[k]), n = ks.filter(away).length; return `${Cs.cite(s)}${n ? ` <small>(${n === ks.length ? "another state's guide" : "partly another state's guide"})</small>` : ""}`; };
    /* the file's own lines for every crop of the state (its "say": Oklahoma's, whose guides give no split for any crop) and
       the state's chemigation rules in their fold: on every card, one with no split too (2026-12-21: the rules apply to
       anyone who puts fertilizer through the water; before, a card with no split showed none), each made where the card
       shows it so that its sources are numbered in order */
    const sayF = () => (FG.say || []).map(t => `<p class="fine">${esc(t.text)}${ct(t.src)}</p>`).join("");
    const rules = FG.rules || [];
    const ruleF = () => (rules.length ? `<details class="fp-more fp-fold" ${keep("fgRules")}><summary>Rules for fertilizer in irrigation water, ${stN} (${rules.length})</summary><ul class="fp-list">${rules.map(t => `<li>${esc(t.text)}${ct(t.src)}</li>`).join("")}</ul></details>` : "");
    /* the products' N a gallon (the file's products, the shared UAN figures with a state's own printed one beside them): on
       every card, one with no split too (2026-12-22: Mississippi's and Iowa's own printed figures, files with no split, were
       never shown), made where the card shows it so that its sources are numbered in order */
    const m = metric(), U32 = (FG.products || {}).uan32, U28 = (FG.products || {}).uan28;
    const lbG = x => (+x).toFixed(Number.isInteger(Math.round(x * 100) / 10) ? 1 : 2); // 3.55, 3.0: as the sources print them
    const galF = () => (U32 && U28 ? `<p class="fine"><b>Gallons:</b> ${esc(U32.name)} at about ${lbG(U32.lbN)} lb N a gallon (${esc(U32.how)})${ct(U32.src)}${U32.also ? `; ${esc(U32.also.text)}${ct(U32.also.src)}` : ""}; ${esc(U28.name)} at about ${lbG(U28.lbN)} (${esc(U28.how)})${ct(U28.src)}${U28.also ? `; ${esc(U28.also.text)}${ct(U28.also.src)}` : ""}.${m ? " In litres a hectare: 1 gallon an acre is 9.354 L/ha." : ""} Use your product's own analysis and weight where its label gives them.</p>` : "");
    /* what is under a card's answer is folded, as on the Fertilizer and Irrigation tabs (the owner, 2026-12-22: "the details
       below the table should be rolled and hidden as done on previous tabs"): on a card with no split the guides' lines for
       the crop and the gallons, on a split's card the How fold; then the rules and the sources, each its own fold */
    const saysF = (...h) => { const x = h.filter(Boolean).join(""); return x ? `<details class="fp-more fp-fold" ${keep("fgSays")}><summary>What the guides say, and the gallons</summary>${x}</details>` : ""; };
    // wheat grazed, then for grain: no split (the guides' is for grain-only wheat), the crop's lines saying so instead
    if (o.graze) { const gl = (FC.grazing || []).map(t => `${esc(t.text)}${ct(t.src)}`).join(" "), sy = sayF(), gp = galF(), rf = ruleF(); return `<div class="card" id="fpFertigCard">${o.head}<p class="fp-say" data-nofold>${gl}</p>${saysF(sy, gp)}${rf}${Cs.list()}</div>`; }
    const lc = t => (/^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t); // a name inside a sentence
    const sysName = (SYS[S.sys] || {}).name || "";
    /* 2026-12-22 (the design round): a choice the card names made in one tap (data-fp-set: the list it sets, the handler
       below drawFertig). A system inside a sentence without its remarks ("center pivot, LEPA"; drip as "drip", as the guides'
       splits are for surface lines too); the button to the one system the crop's splits are for, none where they name several */
    const sysIn = k => (k === "drip" ? "drip" : lc(((SYS[k] || {}).name || k).replace(/\s*\([^()]*\)$/, "")));
    const setBtn = (k, val, t, more = "") => `<button type="button" class="fp-act" data-fp-set="${esc(k)}" data-fp-val="${esc(String(val))}"${more}>${t}</button>`;
    const sysBtn = () => { const L = [...new Set(pats.flatMap(p => p.sys || []))]; return L.length === 1 && SYS[L[0]] && L[0] !== S.sys ? setBtn("sys", L[0], `Switch to ${esc(sysIn(L[0]))}`, ` aria-label="Switch to ${esc(sysIn(L[0]))} for the whole plan"`) : ""; };
    /* the guides' lines on what they do not give: for this crop (all: also the lines that name no crop) and the system
       chosen; inside the Systems line on a split's card, a paragraph each on a card with none (2026-12-22: Mississippi's
       corn card on a pivot ran four long lines together) */
    const nfL = all => (FG.notFound || []).filter(t => (t.crops ? t.crops.includes(crop) : all) && (!t.sys || t.sys.includes(S.sys)));
    const nfFor = all => nfL(all).map(t => ` ${esc(t.text)}${ct(t.src)}`).join("");
    const nfP = all => nfL(all).map(t => `<p class="fine">${esc(t.text)}${ct(t.src)}</p>`).join("");
    /* a crop the file has no split for: a line saying so, with the guides' own lines that name it (Colorado's wheat and
       sunflower), the file's say lines, the products and the rules. The crops it names as having one are those whose
       split puts some N through the water (2026-12-21: not Georgia's cotton, whose step the guide lets go through the
       water only in part, or Nebraska's sorghum); a file with no crop at all says "or for any other crop" */
    if (o.absent) {
      const any = Object.keys(FG.crops).length > 0;
      const has = Object.keys(FG.crops).filter(k => v.P.crops[k] && (FG.crops[k].patterns || []).some(p => (p.steps || []).some(fgWet))).map(k => esc(cropShort(k).toLowerCase()));
      const nf = nfP(false), sy = sayF(), gp = galF(), rf = ruleF();
      return `<div class="card" id="fpFertigCard">${o.head}<p class="fine">The guides for ${stN} in this app give no fertigation split for ${esc(cropShort(crop).toLowerCase())}${has.length ? ` (they give one for ${andList(has)})` : any ? "" : ", or for any other crop"}.</p>${saysF(nf, sy, gp)}${rf}${Cs.list()}</div>`;
    }
    const { P, pats, RC, chOf, byCh, fits, off, skip } = fgPick(v, FC);
    /* a strict crop with a system none of its splits names (California sunflower off a drip line): that line and the
       guides' others, no split; splits written for the same systems named once (2026-12-22: Arkansas's two pivot splits
       read "for center pivots and center pivots, with the pretassel N") */
    if (off) {
      /* each split's systems by their short name where the file has one (sysShort, 2026-12-22, the owner's clean card: this one
         line took a guide's remarks along, up to 670 characters on furrow in Indiana), the full words in the fold; a split
         whose systems are all among another's is not named again */
      const sOf = p => p.sys || [], own = pats.filter((p, i) => !pats.some((q, j) => j !== i && sOf(p).every(x => sOf(q).includes(x)) && (sOf(q).length > sOf(p).length || j < i)));
      const sCt = p => ct(p.sysSrc || (p.preplant && p.preplant.src));
      const forS = andList(own.map(p => `${esc(p.sysShort || p.systems || "the systems it names")}${sCt(p)}`));
      const fullS = pats.filter((p, i) => p.sysShort && !pats.slice(0, i).some(q => q.systems === p.systems)).map(p => `<p class="fine"><b>Systems:</b> ${esc(p.systems)}${sCt(p)}.</p>`).join("");
      const nf = nfP(true), sy = sayF(), gp = galF(), rf = ruleF(), sb = sysBtn();
      return `<div class="card" id="fpFertigCard">${o.head}<p class="fine">${esc(cropShort(crop))}: the guide's split through the water is for ${forS}, not for your system${sb ? "" : " under 2. Water"}${sysName ? ` (${esc(sysIn(S.sys))})` : ""}.</p>${sb}${saysF(fullS, nf, sy, gp)}${rf}${Cs.list()}</div>`;
    }
    const useD = o.dated && fgDated(P); // a split dated by its stages (winter wheat's is by stage only)
    // the season's N: the Fertilizer tab's, after its credits (null: no N figure for this crop there)
    const NS = v.nSeason && v.nSeason.crop === crop ? v.nSeason : null, N = NS && ok(NS.N) ? NS.N : null;
    const lb = x => UN.as("massArea", x, "lb/ac", 0);
    // a step's gallons an acre (L/ha in metric: 1 gal/ac = 9.354 L/ha), rounded as its row shows them; the lead adds up these
    const galN = (x, U) => (m ? Math.round((x / U.lbN) * 9.3540) : Math.round((x / U.lbN) * 10) / 10);
    const gal = (x, U) => (!U || !ok(x) ? "—" : x <= 0 ? "none" : fmt(galN(x, U), m ? 0 : 1));
    // the stages: the crop stage table's with the state file's own (stretched with the hybrid, as the table's), run on this season
    let R = null, opt = null;
    const ch = C && C.choice;
    if (useD) {
      const fit = ch && ch.fit ? fitOpt(C, o.sd.next, o.N) : null;
      opt = gOpt(crop, C, v.here, fit ? fit.g : null);
      const C2 = { ...C, stages: [...(C.stages || []), ...xs.filter(s => ok(s.gdd))] };
      if (!(o.nErr && (!o.needWx || o.wErr))) R = stageRun(C2, stageList(C2, opt), o.p0, o.W, o.N); // neither this season's days nor the normals: no dates
    }
    const dl = d => (yearOf(d) === yearOf(o.p0) ? md(d) : Wd.dayLabel(d)), last = R ? R.last : null, past = d => last !== null && d <= last;
    const tag = d => (past(d) ? `<span class="fp-gtag past">reached</span>` : `<span class="fp-gtag exp">expected</span>`);
    /* a frost-tender crop's stage (corn, cotton, sorghum: gdd_stages.json "frost") as the Irrigation tab's Crop stages part
       has it: one the heat units reach only next year reads "not before winter", one after this place's typical first fall
       freeze is marked so (a freeze would likely end the season first) */
    const tf = R && C && C.frost ? typicalFreeze() : null, fz = tf && tf.fall ? mdOf(tf.fall) : null, fzDay = fz ? Wd.epochDay(yearOf(o.p0), fz.m, fz.d) : null;
    const late = d => !!(R && C && C.frost) && !past(d) && yearOf(d) > yearOf(o.p0), afterFz = d => fzDay !== null && !past(d) && d > fzDay;
    const fzH = d => (afterFz(d) ? `<small class="fp-hint fp-gfz">after the typical first fall freeze (${md(fzDay)})</small>` : "");
    const nbw = `not before winter${fzDay !== null ? `<small class="fp-hint fp-gfz">the typical first fall freeze is ${md(fzDay)}</small>` : ""}`;
    const fzT = d => (afterFz(d) ? `, after the typical first fall freeze (${md(fzDay)})` : ""); // the same inside a sentence
    const xOf = id => xs.find(s => s.id === id);
    const sgName = id => ((xOf(id) || (R && R.rows.find(q => q.id === id)) || {}).name || id); // a stage's name: the file's, else the table's
    // a stage's days: [first, last] (a range for a stage the guide dates as so many days after another: cotton's peak bloom)
    const daysOf = w => {
      if (!R || !w || !w.stage) return null;
      const x = xOf(w.stage);
      let a = null, b = null;
      if (x && x.after) { const r = R.rows.find(q => q.id === x.after); if (r && r.date !== null && x.days) { a = r.date + x.days[0]; b = r.date + x.days[x.days.length - 1]; } }
      else { const r = R.rows.find(q => q.id === w.stage); if (r && r.date !== null) a = b = r.date; }
      if (a === null) return null;
      const dd = Array.isArray(w.days) ? w.days : ok(w.days) ? [w.days, w.days] : null; // so many days after it, or a range of days
      return dd ? [a + dd[0], b + dd[dd.length - 1]] : [a, b];
    };
    const why = () => (o.gErr ? "not dated just now (the crop stage table could not be read)" : o.nErr ? "not dated just now (the normals could not be read)" : !useD ? "not dated: no heat-unit stages for this crop here" : "not within a year");
    const day = w => { const d = daysOf(w); return !d ? null : d[0] === d[1] ? `${dl(d[0])}` : `${dl(d[0])} – ${dl(d[1])}`; };
    const one = w => { const d = daysOf(w); return !d ? why() : late(d[0]) ? nbw : `${day(w)} ${tag(d[1])}${fzH(d[1])}`; };
    /* 2026-12-22: days the guide counts from planting (plant: [lo, hi]; Florida potato's fertigation from 40-45 days after
       planting), dated from the planting date by the calendar, no weather read: "reached" once the last day is past */
    const plantW = pl => {
      if (!ok(o.p0)) return "not dated";
      const a = o.p0 + pl[0], b = o.p0 + pl[pl.length - 1];
      return `${a === b ? dl(a) : `${dl(a)} – ${dl(b)}`} ${b < Wd.today() ? `<span class="fp-gtag past">reached</span>` : `<span class="fp-gtag exp">expected</span>`}`;
    };
    /* 2026-12-22: days the guide gives by the calendar (cal: ["MM-DD", "MM-DD"]): the first such days that are not over at
       planting, "reached" once the last one is past */
    const calDays = c => {
      if (!ok(o.p0)) return null;
      const [a, b] = c.map(x => x.split("-").map((q, i) => (i ? +q : q - 1))), y = yearOf(o.p0); // the month from 0, as Wd.epochDay takes it
      for (const yy of [y, y + 1]) { const d0 = Wd.epochDay(yy, a[0], a[1]), d1 = Wd.epochDay(b[0] < a[0] ? yy + 1 : yy, b[0], b[1]); if (d1 >= o.p0) return [d0, d1]; }
      return null;
    };
    const calW = c => { const d = calDays(c); return !d ? "not dated" : `${d[0] === d[1] ? dl(d[0]) : `${dl(d[0])} – ${dl(d[1])}`} ${d[1] < Wd.today() ? `<span class="fp-gtag past">reached</span>` : `<span class="fp-gtag exp">expected</span>`}`; };
    const when = w => {
      if (!w) return "—";
      if (w.cal) return calW(w.cal);
      if (w.none) return `not dated: ${esc(w.none)}`;
      if (w.plant) return plantW(w.plant);
      if (w.by) { const d = daysOf(w.by); return !d ? why() : late(d[0]) ? nbw : `by ${one(w.by)}`; }
      if (w.after) { const d = daysOf(w.after); return !d ? why() : late(d[0]) ? nbw : `after ${one(w.after)}`; } // 2026-12-22: no end given (Alabama corn's small doses after R1)
      // a window that opens at a point the guide gives in words, not a stage (2026-12-21: Georgia corn's 8 to 12 in tall), to a dated stage
      if (w.from && w.from.words && !w.from.stage) {
        const b = daysOf(w.to);
        return !b ? why() : late(b[1]) ? `from ${esc(w.from.words)} to ${nbw}` : `from ${esc(w.from.words)} to ${dl(b[1])} ${tag(b[1])}${fzH(b[1])}`;
      }
      if (w.from) {
        const a = daysOf(w.from), b = daysOf(w.to);
        if (!a || !b) return why();
        if (late(a[0])) return nbw;
        const from = w.from.before ? `from before ${dl(a[0])}` : `from ${dl(a[0])}`;
        if (late(b[1])) return `${from} to not before winter${fzDay !== null ? `<small class="fp-hint fp-gfz">the typical first fall freeze is ${md(fzDay)}</small>` : ""}`;
        return `${w.from.before ? `${from} to ${dl(b[1])}` : `${dl(a[0])} – ${dl(b[1])}`} ${tag(b[1])}${fzH(b[1])}`;
      }
      return one(w);
    };
    /* each step's N, the preplant first (a share, pounds or the rest, as a step's: Kansas corn's at most 40 lb, Idaho hard
       red spring wheat's all but the late 25-30 lb): the shares, then the pounds (capped by what is left), then the rest */
    const pp = P.preplant || { share: 0 }, A = [pp, ...P.steps.map(s => s.amount)], val = A.map(() => null);
    // an amount marked extra is the guide's own pounds on top of the season's N (Nebraska soybean's optional N at R3, wheat's protein N at heading)
    const xtra = a => !!(a && a.extra);
    /* 2026-12-21: an amount with "none" (words) is one the guide gives no figure for (North Dakota potato's band starter):
       counted as nothing and shown as its words. A preplant with "tab" is the Fertilizer tab's own result of that name
       (Arizona cotton's and wheat's preplant N, "Nfall", which that tab gives apart from its in-season N): shown as the tab
       gives it, not taken from the season's N, which the steps split (view.nSeason.out: the tab's results) */
    const tabN = pp.tab ? (NS && NS.out && ok(NS.out[pp.tab]) ? NS.out[pp.tab] : null) : null;
    /* 2026-12-22: a split whose steps' shares are of the N after the preplant (sharesOf "afterPreplant": Florida corn's
       SL541 trial schedule, its doses 10, 15, 20, 25, 20 and 10% of the N left after the 30 lb at planting) puts the
       preplant first and each share of what is left after it; and a share is held to a most the guide gives for a
       Fertilizer tab choice (cap: [{lb, choice, src}]: Louisiana corn's quarter at planting, no more than 45 lb on silt loam
       and 60 on clay soils), the rest taking the difference (capHit: the amounts so held, with their cap) */
    const aft = P.sharesOf === "afterPreplant" && !xtra(pp) && (ok(pp.lb) || ok(pp.share));
    const capOf = a => (a.cap || []).find(c => { const ch = chOf(c.choice); return !!ch && fgChIs(c.choice, rChoice(RC, ch).id); }) || null;
    const capHit = new Map();
    /* 2026-12-22: a preplant share of the N before one of the Fertilizer tab's N credits (nCredit {input, name, text, src}:
       Arkansas corn, whose MP437 subtracts the total soil profile N above 40 lb from the preplant rate, while that tab
       takes it off its N). N0 is that tab's N worked out again with the input left empty (recipeRun on the same recipe with
       the tab's own inputs, choices and goal, view.nSeason.given; a revised final N is the same either way, so no credit),
       crN the credit, the difference. The row at planting is the share of N0 less the credit, none where the credit is at
       least that share, and the rows after it take the rest of the season's N as before. With the input empty, or no credit
       at its value, the share is of the season's N, as in any split */
    const cr = pp.nCredit && !aft && ok(pp.share) && ok(N) && NS.given && ok(NS.given[pp.nCredit.input]) && RC && RC.crops && RC.crops[crop] ? pp.nCredit : null;
    const N0 = cr ? recipeRun(RC, crop, { ...NS.given, [cr.input]: null }).out.N : null, crN = ok(N0) && N0 > N ? N0 - N : 0;
    if (ok(N)) {
      let left = N;
      if (aft) { val[0] = Math.min(N, ok(pp.lb) ? pp.lb : N * pp.share); left -= val[0]; }
      const of = left; // the N the shares are of: the season's, or (sharesOf) what the preplant leaves
      A.forEach((a, i) => {
        if ((aft && !i) || xtra(a) || !ok(a.share)) return;
        const c = capOf(a), want = !i && crN > 0 ? Math.max(0, N0 * a.share - crN) : of * a.share, room = Math.max(0, left);
        if (c && c.lb < want && c.lb <= room) capHit.set(a, c);
        val[i] = Math.min(room, c ? Math.min(want, c.lb) : want); left -= val[i];
      });
      A.forEach((a, i) => { if (!(aft && !i) && !xtra(a) && ok(a.lb)) { val[i] = Math.min(Math.max(0, left), a.lb); left -= val[i]; } });
      A.forEach((a, i) => { if (!xtra(a) && a.rest) val[i] = Math.max(0, left); });
      if (val[0] === null) val[0] = 0;
    }
    if (pp.tab) val[0] = tabN;
    A.forEach((a, i) => { if (xtra(a) && ok(a.lb)) val[i] = a.lb; }); // shown with or without a season's N
    const ppLb = val[0], amt = val.slice(1);
    /* shown rounded in the unit on show so that the rows add up to the season's N (the largest remainders round up); the
       gallons and the lead's total through the water are worked out from the rounded rows. 2026-12-22 (the re-check): a
       row with a most the guide gives for the Fertilizer tab's choice (capOf: its pounds, mx) is never rounded up past it,
       so a row held to it (capHit) takes no round-up and the other rows take it (in metric Louisiana corn's 45 lb at
       planting on silt loam, 50.4 kg/ha, took the extra kilogram and read 51 kg/ha "held to the guide's most"; were the
       other rows too few, they would go round again); and rows that make up the season's N (tot) add up to it as the lead
       shows it, rounded from the same number (their sum, off it by the float's error, had rounded the other way at a
       half: Florida's SL541 split at 180.5 lb added up to 180 under a lead of 181, Texas's LEPA cotton at 44.5 to 44) */
    const rnd = (a, mx, tot, cv = x => UN.conv("massArea", x), bk = x => UN.back("massArea", x)) => {
      const u = a.map(x => (ok(x) ? cv(x) : null)), fl = u.map(x => (ok(x) ? Math.floor(x + 1e-9) : null));
      const up = i => ok(fl[i]) && !(ok(mx[i]) && fl[i] + 1 > cv(mx[i]) + 1e-9); // one unit more keeps the row within its cap
      const s = u.reduce((t, x) => t + (ok(x) ? x : 0), 0), tN = ok(tot) && Math.abs(s - cv(tot)) < 1e-6 ? cv(tot) : s;
      let k = Math.round(tN) - fl.reduce((t, x) => t + (ok(x) ? x : 0), 0);
      const by = u.map((x, i) => [i, ok(x) ? x - fl[i] : -1]).sort((p, q) => q[1] - p[1]).map(([i]) => i);
      while (k > 0 && by.some(up)) by.forEach(i => { if (k > 0 && up(i)) { fl[i]++; k--; } });
      return fl.map(x => (ok(x) ? bk(x) : null));
    };
    const r1 = x => (ok(x) ? UN.back("massArea", Math.round(UN.conv("massArea", x))) : null); // one value alone, rounded as shown
    const inN = A.map(a => !xtra(a) && !a.tab), part = val.filter((x, i) => inN[i]);
    const mx = A.map(a => (capOf(a) || (a.most && ok(a.lb) ? a : {})).lb).filter((x, i) => inN[i]), partR = ok(N) ? rnd(part, mx, N) : part;
    let pi = 0;
    const [ppR, ...amtR] = val.map((x, i) => (inN[i] ? partR[pi++] : r1(x)));
    /* the same rows rounded in whole pounds whatever unit is shown, as US units show them (a capped row too): a dose's count
       of applications and the water limit line (waterCap) are taken from these, so that they are the same in either units
       (2026-12-22, the re-checks) */
    const idU = x => x, partLb = ok(N) ? rnd(part, mx, N, idU, idU) : part;
    let pj = 0;
    const amtLb = val.map((x, i) => (inN[i] ? partLb[pj++] : ok(x) ? Math.round(x) : null)).slice(1);
    // a share as a percent, to a tenth where it has one (Idaho sands' 27.5%); a third and two thirds in words
    const pct = x => { const p = Math.round(x * 1000) / 10; return `${fmt(p, Number.isInteger(p) ? 0 : 1)}%`; };
    const frac = x => (Math.abs(x - 1 / 3) < 0.01 ? "one third" : Math.abs(x - 2 / 3) < 0.01 ? "two thirds" : pct(x));
    const bound = a => (a.rest ? "" : a.most ? "up to " : a.least ? "at least " : a.about ? "about " : "");
    const cut = (a, x) => ok(a.lb) && ok(x) && Math.abs(x - a.lb) > 0.5; // a step in pounds that takes less than the guide's (what was left)
    // the option chosen on the Fertilizer tab for a cap's choice, as that tab names it ("Silt loam (coarse)"), as text
    const chL = c => { const ch = chOf(c), o2 = ch ? rChoice(RC, ch) : null; return `“${o2 ? o2.label : ""}”`; };
    const shareTxt = (a, x) => (a.none ? a.none : a.tab ? "the Fertilizer tab's own, apart from the in-season N below" : a.extra ? "the guide's own, on top of the season's N" : a.rest ? "the rest" : ok(a.lb) ? (!ok(x) ? `the guide's ${bound(a)}${lb(a.lb)}` : cut(a, x) ? `the guide's ${bound(a)}${lb(a.lb)}, cut to what is left` : "the guide's amount") : `${ok(x) ? "" : bound(a)}${frac(a.share)}${pp.tab ? " of the in-season N" : aft && a !== pp ? " of the N after planting" : ""}${capHit.has(a) ? `, held to the guide's most for ${chL(capHit.get(a).choice)}` : ""}`);
    // an amount's each (2026-12-21): its pounds are a dose an application, how many not given (Minnesota early potatoes' up to 20 lb)
    const an = a => (a && a.each ? " an application" : "");
    const nCell = (x, a, raw) => (a.none ? `<small>${esc(a.none)}</small>` : a.share === 0 ? "none" : ok(x) ? `${cut(a, raw) || a.tab ? "" : bound(a)}${lbN(x)}${an(a)}<small class="fp-hint">${esc(shareTxt(a, raw))}${capHit.has(a) ? ct(capHit.get(a).src) : ""}</small>` : `<small>${esc(shareTxt(a, raw))}</small>`);
    const gU = m ? "L/ha" : "gal/ac";
    /* the table fits a phone (2026-12-22: its fifth column was cut off with nothing to show it): the unit of the N in its
       heading, a share alone ("25%": of the season's N; other shares say of what), and one column for the gallons of UAN 32
       or of UAN 28 */
    const lbN = x => UN.num("massArea", x, 0);
    const gal2 = x => { const a = gal(x, U32), b = gal(x, U28); return !U32 || !U28 ? (U32 ? a : b) : x > 0 && ok(x) ? `${a} or ${b}` : a; };
    /* a step's dose (2026-12-21): the guide's N an application ({lb, lo: the least, most or about, n: [fewest, most]
       applications, days: apart}): how many at this step's N, with the N and gallons in each, worked out here; where the
       count and pounds cannot hold this N, said so (Nebraska's G2365's 2 or 3 of at most 75; Georgia corn's 2 to 4 of 30 to
       60 lb). nRead: words that mark the count as this app's reading of the guide's, said in place of "the guide's" (Georgia
       corn's 2 to 4, read from the guide's three to five in the season; 2026-12-21, the re-check's fix) */
    const doseTxt = (q, x, xLb) => {
      const n = Array.isArray(q.n) ? q.n : null, cap = ok(q.lb) && (q.most || ok(q.lo)) ? q.lb : null, dTxt = Array.isArray(q.days) ? `${q.days[0]} ${q.daysOr ? "or" : "to"} ${q.days[1]} days apart` : ok(q.days) ? `${q.days} days apart` : ""; // daysOr (2026-12-22): the guide's "weekly or biweekly", not a range
      const nTxt = n ? (n[0] === n[1] ? `${n[0]}` : `${n[0]} ${n[1] === n[0] + 1 ? "or" : "to"} ${n[1]}`) : "";
      const two = (a, b) => `${fmt(UN.conv("massArea", a), 0)} to ${lb(b)}`, g2 = (a, b, U) => (gal(a, U) === gal(b, U) ? gal(a, U) : `${gal(a, U)} to ${gal(b, U)}`);
      const each = (w, a, b = a) => `about ${a === b ? lb(a) : two(a, b)}${w}${U32 && U28 ? ` (about ${g2(a, b, U32)} ${gU} of UAN 32 or ${g2(a, b, U28)} of UAN 28)` : ""}`;
      if (!ok(q.lb)) return n ? `This step's N in ${nTxt} applications of ${each(" each", x / n[1], x / n[0])}${dTxt ? `, ${dTxt}` : ""}` : "";
      /* counted from the step's N in whole pounds, the row as US units round it with the others (xLb), whatever unit is shown
         (2026-12-22, the re-checks: x is the row as shown, rounded in kg/ha and converted back in metric, so Arizona cotton's
         140 kg/ha came back as 124.9 lb and counted 2 applications where 125 lb counted 3, and Colorado potato's 117 kg/ha as
         104.4 lb counted 10 where 105 lb counted 11); the N in each is still the row as shown */
      const xc = ok(xLb) ? Math.round(xLb) : Math.round(x);
      let k = cap ? Math.max(1, Math.ceil(xc / cap - 1e-9)) : Math.max(1, Math.round(xc / q.lb)); // at least one: a row of 1 kg/ha can be 0 lb
      if (n && cap && k > n[1]) {
        const capT = ok(q.lo) ? two(q.lo, cap) : `at most ${lb(cap)}`;
        return `At this N, ${q.nRead ? `${nTxt} applications (${esc(q.nRead)}) of the guide's ${capT}` : `the guide's ${nTxt} applications of ${capT}`} hold at most ${lb(n[1] * cap)}: this step's ${lb(x)} needs at least ${k}`;
      }
      if (n) k = Math.min(Math.max(k, n[0]), n[1]);
      const e = x / k, low = ok(q.lo) && e < q.lo - 0.5 ? `, less than the guide's ${two(q.lo, q.lb)}` : "";
      return `This step's N in ${k === 1 ? "one application" : `${k} applications`} of ${each(k === 1 ? "" : " each", e)}${dTxt && k > 1 ? `, ${dTxt}` : ""}${low}`;
    };
    /* 2026-12-22: a dose the guide puts on every day or every week of a step's days (every): the N and gallons of each, from the
       step's N and its days */
    const everyTxt = (s, x) => {
      const w = s.when || {}, a = w.cal ? calDays(w.cal) : w.from && w.to ? [daysOf(w.from), daysOf(w.to)] : null, d = !a || !a[0] || !a[1] ? null : w.cal ? a : [a[0][0], a[1][1]];
      if (!d || d[1] < d[0] || late(d[1])) return ""; // an end the heat units reach only next year ("not before winter"): no weeks or days to spread the N over
      const n = d[1] - d[0] + 1, wk = s.dose.every === "week", k = wk ? Math.max(1, Math.round(n / 7)) : n, e = x / k;
      return `${wk ? "Every week, on average" : "Every day,"} about ${UN.as("massArea", e, "lb/ac", 1)}${U32 && U28 ? ` (${gal(e, U32)} ${gU} of UAN 32 or ${gal(e, U28)} of UAN 28)` : ""} for ${k} ${wk ? "weeks" : "days"}`;
    };
    /* the hints under a stage: a point named with it, and what this field or this N changes. How a stage was worked out (V8,
       peak bloom) and days read off a guide's figure are under the How fold, not in the table (the owner, 2026-12-22) */
    const derv = new Map(); // the stages named here that the app worked out, for that fold
    const hint = (s, i) => {
      const h = [];
      // (2026-12-22: the point may be so many days before or after its stage, also.days: Illinois corn's 3 weeks before tasseling)
      if (s.also) { const aw = { stage: s.also.stage, days: s.also.days }, d = daysOf(aw); h.push(`${esc(s.also.words)}${d ? `: ${late(d[0]) ? "not before winter" : `${day(aw)}${fzT(d[1])}`}` : ""}`); }
      const ids = [s.when && s.when.stage, s.when && s.when.by && s.when.by.stage, s.when && s.when.after && s.when.after.stage, s.when && s.when.from && s.when.from.stage, s.when && s.when.to && s.when.to.stage, s.also && s.also.stage].filter(Boolean);
      ids.map(xOf).filter(x => x && x.derived).forEach(x => derv.set(x.id, x));
      /* the guide wants most of the N on by the point named with this step (corn: about V8), but at a small N the pounds it
         holds back for later (corn's about 50 lb for brown silk) leave half or less on by then: said, with the numbers */
      let heldAll = false; // said there that the pounds held back leave this step nothing
      if (s.also && ok(N) && N > 0) {
        const held = P.steps.slice(i + 1).filter(t => ok(t.amount.lb) && !xtra(t.amount)), on = ppLb + amt.slice(0, i + 1).reduce((a, x) => a + (ok(x) ? x : 0), 0);
        if (held.length && on <= N / 2 + 1e-9) {
          const onR = ppR + amtR.slice(0, i + 1).reduce((a, x) => a + (ok(x) ? x : 0), 0);
          const forW = andList(held.map(t => `${bound(t.amount)}${lb(t.amount.lb)} for ${esc(lc(String(t.name).split(":")[0]))}`)); // "about 50 lb/ac for brown silk"
          const byW = (String(s.also.words).match(/\bby (.+)$/) || [])[1] || "then"; // "about V8", from "most N on by about V8"
          heldAll = !(amtR[i] > 0);
          h.push(`At this N, holding back the guide's ${forW} ${!(amtR[i] > 0) ? `leaves nothing for the ${s.via === "sidedress" ? "sidedress" : "step"} and ` : ""}puts only ${fmt(UN.conv("massArea", onR), 0)} of the ${lb(N)} on by ${esc(byW)}, where the guide wants most of it on${ct(s.src)}`);
        }
      }
      /* a step dated after the last stage the guide names for N through the water (LEPA cotton: the figure's days after
         emergence against this field's peak bloom, first flower plus 3 to 4 weeks): said under the step */
      if (s.via === "water" && s.when && s.when.stage && P.last && P.last.stage) {
        const d = daysOf(s.when), e = daysOf({ stage: P.last.stage });
        if (d && e && d[0] > e[1] && !late(d[0])) h.push(`At this field, after ${esc(lc(sgName(P.last.stage)))} (${day({ stage: P.last.stage })}): go by the crop's stage`);
      }
      /* 2026-12-21: a step that takes "the rest", left with nothing at this N by the guide's pounds before and around it
         (North Dakota corn's up to 50 lb preplant and 100 lb at the sidedress, at 150 lb or less); 2026-12-22 (the review's
         fix): whatever way the step goes on, not only through the water (Virginia corn's sidedress, a portion of it through
         the irrigation system, read 0 lb without a word where the 40 lb starter took all of the N) */
      if (s.amount.rest && !heldAll && ok(N) && N > 0 && !(amtR[i] > 0)) {
        const took = [[pp, pp], ...P.steps.map(t => [t, t.amount])].filter(([t, a]) => t !== s && ok(a.lb) && !xtra(a));
        if (took.length) h.push(`At this N, the guide's ${andList(took.map(([t, a]) => `${bound(a)}${lb(a.lb)} (${esc(lc(String(t.name || "before or at planting").split(":")[0]))})`))} ${took.length > 1 ? "take" : "takes"} all of it: nothing is left for this step, where the guide puts the rest of the N${ct(s.src)}`);
      }
      if (s.dose && fgWet(s) && ok(amtR[i]) && amtR[i] > 0) { const t = s.dose.every ? everyTxt(s, amtR[i]) : doseTxt(s.dose, amtR[i], amtLb[i]); if (t) h.push(`${t}${ct(s.dose.src)}`); }
      return h.map(t => `<small class="fp-hint${/^At this (N|field)/.test(t) ? " fp-gfz" : ""}">${t}</small>`).join("");
    };
    /* the lines shown above the table are made before its rows, so that their sources are numbered first, in the order the
       card shows them (2026-12-21, the review's fix: made after the rows, Arizona cotton's say line read [4][3][5] above
       the first row's [1][2]) */
    /* a split the guide gives only above an N rate (minN: Wyoming corn's B-1045, over 175 lb, over 120 on coarse soils): its
       line in view at or below it (2026-12-21), where the lead then gives none through the water (minOn) */
    const minOn = !!(P.minN && ok(N) && N <= P.minN.lb), minP = minOn ? `<p class="fine">${esc(P.minN.text)}${ct(P.minN.src)}</p>` : "";
    // the split passed over for its unless (skip, fgPick): its line, why this one is shown (2026-12-21)
    const unlP = skip && skip.unless.text ? `<p class="fine">${esc(skip.unless.text)}${ct(skip.unless.src)}</p>` : "";
    /* 2026-12-22: a guide's limit on the share of the N through the water (waterCap {share, text, src}: Indiana's and
       Michigan's, the MSU/Purdue handout's under 25% of the N plan unless the system's uniformity is known): a line in view
       where the rows put more through it at this N. Whether it shows, and the percent it gives, are worked out from the
       rows in whole pounds (amtLb, as the dose counts): the share of the season's N in whole pounds (as US units show it)
       that they put through the water, to a tenth of a percent; the line shows where that percent, the one it prints, is
       above the guide's, so that the two never disagree and are the same in either units (the re-check: from the rows as
       shown, Indiana's Purdue split at 160 lb put 40 lb, 25.0%, through the water in US units, no line, but 45 kg/ha, 40.15
       lb, in metric, a line reading 25.1%). The amounts are the lead's and the rows', in the unit on show. The line ends
       with a period (Indiana's and Michigan's texts end without one). A limit in pounds instead (lb through the water, allLb
       in all: Kansas corn on subsurface drip, 160 and 190 lb) shows the line where this N passes either, the same way */
    const wLb = P.steps.reduce((a, s, i) => a + (fgWet(s) && !xtra(s.amount) && ok(amtLb[i]) ? amtLb[i] : 0), 0), nLb = ok(N) ? Math.round(N) : 0;
    const wPct = P.waterCap && nLb > 0 ? Math.round((wLb / nLb) * 1000) / 10 : null; // as pct() prints it
    const wNow = P.steps.reduce((a, s, i) => a + (fgWet(s) && !xtra(s.amount) && ok(amtR[i]) ? amtR[i] : 0), 0);
    const wc = P.waterCap || {};
    /* a limit on all the N counts the N in the irrigation water too, which the Fertilizer tab takes off its N (allInput: that
       credit's input there, Kansas's irrno3): that tab's N worked out again with the input left empty */
    const allN = ok(wc.allLb) && wc.allInput && ok(N) && NS.given && ok(NS.given[wc.allInput]) && RC && RC.crops && RC.crops[crop] ? recipeRun(RC, crop, { ...NS.given, [wc.allInput]: null }).out.N : null;
    const allLb = ok(allN) ? Math.max(nLb, Math.round(allN)) : nLb, overLb = nLb > 0 && ((ok(wc.lb) && wLb > wc.lb) || (ok(wc.allLb) && allLb > wc.allLb));
    const capP = overLb || (ok(wPct) && ok(wc.share) && wPct > wc.share * 100 + 1e-9) ? `<p class="fine">At this N, ${lb(wNow)} of the ${lb(N)} (${pct(wLb / nLb)}) goes through the water${allLb > nLb ? `, and ${lb(allLb)} goes on in all with the irrigation water's N` : ""}: ${esc(P.waterCap.text)}${ct(P.waterCap.src)}${/[.!?]$/.test(P.waterCap.text) ? "" : "."}</p>` : "";
    /* a split for a Fertilizer tab choice that is not the one chosen there: every split of the crop names one and none is
       the tab's (the crop's choiceMiss line: Nebraska sorghum's sands), or the one shown on this card names another */
    const curOf = c => { const ch = chOf(c); return ch ? rChoice(RC, ch) : null; };
    const miss = fgChs(P).filter(c => { const o2 = curOf(c); return !o2 || !fgChIs(c, o2.id); });
    /* 2026-12-21: a choice met by any of its ids names them all ("Mid-season" or "Late-season"); "and its N is worked out
       for that" only where the Fertilizer tab's N reads the choice (Wyoming's soil texture sets only its P) */
    const optL = c => { const ch = chOf(c); return (Array.isArray(c.ids) ? c.ids : [c.id]).map(id => { const o2 = ch && ch.options.find(x => x.id === id); return `“${esc(o2 ? o2.label : id)}”`; }).join(" or "); };
    const nReads = RC && RC.crops && RC.crops[crop] ? readsOf(RC, crop, "N") : null;
    // none of the crop's splits is for the choice on the Fertilizer tab (the crop's choiceMiss line): the split shown is for reference only
    const refOnly = miss.length > 0 && pats.every(p => fgChs(p).length) && !pats.some(byCh) && !!FC.choiceMiss;
    const missP = !miss.length ? "" : refOnly
      ? `<p class="fine">${esc(FC.choiceMiss.text).replace("{opt}", esc((curOf(fgChs(P)[0]) || {}).label || ""))}${ct(FC.choiceMiss.src)}</p>`
      : `<p class="fine">This split is the guide's for ${andList(miss.map(optL))}; on <button type="button" class="link" data-goto="fertilizer" data-fp-jump="fpTest">the Fertilizer tab</button> ${andList(miss.map(c => { const ch = chOf(c), o2 = curOf(c); return `${esc(labelFor(ch, crop))} is “${esc(o2 ? o2.label : "")}”`; }))}${!nReads || miss.some(c => nReads.has(c.key)) ? ", and its N is worked out for that" : ""}.</p>`;
    const lbSteps = P.steps.filter(s => ok(s.amount.lb) && !xtra(s.amount));
    const ppHint = pp.rest && ok(N) && N > 0 && !(ppR > 0) && lbSteps.length ? `<small class="fp-hint fp-gfz">At this N, the guide's ${andList(lbSteps.map(t => `${bound(t.amount)}${lb(t.amount.lb)} later on (${esc(lc(String(t.name).split(":")[0]))})`))} ${lbSteps.length > 1 ? "take" : "takes"} all of it: nothing is left for planting, where the guide puts the rest of the N${ct(pp.src)}</small>` : "";
    /* how a row's N goes on, under its name (2026-12-21: "either", side-dressed or through the water, Arizona's 1991 guide,
       with its gallons; "part", a portion through the water, no share given, Georgia's cotton; "not", not through the water,
       the way not named; the preplant row's own via, Utah's grass, the guide not saying how its early spring N goes on) */
    const viaT = via => (via === "water" ? "" : via === "either" ? "the guide names both ways: side-dressed or through the water" : via === "sidedress" ? "a sidedress, not through the water" : via === "unsaid" ? "the guide does not say whether through the water" : via === "part" ? "a portion may go through the irrigation water (the guide gives no share)" : "not through the water");
    const pw = HAY.has(crop) ? "green-up" : "planting"; // a hay crop's season starts at green-up (the planting date's box), not planting
    /* the preplant row's date: the planting date's box (green-up for a hay crop), or with when {none: words} those words, as a
       step's (2026-12-21, the re-check's fix: Utah grass's early spring N, which the guides do not date, read "green-up, 22
       May", the plan's green-up at this place's typical last spring freeze; Arizona's new seeding, planted on no date the
       plan has, read green-up) */
    const ppD = pp.when && pp.when.none ? `not dated: ${esc(pp.when.none)}` : o.p0 !== null && o.p0 !== undefined ? `${pw}, ${dl(o.p0)}` : pw;
    /* the row at planting with an N credit taken off it (crN): its N, or none, and in its hint the N before the credit and
       the credit, as the lead shows the N (the first rounded in the unit on show, the credit its difference from the lead's
       N, so that the one less the other is the lead's N in either units); what they are is under the How fold */
    const n0R = r1(N0), crR = crN > 0 ? n0R - r1(N) : 0;
    const crCell = () => {
      const t = N0 * pp.share > crN ? `${frac(pp.share)} of ${lb(n0R)}, less ${cr.name} (${lb(crR)})` : `${cr.name} (${lb(crR)}) covers this share (${frac(pp.share)} of ${lb(n0R)})`;
      return `${ppR > 0 ? `${bound(pp)}${lbN(ppR)}` : "none"}<small class="fp-hint">${esc(t)}${ct(cr.src)}</small>`;
    };
    const ppNo = pp.share === 0 || (crN > 0 && !(ppR > 0)); // no N at planting (none in the split, or the credit covers it): no way for it to go on
    const rows = [`<tr><td>${esc(pp.name || "Before or at planting")}${ct(pp.src)}${ppNo ? "" : `<small class="fp-hint">${viaT(pp.via)}</small>`}${ppHint}</td><td>${ppD}</td><td>${crN > 0 ? crCell() : nCell(ppR, pp, ppLb)}</td><td>—</td></tr>`]
      .concat(P.steps.map((s, i) => {
        const w = fgWet(s), vt = s.viaText ? esc(s.viaText) : viaT(s.via); // viaText (2026-12-22): the ways as the guide names them (Louisiana's urea flown on, UAN as a surface treatment or through the pivot; whatever the source, preferably placed near the plant base (Y-drops), if possible)
        return `<tr><td>${esc(s.name)}${ct(s.src)}${vt ? `<small class="fp-hint">${vt}</small>` : ""}${hint(s, i)}</td><td>${when(s.when)}</td><td>${nCell(amtR[i], s.amount, amt[i])}</td><td>${w ? gal2(amtR[i]) : "—"}</td></tr>`;
      })).join("");
    const table = `<div class="fp-scroll"><table class="fp-y fp-fg"><thead><tr><th>Stage</th><th>Date here</th><th>N <small>(${esc(UN.sym("massArea"))}), share</small></th><th>${U32 && U28 ? "UAN 32 or 28" : esc((U32 || U28 || { name: "UAN" }).name)} <small>(${gU})</small></th></tr></thead><tbody>${rows}</tbody></table></div>`;
    // the lead: the season's N and what goes through the water (the rows' sums, pounds and gallons as the rows show them);
    // "or more/less" only where the water takes "the rest"
    const viaW = P.steps.map((s, i) => (fgWet(s) && !xtra(s.amount) ? amtR[i] : null)), wSum = viaW.reduce((a, x) => a + (ok(x) ? x : 0), 0);
    const xW = P.steps.map((s, i) => (fgWet(s) && xtra(s.amount) ? amtR[i] : null)), xSum = xW.reduce((a, x) => a + (ok(x) ? x : 0), 0);
    // 2026-12-21: an optional dose the guide does not say goes through the water (North Dakota corn's 20-30 lb after pollination): named, no gallons
    const xU = P.steps.map((s, i) => (!fgWet(s) && xtra(s.amount) ? amtR[i] : null)), xuSum = xU.reduce((a, x) => a + (ok(x) ? x : 0), 0);
    const galSum = (U, L = viaW) => fmt(L.reduce((a, x) => a + (ok(x) && x > 0 ? galN(x, U) : 0), 0), m ? 0 : 1);
    const xFirst = (P.steps.find(s => fgWet(s) && xtra(s.amount)) || {}).amount, xuFirst = (P.steps.find(s => !fgWet(s) && xtra(s.amount)) || {}).amount;
    /* not offered where the split is shown for reference only (refOnly, 2026-12-22, the review's fix: Delaware's double-cropped
       soybeans read "the guide's optional N through the water: up to 30 lb/ac" above the line saying that its split is for
       full-season soybeans; the lead gives none of the guide's pounds at minN's N either) */
    const xLead = refOnly ? "" : (xSum > 0 ? ` On top of the Fertilizer tab's N, the guide's optional N through the water: <b>${bound(xFirst)}${lb(xSum)}</b>${an(xFirst)}${U32 && U28 ? `, about ${galSum(U32, xW)} ${gU} of UAN 32 or ${galSum(U28, xW)} ${gU} of UAN 28${xFirst.each ? " each" : ""}` : ""} (below).` : "")
      + (xuSum > 0 ? ` On top of the Fertilizer tab's N${xSum > 0 ? " too" : ""}, the guide's optional N in a way it does not name: <b>${bound(xuFirst)}${lb(xuSum)}</b>${an(xuFirst)} (below).` : "");
    /* no N through the water in the split, but a step whose method the guide does not name (Nebraska's wheat at jointing,
       sorghum after 1 ft; steps, plural: Utah's grass, 2026-12-21), or a step of which the guide lets a portion go through
       the water without a share ("part": Georgia's cotton, 2026-12-21) */
    const unsN = P.steps.filter((s, i) => s.via === "unsaid" && !xtra(s.amount) && amtR[i] > 0).length + (pp.via === "unsaid" && ppR > 0 ? 1 : 0);
    const partN = P.steps.filter((s, i) => s.via === "part" && !xtra(s.amount) && amtR[i] > 0).length;
    /* 2026-12-22: a step through the water whose amount the guide does not give (none: Alabama corn's small doses through an
       irrigation system after R1) is not "none the guide names" */
    const noneN = P.steps.filter(s => fgWet(s) && s.amount.none && !xtra(s.amount)).length;
    const unsaidN = wSum <= 0 && unsN + partN + noneN > 0, steps = k => (k > 1 ? "steps" : "step");
    const unsaidT = partN ? `Through the water: <b>a portion</b> of the ${steps(partN)} marked so below, which the guide does not size${unsN ? `; it does not say whether the other ${steps(unsN)} marked so ${unsN > 1 ? "go" : "goes"} through the water` : ""}.`
      : noneN ? `Through the water: <b>an amount the guide does not give</b> (“${andList(P.steps.filter(s => fgWet(s) && s.amount.none && !xtra(s.amount)).map(s => esc(String(s.name).split(":")[0])))}”, below)${unsN ? `; for the other ${steps(unsN)} it does not say whether the N goes through the water` : ""}.`
      : `Through the water: <b>none the guide names</b> (it does not say whether the ${steps(unsN)} marked so below ${unsN > 1 ? "go" : "goes"} through the water).`;
    const restW = P.steps.some(s => s.amount.rest && fgWet(s)), eitherW = P.steps.some((s, i) => s.via === "either" && amtR[i] > 0);
    const eitherX = P.steps.some((s, i) => s.via === "either" && amtR[i] > 0 && s.viaText); // the other way named as the guide names it (viaText, 2026-12-22): not always a side-dress
    /* some of the N through the water only and some either way (2026-12-22, the review's fix: North Carolina's and Virginia's
       fertigation program, V6 side-dressed or through the water, V10 through the water only, read "Through the water or
       side-dressed (the guide names both ways)" for the whole of it): the lead says which part may go on the other way */
    const eithI = P.steps.map((s, i) => (s.via === "either" && !xtra(s.amount) && amtR[i] > 0 ? i : -1)).filter(i => i >= 0), eSum = eithI.reduce((a, i) => a + amtR[i], 0);
    const mixW = eithI.length > 0 && P.steps.some((s, i) => s.via === "water" && !xtra(s.amount) && amtR[i] > 0);
    const mixT = mixW ? `; ${lb(eSum)} of it (the ${steps(eithI.length)} marked so below) may ${eitherX ? "go on another way the guide names" : "be side-dressed"} instead` : "";
    /* "none of the season's N" in the lead, not "0 lb/ac" (2026-12-22, the review's fix): the split has no step that puts
       part of the season's N through the water (Wisconsin's loamy-soil potato, all of it at planting; Minnesota's early
       potatoes, side-dressed), or at this N only the guide's optional N on top of it goes through the water, its line
       following; a split whose steps through the water are left with nothing at a small N keeps its 0, the rows' hints
       saying why (North Dakota corn at 150 lb or less) */
    const noneW = wSum <= 0 && (xSum > 0 || !P.steps.some(s => fgWet(s) && !xtra(s.amount)));
    // your own revised values that the Fertilizer tab's N reads (the yield goal, the lab's line, the credits, a state guide's numbers)
    const revN = marksOf([...K_TEST, ...K_FERT].filter(k => k !== "lime" && k !== "advice")).some(x => x.mine);
    v.fgRevN = !!(revN && ok(N) && N > 0); // marked in the lead below: the bar's count on this tab takes them (drawRevBar)
    const toFert = `<button type="button" class="link" data-goto="fertilizer" data-fp-jump="fpFert">the Fertilizer tab's</button>`;
    // with a preplant from the Fertilizer tab's own line (pp.tab, Arizona), the season's N is that and the in-season N the steps split
    const tabT = pp.tab && ok(tabN) ? `: ${lb(tabN)} before planting and ${lb(N)} in season` : "";
    /* the season's N in bold; with the tab's own preplant N, the sum of its two parts as they are shown, each rounded in the
       unit on show as the rows are, so that it is their sum and the rows' (2026-12-21, the review's fix: in metric 134.5
       kg/ha read 135 above parts and rows of 11 and 123) */
    const seasonN = tabT ? lb(UN.back("massArea", Math.round(UN.conv("massArea", N)) + Math.round(UN.conv("massArea", tabN)))) : lb(N);
    /* at or below the N rate the guide's split starts at (minN), none through the water: the rows are its split, shown for
       reference (2026-12-21, the re-check's fix: Wyoming corn at 100 lb read "Through the water: 50 lb/ac" under the line
       saying that the guide gives no split at this N) */
    const minT = minOn ? `Through the water: <b>none the guide gives at this N</b> (the rows below are its split for over ${lb(P.minN.lb)}, for reference).` : "";
    /* no N figure on the Fertilizer tab: a link to it, with its nitrogen line's own words where it gives them (NS.why;
       2026-12-21, the review's fix: New Mexico's potato at Farmington, "needs the expected tuber yield", had no hint) */
    const toTest = `<button type="button" class="link" data-goto="fertilizer" data-fp-jump="fpTest">The Fertilizer tab</button>`;
    const lead0 = !ok(N) ? `${toTest} gives no N figure for ${esc(cropShort(crop).toLowerCase())} here${NS && NS.why ? ` (its nitrogen line: “${NS.why}”)` : ""}, so the guide's shares are given without pounds.`
      : N <= 0 ? `The Fertilizer tab's answer needs no N ${P.input ? "after your test" : pp.tab ? "in season" : "this season"} here${pp.tab && tabN > 0 ? ` (before planting it gives ${lb(tabN)})` : ""}${xLead ? "." : ", so there is none to put through the water."}`
      : `${P.nWord ? esc(P.nWord) : "The season's N"}: <b>${seasonN}</b> (${toFert} answer, after its credits${tabT}${revN ? `, with your <span class="fp-rvd">revised</span> values` : ""}${NS.notCounted ? "; the irrigation water's nitrate is not counted: see the Fertilizer tab" : NS.wait ? "; the irrigation water's nitrate credit is still waiting for the typical irrigation" : ""}). ${minOn ? minT : unsaidN ? unsaidT : `${eitherW && !mixW ? (eitherX ? "Through the water or another way the guide names" : "Through the water or side-dressed (the guide names both ways)") : "Through the water"}: <b>${noneW ? "none of the season's N" : lb(wSum)}</b>${U32 && U28 && wSum > 0 ? `, about ${galSum(U32)} ${gU} of UAN 32 or ${galSum(U28)} ${gU} of UAN 28` : ""}${mixT}${restW && pp.most ? ", or more with less preplant N" : restW && pp.least ? ", or less with more N at planting" : ""}.`}`;
    /* the usual case, some of the N through the water by a split that is this field's: a headline card, as the other tabs have
       (2026-12-22, the design round: this tab opened with a grey paragraph), brown with a soil test and maroon without, as
       the Fertilizer tab's. Each clause of the lead above is a sentence of its own there; the other leads stay a line in the
       card. Its line is the one at the top of the panel too (drawAns) */
    const usual = ok(N) && N > 0 && wSum > 0 && !minOn && !refOnly;
    const seasonU = tabT ? Math.round(UN.conv("massArea", N)) + Math.round(UN.conv("massArea", tabN)) : null, seasonT = seasonU === null ? lbN(N) : fmt(seasonU, 0); // the season's N as seasonN, the number alone
    v.ans.fertig = usual ? `${lbN(wSum)} of ${seasonT} ${UN.sym("massArea")} N through the water` : null;
    const hero = !usual ? "" : `<div class="risk-card fp-hero f${NS.tested ? 1 : 2}"><div class="eyebrow">N through the water for ${esc(cropShort(crop).toLowerCase())}</div><div class="risk-level">${lbN(wSum)} of ${seasonT} <small>${esc(UN.sym("massArea"))}</small></div><p class="risk-text" data-nofold>${[
      U32 && U28 ? `About ${galSum(U32)} ${gU} of UAN 32, or ${galSum(U28)} of UAN 28.` : "",
      mixW ? `${lb(eSum)} of it (the ${steps(eithI.length)} marked so below) may ${eitherX ? "go on another way the guide names" : "be side-dressed"} instead.` : eitherW ? `The guide names ${eitherX ? "another way too: marked below" : "both ways: through the water or side-dressed"}.` : "",
      restW && pp.most ? "More goes through the water with less preplant N." : restW && pp.least ? "Less goes through the water with more N at planting." : "",
      `${P.nWord ? `${esc(P.nWord)}, ${seasonN},` : `The ${seasonN}`} is ${toFert} answer, after its credits${tabT}${revN ? `, with your <span class="fp-rvd">revised</span> values` : ""}.`,
      NS.notCounted ? "The irrigation water's nitrate is not counted: see the Fertilizer tab." : NS.wait ? "The irrigation water's nitrate credit is still waiting for the typical irrigation." : ""].filter(Boolean).join(" ")}${xLead}</p></div>`;
    const lead = usual ? "" : lead0 + xLead;
    /* the Fertilizer tab's N worked out for a timing or method the split does not follow (Kansas's "How the N goes on",
       Nebraska's "When the corn N goes on"): the crop's nChoice names the option for N split through the water (unless: not
       where another choice has that option, Nebraska's coarse soils); a line in view with a button that makes the choice
       (2026-12-22: it sent the reader to a list on another tab) */
    const nc = FC.nChoice, ncCh = nc && chOf(nc), ncOn = ncCh && (!ncCh.crops || ncCh.crops.includes(crop)) ? rChoice(RC, ncCh) : null;
    const ncWant = ncOn ? ncCh.options.find(x => x.id === nc.id) : null, ncUn = nc && nc.unless ? chOf(nc.unless) : null;
    /* 2026-12-22: also for a split whose in-season N the guide does not say goes through the water (Kentucky corn's delayed
       N, "unsaid"), and not for a split for an input (P.input: the N is the test's, whatever the timing chosen) */
    const nChP = ncWant && ncOn.id !== nc.id && !(ncUn && rChoice(RC, ncUn).id === nc.unless.id) && !P.input && ok(N) && N > 0 && (wSum > 0 || unsN + partN > 0)
      ? `<p class="fine">This N is worked out for “${esc(ncOn.label)}”.</p>${setBtn(`c:${ncCh.key}`, nc.id, `Use “${esc(ncWant.label)}” instead`, ` title="${esc(labelFor(ncCh, crop))}, on the Fertilizer tab"`)}` : "";
    const nChU = ncUn && nc.unless.text && ncOn && rChoice(RC, ncUn).id === nc.unless.id && !P.input && ok(N) && N > 0 && (wSum > 0 || unsN + partN > 0) ? `<p class="fine">${esc(nc.unless.text)}${ct(nc.unless.src)}</p>` : "";
    // the choices: the guide's split (a crop with more than one), the season and the hybrid (the Irrigation tab's Crop stages part's own: data-fp-g)
    const sel = (attr, label, opts, on) => `<label>${label}<select ${attr}>${opts.map(([val, t]) => `<option value="${esc(String(val))}" ${String(val) === String(on) ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>`;
    const hay = HAY.has(crop), word = hay ? "Green-up" : "Planted";
    /* the season is the plan's (S.gSeason, the Irrigation tab's Crop stages too), so its list is on each split with a date
       that follows it: by the stages, by the calendar or by days after planting (2026-12-22, the review's fix: a potato
       split dated by days after planting took the season chosen for another crop and had no list to see or change it);
       "normals only" only where the dates are worked out from them */
    const seasons = [["now", `${word} ${Wd.dayLabel(o.sd.now)}${o.sd.now < Wd.today() - 1 ? ": this season" : ""}`], ["next", `${word} ${Wd.dayLabel(o.sd.next)}: next season${useD ? ", normals only" : ""}`]];
    const gU2 = UN.gddF ? "°F" : "°C", gTxt = x => fmt(Math.round(gU2 === "°F" ? x : (x * 5) / 9), 0);
    const crm = g => (ch && ch.crm ? ` (about ${Math.round((g - ch.crm[1]) / ch.crm[0])} CRM)` : "");
    const choices = [pats.length > 1 ? sel('data-fp-fg="pat"', "The guide's split", pats.map(p => [p.id, p.name]), P.id) : "",
      useD || fgCal(P) || fgPlant(P) ? sel('data-fp-g="season"', "Season (target planting date above)", seasons, S.gSeason === "next" ? "next" : "now") : "",
      useD && ch ? (ch.kind === "scale" ? sel('data-fp-g="opt"', ch.label, ch.opts.map(g => [g, `${gTxt(g)} GDD ${gU2}${crm(g)}`]), opt) : sel('data-fp-g="opt"', ch.label, ch.opts.map(x => [x.id, x.label]), opt)) : ""].filter(Boolean);
    // the last stage, the points within a window (corn's V15 and tasseling), the systems
    const L = P.last || {}, lastD = L.cal ? calW([L.cal, L.cal]) : L.plant ? plantW(L.plant) : L.stage && useD ? one({ stage: L.stage }) : "", lx = L.stage ? xOf(L.stage) : null;
    const hAt = lastD.indexOf('<small class="fp-hint'), lastT = hAt < 0 ? lastD : lastD.slice(0, hAt), lastH = hAt < 0 ? "" : lastD.slice(hAt); // the freeze's line after the sentence
    const lastP = `<p class="fine"><b>Last N through the water:</b> ${esc(L.name || "as the guide says")}${ct(L.src)}${lastT ? `, ${lastT}` : ""}${lx && lx.derived && lastD ? ` <small>(${esc(lx.derived)}: worked out here${ct(lx.src)})</small>` : ""}.${lastH}</p>`;
    const within = P.steps.filter(s => s.within && R).flatMap(s => s.within.map(id => {
      const x = xOf(id), d = daysOf({ stage: id });
      return x && d ? `${esc(lc(x.name))} ${late(d[0]) ? "not before winter" : `about ${day({ stage: id })}${fzT(d[1])}`}${ct(x.src)}${x.note ? ` (${esc(x.note)})` : ""}` : "";
    }).filter(Boolean));
    const withinP = within.length ? `<p class="fine">Within that window this field reaches ${andList(within)}.</p>` : "";
    /* the systems, cited to the source that names them (sysSrc); the guides' notes on what was not found, for the crops they
       name. 2026-12-21 (the review's fix): a split on show that is not written for the system chosen, where another of the
       crop's splits is (one chosen on the card: Georgia corn's pivot split on drip), says so and names that one; a split for
       another Fertilizer tab choice is not named, and the split on show is said not to be written for the system (2026-12-21,
       the re-check: Arizona's new-seeding split, for sprinklers too, is not the one for an established stand on them) */
    const forSys = pats.filter(p => p !== P && (p.sys || []).includes(S.sys) && (!fgChs(p).length || byCh(p)));
    const notP = (P.sys || []).length > 0 && !P.sys.includes(S.sys), offP = notP && forSys.length > 0;
    const sysW = !sysName ? "" : !fits ? ` Your irrigation system (under 2. Water), ${esc(lc(sysName))}, is not one the guides here write a split for.`
      : offP ? ` Your irrigation system (under 2. Water), ${esc(lc(sysName))}, is not one this split is written for: the guides' ${forSys.length > 1 ? "splits" : "split"} for it ${forSys.length > 1 ? "are" : "is"} ${andList(forSys.map(p => `“${esc(p.name)}”`))} (The guide's split, below).`
      : notP ? ` Your irrigation system (under 2. Water), ${esc(lc(sysName))}, is not one this split is written for.` : "";
    // a system the split on show is not written for is said above the table; the rest of the Systems line is in the How fold
    const sysV = sysW ? `<p class="fine">${sysW.trim()}</p>${fits ? "" : sysBtn()}` : "";
    const sysP = `<p class="fine"><b>Systems:</b> this split is for ${esc(P.systems || "the systems the guide names")}${ct(P.sysSrc || (P.preplant && P.preplant.src))}.${nfFor(true)}</p>`;
    const galP = galF(); // made here: its sources are numbered after the lines above it
    const dervP = [...derv.values()].filter(x => !(lx && lx.id === x.id && lastD)).map(x => `<p class="fine">${esc(x.name)}: ${esc(x.derived)} (worked out here)${ct(x.src)}.</p>`).join("");
    // the N credit's line (preplant nCredit): under the How fold, only while the Fertilizer tab takes a credit off the N (crN)
    const sayP = (P.say || []).map(t => `<p class="fine">${esc(t.text)}${ct(t.src)}</p>`).join(""), crP = crN > 0 ? `<p class="fine">${esc(cr.text)}${ct(cr.src)}</p>` : "", sayS = sayF();
    /* under the fold: the guide's words for each step, its notes, how the dates are worked out, the caution; with the
       Fertilizer tab's own preplant N (pp.tab, Arizona), the shares are of the in-season N (2026-12-21, the review's fix) */
    const how = ["The stages have the guide's own names; a percent under a row's N is its share of the season's N unless it says of what.", P.preplant && P.preplant.text ? `${esc(P.preplant.text)}${ct(P.preplant.src)}` : "",
      ...P.steps.filter(s => s.text).map(s => `${esc(s.text)}${ct(s.src)}`),
      ...(P.notes || []).map(t => `${esc(t.text)}${ct(t.src)}`),
      ok(N) && N > 0 ? (pp.tab ? "Each step's N after the first is the in-season N times the guide's share; a step the guide gives in pounds takes them from what is left, and “the rest” is what is left after the others, at the shares shown. Each is rounded so that the rows after the first add up to the in-season N."
        : aft ? "The N before or at planting comes first; each step after it takes the guide's share of the N left after planting, a step the guide gives in pounds takes them from what is left, and “the rest” is what is left after the others, at the shares shown. Each is rounded so that the rows add up to the season's N."
        : crN > 0 ? `The N at planting is the guide's share of the N before ${esc(cr.name)}, ${lb(n0R)} (the Fertilizer tab's N worked out again with “${esc(labelFor((RC.inputs || []).find(x => x.key === cr.input) || {}, crop))}” left empty), less that credit, ${lb(crR)} (the difference from the season's N); none where the credit is at least that share. A step the guide gives in pounds takes them from what is left, and “the rest” is what is left after the others, at the shares shown. Each is rounded so that the rows add up to the season's N.`
        : `Each step's N is ${P.input ? "the N above" : "the season's N"} times the guide's share; a step the guide gives in pounds takes them from what is left, and “the rest” is what is left after the others, at the shares shown. Each is rounded so that the rows add up to ${P.input ? "it" : "the season's N"}.`) : "",
      capHit.size ? "A share the guide holds to a most for one of the Fertilizer tab's choices is held to it (said in its row), and “the rest” takes what that leaves." : "",
      P.steps.some(s => s.when && s.when.plant) || L.plant ? `A step the guide times by days after planting is dated from this plan's planting date (${o.p0 !== null && o.p0 !== undefined ? dl(o.p0) : "the planting date's box"}) by the calendar, as the guide counts them: no heat units.` : "",
      fgCal(P) ? "A step the guide gives by the calendar is shown on the guide's own days, whatever the planting date." : "",
      // 2026-12-22 (the owner's clean card): why a step is not dated is said here, once, not beside each date in the table
      (pp.when && pp.when.none) || P.steps.some(s => s.when && s.when.none) ? "A step marked “not dated” goes by the stage, height, test or time of year its words name: this app has no heat units to date it by." : "",
      pp.tab ? "The first row is the Fertilizer tab's own N before planting, as that tab gives it apart from its in-season N; the rows after it split the in-season N." : "",
      A.some(xtra) ? "A step marked “the guide's own, on top of the season's N” is an optional dose the guide gives in pounds beside its rate: it is not part of the Fertilizer tab's N." : "",
      P.steps.some(s => fgWet(s) && s.dose) ? "The number of applications, and the N and gallons in each, are worked out here from the guide's amounts and this step's N." : "",
      useD ? `Dates: the crop stage table's heat units from ${hay ? "green-up" : "planting"}, as on the Irrigation tab's Crop stages part (the same season${ch ? ` and ${esc(String(ch.label || "maturity").replace(/\s*\(.*\)\s*$/, "").toLowerCase())}` : ""})${Cs.cite("gddStages")}: ${o.needWx && !o.wErr && o.W ? "this season's daily highs and lows to the latest day out, then " : ""}the 1991–2020 normal highs and lows here.` : "",
      fzDay !== null ? `A stage expected after this place's typical first fall freeze (${md(fzDay)}, from the 30 seasons of weather under Your field) is marked, and one the heat units reach only next year reads "not before winter", as on the Irrigation tab: a freeze would likely end the season first.` : "",
      ...(useD ? xs.filter(x => x.others && P.steps.some(s => (s.within || []).includes(x.id))) : []).map(x => `${esc(x.name)}: the app uses Ohio State's ${fmt(x.gdd, 0)} GDD °F for a 2,650 GDD °F hybrid, stretched with the hybrid as the table's other corn stages${ct(x.src)}; other guides give other values${Cs.cite(x.others)} (another state's guides).`)].filter(Boolean);
    const caution = `<p class="fine fp-gwarn"><b>A guide, not a prescription.</b> ${useD ? "Heat units count only the air's warmth: check" : "Check"} the crop's stage in the field before each injection, and calibrate the injector to the system's flow and the field's acres.</p>`;
    const ruleS = ruleF(); // the rules' fold is shown under the How fold, so it is made after it: the sources are numbered as shown
    /* what could not be read, as the Irrigation tab's Crop stages part says it: the crop stage table or the normals (no
       dates), this season's days (every date from the normals, so none "reached") or, with the season's days read, the
       normals (the stages after the last day read not dated) */
    const eTxt = whyTxt, srcW = WX_SRC[o.src] ? ` from ${esc(WX_SRC[o.src])}` : "";
    const err = o.gErr ? `<p class="fine">The crop stage table could not be read just now (${eTxt(o.gErr)}), so the stages are not dated. ${RETRY}</p>`
      : o.nErr && !R ? `<p class="fine">The 1991–2020 normals could not be read (${eTxt(o.nErr)}), so the stages are not dated just now. ${RETRY}</p>`
      : R && o.wErr ? `<p class="fine">This season's days could not be read${srcW} (${eTxt(o.wErr)}): every date below is expected from the normals instead. ${RETRY}</p>`
      : R && o.nErr ? `<p class="fine">The 1991–2020 normals could not be read (${eTxt(o.nErr)}), so stages after ${last !== null ? dl(last) : "the last day read"} cannot be dated. ${RETRY}</p>` : "";
    return `${hero}<div class="card" id="fpFertigCard">${o.head}
      ${lead ? `<p class="fp-say" data-nofold>${lead}</p>` : ""}${minP}${unlP}${capP}${nChP}${nChU}${missP}${sysV}${err}
      ${choices.length ? `<div class="fp-row">${choices.join("")}</div>` : ""}
      ${table}
      <details class="fp-more fp-fold" ${keep("fgHow")}><summary>How the guide splits it: dates, systems, gallons</summary>${lastP}${withinP}${sysP}${galP}${dervP}${sayP}${crP}${sayS}${how.map(t => `<p class="fine">${t}</p>`).join("")}${caution}</details>
      ${ruleS}
      ${Cs.list()}</div>`;
  }
  /* a button of the card that makes a choice for the reader (data-fp-set: a Fertilizer tab choice, "c:<key>", or "sys", the
     irrigation system under 2. Water; 2026-12-22): it sets that list and sends its change, so all that a change there does is
     done; then the new answer is shown, with the focus on the card's heading, once it is drawn again (fgRun) */
  let fgRun = null;
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("button[data-fp-set]");
    if (!b || !view || !view.el.contains(b)) return;
    const k = b.dataset.fpSet, s = [...view.el.querySelectorAll(k === "sys" ? '#fpChoose select[data-fp="sys"]' : "#fpTest select[data-fp-f]")].find(x => k === "sys" || x.dataset.fpF === k);
    if (!s) return;
    s.value = b.dataset.fpVal;
    if (s.value !== b.dataset.fpVal) return;
    s.dispatchEvent(new Event("change", { bubbles: true }));
    Promise.resolve(fgRun).then(() => {
      const box = view && view.el.querySelector("#fpFertig");
      if (box && WG.util.focusHead(box)) box.scrollIntoView({ block: "start" }); // the new answer at the top of the panel
    });
  });
  // the guide's split chosen for the crop (this visit only)
  document.addEventListener("change", e => {
    const t = e.target.closest && e.target.closest('select[data-fp-fg="pat"]');
    if (!t || !view || !view.el.contains(t)) return;
    FG_PAT[`${view.here.st}|${S.crop}`] = t.value;
    drawFertig().then(() => { const s = view && view.el.querySelector('#fpFertig select[data-fp-fg="pat"]'); if (s) s.focus(); });
  });

  /* ---------- fertilizer from a soil test (Texas: Texas A&M AgriLife's soil lab, SWFTL) ----------
     The lab's Soil Fertility Recommendation Calculator (2023; the same lines as its 2012 printed tables, with 0 at and
     above the critical level), from data/fieldplan/TX/swftl.json (tools/build_swftl.py):
       N = n0 − nSlope × 2 × nitrate-N (ppm, 0–6 in);  P2O5 = p0 − pSlope × P (ppm, Mehlich III);  K2O = k0 − kSlope × K;
     each 0 at or above its critical level and rounded down to 5 lb. Cotton N: AgriLife's Cotton N Calculator, 50 lb N a
     bale less 2 × nitrate (0–6 in), the deepest layer sampled (6–12 in × 2, 6–18 in × 4, 6–24 in × 6) and the
     irrigation water's nitrate (ppm × 0.23 × inches). The crop's row: the yield goal's (the nearest goal, or the range
     holding it), with the crop's own choices (wheat grazed or not, rice height, alfalfa stand, bermudagrass cuttings). */
  /* has: "I have a soil test" on; a first visit starts at none (2026-12-22: 8 to 13 empty boxes stood before the answer; with
     nothing typed both give the same rates), a choice made is kept on this device */
  const F = { has: mem.ftHas === true, method: "m3", wheat: "grain", rice: "medium", alf: "est", potato: "early", perCut: 2, deep: "6-24", v: {}, tok: null };
  const fv = k => { const x = F.v[k]; return x === "" || x === undefined || x === null || !Number.isFinite(+x) ? null : +x; };
  const floor5 = x => Math.max(0, Math.floor(x / 5 + 1e-9) * 5);
  // BU_LB (lb a bushel) and GOAL_UNIT (the unit of a crop's yield goal in the lab's rows): params.json cropUnits
  // a yield in one unit to the lab's: bu ↔ lb by the crop's bushel weight, lint lb to 480 lb bales, tons to lb,
  // hundredweight (cwt, potatoes) to 100 lb
  // the unit of a crop's yield goal: Texas's lab rows, else the state recipe's own (null: no goal)
  const goalUnitOf = (crop, here) => (here && here.fert ? GOAL_UNIT[crop] : here && here.recipe && here.recipe.crops && here.recipe.crops[crop] ? here.recipe.crops[crop].goalUnit || null : GOAL_UNIT[crop]);
  function toGoal(crop, v, unit, want = GOAL_UNIT[crop]) {
    if (!ok(v)) return null;
    const u = String(unit || "").toLowerCase();
    if (!want) return null;
    const lb = /bale/.test(u) ? v * 480 : /\bcwt/.test(u) ? v * 100 : /\bbu/.test(u) ? (BU_LB[crop] ? v * BU_LB[crop] : null) : /ton/.test(u) ? v * 2000 : /\blb|lbs/.test(u) ? v : /aum/.test(u) ? null : null;
    if (lb === null) return null;
    return want === "bu/A" ? (BU_LB[crop] ? lb / BU_LB[crop] : null) : want === "cwt/A" ? lb / 100 : want === "bales/A" ? lb / 480 : want === "lb/A" ? lb : want === "t/A a cutting" ? lb / 2000 / cutsNow() : lb / 2000;
  }
  /* a goal in cwt/A (potatoes) also in t/ha when the app shows mass per area in kg/ha (the metric units):
     1 cwt/ac = 100 lb × 1.12085 kg/ha per lb/ac = 112.085 kg/ha = 0.11209 t/ha; "" otherwise */
  const goalAlt = (x, unit) => (unit === "cwt/A" && ok(x) && UN.sym("massArea") === "kg/ha" ? ` (${fmt(x * 0.112085, 1)} t/ha)` : "");
  // the default yield goal: this soil's (soil survey) or NASS's, dryland or irrigated as chosen, in the goal's unit
  function goalDefault(crop, here, soil) {
    const want = goalUnitOf(crop, here);
    if (!want) return null;
    // bermudagrass hay in Texas: NASS's hay yields take in unfertilized meadows, and the soil survey's are AUM: the lab's 2 t a cutting
    if (crop === "bermuda" && here && here.fert) return { g: 2, from: "the lab's middle row (2 t a cutting)" };
    const rnd = g => (crop === "cotton" || crop === "bermuda" || crop === "alfalfa" ? Math.round(g * 10) / 10 : Math.round(g));
    // a state guide's own yield for the soil map unit at the point (NC's RYE), the goal its rates are built on
    const mu = muYield(here, crop), mg = mu ? toGoal(crop, mu.g, mu.unit, want) : null;
    if (ok(mg) && mg > 0) return { g: Math.round(mg * 100) / 100, from: mu.label, mu }; // as the guide's table gives it (N = goal x its factor)
    /* [label, dryland, irrigated, all fields, unit]. Potato: the soil survey's "Irish potatoes" yields are as old as the
       survey (often decades) and far below today's (Bingham County, Idaho: 220 cwt/ac irrigated on Hayeston, NASS 409 for
       all fields), so its goal starts from NASS's figures (the survey's stay in the yields table); your own yields count */
    const rows = yieldsHere(crop, here, soil).filter(r => crop !== "potato" || !/^This soil \(soil survey/.test(r[0]) || !!(liveRev("soilYield") || {})[crop]);
    // the plan's own water (rice is always irrigated) from the nearest row that has it, before any all-fields average
    for (const all of [false, true]) for (const r of rows) {
      const v = all ? r[3] : S.irr || crop === "rice" ? r[2] : r[1];
      const g = toGoal(crop, v, r[4], want);
      // a soil the survey gives no yield (0, e.g. Udorthents) falls through to NASS
      if (ok(g) && g > 0) return { g: rnd(g), from: r[0], all };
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
  const cutsNow = () => clamp(Math.round(fv("cuts") || (view && view.cuts) || CUTS0), 1, 7);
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
    // potatoes: the lab's early- or late-variety row (no yield goal); keys.potato.variants names them
    if (crop === "potato") return rs.find(r => r.crop === (F.potato === "late" ? V.late : V.early)) || rs[0];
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
       AgriLife's Cotton N Calculator and its cotton, wheat and sorghum guides (n_guidance.json); the factors: TXN, params.json.
       A typical year that needs no irrigation (0 in) is worked out, not missing: the water's credit is none (waterNone,
       said on the N tile), not waiting for the typical irrigation (the review's fix of 2026-12-15; before, 0 in read as
       not yet worked out, so the tile said it waited however long the reader waited) */
    const more = (() => {
      const deep = has ? fv("no3d") : null, depthF = TXN[F.deep] || TXN["6-24"];
      const w = S.irr && crop !== "rice" ? fv("wno3") : null, inches = S.irr && view && ok(view.irrIn) ? view.irrIn : null;
      const c1 = ok(deep) && (F.deep !== "6-36" || crop === "sunflower") ? deep * depthF : 0, c2 = ok(w) && ok(inches) ? w * TXN.water * inches : 0;
      return { lb: c1 + c2, list: [["deeper", c1, ok(deep) ? `${fmt(deep, 1)} ppm at ${F.deep.replace("-", "–")} in × ${depthF}` : null], ["water", c2, ok(w) && ok(inches) ? `${fmt(w, 1)} ppm × ${nTxt(TXN.water)} × ${fmt(inches, 1)} in` : null]],
        waterWait: ok(w) && !ok(inches), waterNone: ok(w) && w > 0 && ok(inches) && inches <= 0 };
    })();
    out.waterWait = more.waterWait; out.waterNone = more.waterNone;
    if (crop === "cotton") { // AgriLife's Cotton N Calculator
      const bales = ok(goal) ? goal : row.goal, need = TXN.cottonBale * bales;
      out.N = floor5(need - TXN.soil * no3 - more.lb);
      out.credits = [["need", need, `${fmt(bales, 1)} bales × ${nTxt(TXN.cottonBale)} lb`], ["0–6 in", TXN.soil * no3], ...more.list].filter(x => x[0] === "need" || x[1] > 0);
      out.nFrom = "cotton";
    } else if (!out.nText) {
      out.N = floor5(n0 - nSlope * TXN.soil * no3 - more.lb);
      out.credits = [["0–6 in", nSlope * TXN.soil * no3], ...more.list].filter(x => x[1] > 0);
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
     clamp, step, has(name), and lookup(table, x) or lookup(table, x, y) (a printed table of the recipe's "tables"). A
     name may be a named number of the guide (the recipe's "coef" and the crop's own). Parsed here, never run as code. A
     missing input makes a formula null unless has() guards it. */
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
    let T = null; // when given: the names read, the has() checks that found nothing, and the table cells read, on the path taken
    let TABS = null; // the recipe's tables while a formula is worked out
    /* a printed table (fert_recipe.json "tables"), read as tools/fert_eval.py read_axis() does (the two are written
       statement for statement alike). An axis: step (row i when x < keys[i], or <= by the axis's edge; the last key
       null), line (straight lines between rows; an exact key its own cell; below/above hold, extend, ratio, none or a
       number), exact (the key itself, else other: last, none or a number). A cell: a number, null (the guide gives none:
       an empty result), or {v, f}: the number v used through the formula f (read only when that cell is read). lookup()
       reads its arguments lazily: the outer axis's first (the rows', or the columns' when outer is "cols"); empty, the
       result is empty and the other is never read; the inner argument only when a cell needs it (a whole row, one value
       for every column, needs none). */
    const cache = new Map(), tree = s => { if (!cache.has(s)) cache.set(s, parse(s)); return cache.get(s); };
    const bad = m => { throw new Error(`table: ${m}`); };
    const seg = (keys, i, x, at) => { const y0 = at(i); if (!has(y0)) return null; const y1 = at(i + 1); return !has(y1) ? null : y0 + (y1 - y0) * (x - keys[i]) / (keys[i + 1] - keys[i]); };
    function end(rule, keys, i, x, at) {
      if (rule === undefined || rule === "hold") return at(i);
      if (rule === "extend") return seg(keys, i === 0 ? 0 : keys.length - 2, x, at);
      if (rule === "ratio") { const y = at(i); return !has(y) ? null : y * x / keys[i]; }
      if (rule === "none") return null;
      return typeof rule === "number" ? rule : bad(`below/above ${JSON.stringify(rule)}`);
    }
    function readAxis(ax, x, at) {
      const keys = ax.keys, n = keys.length;
      if (ax.read === "step") { const e = ax.edge || "<"; for (let i = 0; i < n; i++) { const k = keys[i]; if (k === null) return at(i); if ((Array.isArray(e) ? e[i] : e) === "<" ? x < k : x <= k) return at(i); } return bad("a step axis ends with a null key"); }
      if (ax.read === "exact") { for (let i = 0; i < n; i++) if (x === keys[i]) return at(i); const o = ax.other ?? "none"; return o === "last" ? at(n - 1) : o === "none" ? null : typeof o === "number" ? o : bad(`other ${JSON.stringify(o)}`); }
      if (ax.read !== "line") return bad(`read ${JSON.stringify(ax.read)}`);
      if (n < 2) return bad("a line axis needs two keys");
      if (x < keys[0]) return end(ax.below, keys, 0, x, at);
      if (x > keys[n - 1]) return end(ax.above, keys, n - 1, x, at);
      for (let i = 0; i < n; i++) { if (x === keys[i]) return at(i); if (x < keys[i + 1]) return seg(keys, i, x, at); }
      return at(n - 1);
    }
    const idOf = (ax, i) => (ax.ids ? String(ax.ids[i]) : ax.keys[i] === null ? String(i) : String(ax.keys[i]));
    const colsOf = (t, i) => (Array.isArray(t.cols) ? t.cols[i] : t.cols); // a ragged table: each row its own columns
    // a cell's value: a number, null, or {v, f} worked out with v (its formula reads the run's names, tracked as any other)
    function cellVal(c, env) {
      if (c === null || typeof c === "number") return c;
      if (c && typeof c === "object" && typeof c.v === "number" && typeof c.f === "string") { const r = ev(tree(c.f), { ...env, v: c.v }); return has(r) && Number.isFinite(r) ? r : null; }
      return bad(`cell ${JSON.stringify(c)}`);
    }
    function lookup(args, env) {
      const name = args[0] && args[0][0] === "var" ? args[0][1] : null, t = name && TABS && Object.prototype.hasOwnProperty.call(TABS, name) ? TABS[name] : null;
      if (!t) throw new Error(`unknown table ${name}`);
      const get = (c, id) => { if (T && T.cells) T.cells.add(`${name}|${id}`); return cellVal(c, env); };
      if (!t.cols) { if (args.length !== 2) bad(`${name} wants one value`); const x = ev(args[1], env); return !has(x) ? null : readAxis(t.rows, x, i => get(t.cells[i], idOf(t.rows, i))); }
      if (args.length !== 3) bad(`${name} wants two values`);
      let inner, read = false;
      const second = a => () => { if (!read) { inner = ev(a, env); read = true; } return inner; };
      if (t.outer === "cols") { // the columns' argument first (the guide's chain tested it first)
        const y = ev(args[2], env), X = second(args[1]);
        if (!has(y)) return null;
        return readAxis(t.cols, y, j => { const x = X(); return !has(x) ? null : readAxis(t.rows, x, i => get(t.cells[i][j], `${idOf(t.rows, i)}|${idOf(t.cols, j)}`)); });
      }
      const x = ev(args[1], env), Y = second(args[2]);
      if (!has(x)) return null;
      return readAxis(t.rows, x, i => {
        const row = t.cells[i], rid = idOf(t.rows, i);
        if (!Array.isArray(row)) return get(row, rid); // a whole row: the columns' argument is not read
        const y = Y(), ax = colsOf(t, i);
        return !has(y) ? null : readAxis(ax, y, j => get(row[j], `${rid}|${idOf(ax, j)}`));
      });
    }
    function ev(e, env) {
      const k = e[0];
      if (k === "num") return e[1];
      if (k === "var") { if (!Object.prototype.hasOwnProperty.call(env, e[1])) throw new Error(`unknown variable ${e[1]}`); if (T) { T.read.add(e[1]); if (!has(env[e[1]])) T.miss.add(e[1]); } return env[e[1]]; }
      if (k === "call") {
        if (e[1] === "has") { const n = e[2][0][1], h = has(env[n]); if (!h && T) { T.miss.add(n); T.read.add(n); } return h ? 1 : 0; }
        if (e[1] === "lookup") { const r = lookup(e[2], env); return has(r) && Number.isFinite(r) ? r : null; }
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
    // tabs: the recipe's "tables" (a formula with lookup() needs them)
    const run = (s, env, trk, tabs) => { const e = tree(s); T = trk || null; TABS = tabs || null; try { return ev(e, env); } finally { T = null; TABS = null; } };
    run.tree = tree; // a formula's parsed form, for reading it (goalRangeOf)
    return run;
  })();
  // the farmer's inputs (as typed, F.v["i:<key>"]) and choices (F.v["c:<key>"]) for a recipe, and the goal
  const rInput = k => fv(`i:${k}`);
  /* the option a guide gives this place, where it maps places to options (an option's "defaultAt": the soil survey's
     land resource area at the point, MLRA; the county, FIPS; the NASS crop district, ASD): the most specific wins, the
     point's MLRA, then the county, then the district. at = { mlra, fips, asd }; returns { o, by } or null */
  const PLACE_BY = [["mlras", "mlra"], ["counties", "fips"], ["asds", "asd"]];
  function placeOpt(ch, at) {
    if (!at) return null;
    /* first the plan's target planting date (card 3, at.plant) where an option gives "plantDates" ["MM-DD", "MM-DD"], the
       days it stands for (both counted): it is this field's own (ME: processing potatoes planted after May 24) */
    if (at.plant && ok(at.plant.m)) {
      const n = (at.plant.m + 1) * 100 + at.plant.d, md = t => { const x = mdOf(t); return x ? (x.m + 1) * 100 + x.d : NaN; };
      const o = ch.options.find(q => { if (!Array.isArray(q.plantDates) || q.plantDates.length !== 2) return false; const [a, b] = q.plantDates.map(md); return a <= b ? n >= a && n <= b : n >= a || n <= b; });
      if (o) return { o, by: "plant" };
    }
    for (const [list, k] of PLACE_BY) {
      const x = at[k];
      if (x === null || x === undefined || x === "") continue;
      const o = ch.options.find(q => q.defaultAt && (q.defaultAt[list] || []).map(String).includes(String(x)));
      if (o) return { o, by: k };
    }
    return null;
  }
  // this place for placeOpt: the point's land resource area (once the soil survey is read), the county and its district, and the plan's planting date
  const placeAt = () => { const h = view && view.here, s = WG.state.soil; return { mlra: s && !s.error && s.mlra ? s.mlra.sym : null, fips: h && h.county ? h.county.fips : null, asd: h && h.asd ? String(h.asd) : null, plant: S.plant || null }; };
  // a choice's option by id, else the one the guide gives this planting date or place, else the one marked "default": true, else the first
  const optOf = (ch, id, at) => ch.options.find(o => o.id === id) || (placeOpt(ch, at) || {}).o || ch.options.find(o => o.default) || ch.options[0];
  const rChoice = (R, ch) => optOf(ch, F.v[`c:${ch.key}`], placeAt());
  /* a crop's results by the state's recipe, from given = { goal, irrigated, <input key>: typed value, <choice key>: option
     id }: { out: {name: lb or null}, specs, miss: {name: [empty inputs its has() checks met]}, reads: {name: Set of the
     names it read on the path taken, through the vars and results it read}, uses: {name: ["coef:<name>",
     "cell:<table>|<row id>[|<col id>]", ...]: the guide's named numbers and table cells it was worked out from, on the
     path taken, through the vars, results and input conversions it read}, replaced: {name: true for a result a revised
     final rate replaced (its uses do not change it)}, err }. The same steps as tools/fert_eval.py run(). */
  function recipeRun(R, crop, given, bare) {
    const c = R.crops[crop], env = { goal: ok(given.goal) ? given.goal : null, irrigated: given.irrigated ? 1 : 0 }, out = {}, miss = {}, reads = {}, uses = {}, replaced = {}, tabs = R.tables || null;
    // the guide's named numbers: the recipe's, then the crop's own
    const coef = new Set();
    [R.coef, c && c.coef].forEach(m => Object.entries(m || {}).forEach(([k, x]) => { env[k] = +x.value; coef.add(k); }));
    /* a var's or output's value, noting the empty inputs it fell back on (its own has() checks and those of what it
       read), the names it read, and the named numbers and table cells it was worked out from */
    const track = (k, f) => { const t = { read: new Set(), miss: new Set(), cells: new Set() }, v = EXPR(f, env, t, tabs); t.read.forEach(n => (miss[n] || []).forEach(x => t.miss.add(x))); miss[k] = [...t.miss];
      const rd = new Set(t.read); t.read.forEach(n => (reads[n] || []).forEach(x => rd.add(x))); reads[k] = rd;
      const u = new Set([...t.cells].map(x => `cell:${x}`)); t.read.forEach(n => { if (coef.has(n)) u.add(`coef:${n}`); (uses[n] || []).forEach(x => u.add(x)); }); uses[k] = [...u]; return v; };
    try {
      (R.inputs || []).forEach(inp => {
        let x = num(given[inp.key]);
        if (ok(x) && inp.convert) { // a conversion's named numbers and cells count as read by every formula that reads the input
          const t = { read: new Set(), miss: new Set(), cells: new Set() };
          x = EXPR(inp.convert, { ...env, x }, t, tabs);
          uses[inp.key] = [...[...t.read].filter(n => coef.has(n)).map(n => `coef:${n}`), ...[...t.cells].map(n => `cell:${n}`)];
        }
        env[inp.key] = ok(x) ? x : null;
      });
      (R.choices || []).forEach(ch => { env[ch.key] = +optOf(ch, given[ch.key], given).value; }); // a check may name its place (fips, asd, mlra)
      Object.entries(c.vars || {}).forEach(([k, f]) => { env[k] = track(k, f); });
      Object.entries(c.outputs || {}).forEach(([k, spec]) => {
        let v = track(k, spec.f);
        if (ok(v)) { v = Math.max(0, v); const r = spec.round ?? R.round; if (r) v = Math.floor(v / r + 1e-9) * r; } else v = null;
        if (ok(spec.rev) && !bare) { v = spec.rev; replaced[k] = true; } // a revised final rate (applyRevisions); bare: the guide's own
        out[k] = v; env[k] = v;
      });
      return { out, specs: c.outputs, env, miss, reads, uses, replaced };
    } catch (e) { console.warn("field plan: recipe", R.state, crop, e); return { out, specs: c.outputs || {}, err: e.message || String(e) }; }
  }
  // the farmer's: the typed inputs (none without a soil test), the choices, irrigated or not
  function runRecipe(R, crop, goal) {
    const given = { goal, irrigated: S.irr }, mu = view ? muYield(view.here, crop) : null;
    // an input left empty takes the soil map unit's value where the guide has one (NC: the RYE N factor), even with no soil test
    (R.inputs || []).forEach(inp => { const x = F.has ? rInput(inp.key) : null; given[inp.key] = !ok(x) && mu && ok(mu.inputs[inp.key]) ? mu.inputs[inp.key] : x; });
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
  /* what may carry "nonStateIf" for a crop, as [name, item]: its outputs, its notes, its timing items and the cautions
     shown for it (the card marks each the same way, nsOf) */
  const nsItems = (R, crop) => { const c = R.crops[crop] || {}, tx = (p, L) => (L || []).map((t, i) => [`${p} ${i + 1}`, t]);
    return [...Object.entries(c.outputs || {}), ...tx("note", c.notes), ...tx("timing", (R.timing || {})[crop]), ...tx("caution", (R.cautions || []).filter(x => !x.crops || x.crops.includes(crop)))]; };
  // a recipe's own checks run through the app's evaluator (for testing in the browser: the same as tools/fert_eval.py)
  function checkRecipe(R) {
    return (R.checks || []).map(ck => { const run = recipeRun(R, ck.crop, ck.given), got = run.out; return Object.entries(ck.expect).map(([k, want]) => {
      const g = got[k], pass = (g === null || g === undefined) ? want === null : want !== null && Math.abs(g - want) <= (ck.tol ?? 0.5);
      return { crop: ck.crop, k, got: g, want, pass }; }).concat(nsItems(R, ck.crop).filter(([, sp]) => sp && sp.nonStateIf).flatMap(([k, sp]) => {
      // a "nonStateIf" condition must work out with the check's values (a typo would leave the mark off for good)
      try { if (run.env) EXPR(String(sp.nonStateIf), run.env); return []; } catch (e) { return [{ crop: ck.crop, k: `${k} nonStateIf`, got: e.message || String(e), want: "a condition", pass: false }]; }
    })); }).flat();
  }
  // the place a choice's option on show was set for, when the guide maps places to options (none once you choose one)
  function placeNote(ch) {
    if (F.v[`c:${ch.key}`] !== undefined) return "";
    const p = placeOpt(ch, placeAt()), h = view.here, s = WG.state.soil;
    if (!p) return "";
    if (p.by === "plant") return `Set for the target planting date (${esc(mdText(mdStr(S.plant)))}, card 3): choose yours if you plant on another date.`;
    const where = p.by === "mlra" ? `this soil's land resource area (${s.mlra.name ? `${s.mlra.name}, ` : ""}MLRA ${s.mlra.sym})`
      : p.by === "fips" ? (h.county.name || "this county") : `the ${titleCase(((h.crops || {}).asds || {})[h.asd] || h.asd)} district (USDA NASS)`;
    return `Set for ${esc(where)}${ch.defaultNote ? ` by ${esc(ch.defaultNote)}` : ""}: choose yours if your field differs.`;
  }
  // does any of a crop's rates use the yield goal (else the card asks for none): its formulas, or the cells of a table they read
  const usesGoal = (c, R) => {
    const fs = [...Object.values(c.vars || {}), ...Object.values(c.outputs || {}).map(o => o.f)].map(String), T = (R && R.tables) || {};
    return fs.some(f => /\bgoal\b/.test(f)) || Object.keys(T).some(n => /\bgoal\b/.test(JSON.stringify(T[n].cells || [])) && fs.some(f => new RegExp(`\\blookup\\(\\s*${n}\\b`).test(f)));
  };
  /* the names a crop's result reads: its own formula's, and in turn those of the crop's vars and earlier results it names
     and of the cells of the tables it looks up (every branch counts, as for usesGoal); not the crop's other formulas */
  function readsOf(R, crop, k) {
    const c = (R.crops || {})[crop] || {}, V = c.vars || {}, O = c.outputs || {}, T = R.tables || {}, out = new Set(), own = (m, n) => Object.prototype.hasOwnProperty.call(m, n);
    const cellFs = t => { const fs = []; const walk = x => (Array.isArray(x) ? x.forEach(walk) : x && typeof x === "object" ? fs.push(x.f) : 0); walk(t.cells); return fs; };
    const go = f => (String(f ?? "").match(/\b[A-Za-z_]\w*\b/g) || []).forEach(n => {
      if (out.has(n)) return;
      out.add(n);
      if (own(V, n)) go(V[n]); else if (own(O, n) && n !== k) go(O[n].f); else if (own(T, n)) cellFs(T[n]).forEach(go);
    });
    if (own(O, k)) go(O[k].f);
    return out;
  }
  /* does a result read the yield goal with the water and the choices as they are now: the rates worked out with the soil
     test as typed, with none, and with the values of each of the guide's own examples for this crop (its checks); a goal
     no result reads there is not asked for (Minnesota's dryland potatoes: NDSU's rates go without one) */
  function goalRead(R, crop, v) {
    const c = R.crops[crop];
    if (!c || !usesGoal(c, R)) return false;
    const dg = goalDefault(crop, v.here, soilModel()), given = runRecipe(R, crop, dg ? dg.g : 100).given, keys = (R.inputs || []).map(i => i.key);
    const as = vals => ({ ...given, ...Object.fromEntries(keys.map(k => [k, vals ? vals[k] : null])) });
    const tries = [given, as(null), ...(R.checks || []).filter(ck => ck.crop === crop && ck.given).slice(0, 12).map(ck => as(ck.given))];
    return tries.some(g => { const r = recipeRun(R, crop, g, true); return !!r.reads && Object.keys(r.specs || {}).some(k => r.reads[k] && r.reads[k].has("goal")); });
  }
  /* a state guide's yields by soil map unit (the recipe's "mapUnitYields", a file of <ST>; NC: the Realistic Yield
     Expectations) for the soil at the point: the crop's row ("goalFromMapUnit": a row, or a choice's option -> a row)
     found by the map unit's key, else by its survey area and symbol (a key the survey has changed since). Returns
     { g, unit, inputs: { <input key>: N factor }, nf, nfUnit, label, name, unitName } or null */
  const MU_SYM = new WeakMap();
  function muYield(here, crop) {
    const R = here && here.recipe, M = R && R.mapUnitYields, c = R && R.crops && R.crops[crop], gm = c && c.goalFromMapUnit, T = here && here.muY, s = WG.state.soil;
    if (!M || !gm || !T || !T.units || !s || s.error || !s.mapunit) return null;
    if (!MU_SYM.has(T)) MU_SYM.set(T, Object.fromEntries(Object.entries(T.units).map(([k, u]) => [`${u[0]}|${u[1]}`, k])));
    const key = T.units[String(s.mukey)] ? String(s.mukey) : MU_SYM.get(T)[`${s.mapunit.areasymbol}|${s.mapunit.musym}`], u = key ? T.units[key] : null;
    if (!u) return null;
    const ch = gm.choice ? (R.choices || []).find(x => x.key === gm.choice) : null, row = ch ? (gm.rows || {})[rChoice(R, ch).id] : gm.row;
    const i = (T.cols || []).indexOf(row), cell = i >= 0 ? u[2 + i] : null, meta = (T.rows || {})[row] || {};
    if (!Array.isArray(cell) || !ok(cell[0]) || !(cell[0] > 0)) return null;
    return { g: cell[0], unit: meta.unit, inputs: gm.nf && ok(cell[1]) && cell[1] > 0 ? { [gm.nf]: cell[1] } : {}, nf: cell[1], nfUnit: meta.nfUnit || "", label: M.label || "this soil's yield", name: meta.name || row, unitName: s.mapunit.muname || s.mapunit.musym || "" };
  }
  /* the yield goals a state's rule covers: the crop's "goalRange" ({ lo, hi, past, what, src, water }; a list when it
     differs with the water: its "water", irrigated or dryland; past "end": a goal beyond takes the end row's rates,
     "line": the guide's line runs on past it; an entry with "from": a table of R and "axis" ("rows" or "cols") in place
     of lo and hi: that axis's first and last keys in the recipe in force, so a revised key moves the range with it; past
     as the entry gives it, else "end" (a step axis, or "hold" beyond) or "line"), else a cap its formulas put on the
     goal itself (clamp(goal, lo, hi), min(goal, hi), max(goal, lo), the cap a number or one of the guide's named numbers:
     past "cap"), else null */
  function goalRangeOf(c, irrigated, R) {
    const CO = { ...((R && R.coef) || {}), ...(c.coef || {}) };
    const fromTable = r => { const t = R && R.tables && R.tables[r.from], ax = t && (r.axis === "rows" ? t.rows : t.cols); if (!ax || Array.isArray(ax)) return null;
      const k = ax.keys.filter(x => x !== null), end = ax.read === "step" || ax.above === undefined || ax.above === "hold" ? "end" : "line";
      return { ...r, lo: k[0], hi: k[k.length - 1], past: r.past || end }; };
    if (c.goalRange) { const L = [].concat(c.goalRange).map(r => (r && r.from ? fromTable(r) : r)).filter(Boolean), w = irrigated ? "irrigated" : "dryland"; return L.find(r => r.water === w) || L.find(r => !r.water) || null; }
    let lo = null, hi = null;
    const isG = e => Array.isArray(e) && e[0] === "var" && e[1] === "goal";
    const n = e => (Array.isArray(e) && e[0] === "num" ? e[1] : Array.isArray(e) && e[0] === "var" && Object.prototype.hasOwnProperty.call(CO, e[1]) ? +CO[e[1]].value : null);
    const walk = e => {
      if (!Array.isArray(e)) return;
      if (e[0] === "call") {
        const a = e[2] || [], k = a.map(n).filter(ok);
        if (e[1] === "clamp" && isG(a[0]) && ok(n(a[1])) && ok(n(a[2]))) { lo = Math.max(lo ?? -Infinity, n(a[1])); hi = Math.min(hi ?? Infinity, n(a[2])); }
        else if ((e[1] === "min" || e[1] === "max") && a.some(isG) && k.length === a.length - 1 && k.length) { if (e[1] === "min") hi = Math.min(hi ?? Infinity, ...k); else lo = Math.max(lo ?? -Infinity, ...k); }
        a.forEach(walk);
      } else e.slice(1).forEach(walk);
    };
    try { [...Object.values(c.vars || {}), ...Object.values(c.outputs || {}).map(o => o.f)].forEach(f => walk(EXPR.tree(String(f)))); } catch (e) { return null; }
    return ok(lo) || ok(hi) ? { lo, hi, past: "cap", what: "this state's rule" } : null;
  }
  /* a caution for a yield goal outside the goals the state's rule covers (where the goal changes a rate with the
     choices made), or, typed, more than twice the highest yield recorded here (a slip or another unit); "" else */
  function goalCaution(R, crop, goal, typed, here, given) {
    const c = R.crops[crop], unit = uTxt(c.goalUnit), g = x => `${fmt(x, x < 10 ? 1 : 0)} ${unit}`;
    if (!ok(goal)) return "";
    const r = goalRangeOf(c, !!given.irrigated, R), out = x => JSON.stringify(recipeRun(R, crop, { ...given, goal: x }, true).out);
    if (r) {
      const what = r.what || "this state's rule", tail = { end: "the rates for that goal are used", line: "the guide's line is carried on past it, where the guide has no figures", cap: "the rule holds the goal at that value" }[r.past] || "";
      const hi = ok(r.hi) && goal > r.hi * 1.0001, lo = ok(r.lo) && goal < r.lo * 0.9999;
      // only where the goal changes a rate (not, say, fescue hay on a bermudagrass hay line): the rates at the range's two ends differ
      const moves = () => (ok(r.lo) && ok(r.hi) ? out(r.lo) !== out(r.hi) : out(goal) !== out(ok(r.hi) ? r.hi : r.lo));
      if ((hi || lo) && moves()) return `${g(goal)} is ${hi ? "above the highest" : "below the lowest"} yield goal, ${g(hi ? r.hi : r.lo)}, in ${what}${tail ? `: ${tail}` : ""}. Check the goal.`;
    }
    if (!typed) return "";
    let top = null;
    // the yields for the plan's water (irrigated or dryland) and NASS's all-fields averages
    yieldsHere(crop, here, soilModel()).forEach(row => [given.irrigated ? row[2] : row[1], row[3]].forEach(y => { const x = toGoal(crop, y, row[4], c.goalUnit); if (ok(x) && x > 0) top = Math.max(top ?? 0, x); }));
    const mu = muYield(here, crop), mx = mu ? toGoal(crop, mu.g, mu.unit, c.goalUnit) : null;
    if (ok(mx)) top = Math.max(top ?? 0, mx);
    return ok(top) && goal > 2 * top ? `${g(goal)} is more than twice the best yield recorded here (${g(top)}, from the soil survey's ${given.irrigated ? "irrigated" : "dryland"} yields and USDA NASS's averages): check the goal and its unit.` : "";
  }
  /* the default goal's note ({ hint }, HTML): a soil map unit's own goal names the soil and its N factor; the soil survey's
     yield when it is under half of USDA NASS's average here (an old survey, or a yield on another basis) gives that average
     too, with its years in the (i) beside the box's name (more) and the number a button puts in the box (use; never filled
     in unasked; 2026-12-22: until then 125 px of small print, and the reader had to type it). Null with no default */
  function goalHintOf(crop, here, dg, unit) {
    if (!dg) return null;
    const u = uTxt(unit), wet = S.irr || crop === "rice", water = wet ? "irrigated" : "dryland";
    if (dg.mu) return { hint: `Left empty: ${esc(String(dg.g))} ${esc(u)} (${esc(dg.from)}: ${esc(dg.mu.unitName)}${ok(dg.mu.nf) && dg.mu.nf > 0 ? `; its N factor ${esc(nTxt(dg.mu.nf))} ${esc(dg.mu.nfUnit)}` : ""}${S.irr ? "; rain-fed yields" : ""})` };
    const at = `Left empty: ${esc(String(dg.g))} ${esc(u)}${esc(goalAlt(dg.g, unit))}`;
    if (/^This soil \(soil survey/.test(dg.from)) {
      const n = yieldsHere(crop, here, soilModel()).find(r => /USDA NASS/.test(r[0]));
      const own = n ? toGoal(crop, wet ? n[2] : n[1], n[4], unit) : null, y = n ? [own, toGoal(crop, n[3], n[4], unit)].find(q => ok(q) && q > 0) : null;
      if (ok(y) && dg.g < y / 2) {
        const who = n[0].replace(/ \(USDA NASS\)$/, ""), yT = fmt(y, y < 10 ? 1 : 0), byW = ok(own) && own > 0;
        const yrs = (new RegExp(byW ? "dryland and irrigated ([^;]+)" : "all fields ([^;]+)").exec(n[5] || "") || [])[1]; // that average's years (yieldsHere)
        return { hint: `${at} (soil survey, ${water}; can be decades old). ${esc(who)}: ${esc(yT)} ${esc(u)} (USDA NASS).`,
          more: `<p>${esc(who)}, USDA NASS: ${byW ? `${water} fields` : "all fields, irrigated and dryland together"}${yrs ? `, ${esc(yrs)}` : ""}. The soil survey's yields are for this soil, and can be decades old.</p>`, use: +y.toFixed(y < 10 ? 1 : 0), useTxt: `${yT} ${u}` };
      }
    }
    return { hint: `${at} (${esc(dg.from.replace(/ \(.*$/, "").replace(/^This /, "this "))}${dg.all ? ", all fields" : `, ${water}`})` };
  }
  // an input's or choice's note for a crop: its "cropNotes" text for that crop (a shared input another crop reads in another way), else its note
  const noteFor = (x, crop) => String((x && x.cropNotes && x.cropNotes[crop]) || (x && x.note) || "");
  // and its label for a crop: its "cropLabels" text for that crop (a shared input named for the other crops), else its label
  const labelFor = (x, crop) => String((x && x.cropLabels && x.cropLabels[crop]) || (x && x.label) || (x && x.key) || "");
  // the guide a crop's rates follow: the crop's own "guide" (a crop from another of the state's guides), else the recipe's
  const cropGuide = (R, c) => (c && c.guide) || R.guide || R.org || "the state's guide";
  /* is a result, note or caution from another state's guide: "nonState": true, or "nonStateIf": a condition on the
     recipe's values (e.g. "irrigated == 0": Minnesota's dryland potato rates are North Dakota's) true for the field */
  function nsOf(x, env) {
    if (!x) return false;
    if (x.nonState) return true;
    if (!x.nonStateIf || !env) return false;
    try { return !!EXPR(String(x.nonStateIf), env); } catch (e) { console.warn("field plan: nonStateIf", x.nonStateIf, e); return false; }
  }
  // the soil test card for a state with its own guide: its inputs and choices as the guide names them
  function recipeCard(v) {
    const R = v.here.recipe, crop = S.crop, c = R.crops[crop];
    if (F.tok !== v.tok) { F.v = {}; F.tok = v.tok; }
    if (!c) return `<div class="card"><div class="card-h"><h3>4. Soil test and fertilizer</h3>${rvLink("Yield goal")}</div><p class="fine">This app has no fertilizer rule for ${esc(cropShort(crop).toLowerCase())} in this state: your state's soil lab gives one with its test.${R.org ? ` The other crops' rates here follow ${esc(R.org)}.` : ""}</p></div>`;
    /* an input's or choice's label for this crop (its "cropLabels" one, where a shared input reads differently for it) and
       its note (its "cropNotes" one, else its note) behind an (i) beside the label: it opens on a tap, so phones and
       screen readers reach it too (a title tooltip needs a mouse) */
    const head = x => { const t = noteFor(x, crop); return `<span>${esc(labelFor(x, crop))}${t ? info(`<p>${esc(t)}</p>`).replace('class="fp-i"', 'class="fp-i" style="display:inline-block;vertical-align:middle;margin-left:4px"') : ""}</span>`; };
    const inp = i => `<label>${head(i)}<input type="number" inputmode="decimal" min="0" step="any" data-fp-f="i:${esc(i.key)}" value="${esc(F.v[`i:${i.key}`] ?? "")}"></label>`;
    const sel = ch => { const sh = shortLabels(ch.options), on = rChoice(R, ch), i0 = ch.options.indexOf(on), pl = placeNote(ch);
      return `<label>${head(ch)}<select data-fp-f="c:${esc(ch.key)}">${ch.options.map((o, i) => `<option value="${esc(o.id)}" ${on.id === o.id ? "selected" : ""} title="${esc(o.label)}">${esc(sh[i])}</option>`).join("")}</select><small class="fp-hint" data-fp-full ${sh[i0] === on.label ? "hidden" : ""}>${esc(on.label)}</small>${pl ? `<small class="fp-hint" data-fp-place>${pl}</small>` : ""}</label>`; };
    const unit = goalRead(R, crop, v) ? c.goalUnit : null, dg = unit ? goalDefault(crop, v.here, soilModel()) : null, forCrop = x => !x.crops || x.crops.includes(crop); // an input or choice may name its crops
    const about = `<p class="fine">Use the numbers and the tests on your soil test report: the rates follow ${esc(cropGuide(R, c))}, made for its own tests.</p><p class="fine">Without a soil test the plan gives what ${esc(R.org || "the guide")} says to do without one, or the most the crop could need. A soil test from your state's soil lab is the basis of any fertilizer plan.</p>`;
    const GH = unit ? goalHintOf(crop, v.here, dg, unit) : null, all = (R.inputs || []).filter(forCrop), inMain = all.filter(i => !i.optional && i.test !== false), inMore = all.filter(i => !inMain.includes(i));
    // the goal's box: its hint, and where NASS's average here is more than twice the soil survey's, a button that puts it in the box (2026-12-22)
    const goalBox = !unit ? "" : `<div class="fp-field"><label><span>${esc(c.goalLabel || "Yield goal")} (${esc(uTxt(unit))})${GH && GH.more ? info(GH.more, "Where these yields come from") : ""}</span><input type="number" inputmode="decimal" min="0" step="any" data-fp-f="goal:${crop}" value="${esc(F.v[`goal:${crop}`] ?? "")}" placeholder="${dg ? esc(String(dg.g)) : ""}">${GH ? `<small class="fp-hint">${GH.hint}</small>` : ""}</label>${GH && GH.use ? `<button type="button" class="fp-act" style="justify-self:start" data-fp-goal="${GH.use}">Use ${esc(GH.useTxt)}</button>` : ""}</div>`;
    return `<div class="card"><div class="card-h"><h3>4. Soil test and fertilizer</h3>${rvLink("Yield goal")}${info(about)}</div>
      ${R.org ? `<p class="fp-org">${esc(R.org)}</p>` : ""}
      ${testBtns()}
      ${F.has && inMain.length ? `<div class="fp-row fp-test-in">${inMain.map(inp).join("")}</div>` : ""}
      <div class="fp-row">${goalBox}${(R.choices || []).filter(forCrop).map(sel).join("")}</div>
      ${unit && c.goalNote ? `<p class="fp-hint">${esc(c.goalNote)}</p>` : ""}
      ${F.has && inMore.length ? moreTests(inMore.length, inMore.some(i => ok(rInput(i.key))), inMore.map(inp).join("")) : ""}
      ${revCard(K_TEST)}
    </div>`;
  }
  function drawFertRecipe(v, el) {
    const R = v.here.recipe, crop = S.crop, c = R.crops[crop], name = cropShort(crop);
    if (!c) { el.innerHTML = ""; drawBuy(null); return; }
    const unit = usesGoal(c, R) ? c.goalUnit : null, typed = fv(`goal:${crop}`), dg = goalDefault(crop, v.here, soilModel()), goal = ok(typed) ? typed : dg ? dg.g : null;
    const res = runRecipe(R, crop, goal), refs = revRefs(K_FERT, R.refs), C = citer(refs), inl = new Set();
    /* the results as the form shows them now, with the guide's numbers and cells each was worked out from (uses), and
       the guide's own results (the cached recipe, no revised value) where a revised value is in force */
    const R0 = v.base.here.recipe, FK = ["fert-output", "fert-choice", "fert-coef", "fert-cell", "fert-key"];
    /* the season's in-crop N (a fall N, Nfall, is not through the water); out: the tab's results, for a split whose preplant
       is one of them (Arizona's Nfall, 2026-12-21); given: what they were worked out from, for a split whose preplant share is
       of the N before one of the tab's N credits (Arkansas corn's deep nitrate test, 2026-12-22) */
    v.nSeason = { crop, N: res.out && ok(res.out.N) ? res.out.N : null, out: res.out || {}, given: res.given, wait: false };
    v.fertOut = { crop, out: res.out, uses: res.uses || {}, reads: res.reads || {}, replaced: res.replaced || {},
      out0: marksOf(FK).length && R0 && R0.crops && R0.crops[crop] ? recipeRun(R0, crop, res.given, true).out : res.out };
    const lb = x => UN.as("massArea", x, "lb/ac", x < 10 && Math.abs(x - Math.round(x)) > 1e-9 ? 1 : 0); // a rate under 10 lb that is not whole keeps a decimal (boron 1.5, zinc 5.4)
    const lbN = x => UN.num("massArea", x, x < 10 && Math.abs(x - Math.round(x)) > 1e-9 ? 1 : 0); // a tile's number alone: the unit is in the card's title (2026-12-22)
    // "I have a soil test" with nothing typed yet gives the guide's no-test rates: say so
    /* the soil test values this crop's card shows: "tests", those it names when one is left empty ("optional" inputs, such
       as a deeper sample or a PSNT, are not named), and typedT, every soil test value typed, an optional one too (the
       PSNT alone makes the answer "from your soil test"), but not an input marked "test": false (the irrigation water,
       manure, a yield or a residue: no soil test value) */
    const forCrop = i => !i.crops || i.crops.includes(crop), isTest = i => forCrop(i) && i.test !== false;
    const tests = (R.inputs || []).filter(i => !i.optional && forCrop(i));
    const typedT = new Set((R.inputs || []).filter(i => isTest(i) && ok(rInput(i.key))).map(i => i.key));
    const fromTest = F.has && typedT.size > 0;
    v.nSeason.tested = fromTest; // the Fertigation headline's colour, as this card's
    const stat = (k, val, sub) => `<div class="stat"><div class="k">${k}</div><div class="v">${val}</div>${sub ? `<div class="s">${sub}</div>` : ""}</div>`;
    // an output that fell back on an empty input (the guide's rate without it) names that input
    const short = k => { const i = (R.inputs || []).find(q => q.key === k); const t = (i ? labelFor(i, crop) : k).split(/[(:]/)[0].trim().replace(/,$/, ""); return /^[A-Z][a-z]/.test(t) ? t[0].toLowerCase() + t.slice(1) : t; };
    /* does a result read a soil test value: its own formula, the vars and results it reads and the cells of the tables they
       look up name one (readsOf; not the crop's other formulas) that the card names, or one typed; and one typed */
    const rd = Object.fromEntries(Object.keys(res.specs || {}).map(k => [k, readsOf(R, crop, k)]));
    const readsTest = k => tests.some(i => rd[k].has(i.key)) || [...typedT].some(n => rd[k].has(n));
    const readsTyped = k => !!rd[k] && [...typedT].some(n => rd[k].has(n));
    /* a P or K result is the most the crop could need (headline "up to", the buying card's note) with no soil test, or
       where it reads a soil test value but none of those it reads was typed (a PSNT alone leaves P and K the guide's
       no-test rates) */
    const upOf = k => !fromTest || (!!rd[k] && (R.inputs || []).some(i => isTest(i) && rd[k].has(i.key)) && !readsTyped(k));
    /* a result's line says only what is out of the ordinary (the headline says whether the soil test was used): an empty
       result, none needed at this level, a rate that reads no soil test value, or one that went without an input */
    const subOf = (k, spec, x) => {
      if (!ok(x)) {
        /* empty: for want of the goal, of a soil test value, or because the guide gives no rate for the choices made; by
           the empty names this result itself fell back on (res.miss: its formula's and those of the vars and results it
           read), never by the crop's other formulas (Vermont's Mg, Zn and lime read no goal) */
        const m = (res.miss || {})[k] || [];
        if (unit && !ok(goal) && m.includes("goal")) return `needs the ${esc(goalWord(c))}`;
        return m.some(n => (R.inputs || []).some(i => i.key === n)) ? "needs the soil test's value" : "the guide gives no rate for this";
      }
      if (spec.crit && x === 0) return "none needed at this soil test level";
      if (!fromTest) return "";
      if (!readsTest(k)) return "the guide's rate";
      const miss = ((res.miss || {})[k] || []).filter(n => tests.some(i => i.key === n) && matters(R, crop, res, k, n));
      return miss.length ? `no ${esc(short(miss[0]))} entered: the rate without it` : "";
    };
    // no N here: the Fertigation card's lead gives this card's nitrogen line's own words (view.nSeason.why; 2026-12-21, the review's fix)
    if (!ok(v.nSeason.N) && res.specs && res.specs.N) v.nSeason.why = subOf("N", res.specs.N, null);
    const subs = t => String(t).replace(/P2O5/g, "P₂O₅").replace(/K2O/g, "K₂O"); // the guides' plain-text formulas, written with subscripts
    /* a tile's mark: a revised final rate (it replaces the result whatever the guide's numbers say), else the guide's
       numbers, cells, limits and choices revised that the result was worked out from at your numbers (each listed with
       its source in the box below), and the guide's own result */
    const reads = (k, m) => { if (m.kind === "fert-choice") return !!((res.reads || {})[k] && res.reads[k].has(m.row.sub)); const s = revSlot(R0, m.row); return !!s && ((res.uses || {})[k] || []).some(u => (m.kind === "fert-key" ? u.startsWith(s) : u === s)); };
    const rate = x => (ok(x) ? (x > 0 ? lb(x) : "none") : "—");
    const tag = k => {
      const m = marksOf(["fert-output"]).find(x => x.item === k);
      if (m) { inl.add(m); return ` ${revTag(m, C)}`; }
      const ms = marksOf(FK.slice(1)).filter(x => reads(k, x)), o0 = v.fertOut.out0[k];
      if (!ms.length) return "";
      return ` <span class="fp-rvd">revised: ${esc(ms.map(markName).join("; "))}; ${sameV(res.out[k], o0) ? "the same result as the guide's here" : `the guide's ${esc(rate(o0))}`}</span>`;
    };
    // a revised value no result reads at your numbers, or only results a final rate replaces
    const noteOf = m => { if (!FK.slice(1).includes(m.kind)) return ""; const L = Object.keys(res.specs || {}).filter(k => reads(k, m)); return !L.length ? "not read at your numbers here" : L.every(k => (res.replaced || {})[k]) ? "not used: a final rate replaces this result" : ""; };
    const OTHER = " <small>(another state's guide)</small>", ns = x => (nsOf(x, res.env) ? OTHER : "");
    const upTo = spec => /\bup to\b/i.test((spec && spec.label) || ""); // "up to" in a label marks an upper bound
    /* a rate worked out from a revised number is not "the guide's rate" (its mark says so, with the guide's own). Phosphate
       and potash that are the most the crop could need say "up to", as the headline does (2026-12-22) */
    const tiles = Object.entries(res.specs).map(([k, spec]) => { const x = res.out[k], tg = tag(k), s0 = ok(spec.rev) ? "" : subOf(k, spec, x), sb = tg && s0 === "the guide's rate" ? "" : s0; return stat(esc(subs(spec.label || k)), ok(x) ? (x > 0 ? `${(k === "P2O5" || k === "K2O") && upOf(k) && !upTo(spec) ? "up to " : ""}${lbN(x)}` : "none") : "—", `${sb ? `<b>${sb}</b>` : ""}${C.cite(spec.src)}${ns(spec)}${tg}`); });
    const works = Object.entries(res.specs).filter(([, sp]) => sp.where).map(([k2, sp]) => `<li><b>${esc(subs(sp.label || k2))}:</b> ${esc(sp.where)}${C.cite(sp.src)}</li>`);
    // a result named by its label's first words ("Sulfur (S), sulfate, up to" -> sulfur)
    const word = spec => (spec.label || "").split(/\s*[(,]/)[0].trim().toLowerCase() || "?";
    const steps = [...new Set(Object.values(res.specs).map(sp => sp.round ?? R.round ?? 1))], rnd = steps.length === 1 ? `to ${steps[0]} lb` : `(most to ${R.round || 1} lb; ${Object.entries(res.specs).filter(([, sp]) => (sp.round ?? R.round ?? 1) !== (R.round || 1)).map(([, sp]) => `${esc(word(sp))} to ${sp.round ?? 1} lb`).join(", ")})`;
    // the cautions first, as the fold shows them: the sources are numbered in that order (foldHow)
    const warn = (R.cautions || []).filter(x => !x.crops || x.crops.includes(crop)).map(t => `${esc(t.text)}${C.cite(t.src)}${ns(t)}`);
    const how = [...(c.notes || []), ...((R.timing || {})[crop] || [])].map(t => `${esc(t.text)}${C.cite(t.src)}${ns(t)}`);
    // the headline: N (with any fall N), P₂O₅ and K₂O; the goal and the soil test's use under it
    const o0 = res.out || {}, HL = [["N", "N"], ["P2O5", "P₂O₅"], ["K2O", "K₂O"]].filter(([k]) => res.specs[k] || (k === "N" && res.specs.Nfall))
      .map(([k, t]) => [t, k === "N" ? (ok(o0.N) || ok(o0.Nfall) ? (ok(o0.N) ? o0.N : 0) + (ok(o0.Nfall) ? o0.Nfall : 0) : null) : ok(o0[k]) ? o0[k] : null, k !== "N" && (upOf(k) || upTo(res.specs[k]))]);
    const gw = unit ? goalCaution(R, crop, goal, ok(typed), v.here, res.given) : "";
    // the goal in the headline only where it changes a rate with the choices made (not, say, eastern Oregon's hay N by applications)
    const runAt = x => JSON.stringify(recipeRun(R, crop, { ...res.given, goal: x }, true).out), goalCounts = unit && ok(goal) && (!!gw || [goal * 0.5, goal * 2].some(x => runAt(x) !== runAt(goal)));
    const allNote = allFieldsNote(crop, dg, typed, v.here);
    const heroSub = `${goalCounts ? `With the ${esc(goalWord(c))} at ${fmt(goal, goal < 10 ? 1 : 0)} ${esc(uTxt(unit))}${esc(goalAlt(goal, unit))}${allNote}${gw ? " (see the caution below)" : ""}. ` : ""}${fromTest ? "From your soil test values." : F.has ? "No soil test values entered yet: the guide's rates without a test." : "No soil test: the guide's rates without one."}`;
    el.innerHTML = `${fertHero(name, HL, heroSub, fromTest)}<div class="card fp-ans"><div class="card-h"><h3>Each nutrient <small>${esc(UN.sym("massArea"))}</small></h3>${rvLink("Fertilizer")}</div>
        ${res.err ? `<p class="fine">This state's rule could not be worked out (${esc(res.err)}).</p>` : ""}
        ${gw ? `<p class="fp-goalw" data-nofold><b>Yield goal:</b> ${esc(gw)}${C.cite((goalRangeOf(c, S.irr, R) || {}).src)}</p>` : ""}
        <div class="stat-grid fp-nut">${tiles.join("")}</div>
        ${revLine(K_FERT, C, inl, undefined, noteOf)}
        ${foldHow(how, warn)}
        ${C.list(`<p class="fine">Rates in pounds an acre, rounded down ${rnd}, by ${esc(cropGuide(R, c))}${R.org ? ` (${esc(R.org)})` : ""}. A planning figure: your soil lab's own recommendation and your county Extension agent come first.</p>${works.length ? `<p class="fp-gl">How each rate is worked out</p><ul class="fp-list">${works.join("")}</ul>` : ""}`)}
      </div>`;
    const o = res.out || {};
    const num0 = x => (ok(x) && x > 0 ? x : 0), limeK = ["Lime", "lime"].find(k => ok(o[k])), phv = rInput("ph");
    drawBuy(res.err ? null : { N: num0(o.N) + num0(o.Nfall), P: num0(o.P2O5), K: num0(o.K2O), S: num0(o.S), Zn: num0(o.Zn), Mn: num0(o.Mn), B: num0(o.B), Ca: num0(o.Ca), Cl: num0(o.Cl),
      lime: limeK ? num0(o[limeK]) : 0, limeBasis: limeK && res.specs[limeK] ? `the guide's rate, ${String(res.specs[limeK].label || "").replace(/^Lime\s*/i, "").replace(/^\((.*)\)$/, "$1") || "as limestone"}` : "",
      upP: upOf("P2O5"), upK: upOf("K2O"), peanut: crop === "peanut", phLow: !limeK && ok(phv) && phv < 5.8, phHigh: ok(phv) && phv >= 7.8 });
  }

  /* ---------- fertilizer to buy (#fpBuy) ----------
     The farmer ticks the products they use: common N, P and K products by grade and, where this field's answer asks
     for them, zinc, manganese, boron, sulfur, gypsum or lime. The card then gives each one's amount an acre and the
     nutrients it brings. The phosphate products' N and the sulfate products' S count first; two products ticked for one
     nutrient share it evenly. The cost calculator (folded) takes each product's rate (the amount shown, or the farmer's
     own), its price per lb, kg, ton, tonne or 50-lb bag (a liquid's also per gallon or litre), and the field's size; all
     kept on this device. */
  // PRODUCTS: [id, name, grade, group, % by weight of each nutrient (P as P2O5, K as K2O; lime: the guide's own basis)], params.json products
  const GROUPS = [["N", "Nitrogen"], ["P", "Phosphate"], ["K", "Potash"], ["x", "Other, for this crop and soil"]];
  const NUTS = { N: "N", P: "P₂O₅", K: "K₂O", S: "S", Zn: "Zn", Mn: "Mn", B: "B", Ca: "Ca", Mg: "Mg", Fe: "Fe", Cu: "Cu", Cl: "Cl", lime: "Lime" };
  const KG = 0.45359237, HA = 2.4710538, PER = { lb: 1, kg: 1 / KG, ton: 2000, tonne: 1000 / KG, bag50: 50 };
  const GAL_L = 3.785411784, LHA = GAL_L * HA, KGL = GAL_L / KG; // litres in a U.S. gallon; 1 gal/ac = 9.354 L/ha; 1 kg/L = 8.345 lb a gallon
  const PER_NAME = { lb: "lb", kg: "kg", ton: "ton", tonne: "tonne", bag50: "50 lb bag", gal: "gallon", L: "litre" }; // a ton is 2,000 lb, a tonne 1,000 kg
  let buyNeed = null;
  const metric = () => !isIn();
  const money = x => `$${fmt(x, x < 100 ? 2 : 0)}`;
  const perArea = x => (metric() ? `${money(x * HA)}/ha` : `${money(x)}/ac`); // x: $ an acre
  const mass = lb => UN.as("massArea", lb, "lb/ac", 0);
  const pname = q => (q[5] ? String(q[1]) : q[1].replace(/ \(.*$/, "")); // your own product by its whole name
  /* ---------- liquids and small amounts (2026-12-21; the owner: "since we have now fertigation tab too: in fetilizer we
     may need to give the untis to oz, liter, gallon too.. we only had the solid forms of fertilziers to buy right?")
     A liquid's amount shows in gallons an acre beside its pounds (L/ha in metric), from its weight a gallon: params.json's
     for UAN 32, UAN 28 and 10-34-0 (cited there), none for a grade revised (that weight is the standard grade's); your own
     liquid's as you typed it. One of your own liquids with no weight typed (its analysis by the gallon) is counted in
     gallons only (byGal: its amounts, rate and price are by the gallon, its % "by weight" lb in 100 gallons). Small
     amounts: oz/ac (g/ha) under 1 lb/ac (1 kg/ha), fl oz/ac (mL/ha) under 1 gal/ac (1 L/ha). */
  const isLiq = q => (q[5] ? q[5].form === "liquid" : LIQ.has(q[0]));
  const byGal = q => !!(q[5] && q[5].form === "liquid" && !(q[7] > 0));
  const lbGal = q => (q[5] ? (q[7] > 0 ? q[7] : null) : GAL[q[0]] && !marksOf(K_BUY).some(m => m.row.sub === q[0]) ? GAL[q[0]] : null);
  const volOK = q => byGal(q) || !!lbGal(q); // its gallons are known
  // a product's amount (in its unit an acre: lb, or gallons for byGal) as gallons an acre and as pounds an acre (null: not known)
  const galOf = (q, x) => (byGal(q) ? x : lbGal(q) ? x / lbGal(q) : null);
  const lbOf = (q, x) => (byGal(q) ? null : x);
  const nice = x => (x >= 100 ? fmt(x, 0) : String(+x.toPrecision(x >= 1 ? 3 : 2))); // 42.4, 4.29, 0.13
  const volTxt = g => { if (metric()) { const l = g * LHA; return l >= 1 ? `${nice(l)} L/ha` : `${nice(l * 1000)} mL/ha`; } return g >= 1 ? `${nice(g)} gal/ac` : `${nice(g * 128)} fl oz/ac`; };
  const smallTxt = lb => { if (!(lb > 0)) return ""; if (metric()) { const kg = lb * KG * HA; return kg < 1 ? `${nice(kg * 1000)} g/ha` : ""; } return lb < 1 ? `${nice(lb * 16)} oz/ac` : ""; };
  // an amount an acre as short text: a liquid's volume, a small weight in oz (g), else the weight
  const amtTxt = (q, x) => (volOK(q) ? volTxt(galOf(q, x)) : smallTxt(x) || mass(x));
  /* ---------- your own products (2026-12-17; the owner: "also allow to add the fertilizer manually: like N=x %, or ppm,
     P, K, Zn, Fe, sulphur ... or may be chicken manure (x) if % availabe, or only amount and cost avilable ... user self
     field calulations do not need to be saved for all. they should be able to download the calulations in table/or pdf")
     A farmer adds a product of their own: a fertilizer by its analysis, a manure or compost by its test (with the share of
     its N available this season), or only an amount and a cost; dry or (since 2026-12-21) liquid. The analysis is typed
     as % by weight, ppm (mg/kg), lb per ton or kg per tonne, on the label's basis (P as P₂O₅, K as K₂O); a liquid's as
     % by weight, ppm, lb per gallon, lb per 1,000 gallons or g per litre, with its weight a gallon (lb/gal) or density
     (kg/L), needed for an analysis by weight. A rate typed with it (a dry one's in lb/ac, oz/ac, ton/ac, kg/ha, g/ha or t/ha; a
     liquid's in gal/ac, fl oz/ac, L/ha or mL/ha) is applied as it is and its nutrients count first; without one, the
     product shares its main nutrient with the others ticked for it. Kept on this device only (mem.own), never sent. The
     card's table downloads as a CSV file or prints (or saves as a PDF). */
  const OWN_NUTS = [["N", "N"], ["P", "P₂O₅"], ["K", "K₂O"], ["S", "S"], ["Ca", "Ca"], ["Mg", "Mg"], ["Zn", "Zn"], ["Fe", "Fe"], ["Mn", "Mn"], ["Cu", "Cu"], ["B", "B"]];
  const OWN_BASIS = [["pct", "% by weight", 1], ["ppm", "ppm (mg/kg)", 1e-4], ["lbton", "lb per ton", 0.05], ["kgt", "kg per tonne", 0.1]]; // the factor to % by weight
  const OWN_VBASIS = [["lbgal", "lb per gallon", 1], ["lbkgal", "lb per 1,000 gallons", 0.001], ["gl", "g per litre", KGL / 1000]]; // a liquid's, by volume: the factor to lb a gallon
  const OWN_RATE = [["lb", "lb/ac", 1, "us"], ["oz", "oz/ac", 1 / 16, "us"], ["ton", "ton/ac", 2000, "us"], ["kg", "kg/ha", 1 / (KG * HA), "si"], ["g", "g/ha", 1 / (1000 * KG * HA), "si"], ["t", "t/ha", 1000 / (KG * HA), "si"]]; // the factor to lb an acre
  const OWN_VRATE = [["gal", "gal/ac", 1, "us"], ["floz", "fl oz/ac", 1 / 128, "us"], ["L", "L/ha", 1 / LHA, "si"], ["mL", "mL/ha", 1 / (1000 * LHA), "si"]]; // a liquid's: the factor to gallons an acre
  const OWN_DENS = [["lbgal", "lb/gal", 1], ["kgl", "kg/L", KGL]]; // a liquid's weight: the factor to lb a gallon
  const OWN_KIND = [["fert", "A fertilizer with an analysis"], ["manure", "A manure or compost, with its test"], ["cost", "Only an amount and a cost"]];
  const OWN_FORM = [["dry", "Dry (solid)"], ["liquid", "Liquid"]];
  const W_LO = 0.7 * KGL, W_HI = 2 * KGL; // a liquid's weight: the app's own limits, 0.7 to 2 kg a litre (5.8 to 16.7 lb a gallon), not a guide's (MSU P2647 p. 18: most fluids weigh 10 to 12 lb a gallon; A2809 p. 87: water 8.3)
  const basisList = form => (form === "liquid" ? [...OWN_BASIS.slice(0, 2), ...OWN_VBASIS] : OWN_BASIS); // a liquid: % or ppm by weight, or by volume
  const rateList = form => { const L = form === "liquid" ? OWN_VRATE : OWN_RATE, me = metric() ? "si" : "us"; return [...L.filter(u => u[3] === me), ...L.filter(u => u[3] !== me)]; }; // this system's first
  const pickOf = (list, key) => list.find(x => x[0] === key) || list[0];
  let ownEdit = null; // the product being added or changed: a draft of mem.own's row
  const ownList = () => (Array.isArray(mem.own) ? mem.own.filter(o => o && typeof o === "object" && /^own-[a-z0-9]{1,12}$/.test(o.id || "") && typeof o.name === "string" && (!o.a || typeof o.a === "object")) : []);
  // a liquid of your own: its weight a gallon (lb) as typed, else null
  const ownWeight = o => { if (o.form !== "liquid") return null; const w = num(o.dens); return ok(w) && w > 0 ? w * pickOf(OWN_DENS, o.densU)[2] : null; };
  /* a product of your own as the card's other products are: [id, name, grade, group, % by weight (N as available this
     season), the row, its rate (lb an acre; a liquid with no weight: gallons an acre), a liquid's weight a gallon (lb)] */
  function ownProduct(o) {
    const liq = o.form === "liquid", W = ownWeight(o), vb = liq ? OWN_VBASIS.find(b => b[0] === o.basis) : null;
    // by the gallon: lb a gallon, as % by weight with the weight; without it, lb in 100 gallons (the product counted in gallons)
    const f = vb ? vb[2] * (W ? 100 / W : 100) : pickOf(OWN_BASIS, o.basis)[2], pct = {}, av = o.kind === "manure" && ok(num(o.availN)) ? Math.min(100, Math.max(0, num(o.availN))) / 100 : 1;
    if (o.kind !== "cost" && !(liq && !vb && !W)) OWN_NUTS.forEach(([k]) => { const x = num((o.a || {})[k]); if (ok(x) && x > 0) pct[k] = x * f * (k === "N" ? av : 1); }); // a liquid by weight with no weight: none counted (not saved so)
    const main = ["N", "P", "K"].filter(k => pct[k] > 0).sort((a, b) => pct[b] - pct[a])[0] || ["S", "Zn", "Mn", "B", "Ca"].filter(k => pct[k] > 0).sort((a, b) => pct[b] - pct[a])[0] || "own";
    const r = num(o.rate), u = (liq ? OWN_VRATE : OWN_RATE).find(x => x[0] === o.rateU);
    const per = ok(r) && r > 0 ? (liq ? (u ? r * u[2] * (W || 1) : null) : r * (u || OWN_RATE[0])[2]) : null;
    return [o.id, o.name || "Your product", ownGrade(o), main, pct, o, per, W];
  }
  // its analysis as typed ("3-3-2, S 1 (% by weight), N 50% available"; a liquid's ", liquid, 11.1 lb/gal"), or "amount and cost only"
  function ownGrade(o) {
    const liq = o.form === "liquid" ? `, liquid${ownWeight(o) ? `, ${numTxt(num(o.dens))} ${pickOf(OWN_DENS, o.densU)[1]}` : ""}` : "";
    if (o.kind === "cost") return `amount and cost only${liq}`;
    const a = o.a || {}, v = k => { const x = num(a[k]); return ok(x) && x > 0 ? numTxt(x) : ""; }, b = pickOf(basisList(o.form), o.basis)[1];
    const npk = ["N", "P", "K"].map(k => v(k) || "0").join("-"), rest = OWN_NUTS.slice(3).filter(([k]) => v(k)).map(([k, l]) => `${l} ${v(k)}`);
    const av = o.kind === "manure" && ok(num(o.availN)) ? `, N ${numTxt(num(o.availN))}% available` : "";
    return `${npk}${rest.length ? `, ${rest.join(", ")}` : ""} (${b})${av}${liq}`;
  }
  function ownForm() {
    const d = ownEdit, liq = d.form === "liquid", sel = (key, list, on) => `<select data-fp-own="${key}">${list.map(x => `<option value="${x[0]}" ${x[0] === on ? "selected" : ""}>${esc(x[1])}</option>`).join("")}</select>`;
    const numIn = (attr, val, lab, ph) => `<label>${lab}<input type="number" inputmode="decimal" min="0" step="any" ${attr} value="${esc(ok(num(val)) ? String(val) : "")}"${ph ? ` placeholder="${ph}"` : ""}></label>`;
    const units = rateList(d.form), bases = basisList(d.form); // all of the form's units, this system's first: a rate saved in the other stays in its own unit
    const needW = liq && d.kind !== "cost" && !OWN_VBASIS.some(b => b[0] === d.basis);
    return `<div class="fp-own-form" role="group" aria-label="Your own product">
      <div class="fp-row"><label>Name<input type="text" maxlength="40" data-fp-own="name" value="${esc(d.name || "")}" placeholder="e.g. Chicken litter"></label><label>What it is${sel("kind", OWN_KIND, d.kind)}</label><label>Form${sel("form", OWN_FORM, liq ? "liquid" : "dry")}</label></div>
      ${d.kind === "cost" ? "" : `<div class="fp-row"><label>The analysis is in${sel("basis", bases, bases.some(b => b[0] === d.basis) ? d.basis : bases[0][0])}</label>${d.kind === "manure" ? numIn('data-fp-own="availN"', d.availN, "N available this season, %", "100") : ""}</div>
      <div class="fp-row fp-own-nuts">${OWN_NUTS.map(([k, l]) => numIn(`data-fp-own-a="${k}"`, (d.a || {})[k], l, "0")).join("")}</div>`}
      ${liq ? `<div class="fp-row">${numIn('data-fp-own="dens"', d.dens, needW ? "Its weight (needed for an analysis by weight)" : "Its weight (optional)", metric() ? "1.3" : "11")}<label>per${sel("densU", metric() ? [...OWN_DENS].reverse() : OWN_DENS, pickOf(OWN_DENS, d.densU)[0])}</label></div>` : ""}
      <div class="fp-row">${numIn('data-fp-own="rate"', d.rate, d.kind === "cost" ? "Your rate (needed)" : "Your rate (optional)", "")}<label>per${sel("rateU", units, units.some(u => u[0] === d.rateU) ? d.rateU : units[0][0])}</label></div>
      <p class="fine">${d.kind === "cost" ? "No nutrients are counted: its rate goes to the cost calculator below, where you type its price." : `P as P₂O₅ and K as K₂O, as labels give them. ${d.kind === "manure" ? "A manure test as received (wet), as it is spread; the share of its N available this season comes from your lab or county agent (empty: all of it). " : ""}With a rate, the product is applied at that rate and its nutrients count first; without one, it shares its main nutrient with the other products ticked for it (one with only Mg, Fe or Cu needs a rate).`}${liq ? ` A liquid's weight a gallon (lb/gal) or density (kg/L) is on its label or the dealer's sheet: with it the card gives the pounds beside the gallons, without it gallons only; an analysis by weight (% or ppm) needs it.` : " Small amounts, such as a micronutrient, can be typed in oz/ac or g/ha."} Kept on this device only, never sent.</p>
      <p class="fp-own-msg" role="status"></p>
      <p class="fp-own-act"><button type="button" class="btn small primary" data-fp-own-act="save">Save the product</button><button type="button" class="btn small" data-fp-own-act="cancel">Cancel</button>${ownList().some(o => o.id === d.id) ? `<button type="button" class="btn small" data-fp-own-act="del">Delete it</button>` : ""}</p></div>`;
  }
  function ownSave(el) {
    const d = ownEdit, say = t => { const x = el.querySelector(".fp-own-msg"); if (x) x.textContent = t; };
    const liq = d.form === "liquid", form = liq ? "liquid" : "dry", bases = basisList(form), units = rateList(form);
    // a choice not in its list (the form changed) is the one its list shows: the first
    const basis = pickOf(bases, d.basis)[0], rateU = pickOf(units, d.rateU)[0], densU = liq ? pickOf(OWN_DENS, d.densU)[0] : null;
    const vb = OWN_VBASIS.find(b => b[0] === basis), f = vb ? vb[2] : pickOf(OWN_BASIS, basis)[2]; // to lb a gallon, or to % by weight
    d.name = String(d.name || "").trim().slice(0, 40);
    if (!d.name) return say("Give it a name.");
    if (/[^\s@]+@[^\s@]+\.[a-z]{2,}/i.test(d.name)) return say("Give the product's name, not an email address.");
    // a liquid's weight: empty, or within the app's own limits (W_LO to W_HI)
    let W = null; const w0 = num(d.dens);
    if (liq && String(d.dens ?? "").trim() !== "") {
      if (!(ok(w0) && w0 > 0)) return say("Type its weight as a number above 0, or leave it empty.");
      W = w0 * pickOf(OWN_DENS, densU)[2];
      if (W < W_LO - 1e-9 || W > W_HI + 1e-9) return say("That weight is outside what the app takes, 0.7 to 2 kg a litre (5.8 to 16.7 lb a gallon, the app's own limits): check its weight and unit. Most fluid fertilizers weigh 10 to 12 lb a gallon (Mississippi State P2647); water 8.3 (Wisconsin A2809).");
    }
    if (liq && d.kind !== "cost" && !vb && !W) return say("Type its weight a gallon (lb/gal) or its density (kg/L): an analysis by weight needs it to count what a gallon brings.");
    const a = {}; let sum = 0;
    if (d.kind !== "cost") OWN_NUTS.forEach(([k]) => { const x = num((d.a || {})[k]); if (ok(x) && x > 0) { a[k] = x; sum += x * f; } });
    if (d.kind !== "cost" && !Object.keys(a).length) return say("Type at least one nutrient of its analysis, or choose “Only an amount and a cost”.");
    if (vb && W && (sum / W) * 100 > 100.5) return say(`Its nutrients add up to ${numTxt(+sum.toFixed(2))} lb a gallon, more than the ${numTxt(+W.toFixed(2))} lb a gallon weighs: check the numbers and what they are in.`);
    if (vb && !W && sum > W_HI) return say(`Its nutrients add up to ${numTxt(+sum.toFixed(2))} lb a gallon, more than a gallon of liquid fertilizer weighs: check the numbers and what they are in.`);
    if (!vb && sum > 100.5) return say(`Its nutrients add up to ${numTxt(+sum.toFixed(1))}% of its weight: check the numbers and what they are in.`);
    const r = num(d.rate), shares = ["N", "P", "K", "S", "Zn", "Mn", "B", "Ca"].some(k => a[k] > 0);
    if (d.kind === "cost" && !(ok(r) && r > 0)) return say("Type the rate you apply: its cost needs it.");
    if (d.kind !== "cost" && !shares && !(ok(r) && r > 0)) return say("Type the rate you apply: a product with only Mg, Fe or Cu is not matched to a need, so it goes on at your rate.");
    if (ok(r) && r > 0) { const x = r * pickOf(units, rateU)[2]; // lb an acre, or gallons an acre
      if (!liq && x > 200000) return say("That rate is more than 100 tons an acre: check it and its unit.");
      if (liq && x > 50000) return say("That rate is more than 50,000 gallons an acre: check it and its unit."); }
    const av = num(d.availN);
    if (d.kind === "manure" && ok(av) && (av < 0 || av > 100)) return say("The share of N available is 0 to 100%.");
    const row = { id: d.id, name: d.name, kind: d.kind, form, basis, a, availN: d.kind === "manure" && ok(av) ? av : null, rate: ok(r) && r > 0 ? r : null, rateU,
      dens: liq && W ? w0 : null, densU };
    const list = ownList(), i = list.findIndex(o => o.id === d.id);
    /* the cost calculator's own rate is kept in the product's unit (lb, or gallons for a liquid with no weight) and typed as
       shown (a liquid's in gal/ac or L/ha): a new weight a gallon keeps the gallons typed (the lb follow it); a change of
       unit (dry or liquid, a weight typed or taken away) drops it. A price saved in a unit the product no longer has is
       dropped too (the cost calculator asks for it again). */
    if (i >= 0) {
      const was = ownProduct(list[i]), now = ownProduct(row), W0 = was[7], W1 = now[7], x = mem.rate ? num(mem.rate[d.id]) : null;
      if (ok(x)) { if (byGal(was) !== byGal(now) || !W0 !== !W1) delete mem.rate[d.id]; else if (W0 > 0 && W1 > 0 && W0 !== W1) mem.rate[d.id] = (x / W0) * W1; }
      const c = (mem.cost || {})[d.id]; if (c && !perUnits(now).includes(c.u)) delete mem.cost[d.id];
    }
    if (i >= 0) list[i] = row; else list.push(row);
    mem.own = list; if (i < 0) mem.sel = [...new Set([...(mem.sel || []), d.id])]; keepMem(); // a new product is ticked; a changed one stays as it was
    ownEdit = null; drawBuy(buyNeed, true);
    const c = view && view.el.querySelector(`#fpBuy [data-fp-own-edit="${row.id}"]`); if (c) c.focus();
  }
  // a product's grade as shown; one a row revised: its N-P-K from the revised shares, marked
  const grade = q => (q[5] ? q[2] : marksOf(K_BUY).some(m => m.row.sub === q[0]) ? `${["N", "P", "K"].map(k => numTxt(q[4][k] || 0)).join("-")}, revised` : q[2]);
  // the products offered: N, P and K always; the others where this field's answer asks for them
  const offered = need => [...PRODUCTS, ...ownList().map(ownProduct)].filter(q => q[5] || ["N", "P", "K"].includes(q[3]) || ({
    Zn: need.Zn > 0 || need.znLow, Mn: need.Mn > 0, B: need.B > 0, S: need.S > 0,
    Ca: need.Ca > 0 || need.S > 0 || need.peanut || need.phHigh, lime: need.lime > 0 || need.phLow })[q[3]]);
  const chosen = need => { const on = new Set(mem.sel || []); return offered(need).filter(q => on.has(q[0])); };
  /* each chosen product's amount (lb an acre, rounded to 5 lb; zinc, manganese and boron products to 0.1 lb, so a small
     need is not lost; lime to 100 lb; a liquid of yours with no weight, gallons rounded to 0.5, its zinc, manganese or
     boron to 1 fl oz) and the nutrients they bring together: phosphate and potash first (their N, S and Cl counted), then
     the N still needed, the micronutrients, calcium, lime, and the S still needed (elemental sulfur, else gypsum when no
     calcium need set its amount) */
  function allocate(need, sel) {
    const amt = new Map(sel.map(q => [q[0], 0])), sup = {}, fx = {};
    const bring = (q, lb) => Object.entries(q[4]).forEach(([k, pc]) => { sup[k] = (sup[k] || 0) + (lb * pc) / 100; });
    // your own products with a rate: applied as typed, their nutrients first (fx: what they bring)
    const fixed = q => q[5] && q[6] > 0;
    sel.filter(fixed).forEach(q => { amt.set(q[0], q[6]); bring(q, q[6]); Object.entries(q[4]).forEach(([k, pc]) => { fx[k] = (fx[k] || 0) + (q[6] * pc) / 100; }); });
    const left = (k, x) => Math.max(0, (x || 0) - (fx[k] || 0));
    const share = (g, key, total) => { const L = sel.filter(q => q[3] === g && !fixed(q) && q[4][key] > 0); if (!(total > 0) || !L.length) return; L.forEach(q => { const lb = total / L.length / (q[4][key] / 100); amt.set(q[0], amt.get(q[0]) + lb); bring(q, lb); }); };
    share("P", "P", left("P", need.P)); share("K", "K", left("K", need.K));
    share("N", "N", Math.max(0, (need.N || 0) - (sup.N || 0)));
    share("Zn", "Zn", left("Zn", need.Zn)); share("Mn", "Mn", left("Mn", need.Mn)); share("B", "B", left("B", need.B)); share("Ca", "Ca", left("Ca", need.Ca)); share("lime", "lime", need.lime);
    const sLeft = Math.max(0, (need.S || 0) - (sup.S || 0));
    if (sLeft > 0) { if (sel.some(q => q[3] === "S" && !fixed(q) && q[4].S > 0)) share("S", "S", sLeft); else if (!(need.Ca > 0)) share("Ca", "S", sLeft); }
    const got = {};
    sel.forEach(q => { const micro = ["Zn", "Mn", "B"].includes(q[3]), r = byGal(q) ? (micro ? 1 / 128 : 0.5) : q[3] === "lime" ? 100 : micro ? 0.1 : 5, a = amt.get(q[0]);
      const lb = fixed(q) ? q[6] : r === 0.1 ? Math.round(a * 10) / 10 : Math.round(a / r) * r; amt.set(q[0], lb); Object.entries(q[4]).forEach(([k, pc]) => { got[k] = (got[k] || 0) + (lb * pc) / 100; }); });
    return { amt, got };
  }
  /* the farmer's price of a product ($ per its unit) and rate (its unit an acre: lb, or gallons for a liquid of yours with
     no weight), kept on this device; an old price per lb carries over. A liquid's price is also per gallon or litre
     (MSU P2647 p. 18: 2,000 ÷ the weight a gallon is the gallons in a ton); one of yours with no weight, only so. */
  const costOf = id => { const c = (mem.cost || {})[id]; if (c) return c; const old = num((mem.price || {})[id]); return ok(old) && old > 0 ? { p: old, u: "lb" } : { p: null, u: metric() ? "tonne" : "ton" }; };
  const perUnits = q => (byGal(q) ? ["gal", "L"] : lbGal(q) ? [...Object.keys(PER), "gal", "L"] : Object.keys(PER));
  const priceUnit = q => { const u = costOf(q[0]).u, L = perUnits(q); return L.includes(u) ? u : byGal(q) ? (metric() ? "L" : "gal") : L.includes(metric() ? "tonne" : "ton") ? (metric() ? "tonne" : "ton") : L[0]; };
  const perBase = (q, u) => (u === "gal" || u === "L" ? (byGal(q) ? 1 : lbGal(q)) / (u === "L" ? GAL_L : 1) : PER[u]); // the product's units (lb or gallons) in one price unit
  /* the price as saved, while its unit is still offered for the product: one saved per gallon or litre for a product that
     has lost its gallons (a grade revised; yours made dry), or per a weight for yours now counted by the gallon, is not read
     in another unit (null: not set, so its cost shows a dash and the card asks for the price again) */
  const priceOf = q => { const c = costOf(q[0]), x = num(c.p); return perUnits(q).includes(c.u) && ok(x) && x > 0 ? x : null; };
  const priceGone = q => { const c = costOf(q[0]), x = num(c.p); return ok(x) && x > 0 && !perUnits(q).includes(c.u); };
  const priceLb = q => { const x = priceOf(q), d = perBase(q, priceUnit(q)); return x !== null && d > 0 ? x / d : null; };
  const rateOf = (id, rec) => { const x = num((mem.rate || {})[id]); return ok(x) && x >= 0 ? x : rec; };
  // the cost calculator's rate as typed and shown: a liquid's in gal/ac (L/ha), the others in lb/ac (kg/ha)
  const rateShow = (q, x) => (volOK(q) ? (metric() ? galOf(q, x) * LHA : galOf(q, x)) : metric() ? x * KG * HA : x);
  const rateBack = (q, v) => (volOK(q) ? (metric() ? v / LHA : v) * (byGal(q) ? 1 : lbGal(q)) : metric() ? v / (KG * HA) : v);
  const rateUnit = q => (volOK(q) ? (metric() ? "L/ha" : "gal/ac") : metric() ? "kg/ha" : "lb/ac");
  function drawBuy(need, force) {
    const v = view, el = v && v.el.querySelector("#fpBuy");
    if (!el || !v.live()) return;
    const prev = buyNeed;
    buyNeed = need && (["N", "P", "K", "S", "Zn", "Mn", "B", "Ca", "lime"].some(k => need[k] > 0) || need.phLow || need.phHigh) ? need : null;
    if (!buyNeed) { el.innerHTML = ""; return; }
    // a field of the card has the focus (typing a price): its numbers only, with the amounts on show
    if (!force && el.contains(document.activeElement) && document.activeElement.matches("input, select")) { if (prev && prev._amt && !buyNeed._amt) buyNeed._amt = prev._amt; buyNumbers(); return; }
    const off = offered(buyNeed), sel = chosen(buyNeed), on = new Set(sel.map(q => q[0]));
    const box = GROUPS.map(([g, title]) => { const L = off.filter(q => !q[5] && (g === "x" ? !["N", "P", "K"].includes(q[3]) : q[3] === g)); return L.length ? `<p class="fp-gl">${title}</p>${L.map(q => `<label class="fp-pick"><input type="checkbox" data-fp-sel="${q[0]}" ${on.has(q[0]) ? "checked" : ""}> ${esc(q[1])} <small>${esc(q[3] === "lime" ? (buyNeed.limeBasis || "the soil lab's rate") : grade(q))}</small></label>`).join("")}` : ""; }).join("");
    const mine = off.filter(q => q[5]);
    const ownBox = `<p class="fp-gl">Your own products</p>${mine.map(q => `<div class="fp-own-pick"><label class="fp-pick"><input type="checkbox" data-fp-sel="${q[0]}" ${on.has(q[0]) ? "checked" : ""}> ${esc(q[1])} <small>${esc(q[2])}${q[6] > 0 ? `; ${esc(amtTxt(q, q[6]))}` : ""}</small></label> <button type="button" class="link" data-fp-own-edit="${esc(q[0])}">Change</button></div>`).join("")}
      ${ownEdit ? ownForm() : `<button type="button" class="link" data-fp-own-add>+ Add your own product (a fertilizer, a manure or compost, or an amount and a cost; dry or liquid)</button>`}`;
    const pick = `<details class="fp-msel" ${keep("buySel")}><summary>Fertilizers you use <small>${sel.length ? `(${sel.length} chosen)` : "(choose)"}</small></summary><div class="fp-msel-box">${box}${ownBox}</div></details>`;
    let body = `<p class="fine">Tick the fertilizers you use: the amounts to apply then show here.</p>`;
    if (sel.length) {
      const { amt, got } = allocate(buyNeed, sel);
      const cols = Object.keys(NUTS).filter(k => buyNeed[k] > 0 || (got[k] > 0 && k !== "Cl") || (k === "Cl" && buyNeed.Cl > 0));
      const ru = metric() ? "kg/ha" : "lb/ac", cell = (k, x) => { if (!(x > 0)) return "—"; const y = metric() ? x * KG * HA : x; return y < 1 ? nice(y) : fmt(y, y < 10 ? 1 : 0); }; // numbers in the table's unit (under 10 to a tenth; under 1, two figures)
      const rows = sel.map(q => { const x = amt.get(q[0]), w = x > 0 ? lbOf(q, x) : null;
        const noRate = !(x > 0) && ((q[3] === "lime" && buyNeed.phLow) || (q[3] === "Ca" && !(buyNeed.Ca > 0) && !(buyNeed.S > 0)) || (q[3] === "Zn" && !(buyNeed.Zn > 0)));
        // the amount in the table's unit, with a liquid's gallons (litres) or a small amount's oz (g) beside it; a liquid of yours with no weight: its gallons
        const main = x > 0 ? (w !== null ? cell("x", w) : volTxt(galOf(q, x))) : noRate ? "your lab's rate" : q[5] && q[3] === "own" ? "type a rate" : "not needed";
        const side = !(x > 0) || w === null ? "" : volOK(q) ? volTxt(galOf(q, x)) : isLiq(q) ? "gallons not known" : smallTxt(w);
        return `<tr><td>${esc(pname(q))} <small>${esc(q[3] === "lime" ? "" : grade(q))}</small></td><td><b>${main}</b>${side ? ` <small>${esc(side)}</small>` : ""}${q[5] && q[6] > 0 ? " <small>your rate</small>" : ""}</td>${cols.map(k => `<td>${cell(k, (x * (q[4][k] || 0)) / 100)}</td>`).join("")}</tr>`; }).join("");
      const up = buyNeed.upP || buyNeed.upK;
      const left = ["N", "P", "K"].filter(k => buyNeed[k] > 0 && (got[k] || 0) < buyNeed[k] * 0.9).map(k => `${{ N: "nitrogen", P: "phosphate", K: "potash" }[k]} (${mass(buyNeed[k] - (got[k] || 0))} more)`);
      const shr = q => !(q[5] && q[6] > 0) && q[3] !== "own"; // a product that shares its nutrient (not one of your own at your rate)
      const liqs = sel.filter(q => !q[5] && isLiq(q) && (amt.get(q[0]) > 0 || rateOf(q[0], 0) > 0)), wl = liqs.filter(q => lbGal(q)), nl = liqs.filter(q => !lbGal(q)); // the liquids applied
      const gone = sel.filter(priceGone); // a price saved in a unit no longer offered: asked for again
      const notes = [sel.some(q => shr(q) && sel.filter(r => shr(r) && r[3] === q[3]).length > 1) ? "Two products ticked for one nutrient share it evenly." : "",
        sel.some(q => !q[5] && q[4].N && q[3] !== "N") && sel.some(q => q[3] === "N") ? "The phosphate product's nitrogen is counted first." : "", // your own products have their own note
        up ? "With no soil test the phosphate and potash are the most the crop could need." : "",
        sel.some(q => q[3] === "lime") ? `Lime: ${esc(buyNeed.limeBasis || "rate as the guide gives it")}; divide by your limestone's neutralizing value (as a fraction) for its own rate.` : "",
        sel.some(q => q[3] === "Ca") && buyNeed.phHigh && !buyNeed.peanut ? "Gypsum adds calcium and sulfur; it does not lower the pH (it helps soils high in sodium)." : "",
        // the liquids' gallons: each one's weight a gallon (params.json, cited there); a grade revised gets none
        wl.length ? `${metric() ? "Litres" : "Gallons"} of ${andList(wl.map(q => `${esc(q[2])} at ${metric() ? `${numTxt(+(lbGal(q) / KGL).toFixed(3))} kg a litre (${numTxt(lbGal(q))} lb a gallon)` : `${numTxt(lbGal(q))} lb a gallon`}`))}: the weight the Extension guides print; your dealer's sheet gives your product's.` : "",
        nl.length ? `${andList(nl.map(q => esc(pname(q))))}: ${nl.some(q => GAL[q[0]]) ? "a revised grade gets no gallons (the weight a gallon is the standard grade's)" : "no weight a gallon in this app, so no gallons"}.` : "",
        sel.some(q => q[5]) ? `Your own products are as you typed them${sel.some(q => q[5] && q[6] > 0) ? "; one with your rate is applied at it and its nutrients count first" : ""}${sel.some(q => q[5] && q[5].kind === "manure" && ok(num(q[5].availN))) ? "; a manure's N counts at the share available this season" : ""}${sel.some(byGal) ? "; a liquid with no weight typed is in gallons only" : ""}.` : "",
        gone.length ? `Type the price again for ${andList(gone.map(q => `${esc(pname(q))} (saved per ${esc(PER_NAME[costOf(q[0]).u] || String(costOf(q[0]).u))})`))}: ${gone.length > 1 ? "those units are not offered for them" : "that unit is not offered for it"} now.` : "",
        left.length ? `Not yet covered: ${left.join(", ")}: tick a product for it.` : ""].filter(Boolean);
      body = `<div class="fp-scroll"><table class="fp-y fp-rec"><thead><tr><th>Recommended, ${ru}</th><th>Apply</th>${cols.map(k => `<th>${NUTS[k]}</th>`).join("")}</tr></thead><tbody>${rows}
        <tr class="fp-tot"><td>Nutrients supplied</td><td></td>${cols.map(k => `<td>${cell(k, got[k] || 0)}</td>`).join("")}</tr>
        <tr class="fp-tot"><td>The guide's rate${up ? " (up to)" : ""}</td><td></td>${cols.map(k => `<td>${buyNeed[k] > 0 ? cell(k, buyNeed[k]) : "—"}</td>`).join("")}</tr></tbody></table></div>
        ${notes.length ? `<p class="fine" data-nofold>${notes.join(" ")}</p>` : ""}`;
      // the cost calculator: each product's rate (placeholder: the amount above; a liquid's in gal/ac or L/ha), price and its unit; the field's size
      const rtxt = y => String(y >= 1 ? +y.toFixed(1) : +y.toFixed(3));
      const shownRate = q => { const x = num((mem.rate || {})[q[0]]); return ok(x) ? rtxt(rateShow(q, x)) : ""; };
      const recShown = (q, x) => { const y = rateShow(q, x); return String(y >= 100 ? Math.round(y) : y >= 1 ? +y.toFixed(1) : +y.toPrecision(2)); };
      const anyVol = sel.some(volOK); // a liquid chosen: each rate with its unit beside it
      body += `<details class="fp-more fp-fold" ${keep("buyCost")}><summary>Cost calculator for fertilizer</summary>
        <div class="fp-scroll"><table class="fp-y fp-cost"><thead><tr><th>Product</th><th>${anyVol ? "Rate" : `Rate, ${ru}`}</th><th>Price, $</th><th>per</th><th>Cost</th></tr></thead><tbody>${sel.map(q => { const p = priceOf(q), u = priceUnit(q);
          return `<tr><td>${esc(pname(q))}</td><td><input type="number" inputmode="decimal" min="0" step="any" data-fp-rate="${q[0]}" value="${shownRate(q)}" placeholder="${amt.get(q[0]) > 0 ? recShown(q, amt.get(q[0])) : "0"}" aria-label="Rate of ${esc(pname(q))}, ${rateUnit(q)}">${anyVol ? ` <small>${rateUnit(q)}</small>` : ""}</td>
            <td><input type="number" inputmode="decimal" min="0" step="any" data-fp-price="${q[0]}" value="${p !== null ? esc(String(p)) : ""}" placeholder="—" aria-label="Price of ${esc(pname(q))}, dollars"></td>
            <td><select data-fp-per="${q[0]}" aria-label="Price per">${perUnits(q).map(x => `<option value="${x}" ${u === x ? "selected" : ""}>${PER_NAME[x]}</option>`).join("")}</select></td><td data-buy-cost="${q[0]}">—</td></tr>`; }).join("")}
          <tr class="fp-tot"><td colspan="4">Total</td><td data-buy-cost="all">—</td></tr></tbody></table></div>
        <div class="fp-row"><label>Field size (${metric() ? "hectares" : "acres"}, optional)<input type="number" inputmode="decimal" min="0" step="any" data-fp-acres value="${esc(mem.acres ?? "")}"></label></div>
        <p class="fp-say" data-nofold id="fpBuyCost"></p></details>
        <p class="fine fp-buy-dl"><button type="button" class="link" data-fp-buy-dl="csv">Download this table (CSV)</button> · <button type="button" class="link" data-fp-buy-dl="print">Print it or save it as a PDF</button></p>`;
      buyNeed._amt = amt;
    }
    el.innerHTML = `<div class="card"><div class="card-h"><h3>Fertilizer to buy</h3>${rvLink("Products")}${info(`<p class="fine">Common products by their grade (% by weight: N, P₂O₅ and K₂O; zinc, manganese, boron, calcium and sulfur as named). The list offers zinc, manganese, boron, sulfur, gypsum or lime only where this field's answer asks for them or its pH is out of range. Amounts are an acre, rounded to 5 lb (zinc, manganese and boron products to 0.1 lb; lime to 100 lb). Liquids show their gallons an acre beside the pounds (litres a hectare in metric; 1 gal/ac = 9.354 L/ha), from the weight a gallon the Extension guides print: UAN 32 11.05 lb and UAN 28 10.7 lb (Illinois Agronomy Handbook), 10-34-0 11.6 lb (Wisconsin A2809 and California's FREP; the guides give 11.4 to 11.7); anhydrous ammonia stays in pounds. Amounts under 1 lb an acre (1 kg a hectare) also show in oz/ac (g/ha); under a gallon an acre (a litre a hectare), in fl oz/ac (mL/ha). The cost calculator takes your own rate (empty: the amount shown; a liquid's in gal/ac or L/ha), price and its unit (a ton is 2,000 lb, a tonne 1,000 kg; a liquid's also per gallon or litre), and the field's size; they stay on this device. Spreading and application costs are not included. “Add your own product” takes a fertilizer by its analysis (% by weight, ppm, lb per ton or kg per tonne; a liquid's in % by weight, ppm, lb per gallon, lb per 1,000 gallons or g per litre, with its weight a gallon or density), a manure or compost by its test (with the share of its N available this season), or only an amount and a cost, dry or liquid: for your own plan, kept on this device only. The table downloads as a CSV file, or prints or saves as a PDF.</p>`)}</div>
      ${pick}${body}${revCard(K_BUY)}</div>`;
    buyNumbers();
  }
  // the amounts for the field: a weight (tons or lb, t or kg; a small one in oz or g) and a volume (gallons or litres; a small one in fl oz or mL)
  const wTot = lb => { if (metric()) { const kg = lb * KG; return kg >= 1000 ? `${fmt(kg / 1000, 2)} t` : kg >= 1 ? `${nice(kg)} kg` : `${nice(kg * 1000)} g`; } return lb >= 2000 ? `${fmt(lb / 2000, 1)} tons` : lb >= 1 ? `${fmt(lb, 0)} lb` : `${nice(lb * 16)} oz`; };
  const vTot = g => { if (metric()) { const l = g * GAL_L; return l >= 1 ? `${fmt(l, l < 10 ? 1 : 0)} L` : `${nice(l * 1000)} mL`; } return g >= 1 ? `${fmt(g, g < 10 ? 1 : 0)} gal` : `${nice(g * 128)} fl oz`; };
  // the cost calculator's numbers, filled in place (typing keeps the field's focus)
  function buyNumbers() {
    const v = view, el = v && v.el.querySelector("#fpBuy");
    if (!el || !buyNeed || !buyNeed._amt) return;
    const put = (q, html) => { const x = el.querySelector(q); if (x) x.innerHTML = html; };
    const sel = chosen(buyNeed).filter(q => buyNeed._amt.has(q[0]));
    const ac = num(mem.acres), fieldN = ok(ac) && ac > 0 ? ac : null, field = fieldN && (metric() ? fieldN * HA : fieldN); // in acres
    let total = 0, priced = true;
    const buy = [];
    sel.forEach(q => {
      const lb = rateOf(q[0], buyNeed._amt.get(q[0])), pr = priceLb(q);
      if (!(lb > 0)) { put(`[data-buy-cost="${q[0]}"]`, "—"); return; }
      buy.push([q, lb]);
      if (pr === null) { priced = false; put(`[data-buy-cost="${q[0]}"]`, "—"); return; }
      total += lb * pr; put(`[data-buy-cost="${q[0]}"]`, perArea(lb * pr));
    });
    put(`[data-buy-cost="all"]`, buy.length && priced ? `<b>${perArea(total)}</b>` : "—");
    // each product for the field: a liquid's gallons (litres) with its weight in brackets; one of yours with no weight, gallons only
    const forField = (q, x) => { const g = galOf(q, x), w = lbOf(q, x); return volOK(q) ? `<b>${vTot(g)}</b>${w !== null ? ` (${wTot(w)})` : ""}` : `<b>${wTot(w)}</b>`; };
    put("#fpBuyCost", !buy.length ? "" : !field ? `Type the field's size to see what to buy for it.`
      : `For ${fmt(fieldN, fieldN < 10 ? 1 : 0)} ${metric() ? "hectares" : "acres"}: ${buy.map(([q, lb]) => `${forField(q, lb * field)} of ${esc(pname(q).toLowerCase())}`).join(", ")}${priced ? `: <b>${money(total * field)}</b> in all` : "; type the prices to see the cost"}.`);
  }

  // the card's table as a report: the place, the crop, each product's amount, nutrients, your rate, price and cost, the totals;
  // with a liquid chosen, its gallons (litres) an acre and for the field in their own columns
  function buyReport() {
    if (!buyNeed) return null;
    const sel = chosen(buyNeed);
    if (!sel.length) return null;
    const { amt, got } = allocate(buyNeed, sel), m = metric(), ru = m ? "kg/ha" : "lb/ac", conv = x => (m ? x * KG * HA : x);
    const r1 = x => { if (!(x > 0)) return ""; const y = conv(x); return String(y < 1 ? +y.toPrecision(2) : +y.toFixed(y < 10 ? 1 : 0)); };
    const V = sel.some(isLiq), vu = m ? "L/ha" : "gal/ac", rv = g => { if (!(g > 0)) return ""; const y = m ? g * LHA : g; return String(y < 1 ? +y.toPrecision(3) : +y.toFixed(y < 100 ? 1 : 0)); };
    const cols = Object.keys(NUTS).filter(k => buyNeed[k] > 0 || (got[k] > 0 && k !== "Cl") || (k === "Cl" && buyNeed.Cl > 0));
    const ac = num(mem.acres), fieldN = ok(ac) && ac > 0 ? ac : null, field = fieldN && (m ? fieldN * HA : fieldN);
    const f3 = (y, d) => String(y >= 10 ? +y.toFixed(d) : +y.toPrecision(3)); // a field's total: small ones to 3 figures
    // a line of the report: the volume columns only with a liquid chosen
    const line = (name, an, rec, recV, nuts, rate, rateV, price, per, cost, fw, fv) => [name, an, rec, ...(V ? [recV] : []), ...nuts, rate, ...(V ? [rateV] : []), price, per, cost, fw, ...(V ? [fv] : [])];
    let total = 0, priced = true;
    const rows = sel.map(q => {
      const rec = amt.get(q[0]), lb = rateOf(q[0], rec), pr = priceLb(q), p = priceOf(q), cost = lb > 0 && pr !== null ? lb * pr : null;
      if (lb > 0) { if (cost === null) priced = false; else total += cost; }
      const w = x => (lbOf(q, x) === null ? "" : r1(x)), g = x => (volOK(q) ? rv(galOf(q, x)) : "");
      return line(pname(q), (q[3] === "lime" ? buyNeed.limeBasis || "" : grade(q)) + (q[5] && q[6] > 0 ? "; your rate" : ""), w(rec), g(rec), cols.map(k => r1((rec * (q[4][k] || 0)) / 100)), w(lb), g(lb),
        p !== null ? String(p) : "", p !== null ? PER_NAME[priceUnit(q)] || priceUnit(q) : "", cost === null ? "" : (m ? cost * HA : cost).toFixed(2),
        field && lb > 0 && lbOf(q, lb) !== null ? f3(m ? (lb * field * KG) / 1000 : lb * field, m ? 2 : 0) : "",
        field && lb > 0 && volOK(q) ? f3(galOf(q, lb) * field * (m ? GAL_L : 1), 0) : "");
    });
    const h = (view && view.here) || {}, place = [h.county && h.county.name, h.stName].filter(Boolean).join(", ");
    const head = line("Product", "Analysis", `Recommended, ${ru}`, `Recommended, ${vu}`, cols.map(k => `${NUTS[k]}, ${ru}`), `Your rate, ${ru}`, `Your rate, ${vu}`, "Price, $", "per", `Cost, $/${m ? "ha" : "ac"}`, `For the field, ${m ? "t" : "lb"}`, `For the field, ${m ? "L" : "gal"}`);
    const blank = cols.map(() => "");
    const tot = [line("Nutrients supplied", "", "", "", cols.map(k => r1(got[k] || 0)), "", "", "", "", "", "", ""), line(`The guide's rate${buyNeed.upP || buyNeed.upK ? " (up to)" : ""}`, "", "", "", cols.map(k => (buyNeed[k] > 0 ? r1(buyNeed[k]) : "")), "", "", "", "", "", "", ""),
      line("Total", "", "", "", blank, "", "", "", "", priced && rows.length ? (m ? total * HA : total).toFixed(2) : "", "", ""),
      ...(field && priced && rows.length ? [line(`Total for the field (${fmt(fieldN, fieldN < 10 ? 1 : 0)} ${m ? "ha" : "acres"}), $`, "", "", "", blank, "", "", "", "", (total * field).toFixed(2), "", "")] : [])];
    const up = buyNeed.upP || buyNeed.upK, gap = ["N", "P", "K"].filter(k => buyNeed[k] > 0 && (got[k] || 0) < buyNeed[k] * 0.9).map(k => `${{ N: "nitrogen", P: "phosphate", K: "potash" }[k]} (${r1(buyNeed[k] - (got[k] || 0))} ${ru} more)`);
    const wl = sel.filter(q => !q[5] && lbGal(q) && (amt.get(q[0]) > 0 || rateOf(q[0], 0) > 0));
    return { title: `${WG.config.name}: fertilizer to buy`, meta: [["Place", place], ["Crop", cropShort(S.crop)], ["Water", S.irr ? "irrigated" : "dryland"], ["Made", today()], ...(fieldN ? [["Field size", `${fmt(fieldN, fieldN < 10 ? 1 : 0)} ${m ? "ha" : "acres"}`]] : [])],
      head, rows, tot, note: ["A planning estimate from the Field plan at this place; your own products and prices as you typed them. The guide's rate is the recommendation for this field's numbers; your county agent or crop adviser can check it.",
        up ? "With no soil test the phosphate and potash are the most the crop could need." : "",
        wl.length ? `${m ? "Litres" : "Gallons"} from the weight a gallon the Extension guides print: ${wl.map(q => `${q[2]} ${numTxt(lbGal(q))} lb${m ? ` (${numTxt(+(lbGal(q) / KGL).toFixed(3))} kg a litre)` : ""}`).join(", ")}${m ? "; 1 gal/ac = 9.354 L/ha" : ""}.` : "",
        sel.some(byGal) ? "A liquid of your own with no weight typed is in gallons only." : "",
        gap.length ? `Not yet covered: ${gap.join(", ")}.` : ""].filter(Boolean).join(" ") };
  }
  function buyDownload(how) {
    const R = buyReport();
    if (!R) return;
    if (how === "csv") {
      // a cell as CSV writes it; a text that starts like a formula (=, +, -, @) gets a ' so a spreadsheet shows it as text
      const q = v => { let t = String(v ?? ""); if (/^[=+\-@\t\r]/.test(t) || (/^\d+([-\/.]\d+)+$/.test(t) && !/^\d+\.\d+$/.test(t))) t = `'${t}`; return /[",\n\r]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
      const lines = [[R.title], ...R.meta, [], R.head, ...R.rows, ...R.tot, [], [R.note]].map(r => r.map(q).join(","));
      WG.util.download(`fertilizer-to-buy-${today()}.csv`, "\ufeff" + lines.join("\r\n"), "text/csv");
      return;
    }
    const td = r => r.map(x => `<td>${esc(x)}</td>`).join("");
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(R.title)}</title><style>body{font:13px/1.4 Arial,Helvetica,sans-serif;margin:24px;color:#1c2420}h1{font-size:18px;margin:0 0 8px}table{border-collapse:collapse;margin:10px 0}td,th{border:1px solid #bbb;padding:4px 6px;text-align:right}td:first-child,th:first-child,td:nth-child(2),th:nth-child(2){text-align:left}th{background:#f0eee6}tr.tot td{font-weight:bold;background:#faf9f5}.meta td{border:none;text-align:left;padding:1px 10px 1px 0}p{font-size:11px;color:#555}</style></head><body>
      <h1>${esc(R.title)}</h1><table class="meta">${R.meta.map(r => `<tr>${td(r)}</tr>`).join("")}</table>
      <table><thead><tr>${R.head.map(x => `<th>${esc(x)}</th>`).join("")}</tr></thead><tbody>${R.rows.map(r => `<tr>${td(r)}</tr>`).join("")}${R.tot.map(r => `<tr class="tot">${td(r)}</tr>`).join("")}</tbody></table><p>${esc(R.note)}</p></body></html>`;
    const w = window.open("", "_blank");
    if (!w) { WG.util.download(`fertilizer-to-buy-${today()}.html`, html, "text/html"); return; } // pop-ups blocked: the page as a file, to open and print
    w.document.open(); w.document.write(html); w.document.close(); w.focus();
    setTimeout(() => { try { w.print(); } catch (e) { /* the reader prints from the page */ } }, 300);
  }
  // your own products: add, change, save, cancel, delete; the download
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("[data-fp-own-add], [data-fp-own-edit], [data-fp-own-act], [data-fp-buy-dl]");
    if (!b || !view || !view.el.contains(b)) return;
    const el = view.el.querySelector("#fpBuy"), ds = b.dataset;
    if (ds.fpBuyDl) return buyDownload(ds.fpBuyDl);
    if ("fpOwnAdd" in ds) ownEdit = { id: `own-${rid(6)}`, name: "", kind: "fert", form: "dry", basis: "pct", a: {}, availN: null, rate: null, rateU: metric() ? "kg" : "lb", dens: null, densU: metric() ? "kgl" : "lbgal" };
    else if (ds.fpOwnEdit) { const o = ownList().find(x => x.id === ds.fpOwnEdit); if (!o) return; ownEdit = JSON.parse(JSON.stringify(o)); }
    else if (ds.fpOwnAct === "save") return ownSave(el);
    else if (ds.fpOwnAct === "cancel") ownEdit = null;
    else if (ds.fpOwnAct === "del") {
      const id = ownEdit && ownEdit.id;
      mem.own = ownList().filter(o => o.id !== id); mem.sel = (mem.sel || []).filter(x => x !== id);
      ["cost", "rate"].forEach(k => { if (mem[k]) delete mem[k][id]; });
      keepMem(); ownEdit = null;
    }
    OPEN.add("buySel");
    drawBuy(buyNeed, true);
    const f = el && el.querySelector('.fp-own-form [data-fp-own="name"]'), add = el && el.querySelector("[data-fp-own-add]");
    if (f && ("fpOwnAdd" in ds || ds.fpOwnEdit)) f.focus(); else if (add) add.focus();
  });
  document.addEventListener("input", e => {
    const t = e.target.closest && e.target.closest("[data-fp-own], [data-fp-own-a]");
    if (!t || !ownEdit || !view || !view.el.contains(t)) return;
    if (t.dataset.fpOwnA) { ownEdit.a = ownEdit.a || {}; ownEdit.a[t.dataset.fpOwnA] = t.value; } else ownEdit[t.dataset.fpOwn] = t.value;
  });
  document.addEventListener("change", e => {
    const t = e.target.closest && e.target.closest("select[data-fp-own]");
    if (!t || !ownEdit || !view || !view.el.contains(t)) return;
    const k = t.dataset.fpOwn;
    ownEdit[k] = t.value;
    // dry or liquid: the rate's unit and the analysis's basis from that form's lists (the system's first unit; % by weight)
    if (k === "form") { if (!rateList(t.value).some(u => u[0] === ownEdit.rateU)) ownEdit.rateU = rateList(t.value)[0][0]; if (!basisList(t.value).some(b => b[0] === ownEdit.basis)) ownEdit.basis = "pct"; if (!ownEdit.densU) ownEdit.densU = metric() ? "kgl" : "lbgal"; }
    if (["kind", "form", "basis"].includes(k)) { drawBuy(buyNeed, true); const x = view.el.querySelector(`#fpBuy [data-fp-own="${k}"]`); if (x) x.focus(); } // the form's boxes follow what it is
  });

  /* the fertilizer answer card (#fpFert), drawn again with every change of the soil test or the crop; then the
     Fertigation tab's card, which splits its N (view.nSeason: { crop, N (lb an acre, after the credits; null: none
     given), wait (Texas's irrigation-water credit still waiting for the typical irrigation), notCounted (that credit not
     counted: the weather could not be read, or too few whole seasons for the planting date), out (a state recipe's
     results, for a split whose preplant is one of them: Arizona's Nfall), given (the inputs, choices and goal a state
     recipe's results were worked out from, for a split whose preplant share is of the N before an N credit: Arkansas
     corn), why (a state recipe's N empty: its nitrogen line's words, "needs the expected tuber yield"), tested (the rates are from a soil
     test typed) }) */
  function drawFert() { fertCard(); fgRun = drawFertig(); drawAns(); }
  function fertCard() {
    const v = view, el = v && v.el.querySelector("#fpFert");
    if (!el || !v.live()) return;
    const FT = v.here.fert, NG = v.here.ng || {}, crop = S.crop, name = cropShort(crop);
    v.limeAt = null; v.fertOut = null; v.nSeason = null; v.ans.fert = null; v.rates = null; v.tested = false;
    if (!FT) { if (v.here.recipe) drawFertRecipe(v, el); else { el.innerHTML = ""; drawBuy(null); } return; }
    const ci = v.el.querySelector('#fpTest [data-fp-f="cuts"]');
    if (ci && !ci.value) ci.placeholder = String(cutsNow());
    const R = fertilize(FT, crop, v.here);
    /* the irrigation water's nitrate with no typical irrigation to count it by: it waits while the weather loads, or for
       a reload when the weather could not be read (v.wErr); with the weather read but too few whole seasons in it for
       this planting date (drawOut's v.irrFew) none comes, so it is not counted, said plainly (2026-12-15). A typical year
       that needs no irrigation gives the water none (R.waterNone), said so, not "none entered" (the review's fix, 2026-12-15) */
    const wFew = !!(R && R.waterWait && !v.wErr && ok(v.irrFew));
    v.nSeason = { crop, N: R && !R.nText ? R.N || 0 : null, wait: !!(R && R.waterWait && !v.wErr && !wFew), notCounted: !!(R && R.waterWait && (v.wErr || wFew)) };
    if (!R) { el.innerHTML = `<div class="card"><p class="fine">The Texas A&amp;M soil lab's recommendations have no row for ${esc(name.toLowerCase())}.</p></div>`; drawBuy(null); return; }
    const lb = x => UN.as("massArea", x, "lb/ac", 0), refs = revRefs(K_FERT, NG.refs), C = citer(refs);
    const has = F.has, m3 = F.method === "m3", P = fv("p"), K = fv("k"), soil = soilModel(), sv = WG.state.soil && !WG.state.soil.error ? WG.state.soil.surface : null;
    const ph = has ? fv("ph") : null, phSurvey = sv && ok(sv.ph) ? sv.ph : null, phUse = ok(ph) ? ph : phSurvey;
    const stat = (k, val, sub) => `<div class="stat"><div class="k">${k}</div><div class="v">${val}</div>${sub ? `<div class="s">${sub}</div>` : ""}</div>`;
    // bermudagrass's credits, in its tile's own line (the other crops' are the table under the tiles)
    const credits = R.credits.filter(c => c[0] !== "need").map(c => `${c[0] === "0–6 in" ? "soil nitrate, 0–6 in" : c[0] === "deeper" ? "soil nitrate below 6 in" : "nitrate in the irrigation water"} ${lb(c[1])}${c[2] ? ` (${esc(c[2])})` : ""}`);
    const lbN = x => (x > 0 ? UN.num("massArea", x, 0) : "none"), upN = x => (x > 0 ? `up to ${lbN(x)}` : "none"); // a tile's number alone: the unit is in the card's title (2026-12-22)
    const crL = R.credits.filter(c => c[0] !== "need"), crSum = crL.reduce((a, c) => a + c[1], 0), need = R.credits.find(c => c[0] === "need"), nNeed = need ? need[1] : R.row.par ? R.row.par[0] : null;
    // each tile's line: only what the headline does not say (a credit, a value to enter, the test's level)
    const nTile = R.nText ? stat("Nitrogen (N)", "see How and when", "<b>the lab gives no number for rice</b>")
      : stat("Nitrogen (N)", lbN(R.N), R.nFirst !== undefined ? `<b>${lb(R.nFirst)} for the first cutting, ${lb(R.nEach)} after each later one${credits.length ? `; the first less ${credits.join(", ")}` : ""}</b>` : credits.length ? (crop === "bermuda" ? `<b>less ${credits.join(", ")}</b>` : `<b>after ${lb(crSum)} of nitrate credits</b>`) : has ? `<b>${R.waterWait || R.waterNone || ["no3", "no3d"].concat(S.irr ? "wno3" : []).some(k => ok(fv(k))) ? `no nitrate credit${R.waterNone ? " (the irrigation water's is none: a typical year here needs no irrigation)" : !R.waterWait ? "" : wFew ? " (the irrigation water's is not counted: too few whole seasons in the weather record for this planting date)" : " yet (the irrigation water's waits for the typical irrigation)"}` : "no nitrate entered"}</b>` : "");
    /* where the N comes from (2026-12-22: 135 lb falling to 25 was one line of small bold text): the crop's need, each nitrate
       credit and what is left to apply, the numbers and the rounding as before; as a bar and a table */
    const mA = x => UN.num("massArea", x, 0), crW = Math.max(nNeed || 0, crSum), crName = { "0–6 in": "Soil nitrate, 0–6 in", deeper: "Soil nitrate below 6 in", water: "Irrigation water" };
    const crBox = crop !== "bermuda" && !R.nText && crSum > 0 && ok(nNeed) && crW > 0 ? `<p class="fp-gl">Where the N comes from, ${esc(UN.sym("massArea"))}</p>
        <div class="fp-cbar" aria-hidden="true">${crL.map(c => `<i class="c" style="width:${((100 * c[1]) / crW).toFixed(1)}%"></i>`).join("")}<i class="n" style="width:${((100 * Math.max(0, nNeed - crSum)) / crW).toFixed(1)}%"></i></div>
        <table class="fp-y fp-cred"><tbody><tr><td>${need ? `${esc(name)} needs, ${esc(need[2])}` : `${esc(name)}, the lab's line before credits`}</td><td>${mA(nNeed)}</td></tr>${crL.map(c => `<tr><td>${crName[c[0]]}${c[2] ? ` (${esc(c[2])})` : ""}</td><td>− ${mA(c[1])}</td></tr>`).join("")}<tr><td>Nitrogen to apply, rounded down to 5 lb</td><td>${mA(R.N)}</td></tr></tbody></table>` : "";
    const pk = (nut, el2, val, max, crit, test) => !has ? stat(nut, upN(max), "")
      : !m3 ? stat(nut, "—", "<b>use your lab's recommendation</b>")
      : !ok(test) ? stat(nut, upN(max), `<b>no ${el2} entered</b>`)
      : stat(nut, lbN(val), `<b>${el2} ${fmt(test, 0)} ppm: ${test >= crit ? "high enough" : `below ${crit} ppm`}</b> (none needed at ${crit} ppm or more${test < crit && val === 0 ? "; the lab's line for this goal reaches 0 first" : ""})`);
    const goalTxt = ok(R.goal) && GOAL_UNIT[crop] ? `${fmt(R.goal, crop === "cotton" || crop === "bermuda" || crop === "alfalfa" ? 1 : 0)} ${uTxt(GOAL_UNIT[crop])}` : "";
    const rowName = R.row.crop.replace(/\s+/g, " ").replace(/ ,/g, ",").replace(/ \)/g, ")"); // as the lab prints it
    /* the irrigation water's nitrate waits for the typical irrigation (the Irrigation tab's water plan); when the weather
       could not be read it waits for a reload, said on the card, not in the fold: a number typed is not used (2026-12-15).
       With too few whole seasons for the planting date (wFew) it does not wait: the card says it is not counted (2026-12-15) */
    const wFail = R.waterWait && v.wErr ? `<p class="fine"><b>The irrigation water's nitrate is not counted:</b> its credit needs the typical irrigation, from 30 years of daily weather here, which could not be read just now (reload it under Your field).</p>`
      : wFew ? `<p class="fine"><b>The irrigation water's nitrate is not counted:</b> its credit needs the typical irrigation, and the weather record here has too few whole seasons for this planting date (${v.irrFew}) to work one out (the Irrigation tab says the same).</p>` : "";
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
        // the table's cell, for the form (a lime revision names it)
        if (bin && rowv && ok(t)) v.limeAt = { sub: `${crop === "peanut" ? "peanutTable" : crop === "soybean" || crop === "alfalfa" ? "legumesTable" : "grassesTable"}|${crop === "peanut" ? (cls === 0 ? "sandLoamySand" : "sandyLoamLoam") : ["sandsLoamySands", "sandyLoams", "claysClayLoams"][cls]}|${bin.k}`, t };
      }
      if (ok(t) && t > 0) limeLb = t * 2000;
      warn.push(`<b>Acid soil (pH ${fmt(phUse, 1)}${ok(ph) ? "" : ", the soil survey's"}${range ? `; ${esc(name.toLowerCase())} does best at ${range[0]}–${range[1]}` : ""}):</b> lime may pay before fertilizer${ok(t) && t > 0 ? `: ${below ? "at least" : "about"} ${fmt(t, 1)} t/A of 100% ECCE limestone for this pH on ${esc(rowName)} (${esc(tab.note.replace(/^Minimum suggested limestone, t\/A of 100% ECCE limestone, |^Suggested limestone, t\/A, /, ""))})` : cls === null ? " (the soil survey's texture is not read, so no rate from AgriLife's table)" : ""}. A buffer-pH (lime requirement) test gives a better rate; divide by the limestone's ECCE (as a fraction) for the product rate.${C.cite(["scs2001_05", "scs2013_11"])}`);
    }
    if (ok(phUse) && phUse >= 7.8) warn.push(`<b>Alkaline or calcareous soil (pH ${fmt(phUse, 1)}${ok(ph) ? "" : ", the soil survey's"}):</b> the Mehlich III P test can read off on these soils, and iron or zinc can run short. ${esc((((NG.micro || {}).iron || {}).text) || "")}`);
    const zn = has ? fv("zn") : null, znG = (NG.micro || {}).zinc || {}, zc = znG.critical || {};
    if (ok(zn)) { const corn = crop === "corn" || crop === "sorghum", crit = (corn ? zc.cornSorghum : zc.otherCrops) ?? (corn ? 0.8 : 0.27); znLow = zn < crit; warn.push(`<b>Zinc ${fmt(zn, 2)} ppm (DTPA):</b> ${zn < crit ? `below ${crit} ppm, where AgriLife expects a response${corn ? " in corn and sorghum" : ""}. ${esc(znG.rate || "")}` : `at or above ${crit} ppm: no zinc needed.`} ${C.cite(znG.src)}`); }
    const pn = ((NG.legumes || {}).peanut) || {};
    if (crop === "peanut" && pn.calcium) warn.push(`<b>Calcium and inoculation for peanuts:</b> ${esc(pn.calcium.soilTest || "")} ${esc(pn.calcium.gypsum || "")} ${esc(pn.inoculation || "")}${C.cite(pn.calcium.src || pn.src)}`);
    (NG.cautions || []).filter(x => !x.crops || x.crops.includes(crop)).forEach(t => warn.push(`${esc(t.text)}${C.cite(t.src)}`)); // a revision's caution
    if (has && m3 && ok(P) && P >= 200) warn.push(`<b>Phosphorus ${fmt(P, 0)} ppm:</b> above 200 ppm, Texas NRCS's nutrient management standard (590) starts to limit P from manure, effluent and biosolids (350 or 500 ppm by county and distance to water).${C.cite(["tx590app"])}`);
    // how and when: the lab's own note on its row, then AgriLife's timing for the crop
    const how = [];
    if (R.row.comment) how.push(`${esc(R.row.comment)} <small>(the lab's note)</small>`);
    if (R.nText) how.push(`${esc(R.nText.split("---")[0].trim())}.`);
    ((NG.timing || {})[crop] || []).forEach(t => how.push(`${esc(t.text)}${C.cite(t.src)}${t.nonTexas ? " <small>(outside Texas)</small>" : ""}`));
    // placement: the crop's own lines (an item with "crops", e.g. potato's banding), then the first two general ones
    const PL = NG.placement || [];
    if (has && m3 && (R.P > 0 || R.K > 0)) PL.filter(t => (t.crops || []).includes(crop)).concat(PL.filter(t => !t.crops).slice(0, 2)).forEach(t => how.push(`${esc(t.text)}${C.cite(t.src)}`));
    if (!R.nText && R.N > 0) (NG.tillage || []).slice(0, 3).filter((t, i) => i !== 1).forEach(t => how.push(`${esc(t.text)}${C.cite(t.src)}`));
    if (R.waterWait && !v.wErr && !wFew) how.push("The irrigation water's nitrate is counted once the typical irrigation is worked out (the Irrigation tab's water plan, from 30 years of weather here).");
    /* the lines for the other water go last, under their own name (2026-12-22): a dryland field's on N through the water, an
       irrigated field's on dryland; none is left out */
    const otherW = S.irr ? /^Dryland/ : /^(Fertigation|High Plains LEPA|Subsurface drip|Irrigated:|Under a center pivot)/;
    const here1 = how.filter(h => !otherW.test(h)), there = { title: S.irr ? "If the field is dryland" : "If the field is irrigated", lines: how.filter(h => otherW.test(h)) };
    const src = [FT.calculator && FT.calculator.formulas ? `Texas A&amp;M AgriLife Soil, Water and Forage Testing Laboratory, <a href="${esc(FT.calculator.formulas.recommendations.url)}" target="_blank" rel="noopener">Soil Fertility Recommendation Calculator</a> (2023; ${crop === "cotton" ? "for cotton its P and K run higher than the lab's 2012 printed tables, and the calculator is used" : "the same lines as its 2012 tables"})` : "",
      crop === "cotton" && FT.calculator.formulas.cottonN ? `AgriLife <a href="${esc(FT.calculator.formulas.cottonN.url)}" target="_blank" rel="noopener">Cotton N Calculator</a>` : ""].filter(Boolean).join("; ");
    const tested = has && ["no3", "p", "k", "ph", "zn", "no3d"].some(k => ok(fv(k)));
    v.nSeason.tested = tested; // the Fertigation headline's colour, as this card's
    const HL = [["N", R.nText ? null : R.N || 0, false], ["P₂O₅", has && !m3 ? null : has && ok(R.P) ? R.P : R.maxP, !(has && m3 && ok(R.P))], ["K₂O", has && !m3 ? null : has && ok(R.K) ? R.K : R.maxK, !(has && m3 && ok(R.K))]];
    // the goal left empty as NASS's all-fields average: how much of the crop here is irrigated, as a state guide's card says
    const allNote = allFieldsNote(crop, goalDefault(crop, v.here, soil), fv(`goal:${crop}`), v.here);
    const heroSub = `${goalTxt ? `At a yield goal of ${esc(goalTxt)}${allNote}${R.beyond ? ` (${esc(R.beyond)})` : ""}. ` : ""}${tested ? "From your soil test values." : has ? "No soil test values entered yet: the lab's rates without a test." : "No soil test: nitrogen with no credit for nitrate in the soil, and the most phosphate and potash the crop could need."}${R.nText ? " Nitrogen for rice: the Texas Rice Production Guidelines (How and when)." : ""}${has && !m3 ? " Phosphate and potash: use your lab's recommendation (these rates are for Mehlich III)." : ""}`;
    el.innerHTML = `${fertHero(name, HL, heroSub, tested)}<div class="card fp-ans"><div class="card-h"><h3>Each nutrient <small>${esc(UN.sym("massArea"))}</small></h3>${rvLink("Fertilizer")}</div>
        <div class="stat-grid fp-nut">${nTile}${pk("Phosphate (P₂O₅)", "P", R.P, R.maxP, R.pCrit, P)}${pk("Potash (K₂O)", "K", R.K, R.maxK, R.kCrit, K)}</div>${crBox}${wFail}
        ${revLine(K_FERT, C)}
        ${foldHow(here1, warn, there)}
        ${C.list(`<p class="fine">The lab's row used: ${esc(rowName)}${R.goalFrom && R.goalFrom !== "you" ? ` (the yield goal from ${esc(R.goalFrom.replace(/ \(.*$/, ""))})` : ""}. Rates in pounds of N, P₂O₅ and K₂O an acre, rounded down to 5 lb, as the lab does; 0 at and above the critical level. Source: ${src}. A planning figure: your lab's own recommendation with your soil test, and your county Extension agent, come first.</p>`)}
      </div>`;
    drawBuy(R.nText && !(R.P > 0 || R.K > 0 || !has) ? null : { N: R.nText ? 0 : R.N || 0, P: has && m3 && ok(R.P) ? R.P : R.maxP || 0, K: has && m3 && ok(R.K) ? R.K : R.maxK || 0, upP: !(has && m3 && ok(R.P)), upK: !(has && m3 && ok(R.K)),
      lime: limeLb, limeBasis: limeLb ? "AgriLife's table, as 100% ECCE limestone" : "", phLow: ok(phUse) && phUse < (range ? range[0] : 5.5), phHigh: ok(phUse) && phUse >= 7.8, peanut: crop === "peanut", znLow });
  }

  /* ---------- the choices ---------- */
  function redraw(choose) { if (!view) return; if (choose) drawChoose(); drawOut(); drawFert(); drawStages(); }
  // Your field's jump links: the part of the plan, at the top of the panel
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("[data-fp-jump]");
    if (!b || !view || !view.el.contains(b)) return;
    const t = view.el.querySelector(`#${b.dataset.fpJump}`);
    /* Stages: the reader asked to see them, so their fold opens: now, or when the part is drawn if it is still being
       read (stJump); a crop with no fold (no stages here) leaves the next crop's folded */
    if (b.dataset.fpJump === "fpStages") {
      const card = t && t.querySelector("#fpStagesCard"), f = card && card.querySelector('details[data-fp-keep="stages"]');
      if (f) { f.open = true; OPEN.add("stages"); } else if (!card || stDrawn !== stTok) stJump = true;
    }
    if (t) t.scrollIntoView({ block: "start", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    /* a jump that also changes the tab (data-goto: Irrigation's line to the planting windows on the Fertilizer tab; js/app.js
       has shown the tab first, at its top, with the focus on its first heading), or from the answer's line, which goes away
       as its card comes on the screen: the focus to the card's heading */
    if (t && (b.dataset.goto || b.classList.contains("fp-ans-bar"))) WG.util.focusHead(t);
  });
  /* the text size of every tab (A A A in the results' head, index.html; one choice for the app since 2026-12-23, kept on
     this device): each tab's box is scaled (css/app.css), so its cards grow alike. The card at the top of the results
     stays there */
  const textSize = () => {
    const z = mem.zoom || 0;
    document.querySelectorAll("#panelBody > .tab").forEach(t => { t.dataset.fpSize = String(z); });
    document.querySelectorAll("button[data-fp-zoom]").forEach(x => { const on = +x.dataset.fpZoom === z; x.classList.toggle("on", on); x.setAttribute("aria-pressed", String(on)); });
  };
  textSize();
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("button[data-fp-zoom]");
    if (!b) return;
    const pb = $("#panelBody"), top = pb.getBoundingClientRect().top, was = pb.scrollTop;
    const card = was && [...pb.querySelectorAll(".tab:not([hidden]) :is(.card, .risk-card)")].find(c => c.getBoundingClientRect().bottom > top), r = card && card.getBoundingClientRect();
    mem.zoom = +b.dataset.fpZoom || 0; keepMem();
    textSize();
    if (r) { const now = card.getBoundingClientRect(); pb.scrollTop += r.top < top ? now.top - top + (top - r.top) / r.height * now.height : now.top - r.top; }
  });
  // the soil test: its toggle, its numbers (as typed: only the answer is drawn again, so the field keeps its focus) and its choices
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("[data-fp-test]");
    if (!b || !view || !view.el.contains(b)) return;
    F.has = b.dataset.fpTest === "1"; mem.ftHas = F.has; keepMem();
    drawTest(true); drawFert();
    const again = view.el.querySelector(`#fpTest [data-fp-test="${b.dataset.fpTest}"]`);
    if (again) again.focus({ preventScroll: true }); // the button drawn again keeps the focus (2026-12-22)
  });
  // the yield goal's button: USDA NASS's average put in the goal's box, as if typed (goalHintOf, 2026-12-22)
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("button[data-fp-goal]"), t = b && view && view.el.contains(b) && view.el.querySelector('#fpTest input[data-fp-f^="goal:"]');
    if (!t) return;
    t.value = b.dataset.fpGoal;
    t.dispatchEvent(new Event("input", { bubbles: true }));
    WG.say(`The yield goal is set to ${b.textContent.replace(/^Use /, "")}`);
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
    if (t.matches("select")) { // the unit chosen; a price saved in a unit no longer offered is not carried into it
      const id = t.dataset.fpPer, q = buyNeed && chosen(buyNeed).find(p => p[0] === id), c = costOf(id);
      mem.cost = mem.cost || {}; mem.cost[id] = { ...c, p: q && priceGone(q) ? null : c.p, u: t.value }; keepMem(); buyNumbers(); return; }
    const on = new Set(mem.sel || []); if (t.checked) on.add(t.dataset.fpSel); else on.delete(t.dataset.fpSel);
    mem.sel = [...on]; keepMem(); drawBuy(buyNeed, true);
  });
  document.addEventListener("input", e => {
    const t = e.target.closest && e.target.closest("input[data-fp-price], input[data-fp-rate], input[data-fp-acres]");
    if (!t || !view || !view.el.contains(t)) return;
    if (t.hasAttribute("data-fp-acres")) mem.acres = t.value;
    else if (t.hasAttribute("data-fp-rate")) { // kept in the product's unit an acre (lb; a liquid of yours with no weight, gallons), typed as shown (a liquid's gal/ac or L/ha)
      const x = num(t.value), q = buyNeed && chosen(buyNeed).find(p => p[0] === t.dataset.fpRate); mem.rate = mem.rate || {};
      mem.rate[t.dataset.fpRate] = ok(x) && x >= 0 ? (q ? rateBack(q, x) : metric() ? x / (KG * HA) : x) : null; }
    else { // the price, saved in the unit on show (one of your own liquids with no weight: per gallon or litre, by the units in use)
      const x = num(t.value), id = t.dataset.fpPrice, q = buyNeed && chosen(buyNeed).find(p => p[0] === id), c = costOf(id);
      mem.cost = mem.cost || {}; mem.cost[id] = { ...c, u: q ? priceUnit(q) : c.u, p: ok(x) && x > 0 ? x : null }; }
    keepMem(); buyNumbers();
  });
  document.addEventListener("change", e => {
    const t = e.target.closest && e.target.closest("select[data-fp-f]");
    if (!t || !view || !view.el.contains(t)) return;
    if (t.dataset.fpF.startsWith("c:")) {
      F.v[t.dataset.fpF] = t.value;
      // a split chosen on the Fertigation card gives way to the one this choice picks, where a split of the crop names it
      const k = t.dataset.fpF.slice(2), fc = view.here.fg && view.here.fg.crops ? view.here.fg.crops[S.crop] : null;
      if (fc && (fc.patterns || []).some(p => fgChs(p).some(c => c.key === k))) delete FG_PAT[`${view.here.st}|${S.crop}`];
    } else F[t.dataset.fpF] = t.value;
    const full = t.parentElement && t.parentElement.querySelector("[data-fp-full]"), o = t.options[t.selectedIndex];
    if (full && o) { full.textContent = o.title; full.hidden = o.title === o.textContent; }
    const pl = t.parentElement && t.parentElement.querySelector("[data-fp-place]"); // your own choice: no longer the place's
    if (pl) pl.hidden = true;
    const R = view.here.recipe, gm = R && R.crops && R.crops[S.crop] ? R.crops[S.crop].goalFromMapUnit : null;
    // a choice may bring the yield goal into the rates, or leave it out (the goal box comes and goes with it)
    const goalBox = !!view.el.querySelector('#fpTest [data-fp-f^="goal:"]'), own = !view.here.fert && !!R && !!R.crops && !!R.crops[S.crop];
    if (t.dataset.fpF === "method" || t.dataset.fpF === "deep" || (gm && t.dataset.fpF === `c:${gm.choice}`) || (own && t.dataset.fpF.startsWith("c:") && goalBox !== goalRead(R, S.crop, view))) drawTest(true);
    drawFert();
  });
  /* the crop, the water and the crop curve (k; val: the value chosen; t: its list, or the water's button): a new crop starts
     from its own windows; a date typed stays across irrigated and dryland */
  function choose(k, val, t) {
    if (k === "crop") { S.crop = val; mem.crop = S.crop; S.plant = null; useWater(); }
    if (k === "irr") { S.irr = val === "1"; S.irrMine[irrKey()] = S.irr; if (S.plant && S.plant.why === "you") S.plantFor = `${view.tok}|${S.crop}|${S.irr}`; }
    if (k === "kc") S.kc = val; // this visit only (not kept: FAO-56's starts every visit)
    keepMem();
    if (!S.plant || S.plantFor !== `${view.tok}|${S.crop}|${S.irr}`) { S.plant = defaultPlant(S.crop, view.P, windows(S.crop, view.here), S.irr); S.plantFor = `${view.tok}|${S.crop}|${S.irr}`; }
    const y0 = t.getBoundingClientRect().top; // where the reader left it: the drawing may shorten the page, which scrolls it (the review's fix, 2026-12-21)
    redraw(true);
    /* the list or the button drawn again keeps the focus, and the Fertigation tab follows the water (2026-12-21: a crop
       starts at dryland, unless chosen irrigated here before in this visit; rice is flooded): it keeps its place on the
       screen if the tab on show changes */
    const again = view.el.querySelector(t.matches("button") ? `#fpChoose button[data-fp-irr="${val}"]` : `#fpChoose select[data-fp="${k}"]`);
    if (again) again.focus({ preventScroll: true });
    tellWater(again, y0);
  }
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("button[data-fp-irr]");
    if (!b || !view || !view.el.contains(b) || (b.dataset.fpIrr === "1") === !!S.irr) return;
    choose("irr", b.dataset.fpIrr, b);
  });
  document.addEventListener("change", e => {
    const t = e.target.closest && e.target.closest("[data-fp]");
    if (!t || !view || !view.el.contains(t)) return;
    const k = t.dataset.fp;
    if (k === "crop" || k === "irr" || k === "kc") { choose(k, t.value, t); return; }
    const mine = document.activeElement === t; // the system and the soil water at planting: their lists are drawn again
    if (k === "sys") {
      S.sys = t.value; mem.sys = S.sys;
      /* a split chosen on the Fertigation card gives way to the default when the system changes to one it is not written
         for and another split of the crop is (2026-12-21, the review's fix: Georgia corn's pivot split, Oregon potato's
         sprinkler split, then drip); one chosen for another reason stays where no split is written for the new system
         (Colorado's early potatoes on drip). Each crop of the state's file, not only the one on show */
      const fg = view.here.fg, st = view.here.st, on = p => (p.sys || []).includes(S.sys);
      Object.entries((fg && fg.crops) || {}).forEach(([c, fc]) => {
        const key = `${st}|${c}`, pats = (fc && fc.patterns) || [], p = pats.find(x => x.id === FG_PAT[key]);
        if (p && (p.sys || []).length && !on(p) && pats.some(on)) delete FG_PAT[key];
      });
    }
    if (k === "start") { S.start = t.value; mem.start = S.start; }
    if (k === "pm" || k === "pd") { // the month and the day: a new month offers its own days
      const box = t.closest(".fp-md"), mS = box.querySelector('[data-fp="pm"]'), dS = box.querySelector('[data-fp="pd"]'), m = +mS.value, d = Math.min(+dS.value || 1, DIM[m]);
      if (k === "pm") dS.innerHTML = dayOpts(DIM[m], d);
      S.plant = { m, d, why: "you" };
      drawTest(); // a choice may follow the planting date (an option's plantDates)
    }
    keepMem();
    redraw(k === "sys" || k === "start" ? true : k !== "pm" && k !== "pd");
    const again = mine && (k === "sys" || k === "start") && view.el.querySelector(`#fpChoose select[data-fp="${k}"]`);
    if (again) again.focus({ preventScroll: true }); // the list drawn again keeps the focus (2026-12-22)
  });
  // the Crop stages part's own choices, on the Fertigation card too: the season (not kept) and the crop's maturity (kept on this device); only those parts are drawn again
  document.addEventListener("change", e => {
    const t = e.target.closest && e.target.closest("select[data-fp-g]");
    if (!t || !view || !view.el.contains(t)) return;
    if (t.dataset.fpG === "season") S.gSeason = t.value === "next" ? "next" : "now";
    else { mem.gOpt = { ...(mem.gOpt || {}), [S.crop]: t.value }; keepMem(); }
    const back = t.closest("#fpFertig") ? `#fpFertig select[data-fp-g="${t.dataset.fpG}"]` : null; // chosen on the Fertigation card: the focus stays on its choice
    drawStages(); drawFertig().then(() => { const s = back && view && view.el.querySelector(back); if (s) s.focus(); });
  });

  /* ---------- Recommend Revised Values (docs/PLAN_fieldplan_revisions.md §5) ----------
     At the foot of the plan the buttons for contributors (#fpRevBar: Recommend Revised Values, and Reviewer where it is on),
     at its top, only while there is something to say, the revised values in use (#fpRevNote: how many, Show original, your
     values; 2026-12-22: until then both in one bar at the top, the first thing a grower read), Revise on each card, and a
     sheet over the page: 1 where (this
     field, its county, its crop district, the state), 2 the crop, 3 what (the KINDS' groups), 4 a table of each value
     here now with its source and a box for yours (typed in the units chosen in the app, kept in the table's own unit),
     5 why. "Use for my plan" keeps rows in this browser and draws the plan again at once; "Suggest for everyone…" asks
     for a source or an expert's own judgement, keeps the values as yours ("sent for review") and saves the suggestion as
     a file (sending online comes later); "Your revised values" lists your rows, to switch off, delete, export or
     import. Nothing is sent anywhere. */
  function drawRevBar() {
    const v = view, el = v && v.el.querySelector("#fpRevBar"), top = v && v.el.querySelector("#fpRevNote");
    if (!el || !top || !v.live()) return;
    const mine = mineRows(), used = [...new Set(v.rev.used)];
    /* the count on each tab is of the values marked on it (data-fp-for): the water values are marked on Irrigation, and
       the irrigation system's efficiency on Fertigation too (your own in the system's list, approved ones in the Water
       card's (i)); the soil test's and the fertilizer's on Fertilizer, and on Fertigation only your own that its N reads,
       for this crop, where the card's lead marks them "revised" (v.fgRevN, set by fertigCard: an irrigated crop with a
       split and some N; not the lime or the advice lines); the products' on Fertilizer only; the planting date's on
       Fertilizer, and on Irrigation and Fertigation by the date card's line to them; Your field's and the crop's on all three */
    v.fgRevBar = !!v.fgRevN; // drawFertig draws the bar again when the card's lead changes this
    const fgMine = new Set(v.fgRevN ? marksOf([...K_TEST, ...K_FERT].filter(k => k !== "lime" && k !== "advice")).filter(m => m.mine).map(m => m.row) : []);
    const off = { fert: K_WATER, water: [...K_TEST, ...K_FERT, ...K_BUY], fertig: [...K_WATER.filter(k => k !== "efficiency"), ...K_TEST, ...K_FERT, ...K_BUY] };
    const count = f => { const n = used.filter(r => !off[f].includes(r.kind) || (f === "fertig" && fgMine.has(r))).length; return n ? `<span class="fine" data-fp-for="${f}">${n} revised value${n > 1 ? "s" : ""} used here, each marked “revised”.</span>` : ""; };
    top.innerHTML = !(used.length || S.orig || mine.length) ? "" : `<div class="fp-revbar">${S.orig ? `<span class="fine">The guide's own values: no revised value is used.</span>` : count("fert") + count("water") + count("fertig")}
      <label class="fp-orig"><input type="checkbox" data-fp-orig ${S.orig ? "checked" : ""}> Show original</label>
      ${mine.length ? `<button type="button" class="link" data-fp-rv="mine">Your revised values (${mine.length})</button>` : ""}</div>`;
    el.innerHTML = `<p class="fp-gl">For Extension and research</p><div class="fp-revbar"><button type="button" class="btn small" data-fp-rv="open">Recommend Revised Values</button>${reviewOn ? `
      <button type="button" class="btn small" data-fp-rv="review">Reviewer</button>` : ""}</div>`;
  }
  const RV_GROUPS = ["Planting date", "Soil", "Water", "Fertilizer", "Yield goal", "Crops grown", "Products"];
  const RV = { view: "form", tok: null, where: "field", name: "", also: false, crop: null, group: "Planting date", sys: null, prod: null, typed: {}, why: "", msg: "", bad: false, defs: [], sug: null, undo: null,
    sg: { src: "pub", role: "extension", title: "", doi: "", url: "", where: "", page: "", name: "", inst: "", orcid: "", consent: false } };
  const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
  const rid = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => "abcdefghijkmnpqrstuvwxyz23456789"[b % 32]).join("");
  // the places a row may name here: [scope, label]
  function rvPlaces() {
    const h = view.here, out = [["field", "This field only"]];
    if (h.county) out.push(["county", h.county.name]);
    if (h.asd && h.crops && h.crops.asds && h.crops.asds[h.asd]) out.push(["district", `${titleCase(h.crops.asds[h.asd])} district`]);
    if (h.st) out.push(["state", h.stName || h.st]);
    return out;
  }
  const scopeWords = k => { const w = { field: "this field", county: "a county", district: "a district", state: "the state" }, L = k.scopes.filter(x => w[x]).map(x => w[x]); return L.length > 1 ? `${L.slice(0, -1).join(", ")} or ${L[L.length - 1]}` : L[0] || ""; };
  // your rows for a field found here (within about 400 m, in this county)
  const fieldHere = () => { const { lat, lon } = WG.state.site, h = view.here; return mineRows().filter(r => r.scope === "field" && nearField(r, { lat, lon }, h.county ? h.county.fips : null)); };
  const rvKey = d => `${d.kind}|${d.crop}|${d.sub}|${d.item}`;
  // the form's table for the group chosen: sections { title, note, rows: [{ kind, item, k, i, sub, crop, label, unit, choices, now }] }, now: the value in force here
  function rvRows() {
    const v = view, h = v.here, crop = RV.crop, c = v.P.crops[crop] || {}, g = RV.group, secs = [];
    const D = (kind, item, now, o = {}) => { const k = KIND[kind], i = (k.items || []).find(x => x.key === item) || { ...k.anyItem, key: item };
      return { kind, item, k, i, now: now === undefined ? null : now, sub: o.sub || "", crop: o.crop !== undefined ? o.crop : k.crop ? crop : "", label: o.label || i.label, unit: o.unit || i.unit, choices: o.choices || i.choices, fixed: o.fixed || "", at: o.at || "", set: o.set || "" }; };
    const sec = (title, rows, note) => secs.push({ title, rows: rows || [], note: note || "" });
    if (g === "Planting date") {
      const W = windows(crop, h), water = S.irr || crop === "rice", a = mainWin(W, water), r = mainRma(W, water), org = winOrg(h, a);
      if (a) {
        const reg = W.agrilife.filter(x => !lateOf(x, W.refs) && (x.optimum || x.from)), sub = reg.some(x => fitsWater(x, water) !== null) ? (water ? "irrigated" : "dryland") : "";
        sec(`Planting window${org ? `, ${org}` : ""}${sub ? ` (${sub})` : ""}`, [D("window", "from", a.from, { sub }), D("window", "bestFrom", a.optimum ? a.optimum[0] : null, { sub }), D("window", "bestTo", a.optimum ? a.optimum[1] : null, { sub }), D("window", "latest", a.latest || a.to, { sub })]);
      } else sec("Planting window", null, "No extension planting window for this crop here, so none to revise.");
      if (r) sec(`Crop insurance dates, USDA RMA${r.practice ? ` (${r.practice.toLowerCase()})` : ""}`, ["early", "final", "late"].map(x => D("rma", x, r[x] || null, { sub: r.practice || "" })), "USDA's legal dates: yours for your own plan only.");
      const sn = c.season;
      if (sn) sec(`Crop season, the crop table${sn.region ? ` (${sn.region})` : ""}`, [...["plant", "harvest", "greenup", "firstCut", "lastCut", "end"].filter(x => x in sn).map(x => D("season", x, sn[x])), ...(sn.cutEvery ? [D("season", "cutEvery", Math.round((sn.cutEvery[0] + sn.cutEvery[1]) / 2))] : [])]);
      const fz = typicalFreeze(), my = liveRev("freeze") || {};
      sec("Freezes", [D("freeze", "threshold", PV.freezeC, { label: "A freeze is a low at or below: all crops" }), D("freeze", "threshold", freezeC(crop), { crop, label: `The same, for ${cropShort(crop).toLowerCase()} only` }), D("freeze-dates", "spring", my.spring || (fz && fz.spring)), D("freeze-dates", "fall", my.fall || (fz && fz.fall))], fz ? "" : "This place's freeze dates come with the weather record, still being read.");
    }
    if (g === "Soil") {
      const s = soilSurvey(), my = liveRev("soil") || {}, awc = s.depth > 0 ? +(s.taw(s.depth) / (s.depth * 10)).toFixed(3) : FALLBACK_AWC;
      sec(`This field's soil, ${s.ok ? `the soil survey (${s.name})` : "a loam assumed"}`, [D("soil", "awc", ok(my.awc) ? my.awc : awc), D("soil", "depth", ok(my.depth) ? my.depth : s.depth), D("soil", "group", my.group || s.group)], "From a field test or an NRCS visit.");
      sec("Soil water at planting, the app's three choices", START.map(x => D("start", x[0], x[2])));
    }
    if (g === "Water") {
      const sys = SYS[RV.sys] ? RV.sys : S.sys, y = SYS[sys] || {}, kc = c.kc || [], st = c.stages || [], zr = c.zr || [];
      if (y.key) sec(`Irrigation system: ${y.name}`, [D("efficiency", "ea", y.ea, { sub: sys }), D("efficiency", "lo", y.range[0], { sub: sys }), D("efficiency", "hi", y.range[1], { sub: sys })]);
      sec(`Crop water use, FAO-56${c.stageRow ? ` (${c.stageRow})` : ""}`, [D("kc", "kcIni", kc[0]), D("kc", "kcMid", kc[1]), D("kc", "kcEnd", kc[2]), D("kc", "stIni", st[0]), D("kc", "stDev", st[1]), D("kc", "stMid", st[2]), D("kc", "stLate", st[3]),
        D("kc", "zrIni", zr[0]), D("kc", "zrMax", zr[1]), ...(c.zrMax ? [D("kc", "zrDry", c.zrMax[1])] : []), D("kc", "p", c.p),
        ...(c.critical || []).filter(x => ok(x.from)).flatMap(x => [D("kc", "critFrom", x.from, { sub: x.name, label: `${x.name}: from` }), D("kc", "critTo", x.to, { sub: x.name, label: `${x.name}: to` })])],
        hasTx(v, c) && S.kc === "tx" ? "The plan uses TexasET's curve for this crop here; the Kc values apply when FAO-56 is the crop water curve (2. Water)." : "");
      const cover = HAY.has(crop) ? "hay" : "row", cn = cover === "hay" ? CN_HAY : CN_ROW;
      if (crop !== "rice") sec(`Runoff curve numbers, TR-55 (${cover === "hay" ? "pasture or hay" : "row crops"})`, ["A", "B", "C", "D"].map(x => D("runoff", x, cn[x], { sub: cover })));
      sec("How the water answer is summed up", [D("water-stat", "dryYear", PV.dryYear), D("water-stat", "drylandDry", PV.drylandDry), D("water-stat", "peakDays", PV.peakDays)]);
    }
    if (g === "Fertilizer") {
      const FT = h.fert, R = h.recipe, how = () => sec("How and when, cautions: a line added, with its source", [D("advice", "how", null), D("advice", "caution", null)]);
      if (FT) {
        const L = fertilize(FT, crop, h);
        if (L && L.row && L.row.par) sec(`The lab's line for this crop and goal (${L.row.crop.replace(/\s+/g, " ")})`, LAB.map((x, j) => D("lab", x, L.row.par[j], { sub: L.row.crop })));
        sec("Nitrate credits (AgriLife)", ["soil", "6-12", "6-18", "6-24", "6-36", "water", "cottonBale"].map(x => D("n-credit", x, TXN[x])));
        const NG = h.ng || {}, zc = ((NG.micro || {}).zinc || {}).critical || {}, zs = crop === "corn" || crop === "sorghum" ? "cornSorghum" : "otherCrops";
        const tKey = { bermuda: "bermudagrass", sorghum: "grainSorghum" }[crop] || crop, tp = ((NG.lime || {}).targetPh || {})[tKey];
        sec("Lime, zinc and pH (AgriLife)", [...(v.limeAt ? [D("lime", "limeCell", v.limeAt.t, { sub: v.limeAt.sub })] : []), ...(ok(zc[zs]) ? [D("lime", "znCrit", zc[zs], { sub: zs })] : []), ...(Array.isArray(tp) ? [D("lime", "phLo", tp[0], { sub: tKey }), D("lime", "phHi", tp[1], { sub: tKey })] : [])]);
        how();
      } else if (R && R.crops && R.crops[crop]) {
        const fo = v.fertOut && v.fertOut.crop === crop ? v.fertOut : null, forCrop = x => !x.crops || x.crops.includes(crop);
        sec(`Final rates, ${R.org || "the state's guide"}`, Object.entries(R.crops[crop].outputs || {}).map(([k2, sp]) => D("fert-output", k2, fo ? fo.out[k2] : null, { label: nutTxt(sp.label || k2) })), "Your rate is used whatever the soil test says.");
        const cl = x => cropShort(x).toLowerCase();
        if (!fo && crop !== S.crop) sec(`What goes into each result (${cl(crop)})`, null, `Listed for the crop the plan shows (${cl(S.crop)}), at your soil test and goal: select ${cl(crop)} under “1. Select your crop” to see and revise the guide's numbers behind its results (the final rates above show “—” until then).`);
        guideSecs(D, R, crop, fo).forEach(s => sec(s.title, s.rows, s.note));
        const codes = codeChoices(v.base.here.recipe); // a choice whose values are codes has no box (applyRevisions refuses it too), and no number shown
        sec("The guide's choices, as numbers in its formulas", (R.choices || []).filter(forCrop).map(ch => { const o = rChoice(R, ch); return D("fert-choice", o.id, codes.has(ch.key) ? null : num(o.value), { sub: ch.key, label: `${labelFor(ch, crop)}: ${o.label}`, fixed: codes.has(ch.key) ? "a code the formulas test, not a number: not revised" : "" }); }), "For Extension staff: the option chosen in 4. Soil test, and the number the guide's formulas use for it. A choice whose values are codes cannot be revised: its final rates can.");
        how();
      } else sec("Fertilizer", null, "No fertilizer guide in this app here, so none to revise.");
    }
    if (g === "Yield goal") {
      const cr = h.crops || {}, lvl = RV.where, e = lvl === "state" ? (cr.stateYields || {})[crop] : lvl === "district" ? ((cr.asdYields || {})[h.asd] || {})[crop] : h.cc && h.cc.crops ? h.cc.crops[crop] : null;
      const yu = yUnit((e && e.yUnit) || (((cr.asdYields || {})[h.asd] || {})[crop] || {}).yUnit || ((cr.stateYields || {})[crop] || {}).yUnit);
      const at = lvl === "state" ? h.stName || "the state" : lvl === "district" ? `${titleCase((cr.asds || {})[h.asd] || "")} district` : h.county ? h.county.name : "the county";
      const has = q => !!q && (ok(q.y) || ok(q.yNon) || ok(q.yIrr)), own = lvl !== "state" && lvl !== "district" ? null : has(h.cc && h.cc.crops && h.cc.crops[crop]) ? (h.county ? h.county.name : "This county")
        : lvl === "state" && has(((cr.asdYields || {})[h.asd] || {})[crop]) ? `The ${titleCase((cr.asds || {})[h.asd] || "")} district` : null;
      if (e) sec(`USDA NASS average, ${at}`, ["y", "yNon", "yIrr"].map(x => D("yield", x, ok(e[x]) ? e[x] : null, { unit: yu })), own ? `${own} has its own NASS average for this crop, so a value for ${at} is not used at this field (only where a place has none of its own).` : "The yield goal box starts from it.");
      else sec("USDA NASS average", null, `No NASS average for this crop in ${at}.`);
      const sv = surveyYield(crop);
      sec("This soil's yields, the soil survey", [D("soil-yield", "yNon", sv.yNon, { unit: sv.unit || yu }), D("soil-yield", "yIrr", sv.yIrr, { unit: sv.unit || yu })]);
      sec("Units", [...(ok(BU_LB[crop]) ? [D("crop-units", "buLb", BU_LB[crop])] : []), ...(crop === "bermuda" && ok(CUTS0) ? [D("crop-units", "cuttings", CUTS0)] : []), ...(GOAL_UNIT[crop] ? [D("crop-units", "goalUnit", GOAL_UNIT[crop])] : [])]);
    }
    if (g === "Crops grown") {
      if (!h.cc) sec("Crops grown in the county", null, "No crop list for this county in the app, so none to revise.");
      else sec(`Crops grown in ${h.county ? h.county.name : "the county"}, USDA NASS`, [D("crops-grown", "grown", h.cc.crops && h.cc.crops[crop] ? 1 : 0), D("crops-grown", "first", cropList(v.P, h, soilModel()).grown[0] === crop ? 1 : 0)]);
    }
    if (g === "Products") {
      const q = PRODUCTS.find(x => x[0] === RV.prod) || PRODUCTS[0];
      if (q) sec(`${q[1]}, ${q[2]}`, ["N", "P", "K", "S", "Zn", "Mn", "B", "Ca", "Cl"].map(x => D("product", x, q[4][x] || 0, { sub: q[0] })), "On the label's basis: P as P₂O₅, K as K₂O.");
    }
    return secs;
  }
  /* "What goes into N (corn), at your numbers, in the guide's own units": for each result of the crop, the guide's named
     numbers and table cells it was worked out from at the farmer's own numbers (recipeRun's uses, in their order), the
     limits of each cell's row and column (a step axis's class limits, a line axis's soil test levels), and a fitted
     equation's numbers together. Headings come from the limits in force and the guide's own names of the rows and
     columns (an axis's "names"; ids stay the addresses), and a formula cell says how its number is used in the guide's
     words (its "say"), never as the formula. A number or table
     every crop shares names the crops a change reaches; one listed under an earlier result is named in the note only. */
  const andList = L => (L.length > 1 ? `${L.slice(0, -1).join(", ")} and ${L[L.length - 1]}` : L[0] || "");
  // the crops whose formulas read a name (a number or a table): directly, through an input's conversion or a table's formula cell
  function readersOf(R, name) {
    const re = n => new RegExp(`\\b${n}\\b`), has = re(name);
    const via = [...(R.inputs || []).filter(i => i.convert && has.test(i.convert)).map(i => re(i.key)),
      ...Object.entries(R.tables || {}).filter(([, t]) => (Array.isArray(t.cells) ? t.cells.flat() : []).some(x => x && typeof x === "object" && has.test(String(x.f)))).map(([n]) => re(n))];
    return Object.keys(R.crops || {}).filter(cr => { const c = R.crops[cr], txt = [...Object.values(c.vars || {}), ...Object.values(c.outputs || {}).map(o => o.f)].join("\n"); return [has, ...via].some(x => x.test(txt)); });
  }
  function guideSecs(D, R, crop, fo) {
    const R0 = view.base.here.recipe, c = R.crops[crop], secs = [], first = new Map();
    if (!fo || !fo.uses || !R0 || !R0.crops || !R0.crops[crop]) return secs;
    const lab = k => nutTxt(((c.outputs || {})[k] || {}).label || k), cs = x => cropShort(x).toLowerCase();
    const reach = n => { const L = readersOf(R0, n); return L.length > 1 ? ` (a change here changes ${andList(L.map(cs))})` : ""; };
    /* a row's or column's heading: its name as printed, "and above" or "and below" at a line's ends, and a limit revised
       (a step axis's open last class, named by the limit before it, "over pH 5.9": that limit as revised) */
    const head = (ax, ax0, i) => {
      const n = ax0.keys.length, id = idsOf(ax0)[i], at = k => axTxt(ax0, String(k));
      let t = axName(ax0, id);
      if (ax0.read === "line" && i === n - 1 && (ax0.above ?? "hold") !== "none") t += " and above";
      if (ax0.read === "line" && i === 0 && (ax0.below ?? "hold") !== "none") t += " and below";
      if (ax0.read === "step" && i === n - 1 && n > 1 && ax.keys[n - 2] !== ax0.keys[n - 2]) {
        const e = Array.isArray(ax0.edge) ? ax0.edge[n - 2] : ax0.edge || "<";
        return `${t} (revised: ${e === "<=" ? `over ${at(ax.keys[n - 2])}` : `${at(ax.keys[n - 2])} or more`})`;
      }
      return ax.keys[i] !== ax0.keys[i] ? `${t} (revised: ${at(ax.keys[i])})` : t;
    };
    /* a formula cell's say quotes the guide's numbers ("below 26 ppm"): where a number its formula reads is revised (one
       it names, or one a value it names reads, whose guide's value the line quotes: "50%" for a share of 0.5), the line
       says so, with the value in force */
    const coefIn = (Rx, n) => (own((Rx.crops[crop] || {}).coef, n) ? Rx.crops[crop].coef[n] : own(Rx.coef, n) ? Rx.coef[n] : null);
    const identsOf = t => [...new Set(String(t).match(/[A-Za-z_]\w*/g) || [])];
    const quotes = (say, co) => { const v = Math.abs(+co.value), sh = /^(share|fraction)/.test(co.unit || ""); return (String(say).replace(/(\d),(\d{3})/g, "$1$2").match(/\d+(?:\.\d+)?/g) || []).map(Number).some(x => sameV(x, v) || (sh && sameV(x, v * 100))); };
    const yours = x => { const vars = R0.crops[crop].vars || {}, direct = identsOf(x.f), via = direct.filter(n => own(vars, n)).flatMap(n => identsOf(vars[n]));
      return [...direct.map(n => [n, true]), ...via.filter(n => !direct.includes(n)).map(n => [n, false])].map(([n, d]) => [coefIn(R0, n), coefIn(R, n), d])
        .filter(([a, b, d]) => a && b && !sameV(+a.value, +b.value) && (d || quotes(x.say, a))).map(([a, b]) => `${nutTxt(String(a.label || "a number").split(/;\s/)[0])} to ${valTxt(printedU(a.unit), +b.value)}`); };
    const members = sn => [...Object.entries(R0.coef || {}), ...Object.entries(R0.crops[crop].coef || {})].filter(([, x]) => x && x.set === sn).map(([n]) => n);
    for (const k of Object.keys(c.outputs || {})) {
      const rows = [], sets = new Set(), again = [];
      const put = (key, d) => { if (!first.has(key)) { first.set(key, k); rows.push(d); } else if (first.get(key) !== k && !again.includes(d.label)) again.push(d.label); };
      const coefRow = (n, inSet) => {
        const mine = own((R.crops[crop] || {}).coef, n), co = mine ? R.crops[crop].coef[n] : own(R.coef, n) ? R.coef[n] : null;
        if (!co) return;
        put(`coef:${n}`, D("fert-coef", n, +co.value, { crop: mine ? crop : "", label: `${nutTxt(co.label || n)}${Array.isArray(co.oneOf) ? ` (one of ${co.oneOf.join(", ")})` : ""}${mine ? "" : reach(n)}`,
          unit: printedU(co.unit), at: co.where || "", set: co.set || "", fixed: co.fixed ? "a unit conversion or definition: not revised" : "" }));
        if (co.set && !inSet) { sets.add(co.set); members(co.set).forEach(m => { if (m !== n) coefRow(m, true); }); }
      };
      const keyRow = (name, t, pre, ax, ax0, j) => {
        if (!ax || !ax0 || ax.read === "exact" || j < 0 || !ok(ax.keys[j])) return;
        const id = idsOf(ax0)[j], item = `${pre}|${id}`;
        put(`key:${name}|${item}`, D("fert-key", item, ax.keys[j], { sub: name, label: `${nutTxt(t.label || name)}: ${ax0.read === "step" ? "class limit" : "level in the table"} ${axName(ax0, id)}${ax0.label ? ` (${ax0.label})` : ""}`,
          unit: printedU(ax0.unit), at: t.where || "" }));
      };
      (fo.uses[k] || []).forEach(u => {
        if (u.startsWith("coef:")) return coefRow(u.slice(5));
        const m = /^cell:([^|]+)\|(.+)$/.exec(u), t = m && R.tables ? R.tables[m[1]] : null, t0 = m && R0.tables ? R0.tables[m[1]] : null;
        if (!t || !t0) return;
        const p = m[2].split("|"), at = cellAt(t, m[2]), i = idsOf(t.rows).indexOf(p[0]);
        if (!at) return;
        const x = at[0][at[1]], cax = p.length === 2 ? colsAt(t, i) : null, cax0 = p.length === 2 ? colsAt(t0, i) : null, j = cax ? idsOf(cax).indexOf(p[1]) : -1;
        // a formula cell: how its number is used, in the guide's words ("say"), never the formula itself
        const ys = x && typeof x === "object" ? yours(x) : [];
        const how = x && typeof x === "object" ? `; ${x.say ? nutTxt(x.say) : "used through the guide's formula"}${ys.length ? ` (the guide's numbers; you revised ${andList(ys)})` : ""}` : "";
        put(u, D("fert-cell", m[2], cellNum(x), { sub: m[1], label: `${nutTxt(t.label || m[1])}: ${head(t.rows, t0.rows, i)}${cax ? `, ${head(cax, cax0, j)}` : ""}${how}${reach(m[1])}`, unit: printedU(t.unit), at: t.where || "" }));
        keyRow(m[1], t, "rows", t.rows, t0.rows, i);
        if (t.rows.read === "step") keyRow(m[1], t, "rows", t.rows, t0.rows, i - 1); // a class's lower limit too
        if (cax) { const pre = Array.isArray(t.cols) ? `cols|${p[0]}` : "cols"; keyRow(m[1], t, pre, cax, cax0, j); if (cax.read === "step") keyRow(m[1], t, pre, cax, cax0, j - 1); }
      });
      if (!rows.length && !again.length) continue;
      const setNote = [...sets].map(sn => `${(R0.sets || {})[sn] ? R0.sets[sn].label : sn}: its numbers are revised together (type each from the source, as it is where the source keeps it).`).join(" ");
      const more = again.length ? `Also from ${again.length > 3 ? `${again.slice(0, 3).join("; ")} and ${again.length - 3} more` : again.join("; ")}, listed above.` : "";
      secs.push({ title: `What goes into ${lab(k)} (${cs(crop)}), at your numbers, in the guide's own units`, rows,
        note: [fo.replaced[k] ? "A final rate replaces this result: these numbers are not used for it now." : "", setNote, more].filter(Boolean).join(" ") });
    }
    return secs;
  }
  // the cells that break a table's direction along its rows (down the table) or its columns, numbers only (tools/fert_eval.py monotone_breaks())
  const monoBreaks = (t, side, dir) => {
    const s = dir === "up" ? 1 : -1, rows = Array.isArray(t.cells) ? t.cells : [];
    const lines = !t.cols ? [rows] : side === "cols" ? rows.filter(Array.isArray) : Array.isArray(t.cols) ? [] : Array.from({ length: Math.max(1, ...rows.map(r => (Array.isArray(r) ? r.length : 1))) }, (_, j) => rows.map(r => (Array.isArray(r) ? r[j] : r)));
    return lines.some(ln => { const v = ln.map(cellNum).filter(x => typeof x === "number"); return v.some((x, i) => i > 0 && s * (x - v[i - 1]) < 0); });
  };
  /* the checks across the guide's numbers, cells and limits as typed (tools/check_revisions.py fails the same): a fitted
     equation given in part; a relation between the guide's numbers ("rules") that would no longer hold; a table that
     would no longer go the guide's way ("mono"); a table's limits out of order. [{ d, why }]: a warning for your own
     plan; for everyone, nothing is sent until they are fixed */
  let gcMemo = { key: null, out: [] };
  function guideChecks(items) {
    const R0 = view.base.here.recipe, G = items.filter(x => x.d.k.printed && x.p && !x.p.bad && ok(x.p.v));
    if (!R0 || !G.length) return [];
    const key = JSON.stringify([view.tok, G.map(x => [rvKey(x.d), x.p.v])]);
    if (gcMemo.key === key) return gcMemo.out;
    const R = structuredClone(R0), out = [], tabs = new Set(), typed = new Set(G.filter(x => x.d.kind === "fert-coef").map(x => `${x.d.crop || ""}|${x.d.item}`));
    G.forEach(({ d, p }) => {
      const r = { kind: d.kind, crop: d.crop, sub: d.sub, item: d.item };
      if (d.kind === "fert-coef") { const co = coefOf(R, r); if (co) co.value = p.v; return; }
      const t = tabOf(R, r), at = t && (d.kind === "fert-key" ? keyAt(t, d.item) : cellAt(t, d.item));
      if (!at) return;
      tabs.add(d.sub);
      if (d.kind === "fert-key") at[0].keys[at[1]] = p.v; else if (at[0][at[1]] && typeof at[0][at[1]] === "object") at[0][at[1]].v = p.v; else at[0][at[1]] = p.v;
    });
    const seen = new Set();
    G.filter(x => x.d.kind === "fert-coef").forEach(({ d }) => {
      const co = coefOf(R0, d), sn = co && co.set;
      if (!sn || seen.has(`${d.crop}|${sn}`)) return;
      seen.add(`${d.crop}|${sn}`);
      const ms = [...Object.entries(R0.coef || {}).map(([n, x]) => [`|${n}`, n, x]), ...(d.crop ? Object.entries(((R0.crops || {})[d.crop] || {}).coef || {}).map(([n, x]) => [`${d.crop}|${n}`, n, x]) : [])].filter(m => m[2] && m[2].set === sn);
      if (ms.some(m => !typed.has(m[0]))) out.push({ d, why: `a fitted equation (${(R0.sets || {})[sn] ? R0.sets[sn].label : "the guide's"}) is revised as a whole: give ${andList(ms.map(m => `“${nutTxt((m[2] && m[2].label) || m[1])}”`))} from the source (type a number as it is where the source keeps it)` });
    });
    const envOf = (X, cr) => { const e = {}; [X.coef, ((X.crops || {})[cr] || {}).coef].forEach(m => Object.entries(m || {}).forEach(([n, x]) => { e[n] = +x.value; })); return e; };
    // a rule broken for some crops only names them (one on the guide's numbers for every crop breaks for all alike)
    (R.rules || []).forEach(rule => {
      const crs = rule.crop ? [rule.crop] : Object.keys(R.crops || {}), broke = crs.filter(cr => {
        let a, b;
        try { a = EXPR(String(rule.f), envOf(R, cr), null, R.tables || null); b = EXPR(String(rule.f), envOf(R0, cr), null, R0.tables || null); } catch (e) { return false; }
        return !!b && !a;
      });
      if (!broke.length) return;
      const by = G.find(x => x.d.kind === "fert-coef" && new RegExp(`\\b${x.d.item}\\b`).test(rule.f)) || G[0];
      out.push({ d: by.d, why: `the guide's rule "${rule.why || "a relation between its numbers"}" would no longer hold${rule.crop || broke.length === crs.length ? "" : ` (${andList(broke.map(cr => cropShort(cr).toLowerCase()))})`}` });
    });
    tabs.forEach(n => {
      const t = R.tables[n], t0 = R0.tables[n], by = G.find(x => x.d.sub === n) || G[0];
      Object.entries(t.mono || {}).forEach(([side, dir]) => { if (monoBreaks(t, side, dir) && !monoBreaks(t0, side, dir)) out.push({ d: by.d, why: `${nutTxt(t.label || n)} would no longer go ${dir} along its ${side === "cols" ? "columns" : "rows"} (the guide's does)` }); });
      const axes = [t.rows, ...(Array.isArray(t.cols) ? t.cols : [t.cols])].filter(a => a && Array.isArray(a.keys) && a.read !== "exact");
      if (axes.some(a => a.keys.some((k, i) => i > 0 && k !== null && a.keys[i - 1] !== null && !(k > a.keys[i - 1])))) out.push({ d: by.d, why: `${nutTxt(t.label || n)}: the rows would be out of order` });
    });
    gcMemo = { key, out };
    return out;
  }
  // a value as its box starts: the value now, in the app's units
  const preOf = d => (d.now === null || d.now === undefined || d.unit === "text" ? "" : d.unit === "date" || d.choices ? String(d.now) : unitOf(d.unit).raw ? fullTxt(d.now) : numTxt(unitOf(d.unit).to(d.now)));
  // the mark of the value now in a row (the row in force there)
  const markFor = d => marksOf([d.kind], "*").find(m => m.item === d.item && (m.row.sub || "") === d.sub && (m.crop || "") === (d.crop || "") && sameV(m.value, d.now));
  /* a box's value: null when left as it was (or emptied), else { v } in the table's unit, with bad (refused: not possible)
     or far (outside the range for everyone: a warning for your own plan, refused for everyone). A fitted equation's
     number typed as it is now is { v, same }: given unchanged (the source keeps it), so that the equation goes whole */
  function parseIn(d, raw) {
    if (raw === undefined || String(raw).trim() === "") return null;
    if (raw === preOf(d)) return d.set && d.kind === "fert-coef" && ok(d.now) ? { v: d.now, same: true } : null;
    let v;
    if (d.unit === "date" || d.unit === "text") v = valueOf({ unit: d.unit }, raw);
    else if (d.choices) v = d.choices.find(c => String(c) === String(raw));
    else { const x = num(String(raw).trim().replace(",", ".")), U = unitOf(d.unit); if (!ok(x)) return { bad: "not a number" }; v = U.raw ? x : +U.from(x).toPrecision(6); if (WHOLE.has(d.unit) && !Number.isInteger(v)) return { v, bad: "a whole number, please" }; }
    if (v === undefined) return { bad: d.unit === "date" ? "not a real date" : d.unit === "text" ? `${TEXT_MAX} characters at most` : "not one of the choices" };
    if (typeof v === "number" && !d.choices) {
      const hd = d.i.hard, g = { guide: { here: view.base.here } }, r = { crop: d.crop, item: d.item, sub: d.sub }; // the guide's own values, not the revised ones
      if (outside(hd, v)) return { v, bad: `not possible ${ok(hd[0]) && v < hd[0] ? `below ${valTxt(d.unit, hd[0])}` : `above ${valTxt(d.unit, hd[1])}`}` };
      const no = d.k.refuse ? d.k.refuse(g, r, v) : null;
      if (no) return { v, bad: no };
      const rg = rangeOf(d.k, d.i, g, r);
      if (outside(rg, v)) return { v, far: `far from the guide's value; check it (for everyone: ${rangeTxt(d.unit, rg)})`, rg };
    }
    return { v };
  }
  function rvInput(d, j, val) {
    const lab = esc(d.label);
    if (d.unit === "date") {
      const p = mdOf(val);
      return `<span class="fp-md"><select data-fp-rv-m="${j}" aria-label="${lab}: month">${p ? "" : `<option value="">—</option>`}${MONTHS.map((t, i) => `<option value="${i}" ${p && i === p.m ? "selected" : ""}>${t}</option>`).join("")}</select><select data-fp-rv-d="${j}" aria-label="${lab}: day">${p ? dayOpts(DIM[p.m], p.d) : `<option value="">—</option>`}</select></span>`;
    }
    if (d.choices) return `<select data-fp-rv-in="${j}" aria-label="${lab}">${val === "" ? `<option value="">—</option>` : ""}${d.choices.map(x => `<option value="${esc(String(x))}" ${String(x) === val ? "selected" : ""}>${esc(d.unit === "yes/no" ? (x ? "yes" : "no") : String(x))}</option>`).join("")}</select>`;
    if (d.unit === "text") return `<textarea data-fp-rv-in="${j}" rows="2" maxlength="${TEXT_MAX}" aria-label="${lab}">${esc(val)}</textarea>`;
    const U = unitOf(d.unit), s = sfx(U).trim();
    return `<span class="fp-rv-in"><input type="number" ${d.unit === "°C" ? "" : `inputmode="decimal" `}step="any" data-fp-rv-in="${j}" value="${esc(val)}" aria-label="${lab}${s ? `, ${esc(s)}` : ""}">${s ? `<span class="fp-rv-u">${esc(s)}</span>` : ""}</span>`;
  }
  function rvTr(d, j) {
    const on = d.k.scopes.includes(RV.where) && !d.fixed, m = d.k.scopes.includes(RV.where) ? markFor(d) : null, who = d.k.who === "P" ? "your plan only" : d.k.who === "E" ? "for everyone only, after review" : "";
    return `<tr class="${on ? "" : "off"}"><td><b>${esc(d.label)}</b>${who && !d.fixed ? `<small class="fp-rv-tag">${who}</small>` : ""}${d.fixed ? `<small class="fp-rv-tag">${esc(d.fixed)}</small>` : on ? "" : `<small class="fp-rv-tag">for ${esc(scopeWords(d.k))} only</small>`}</td>
      <td>${d.unit === "text" ? "—" : esc(valTxt(d.unit, d.now))}${d.at ? ` <small>(${esc(d.at)})</small>` : ""}${m ? ` ${revTag(m)}` : ""}</td>
      <td>${on ? rvInput(d, j, RV.typed[rvKey(d)] ?? preOf(d)) : "—"}<small class="fp-rv-chk" data-fp-rv-chk="${j}"></small></td></tr>`;
  }
  function rvTable() {
    const defs = RV.defs = [];
    const body = rvRows().map(s => `<tr class="fp-rv-sec"><th colspan="3">${esc(s.title)}${s.note ? ` <small>${esc(s.note)}</small>` : ""}</th></tr>${s.rows.map(d => { defs.push(d); return rvTr(d, defs.length - 1); }).join("")}`).join("");
    return `<div class="fp-scroll"><table class="fp-y fp-rv-tab"><thead><tr><th>Item</th><th>Now (source)</th><th>Your value</th></tr></thead><tbody>${body}</tbody></table></div>`;
  }
  // a row's check as typed, under its box
  function showChk(j) {
    const d = RV.defs[j], x = rvSheet && rvSheet.querySelector(`[data-fp-rv-chk="${j}"]`);
    if (!d || !x) return;
    const p = d.k.scopes.includes(RV.where) ? parseIn(d, RV.typed[rvKey(d)]) : null, gc = p && !p.bad && !p.far && d.k.printed ? guideChecks(changed()).find(q => q.d === d) : null;
    x.className = `fp-rv-chk${p && p.bad ? " bad" : (p && p.far) || gc ? " warn" : ""}`;
    x.textContent = !p ? "" : p.bad || p.far || (gc && gc.why) || (p.same ? "as now: sent with the equation's other numbers" : d.k.who === "E" ? "changed: for everyone only (Suggest for everyone…)" : d.unit === "text" || d.now === null ? "new: the guide gives none" : `changed from ${valTxt(d.unit, d.now)}`);
  }
  /* a row typed, and the other guide's numbers, cells and limits typed: their checks across rows (a fitted equation
     given in part, a rule, a table's direction or order) change with it */
  function showChks(j) {
    showChk(j);
    if (RV.defs[j] && RV.defs[j].k.printed) RV.defs.forEach((d, i) => { if (i !== j && d.k.printed && RV.typed[rvKey(d)] !== undefined) showChk(i); });
  }
  function rvForm() {
    const v = view, h = v.here, places = rvPlaces(), found = fieldHere().find(r => r.name);
    if (!places.some(p => p[0] === RV.where)) RV.where = "field";
    const seg = (key, list, on) => list.map(([k, t, sm]) => `<button type="button" role="radio" aria-checked="${on === k}" class="${on === k ? "on" : ""}" data-fp-rv-${key}="${esc(k)}">${esc(t)}${sm ? ` <small>${sm}</small>` : ""}</button>`).join("");
    const where = `<div class="seg fp-rv-seg" role="radiogroup" aria-label="Where">${seg("where", places.map(([k, t]) => [k, t, k === "field" ? "stays on this device" : ""]), RV.where)}</div>`;
    const field = RV.where === "field" ? `<div class="fp-row fp-rv-form"><label>Name this field (optional)<input type="text" maxlength="40" data-fp-rv-name value="${esc(RV.name)}" placeholder="e.g. North pivot"></label></div>
        ${found ? `<p class="fine">Your values for “${esc(found.name)}” are used here: it is within about 400 m.</p>` : ""}
        ${h.county ? `<label class="toggle"><input type="checkbox" data-fp-rv-also ${RV.also ? "checked" : ""}><span>Also suggest this for ${esc(h.county.name)}<small>For “Suggest for everyone…” only: this field's place never leaves this device.</small></span></label>` : ""}`
      : `<p class="fine">Your own values beat shared ones at any place size.${RV.where === "district" ? " A county with its own guide value keeps it." : ""}</p>`;
    const sub = RV.group === "Water" ? `<div class="fp-row fp-rv-form"><label>Irrigation system<select data-fp-rv-sys>${SYSTEMS.map(s => `<option value="${s[0]}" ${s[0] === (SYS[RV.sys] ? RV.sys : S.sys) ? "selected" : ""}>${esc(s[1])}</option>`).join("")}</select></label></div>`
      : RV.group === "Products" ? `<div class="fp-row fp-rv-form"><label>Product<select data-fp-rv-prod>${PRODUCTS.map(q => `<option value="${q[0]}" ${q[0] === RV.prod ? "selected" : ""}>${esc(q[1])}</option>`).join("")}</select></label></div>` : "";
    const cropName = k => (k === "bermuda" && h.st && h.st !== "TX" ? "Other hay (grass)" : v.P.crops[k].name);
    return `<p class="fine">Change a value the Field plan uses here. Your own values are used in your plan at once and stay on this device. A value for everyone needs a published source or an expert's own judgement, and ${API ? "a moderator reviews it first" : "the app's owner reviews it first"}.${S.orig ? " <b>Show original is on:</b> your values are kept, but not used until you switch it off." : ""}</p>
      <h4>1 Where</h4>${where}${field}
      <h4>2 Crop</h4><div class="fp-row fp-rv-form"><label>Crop<select data-fp-rv-crop>${Object.keys(v.P.crops).filter(k => k === RV.crop || listedHere(v.P, h, k) || (h.cc && h.cc.crops && h.cc.crops[k])).map(k => `<option value="${k}" ${k === RV.crop ? "selected" : ""}>${esc(cropName(k))}</option>`).join("")}</select></label></div>
      <h4>3 What</h4><div class="seg fp-rv-seg" role="radiogroup" aria-label="What">${seg("group", RV_GROUPS.map(g => [g, g]), RV.group)}</div>
      <h4>4 Values</h4>${sub}${rvTable()}
      <p class="fine">Change only what you want to: a value left as it is stays the guide's. Numbers are in the units chosen in the app (the ruler button on the map).</p>
      <h4>5 Why</h4><div class="fp-row fp-rv-form"><label>Why, in your own words<textarea data-fp-rv-why rows="2" maxlength="${TEXT_MAX}" placeholder="e.g. my pivot was tested by the district in 2026">${esc(RV.why)}</textarea></label></div>
      <p class="fp-rv-msg${RV.bad ? " bad" : ""}" role="status">${RV.msg}</p>`;
  }
  const say = (html, bad) => { RV.msg = html; RV.bad = !!bad; const x = rvSheet && rvSheet.querySelector(".fp-rv-msg"); if (x) { x.innerHTML = html; x.classList.toggle("bad", !!bad); } };
  // the boxes changed: { d, p }, p from parseIn
  const changed = () => RV.defs.map(d => ({ d, p: d.k.scopes.includes(RV.where) && !d.fixed ? parseIn(d, RV.typed[rvKey(d)]) : null })).filter(x => x.p);
  // a row for a box's value at a place (the field's rounded point and name only in this browser's own rows)
  function rvRow(d, v, scope, status) {
    const h = view.here, { lat, lon } = WG.state.site;
    const r = { id: `my-${rid(6)}`, kind: d.kind, state: h.st || "", scope, where: scope === "field" || scope === "county" ? (h.county ? [h.county.fips] : []) : scope === "district" ? [String(h.asd)] : [] };
    if (scope === "field") { r.at = fieldPoint(lat, lon); if (RV.name.trim()) r.name = RV.name.trim().slice(0, 40); }
    if (d.crop) r.crop = d.crop;
    if (d.sub) r.sub = d.sub;
    return Object.assign(r, { item: d.item, original: null, value: v, unit: plainU(d.unit), reason: RV.why.trim().slice(0, TEXT_MAX), status, made: today() });
  }
  // each new row laid alone over the guide's files here: the guide's value it replaces (original), or why it cannot be used here
  function probe(rows, whole) {
    const b = view.base, { lat, lon } = WG.state.site, test = rows.map(r => ({ ...r, status: "sent", off: false }));
    const pr = applyRevisions(b.P, b.here, [], test, { params: b.prm, at: { lat, lon }, whole }), ms = [...pr.marks.values()];
    return test.map(t => { const m = ms.find(x => x.row === t), s = pr.skipped.find(x => x.row === t); return { original: m ? m.original : null, why: s ? s.why : m ? null : "not used here" }; });
  }
  // the same slot: kind, place, crop, sub and item (a field's within about 400 m)
  const sameSlot = (a, b) => a.kind === b.kind && a.scope === b.scope && (a.state || "") === (b.state || "") && (a.crop || "") === (b.crop || "") && (a.sub || "") === (b.sub || "") && a.item === b.item
    && JSON.stringify(whereOf(a)) === JSON.stringify(whereOf(b)) && (a.scope !== "field" || (Array.isArray(a.at) && nearField(b, { lat: a.at[0], lon: a.at[1] }, null)));
  /* new rows into this browser's own: a new value replaces the old one for its slot; a value back at the guide's removes
     it, unless an approved row is used here for it (yours then keeps the guide's); a row that cannot be used here is not
     kept (out.not: [label, why]); one kept for its place but not used at this field is in out.idle */
  function keepRows(items) {
    const rs = items.map(x => x.r), pr = probe(rs), pw = probe(rs, true), rows = mineRows(), out = { kept: [], idle: [], gone: 0, not: [] };
    const b = view.base, { lat, lon } = WG.state.site, slot = r => [r.kind, r.crop || "", r.sub || "", r.item].join("|");
    const apr = new Set(((b.here.revs || []).length ? applyRevisions(b.P, b.here, b.here.revs, [], { params: b.prm, at: { lat, lon } }).used : []).map(slot));
    // the same value as the app shows it (a value typed in other units comes back a hair off)
    const shown = (d, a, c) => (typeof a === "number" && typeof c === "number" ? (unitOf(d.unit).raw ? a === c : numTxt(unitOf(d.unit).to(a)) === numTxt(unitOf(d.unit).to(c))) : sameV(a, c));
    items.forEach(({ d, r }, j) => {
      if (pw[j].why) { out.not.push([d.label, pw[j].why]); return; }
      r.original = pw[j].original;
      if (shown(d, r.value, r.original)) r.value = r.original;
      const i = rows.findIndex(x => sameSlot(x, r));
      if (sameV(r.value, r.original) && !apr.has(slot(r))) { if (i >= 0) { rows.splice(i, 1); out.gone++; } return; }
      if (i >= 0) { r.id = rows[i].id; rows[i] = r; } else rows.push(r);
      if (pr[j].why) out.idle.push([d.label, pr[j].why]); else out.kept.push(r);
    });
    out.saved = keepMine(rows);
    return out;
  }
  const notTxt = L => L.map(([t, why]) => `${esc(t)} (${esc(why)})`).join("; ");
  /* the planting window's and the insurance dates' order with the boxes as typed: in order from the first (a window may
     cross the new year) and within 8 months; both best-yields dates when the guide gives none. The message, else null */
  function datesOut() {
    const doy = t => { const p = mdOf(t); return DIM.slice(0, p.m).reduce((a, x) => a + x, 0) + p.d; }, typed = new Map(changed().filter(x => !x.p.bad).map(x => [x.d, x.p.v]));
    for (const [kind, keys] of [["window", ["from", "bestFrom", "bestTo", "latest"]], ["rma", ["early", "final", "late"]]]) {
      const ds = keys.map(k => RV.defs.find(d => d.kind === kind && d.item === k)).filter(Boolean), val = d => (typed.has(d) ? typed.get(d) : d.now);
      if (!ds.some(d => typed.has(d))) continue;
      const best = ds.filter(d => /^best/.test(d.item));
      if (best.length === 2 && best.every(d => !d.now) && !val(best[0]) !== !val(best[1])) return "Give both best-yields dates: the guide gives none.";
      const L = ds.filter(d => mdOf(val(d))), off = L.map(d => (doy(val(d)) - doy(val(L[0])) + 365) % 365);
      if (off.some((o, j) => j && o < off[j - 1]) || off[off.length - 1] > 240) return `These dates must come in this order, within 8 months: ${L.map(d => `${esc(d.label)} ${esc(valTxt("date", val(d)))}`).join(", ")}. Change one.`;
    }
    return null;
  }
  // "Use for my plan": your rows kept and the plan drawn again; values for everyone only wait for "Suggest for everyone…"
  function useMine() {
    const ch0 = changed(), ch = ch0.filter(x => !x.p.same), bad = ch.filter(x => x.p.bad);
    if (!ch.length) return say("Nothing changed yet: type your value in the last column.");
    if (bad.length) return say(`Change or clear first: ${notTxt(bad.map(x => [x.d.label, x.p.bad]))}.`, true);
    const dq = datesOut();
    if (dq) return say(dq, true);
    const all = ch.filter(x => !x.d.k.who.includes("P")), use = ch.filter(x => x.d.k.who.includes("P"));
    if (!use.length) return say(`${notTxt(all.map(x => [x.d.label, "for everyone only"]))}: use “Suggest for everyone…”.`, true);
    const gw = guideChecks(ch0.filter(x => x.d.k.who.includes("P")));
    const res = keepRows(use.map(x => ({ d: x.d, r: rvRow(x.d, x.p.v, RV.where, "personal") })));
    if (!res.saved) return say("Could not keep your values on this device (its storage is full or switched off).", true);
    RV.typed = {}; RV.why = "";
    refresh();
    const n = res.kept.length, msg = `${n ? `${n} value${n > 1 ? "s" : ""} used in your plan, marked “revised”.` : ""}${res.gone ? ` ${res.gone} back at the guide's value.` : ""}${res.idle.length ? ` Kept, but not used at this field: ${notTxt(res.idle)}.` : ""}${gw.length ? ` Check: ${notTxt(gw.map(q => [q.d.label, q.why]))}.` : ""}`;
    if (res.not.length || all.length) { RV.view = "mine"; drawRev(); say(`${msg} Not kept: ${notTxt([...res.not, ...all.map(x => [x.d.label, "for everyone only: use Suggest for everyone…"])])}.`, true); return; }
    if (res.idle.length || gw.length) { RV.view = "mine"; drawRev(); say(msg.trim()); return; }
    closeRev();
    WG.util.toast(msg.trim() || "Nothing changed.");
  }
  // "Suggest for everyone…": the rows a suggestion may hold, then its own step (source, who, consent, the credit)
  function startSuggest() {
    const ch = changed(), bad = ch.filter(x => x.p.bad), h = view.here;
    if (!ch.length) return say("Nothing changed yet: type the suggested value in the last column.");
    if (bad.length) return say(`Change or clear first: ${notTxt(bad.map(x => [x.d.label, x.p.bad]))}.`, true);
    const dq = datesOut();
    if (dq) return say(dq, true);
    const gq = guideChecks(ch);
    if (gq.length) return say(`For everyone, change first: ${notTxt(gq.map(q => [q.d.label, q.why]))}.`, true);
    const scope = RV.where === "field" ? (RV.also && h.county ? "county" : null) : RV.where;
    if (!scope) return say(h.county ? `A value for this field stays on this device. To suggest it for everyone, tick “Also suggest this for ${esc(h.county.name)}”, or choose a county, district or state in 1.` : "A value for this field stays on this device: choose the district or the state in 1 to suggest it for everyone.", true);
    const items = [], not = [];
    ch.forEach(({ d, p }) => {
      if (!d.k.who.includes("E")) return not.push([d.label, "for your own plan only"]);
      if (!d.k.scopes.includes(scope)) return not.push([d.label, `for ${scopeWords(d.k)} only`]);
      if (p.far) return not.push([d.label, `outside the range for everyone, ${rangeTxt(d.unit, p.rg)}`]);
      items.push({ d, p, r: rvRow(d, p.v, scope, "pending") });
    });
    const pr = probe(items.map(x => x.r), true), good0 = items.filter((x, j) => { x.r.original = pr[j].original; if (pr[j].why) not.push([x.d.label, pr[j].why]); else if (sameV(x.r.value, x.r.original) && !x.d.set) not.push([x.d.label, "the same as the guide's value"]); else return true; return false; });
    // a fitted equation's numbers as they are go with the ones that change (the source keeps them); alone, they do not
    const moved = new Set(good0.filter(x => x.d.set && !sameV(x.r.value, x.r.original)).map(x => x.d.set));
    const good = good0.filter(x => { if (!x.d.set || !sameV(x.r.value, x.r.original) || moved.has(x.d.set)) return true; not.push([x.d.label, "the same as the guide's value"]); return false; });
    if (!good.length) return say(`Nothing here can be suggested for everyone: ${notTxt(not)}.`, true);
    RV.sug = { scope, items: good, not, file: null };
    RV.view = "suggest"; RV.msg = ""; RV.bad = false;
    drawRev();
  }
  // the source of a suggestion: a publication, or the person's own judgement with their staff or ORCID page
  const sgSource = () => { const g = RV.sg, t = x => String(x || "").trim(); return g.src === "expert" ? { title: "expert judgement", url: t(g.page) } : Object.fromEntries(Object.entries({ title: t(g.title), doi: t(g.doi).replace(/^(https?:\/\/(dx\.)?doi\.org\/|doi:\s*)/i, ""), url: t(g.url), where: t(g.where) }).filter(([, x]) => x)); };
  const sgBy = () => { const g = RV.sg, t = x => String(x || "").trim(); return { name: t(g.name), role: g.role, institution: t(g.inst), orcid: t(g.orcid).replace(/^https?:\/\/orcid\.org\//i, ""), consent: !!g.consent }; };
  const showCredit = () => { const x = rvSheet && rvSheet.querySelector("[data-fp-sg-credit]"); if (x) x.textContent = creditOf({ by: { ...sgBy(), consent: true, name: sgBy().name || "Your name" }, source: sgSource() }); };
  function rvSuggest() {
    const g = RV.sg, s = RV.sug, h = view.here, place = (rvPlaces().find(p => p[0] === s.scope) || [0, ""])[1];
    const inp = (k, label, type = "text", ph = "") => `<label>${label}<input type="${type}" data-fp-sg="${k}" value="${esc(g[k] || "")}"${ph ? ` placeholder="${esc(ph)}"` : ""}${type === "url" ? ` inputmode="url"` : ""}></label>`;
    const rows = s.items.map(({ d, r }) => `<tr><td><b>${esc(markName({ kind: d.kind, row: r }))}</b>${r.crop && d.kind !== "crops-grown" ? ` (${esc(cropShort(r.crop).toLowerCase())})` : ""}</td><td>${esc(valTxt(d.unit, r.original))}</td><td><b>${esc(valTxt(d.unit, r.value))}</b></td></tr>`).join("");
    return `<p class="fine">For everyone in <b>${esc(place)}</b>${s.scope !== "state" && h.stName ? ` (${esc(h.stName)})` : ""}. ${API ? "A moderator reviews each value" : "The app's owner reviews each suggestion"} before it changes the app for anyone else. Your values are used in your own plan at once, marked “sent for review”.</p>
      <div class="fp-scroll"><table class="fp-y"><thead><tr><th>Item</th><th>The guide</th><th>Suggested</th></tr></thead><tbody>${rows}</tbody></table></div>
      ${s.not.length ? `<p class="fine">Not in the suggestion: ${notTxt(s.not)}.</p>` : ""}
      <h4>The source</h4>
      <div class="seg fp-rv-seg" role="radiogroup" aria-label="The source">${[["pub", "A publication: peer-reviewed or extension"], ["expert", "My own judgement as an expert"]].map(([k, t]) => `<button type="button" role="radio" aria-checked="${g.src === k}" class="${g.src === k ? "on" : ""}" data-fp-sg-src="${k}">${t}</button>`).join("")}</div>
      ${g.src === "expert" ? `<p class="fine">For Extension, faculty or research staff working on this crop in this area: the owner checks who you are on your staff or ORCID page.</p><div class="fp-row fp-rv-form">${inp("page", "Your staff page or ORCID page (a link)", "url", "https://")}</div>`
        : `<div class="fp-row fp-rv-form">${inp("title", "Title")}${inp("doi", "DOI, if it has one", "text", "10.xxxx/…")}${inp("url", "Or a link", "url", "https://")}${inp("where", "Page or table")}</div>`}
      <h4>About you</h4>
      <div class="fp-row fp-rv-form">${inp("name", "Name")}<label>Role<select data-fp-sg="role">${ROLES.map(([k, t]) => `<option value="${k}" ${g.role === k ? "selected" : ""}>${t}</option>`).join("")}</select></label>${inp("inst", "Institution")}${inp("orcid", "ORCID iD (optional)", "text", "0000-0000-0000-0000")}</div>
      <label class="toggle"><input type="checkbox" data-fp-sg="consent" ${g.consent ? "checked" : ""}><span>Your name, role, institution, ORCID iD (if given) and suggestion will be shown in the app.<small>They stay in the app's history too. You can later ask the app's owner to take your name off.</small></span></label>
      <h4>The credit, as the app would print it</h4>
      <p class="fp-rv-credit" data-fp-sg-credit></p>
      <p class="fine">Once approved, the app adds “approved” and the date of the review.</p>
      <p class="note-box">${API ? "\u201cSend for review\u201d sends it to the app's review service, where a moderator decides each value. Your field's place is never sent." : "Sending online opens later. For now, save the suggestion as a file and give it to the app's owner."}</p>
      ${s.file ? `<p class="fine"><b>${s.sent ? "Sent" : "Saved"}:</b> ${esc(s.file)}. Your values are used in your plan, marked “sent for review”.</p>` : ""}
      <p class="fp-rv-msg${RV.bad ? " bad" : ""}" role="status">${RV.msg}</p>`;
  }
  // "Save the suggestion": checked, kept as your own values (sent for review), and saved as a file with no place but codes
  const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}|mailto:/i;
  // text that looks like a place (a coordinate pair, lat=…, 31° 05′), as the owner's checker finds it: the match, else ""
  const spotTxt = t => {
    for (const m of String(t || "").matchAll(/(^|[^\d.])(-?\d{1,3}\.\d{2,})\s*[,;/ ]\s*(-?\d{1,3}\.\d{2,})/g)) { const a = Math.abs(+m[2]), b = Math.abs(+m[3]); if ((a >= 15 && a <= 75 && b >= 60 && b <= 180) || (b >= 15 && b <= 75 && a >= 60 && a <= 180)) return `${m[2]}, ${m[3]}`; }
    const m = /\b(lat|lon|lng|latitude|longitude)\b\s*[=:]?\s*-?\d/i.exec(t || "") || /\d{1,3}\s*°\s*\d{1,2}\s*['′]/.exec(t || "");
    return m ? m[0] : "";
  };
  function saveSuggestion() {
    const g = RV.sg, s = RV.sug, by = sgBy(), src = sgSource(), link = u => !!webUrl(u), errs = [];
    if (s.sending) return;
    if (s.retry) return s.retry(); // refused before (a day's cap, a full queue): the same suggestion again
    if (s.file) return say(`Already ${s.sent ? "sent" : "saved"} as ${esc(s.file)}. To suggest more, go Back.`);
    if (g.src === "expert" && !["extension", "faculty", "researcher"].includes(by.role)) return say("A grower or a crop adviser can suggest a value with a publication as its source. Without one, use the value for your own plan.", true);
    if (!by.name) errs.push("your name");
    if (!by.institution) errs.push("your institution");
    if (g.src === "pub" && !src.title) errs.push("the publication's title");
    if (g.src === "pub" && !src.doi && !link(src.url)) errs.push("its DOI or a link (https://…)");
    if (g.src === "pub" && src.doi && !/^10\.\d{4,9}\/\S+$/.test(src.doi)) errs.push("a DOI as 10.xxxx/…, or none");
    if (g.src === "pub" && src.url && !link(src.url)) errs.push("a link that starts with https://, or none");
    if (g.src === "expert" && !link(src.url)) errs.push("the link to your staff or ORCID page (https://…)");
    if (by.orcid && !/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/.test(by.orcid)) errs.push("an ORCID iD as 0000-0000-0000-0000, or none");
    if (!by.consent) errs.push("your yes to the tick");
    if (errs.length) return say(`Still needed: ${errs.join("; ")}.`, true);
    const texts = [["your name", by.name], ["your institution", by.institution], ["the ORCID iD", by.orcid], ...Object.entries(src).map(([k, t]) => [{ title: "the title", doi: "the DOI", url: g.src === "expert" ? "your page's link" : "the link", where: "the page or table" }[k] || k, t]), ...s.items.map(({ r }) => ["why", r.reason])];
    const mail = texts.find(([, t]) => EMAIL.test(t || "")), spot = texts.find(([, t]) => spotTxt(t));
    if (mail) return say(`No email address, please (in ${esc(mail[0])}): the app never keeps one.`, true);
    if (spot) return say(`In ${esc(spot[0])}, “${esc(spotTxt(spot[1]))}” looks like a place: a field's location never leaves this device. Change it${spot[0] === "why" ? " (Back, then 5 Why)" : ""}.`, true);
    // the plan's headline before and after, at your own field (numbers and dates only, never the place)
    const head = () => [["Water", "#fpOut .risk-level"], ["Fertilizer", "#fpFert .risk-level"]].map(([w, q]) => { const x = view.el.querySelector(q); return [w, x ? x.innerText.replace(/\s+/g, " ").trim() : ""]; })
      .concat([["Pumped, typical year", S.irr && ok(view.irrIn) ? `${view.irrIn.toFixed(1)} in` : ""], ["Planting date", S.plant ? mdText(mdStr(S.plant)) : ""]]);
    const before = head(), ch = changed().filter(x => !x.p.bad), sent = new Set(s.items.map(x => x.d)), made = today(), id = `s-${rid(6)}`;
    const fo0 = view.fertOut ? { crop: view.fertOut.crop, out: { ...view.fertOut.out } } : null;
    // your own rows of one suggestion share its id: switched on and off, and deleted, together
    const res = keepRows(ch.filter(x => x.d.k.who.includes("P") || sent.has(x.d)).map(x => ({ d: x.d, r: Object.assign(rvRow(x.d, x.p.v, RV.where, sent.has(x.d) ? "sent" : "personal"), sent.has(x.d) ? { suggestion: id, by, source: src } : {}) })));
    refresh();
    const after = head(), name = `fieldplan-suggestion-${made}-${id}.json`, fo1 = view.fertOut, rt = x => (ok(x) ? String(+x.toFixed(1)) : "none");
    // each of the crop's results the suggestion changes at your own numbers (a guide's number reaches the results whose uses name it)
    const outLab = k => { const R = view.base && view.base.here && view.base.here.recipe, sp = R && R.crops && R.crops[fo0.crop] ? (R.crops[fo0.crop].outputs || {})[k] : null; return nutTxt((sp && sp.label) || k); }; // a result by its label, not its key
    const fx = fo0 && fo1 && fo1.crop === fo0.crop ? Object.keys(fo1.out).filter(k => !sameV(fo0.out[k], fo1.out[k])).map(k => ({ what: `${cropShort(fo0.crop)}: ${outLab(k)}`, before: rt(fo0.out[k]), after: rt(fo1.out[k]) })) : [];
    const file = { format: 1, type: "fieldplan-suggestion", id, made, by, credit: creditOf({ by, source: src }),
      rows: s.items.map(({ r }) => { const { id: _i, at: _a, name: _n, off: _o, ...q } = r; return { ...q, source: src, status: "pending", made }; }),
      effect: [...before.map(([w, b], j) => ({ what: w, before: b, after: after[j][1] })).filter(x => x.before !== x.after), ...fx] };
    keepSent(file); // for the Reviewer page in this browser
    const done = how => { s.file = how; RV.typed = {}; RV.why = ""; drawRev(); };
    const kept = res.saved ? "" : " Your own values could not be kept on this device (its storage is full or switched off).";
    const asFile = why => { WG.util.download(name, JSON.stringify(file, null, 2), "application/json"); done(name);
      say(`${why ? `${esc(why)} ` : ""}The suggestion is saved as a file (${esc(name)})${API ? ": send it to the app's owner" : ""}.${kept}`, !!why || !res.saved); };
    if (!API) return asFile("");
    const send = () => { s.sending = true; say("Sending the suggestion for review\u2026");
    fetch(`${API}/suggest`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(file), credentials: "omit" })
      .then(r => r.json().catch(() => ({})).then(j => ({ sent: r.ok && !!j && j.ok === true, j: j || {}, answered: r.status > 0 })))
      .then(({ sent, j, answered }) => { s.sending = false;
        if (!sent && answered && j.error) { s.retry = send; drawRev(); return say(`Not sent: ${esc(String(j.say || "the review service refused it."))} Your values stay in your own plan; use \u201cSend for review\u201d again later.`, true); }
        if (!sent) return asFile("The review service could not take it just now.");
        s.retry = null; s.sent = true; done(id);
        say(`Sent for review (${esc(id)}): a moderator decides each value, and an accepted one is used in everyone's plan at once. Your own values stay in your plan meanwhile.${kept}`, !res.saved); },
      () => { s.sending = false; asFile("The review service could not be reached."); }); };
    send();
  }
  // "Your revised values": each row, where it applies, whether it is used here; on or off, delete; export and import
  function placeTxt(r) {
    const h = (view && view.here) || {}, w = whereOf(r), cty = h.county && w.includes(h.county.fips) ? h.county.name : "";
    // a field's own point shows only here, in this browser's list
    if (r.scope === "field") return `This field${r.name ? `: ${r.name}` : ""}${cty ? `, ${cty}` : Array.isArray(r.at) ? `, near ${r.at.map(x => (+x).toFixed(2)).join(", ")}` : ""}`;
    if (r.scope === "county") return cty || `A county in ${r.state ? stNameOf(r.state) : "another state"} (FIPS ${w.join(", ")})`;
    if (r.scope === "district") return r.state === h.st && h.crops && h.crops.asds ? w.map(a => `${titleCase(h.crops.asds[a] || a)} district`).join(", ") : `NASS district ${w.join(", ")}, ${stNameOf(r.state)}`;
    if (r.scope === "state") return r.state === h.st && h.stName ? h.stName : stNameOf(r.state);
    return "All states";
  }
  function rvMine() {
    const all = mineRows(), rev = view.rev, sk = new Map(rev.skipped.filter(x => x.mine).map(x => [x.row.id, x.why]));
    // a suggestion's rows together (they share its id), the first with the switch and the delete for all of them
    const grp = r => (r.suggestion ? all.filter(x => x.suggestion === r.suggestion) : [r]), rows = [];
    all.forEach(r => { if (!rows.includes(r)) rows.push(...grp(r)); });
    const crop = k => (k ? ` (${esc(cropShort(k).toLowerCase())})` : "");
    RV.sel = new Set([...(RV.sel || [])].filter(id => all.some(r => r.id === id))); RV.notNeeded = []; // the ticked values (the owner, 2026-12-18: "tick (select) option for individual /all and click on delete button")
    const tr = rows.map(r => {
      const i = itemOf(KIND[r.kind] || {}, r), u = rowUnit(r, i), m = { kind: r.kind, row: r, original: r.original }, here = rev.used.some(x => x.id === r.id);
      const g = here && KIND[r.kind] ? guideOf(m) : r.original; // a live value (this field's soil, freezes) read here
      const dd = decidedOf(r), inUse = approvedNow(r), pubHere = new Set(withLocal((((view && view.base && view.base.here) || {}).revs) || []).filter(x => x && x.status === "approved" && (API || !String(x.id || "").startsWith("lc-"))).map(x => `${x.suggestion}|${rowKey(x)}`));
      if (inUse && pubHere.has(`${r.suggestion}|${rowKey(r)}`)) RV.notNeeded.push(r.id);
      const st = inUse ? (pubHere.has(`${r.suggestion}|${rowKey(r)}`) ? "in everyone's plan: this copy is not needed" : `accepted on this browser's Reviewer page (${dd.date}): used here with its credit; everyone sees it once the app's owner publishes it`) : r.off ? "switched off" : S.orig ? "not used: Show original is on" : here ? "used here" : sk.has(r.id) ? `not used here: ${sk.get(r.id)}` : "for another place";
      const rd = rowDec(r), tag = r.status !== "sent" ? "your value" : !rd ? "sent for review" : rd === "approved" ? `approved for everyone (${dd.date})` : `your value; ${{ rejected: "not approved for everyone", changes: "sent back for changes", retired: "approved, then retired" }[rd] || rd} (${dd.date})${dd.note ? `: ${dd.note}` : ""}`;
      return `<tr><td class="fp-rv-sel"><input type="checkbox" data-fp-rv-sel="${esc(r.id)}" ${RV.sel.has(r.id) ? "checked" : ""} aria-label="Select ${esc(KIND[r.kind] ? markName(m) : r.kind)}${r.kind === "crops-grown" ? "" : esc(r.crop ? ` (${cropShort(r.crop).toLowerCase()})` : "")}"></td><td><b>${esc(KIND[r.kind] ? markName(m) : r.kind)}</b>${r.kind === "crops-grown" ? "" : crop(r.crop)}: <b>${esc(valTxt(u, r.value))}</b> <small>(the guide: ${g === null || g === undefined ? (here || !["soil", "soil-yield", "freeze-dates"].includes(r.kind) ? "none" : "read at that field") : esc(valTxt(u, g))})</small>
          <small class="fp-rv-tag">${esc(tag)} · ${esc(st)}${r.made ? ` · made ${esc(r.made)}` : ""}</small></td>
        <td>${esc(placeTxt(r))}</td>
        <td>${grp(r)[0] === r ? `<label class="fp-orig"><input type="checkbox" data-fp-rv-on="${esc(r.id)}" ${r.off ? "" : "checked"}> On</label>${grp(r).length > 1 ? `<small class="fp-rv-tag">one suggestion of ${grp(r).length} values: switched on and off together</small>` : ""}` : `<small class="fp-rv-tag">switched with the suggestion above</small>`}</td></tr>`;
    }).join("");
    return `<p class="fine">Your own values stay on this phone or computer: not in a shared link, not on another device. Clearing the browser's data or a private window loses them, and Safari may clear them after days without a visit: Export keeps a copy in a file, and Import reads it here or on another device.</p>
      ${rows.length ? `<label class="fp-orig"><input type="checkbox" data-fp-orig ${S.orig ? "checked" : ""}> Show original: no revised value used</label>
      <p class="fp-rv-selbar"><button type="button" class="btn small" data-fp-rv-act="del-sel" disabled>Delete selected</button>${RV.notNeeded.length ? ` <button type="button" class="link" data-fp-rv-act="sel-copies">Select the copies not needed (${RV.notNeeded.length})</button>` : ""}</p>
      <div class="fp-scroll"><table class="fp-y fp-rv-list"><thead><tr><th class="fp-rv-sel"><input type="checkbox" data-fp-rv-selall aria-label="Select all"></th><th>Value</th><th>Where</th><th>Use</th></tr></thead><tbody>${tr}</tbody></table></div>` : `<p class="fine"><b>No revised values of your own yet.</b> Use “Revise” to make one.</p>`}
      <p class="fp-rv-msg${RV.bad ? " bad" : ""}" role="status">${RV.msg}</p>`;
  }
  function selShow() {
    const s = rvSheet; if (!s) return;
    const ids = [...s.querySelectorAll("[data-fp-rv-sel]")].map(x => x.dataset.fpRvSel), n = ids.filter(id => RV.sel && RV.sel.has(id)).length;
    const b = s.querySelector('[data-fp-rv-act="del-sel"]'); if (b) { b.disabled = !n; b.textContent = `Delete selected${n ? ` (${n})` : ""}`; }
    const a = s.querySelector("[data-fp-rv-selall]"); if (a) { a.checked = !!n && n === ids.length; a.indeterminate = !!n && n < ids.length; }
  }
  function importRows(text) {
    let j;
    try { j = JSON.parse(text); } catch (e) { return say("This file is not one of the app's files of revised values.", true); }
    const got = j && Array.isArray(j.rows) ? j.rows : null, sug = j && j.type === "fieldplan-suggestion";
    if (!got) return say("This file holds no revised values.", true);
    const rows = mineRows(), bad = [];
    let n = 0;
    got.forEach(r0 => {
      if (!r0 || typeof r0 !== "object") return;
      const r = { ...r0, status: sug || r0.status === "sent" ? "sent" : "personal" };
      if (!/^my-[a-z0-9-]{1,40}$/i.test(r.id || "")) r.id = `my-${rid(6)}`;
      const why = checkRow({ ...r, off: false }, true);
      if (why) { bad.push(why); return; }
      const i = rows.findIndex(x => x.id === r.id || sameSlot(x, r));
      if (i >= 0) rows[i] = r; else rows.push(r);
      n++;
    });
    if (n && !keepMine(rows)) return say("Could not keep the values on this device (its storage is full or switched off).", true);
    refresh(); drawRev();
    say(`Read ${n} value${n === 1 ? "" : "s"} from the file.${bad.length ? ` ${bad.length} could not be used (${esc([...new Set(bad)].slice(0, 3).join("; "))}).` : ""}`, !n);
  }

  /* ---------- Reviewer (2026-12-17; the owner: "can there be a button of reviewer on the app for now. so that those
     reviews can be approved. we will make same reviewer button login funtion ... later") ----------
     The suggestions saved with "Suggest for everyone…" are opened here from their files. Each shows its contributor,
     its rows (what, where, the guide's value it was made against, the value suggested, why, the source), its effect at
     the contributor's own field and this app's own check of each row. The reviewer approves it, rejects it or asks for
     changes, with a note, and saves the decisions as one file (fieldplan-review-<date>-<id>.json). Nothing is sent or
     changed from here: the owner's checker applies the file (tools/check_revisions.py --apply-review FILE, every check
     again) and the files are pushed. The button shows where the app's settings say so (WG.config.reviewer) or after a
     link with ?reviewer=1 (?reviewer=0 hides it), kept for the visit. */
  const REVIEWER = (() => {
    let on = !!(WG.config && WG.config.reviewer);
    try {
      const q = new URLSearchParams(location.search);
      if (q.has("reviewer")) sessionStorage.setItem("fg.reviewer", q.get("reviewer") === "0" ? "0" : "1");
      const k = sessionStorage.getItem("fg.reviewer");
      if (k === "1") on = true; else if (k === "0") on = false;
    } catch (e) { /* storage off: the settings alone */ }
    return on;
  })();
  let reviewOn = REVIEWER; // the Reviewer tab: by the settings or the link, or once opened from the Methods window (openReviewer)
  /* The page lists the suggestions waiting for a decision by itself, no file to open (the owner, 2026-12-17: "the open
     suggestion files (should show the tables of revison recoomendations, link of where the reference came from, who
     recommended ... dont make the reviewer to open any doc, file, folder"): those added to the app's data (pending rows,
     by the owner's checker), those sent from this browser (kept whole since v=154), and older ones sent from here (their
     values only: who sent them and the source stayed in the file saved then, so they can be declined, not approved).
     Each value is approved or declined; one note a suggestion (needed when a value is declined); then Save the decisions. */
  const RW = { list: [], name: "", busy: false, hidden: 0, err: "", tab: "todo", done: { accepted: [], rejected: [] }, who: { name: "", code: "", code2: "" }, me: null, setup: false, signMsg: "", mods: null, modsOpen: false, newMod: {} }; // list: [{ s (the suggestion), from: "data" | "browser" | "old", dec: { [rowKey]: "approve" | "decline" }, note, ownerOk }]
  const FERT_KINDS = new Set(["fert-output", "fert-choice", "fert-coef", "fert-cell", "fert-key"]);
  const ownerOnly = r => !!API && FERT_KINDS.has(r.kind) && !(RW.me && RW.me.role === "owner"); // the service: a fertilizer value is the owner's to approve
  const SENT = "fg.fieldplan.sent"; // the suggestions sent from this browser, whole (as their saved files), for the Reviewer page
  const sentList = () => { try { const j = JSON.parse(localStorage.getItem(SENT)); return Array.isArray(j) ? j.filter(x => !rwBad(x)) : []; } catch (e) { return []; } };
  const keepSent = f => { try { localStorage.setItem(SENT, JSON.stringify([...sentList().filter(x => x.id !== f.id), f].slice(-50))); } catch (e) { /* storage full or off */ } };
  // a value's place and item, as the owner's checker writes it in "decided"'s "declined"
  const rowKey = r => [r.kind, r.crop || "", r.sub || "", r.item, r.scope === "field" ? "county" : r.scope, (Array.isArray(r.where) ? r.where : []).map(String).sort().join(",")].join("|"); // a field's own row is suggested as its county's
  const plainTxt = v => v === undefined || v === null || ["string", "number", "boolean"].includes(typeof v); // a value shown as text
  function rwBad(j) {
    if (!j || typeof j !== "object" || j.type !== "fieldplan-suggestion" || j.format !== 1) return "not a saved suggestion (fieldplan-suggestion-….json)";
    if (!Array.isArray(j.rows) || !j.rows.length || !j.rows.every(r => r && typeof r === "object" && !Array.isArray(r))) return "it holds no values";
    if (typeof j.id !== "string" || !/^[A-Za-z0-9-]{1,40}$/.test(j.id)) return "it has no id";
    const by = j.by;
    if (by !== undefined && by !== null && (typeof by !== "object" || !Object.values(by).every(plainTxt))) return "its contributor is not plain text";
    if (![j.made, j.credit].every(plainTxt) || (j.effect !== undefined && !(Array.isArray(j.effect) && j.effect.every(e => e && typeof e === "object" && Object.values(e).every(plainTxt))))) return "its date, credit or effect is not plain text";
    if (!j.rows.every(r => ["kind", "state", "scope", "crop", "sub", "item", "unit", "reason", "made", "status"].every(k => plainTxt(r[k])) && (r.where === undefined || (Array.isArray(r.where) && r.where.every(plainTxt)))
      && (r.source === undefined || plainTxt(r.source) || (typeof r.source === "object" && !Array.isArray(r.source) && Object.values(r.source).every(plainTxt))) && (plainTxt(r.value) && plainTxt(r.original)))) return "a value in it is not plain text";
    if (j.rows.some(r => r.at !== undefined || r.name !== undefined)) return "it holds a field's location or name, which never leaves the device";
    if (EMAIL.test(JSON.stringify(j))) return "it holds an email address";
    return null;
  }
  const roleOf = r => (ROLES.find(x => x[0] === r) || [0, r || ""])[1];
  // an older suggestion (who and the source not kept here): complete once the reviewer has typed them (x.fill)
  const fillOk = x => { const f = x.fill || {}, t = k => String(f[k] || "").trim(); return !!(t("name") && t("inst") && f.consent && t("title") && /^https?:\/\/[^\s/.]+\.[^\s/]+/i.test(t("url")) && !["name", "inst", "title", "url", "where"].some(k => EMAIL.test(t(k)) || spotTxt(t(k)))); }; // a link with a site name; no email or place
  function fillApply(x) { // the typed details into the suggestion, as if it had been sent with them
    const f = x.fill || {}, t = v => String(v || "").trim();
    if (!fillOk(x)) return;
    x.s.by = { name: t(f.name), role: f.role || "extension", institution: t(f.inst), consent: true };
    const src = Object.fromEntries(Object.entries({ title: t(f.title), url: t(f.url), where: t(f.where) }).filter(([, v]) => v));
    x.s.rows.forEach(r => { r.source = src; });
    x.s.credit = creditOf({ by: x.s.by, source: src });
  }
  // the review service: a POST with the moderator's name and pass code (kept in this page only, never stored on the device)
  async function rwCall(path, body) {
    try {
      const r = await fetch(`${API}${path}`, { method: "POST", headers: { "Content-Type": "application/json" }, credentials: "omit", body: JSON.stringify({ name: RW.who.name.trim(), code: RW.who.code, ...body }) });
      const j = await r.json().catch(() => ({}));
      if ((r.status === 401 || r.status === 429) && path !== "/review/setup") { RW.me = null; RW.who.code = ""; }
      return { ok: r.ok && !!j && !j.error, status: r.status, j: j || {}, say: esc(String((j && j.say) || (r.ok ? "" : `The review service answered ${r.status}.`))) };
    } catch (e) { return { ok: false, status: 0, j: {}, say: "The review service could not be reached: try again in a moment." }; }
  }
  async function rwQueue() {
    const nat = await REVS().catch(() => null);
    const sts = ((nat && nat.states) || []).filter(st => /^[A-Z]{2}$/.test(st));
    const sf = await Promise.all(sts.map(st => data(`${st}/revisions.json`).catch(() => null)));
    // the app's data must be read whole: else a suggestion could show part of its values, or one decided already as waiting
    if (!nat || sf.some(f => !f)) { RW.err = "The app's data could not be read just now, so the suggestions cannot be listed. Close this page and open it again in a moment."; RW.list = []; RW.hidden = 0; return; }
    RW.err = "";
    setDecided(nat);
    const files = [nat, ...sf];
    const out = [], seen = new Set(), add = (sg, from) => { if (!sg || seen.has(sg.id) || rwBad(sg)) return; seen.add(sg.id); out.push({ s: sg, from }); };
    // the review service's suggestions first, each value as its database has it (for a signed-in moderator)
    if (API) {
      RW.done = { accepted: [], rejected: [] };
      if (!RW.who.code) { RW.list = []; RW.me = null; return; }
      const q = await rwCall("/review/queue", {});
      if (!q.ok && (q.status === 401 || q.status === 429)) { RW.me = null; RW.who.code = ""; RW.setup = q.j.error === "no-moderators"; RW.signMsg = q.say; RW.list = []; return; }
      if (!q.ok) { RW.err = String(q.j.say || "The review service could not be reached: try again in a moment."); return; } // shown escaped
      RW.me = q.j.me; RW.setup = false; RW.signMsg = "";
      (Array.isArray(q.j.suggestions) ? q.j.suggestions : []).forEach(sg => { if (!sg || typeof sg !== "object") return; const { vals, ...s1 } = sg; if (seen.has(s1.id) || rwBad(s1)) return; seen.add(s1.id); out.push({ s: s1, from: "db", vals: Array.isArray(vals) ? vals : [] }); });
    }
    const group = (rows, keyOk) => { const g = new Map(); rows.forEach(r => { if (r && typeof r.suggestion === "string" && keyOk(r)) { if (!g.has(r.suggestion)) g.set(r.suggestion, []); g.get(r.suggestion).push(r); } }); return g; };
    // added to the app's data, waiting (pending rows of one suggestion)
    group(files.flatMap(f => f.rows || []), r => r.status === "pending").forEach((rows, id) => {
      const by = rows[0].by && typeof rows[0].by === "object" ? rows[0].by : null;
      add({ format: 1, type: "fieldplan-suggestion", id, made: rows[0].made, by, credit: creditOf({ by: by || {}, source: rows[0].source }),
        rows: rows.map(({ id: _i, status: _s, by: _b, reviewed: _r, suggestion: _g, ...q }) => q) }, "data");
    });
    const mineSent = new Set(mineRows().filter(r => r.status === "sent" && typeof r.suggestion === "string").map(r => r.suggestion));
    sentList().filter(f => mineSent.has(f.id)).forEach(f => add(f, "browser")); // one whose values were deleted here is withdrawn
    group(mineRows(), r => r.status === "sent" && !r.suggestion.startsWith("try-")).forEach((rows, id) => { const by = rows[0].by && typeof rows[0].by === "object" ? rows[0].by : null;
      add({ format: 1, type: "fieldplan-suggestion", id, made: rows[0].made, by, credit: by ? creditOf({ by, source: rows[0].source }) : "",
        rows: rows.map(({ id: _i, status: _s, off: _o, at: _a, name: _n, suggestion: _g, by: _b, ...q }) => q) }, by ? "browser" : "old"); });
    // each value on its own: a suggestion waits while any of its values is undecided; the decided ones go to Reviewed
    const dec = (x, r) => rowDec({ ...r, status: "sent", suggestion: x.s.id });
    out.forEach(x => { x.todo = x.s.rows.map((r, i) => (x.from === "db" ? ((x.vals[i] || {}).status === "pending" ? i : -1) : dec(x, r) ? -1 : i)).filter(i => i >= 0); });
    const open = out.filter(x => x.todo.length);
    RW.hidden = 0;
    // Reviewed: the values decided, accepted or rejected, published (in the data) or saved in this browser only
    const seenR = new Set(), done = { accepted: [], rejected: [] }, natHas = id => natDecided.some(d => d && d.suggestion === id);
    const put = (r, by, sid, how, d, pubd) => { const k = `${sid}|${rowKey(r)}`; if (seenR.has(k)) return; seenR.add(k); done[how === "approved" ? "accepted" : "rejected"].push({ r, by, sid, d, pubd }); };
    files.flatMap(f => f.rows || []).forEach(r => { if (r && typeof r.suggestion === "string" && (r.status === "approved" || r.status === "rejected")) put(r, r.by, r.suggestion, r.status, r.reviewed || {}, true); });
    localDec().approved.forEach(r => put(r, r.by, r.suggestion, "approved", r.reviewed || {}, false));
    localDec().rejected.forEach(r => put(r, r.by, r.suggestion, "rejected", r.reviewed || {}, false));
    out.forEach(x => x.s.rows.forEach((r, i) => { const v = x.from === "db" ? x.vals[i] || {} : null, how = v ? v.status : dec(x, r);
      if (how === "approved" || how === "rejected") put(r, x.s.by, x.s.id, how, v ? { date: v.date, by: v.by, note: v.note } : DECIDED.get(x.s.id) || {}, v ? true : natHas(x.s.id)); }));
    RW.done = done;
    RW.list = open.sort((x, y) => String(y.s.made || "").localeCompare(String(x.s.made || ""))).map(x => {
      const was = RW.list.find(y => y.s.id === x.s.id); // what was decided on this page already stays
      const it = { ...x, dec: was ? was.dec : {}, note: was ? was.note : "", ownerOk: was ? was.ownerOk : false, fill: was ? was.fill : undefined };
      if (it.fill) { it.ok = fillOk(it); fillApply(it); }
      return it; // dec: by each value's rowKey
    });
  }
  function rwLoad() {
    RW.busy = true; drawRev();
    rwQueue().catch(() => {}).then(() => { RW.busy = false; if (rvSheet && !rvSheet.hidden && RV.view === "review") drawRev(); });
  }
  // one value of a suggestion: what, where, the guide's value when it was made, the value suggested, why, the source (its link), and the decision
  function rwRow(x, n, i) {
    const r = x.s.rows[i], k = KIND[r.kind], it = k ? itemOf(k, r) : null, u = it ? rowUnit(r, it) : r.unit || "", m = { kind: r.kind, row: r, original: r.original };
    const why = checkRow({ ...r, id: "review", status: "approved" }, false), d = x.dec[rowKey(r)] || "", noOk = !!why || (x.from === "old" && !fillOk(x)) || ownerOnly(r);
    const by = x.s.by && typeof x.s.by === "object" ? x.s.by : {}, who = by.name ? [by.name, roleOf(by.role), by.institution].filter(Boolean).join(", ") : "not known here (type it above)";
    const src = r.source, link = srcUrl(src), st = srcTxt(src) || (src && typeof src === "object" && /^expert judgement$/i.test(src.title || "") ? "expert judgement" : "");
    const btn = (key, t) => `<button type="button" role="radio" aria-checked="${d === key}" class="${d === key ? "on" : ""}" data-fp-rw-dec="${n}:${i}:${key}" ${key === "approve" && noOk ? "disabled" : ""}>${t}</button>`;
    return `<tr><td><b>${esc(k ? markName(m) : String(r.kind))}</b>${r.crop && r.kind !== "crops-grown" ? ` (${esc(cropShort(r.crop).toLowerCase())})` : ""}${k ? ` <small>${esc(k.group || "")}</small>` : ""}</td>
      <td>${esc(placeTxt(r))}</td><td>${r.original === null || r.original === undefined ? "none" : esc(valTxt(u, r.original))}</td><td><b>${esc(valTxt(u, r.value))}</b></td>
      <td>${esc(r.reason || "")}</td><td>${esc(who)}</td><td>${st ? (link ? `<a href="${esc(link)}" target="_blank" rel="noopener">${esc(st)}</a>` : esc(st)) : link ? `<a href="${esc(link)}" target="_blank" rel="noopener">the source</a>` : "none given"}</td>
      <td><div class="seg fp-rv-seg fp-rw-dec" role="radiogroup" aria-label="Value ${i + 1} of suggestion ${n + 1}">${btn("approve", "Accept")}${btn("decline", "Reject")}</div>${why ? `<small class="fp-rw-bad">${esc(why)}</small>` : ownerOnly(r) ? `<small class="fp-rw-bad">A fertilizer value is approved by the app's owner.</small>` : ""}</td></tr>`;
  }
  function rvReview() {
    if (RW.busy) return `<p class="fine">Reading the suggestions waiting for a decision…</p>`;
    if (RW.err) return `<p class="fp-rv-msg bad" role="status">${esc(RW.err)}</p>`;
    if (API && !RW.me) return rwSignIn();
    const roleTxt = r => (ROLES.find(x => x[0] === r) || [0, r || ""])[1];
    const FROM = { db: "Sent for review", data: "In the app's data, waiting for a decision", browser: "Sent from this browser", old: "Sent from this browser before v=154: who recommended it and the source were kept only in the file saved then; type them below to accept it" };
    const fillForm = (x, n) => { const f = x.fill || {}, inp = (k, lab, ph) => `<label>${lab}<input type="text" maxlength="${k === "url" ? 300 : 120}" data-fp-rw-fill="${n}:${k}" value="${esc(f[k] || "")}"${ph ? ` placeholder="${ph}"` : ""}></label>`;
      return `<div class="fp-row fp-rv-form">${inp("name", "Recommended by: name")}<label>Role<select data-fp-rw-fill="${n}:role">${ROLES.map(([k, t]) => `<option value="${k}" ${(f.role || "extension") === k ? "selected" : ""}>${esc(t)}</option>`).join("")}</select></label>${inp("inst", "Institution")}</div>
        <div class="fp-row fp-rv-form">${inp("title", "Source: title")}${inp("url", "Its link", "https://…")}${inp("where", "Page or table")}</div>
        <label class="toggle"><input type="checkbox" data-fp-rw-fill="${n}:consent" ${f.consent ? "checked" : ""}><span>They agreed that their name, role and institution are shown with the value</span></label>`; };
    const tabs = `<div class="seg fp-rv-seg" role="tablist" aria-label="Reviewer">${[["todo", `To be reviewed (${RW.list.reduce((t, x) => t + x.todo.length, 0)})`], ["done", `Reviewed (${RW.done.accepted.length + RW.done.rejected.length})`]].map(([k, t]) => `<button type="button" role="tab" aria-selected="${RW.tab === k}" class="${RW.tab === k ? "on" : ""}" data-fp-rw-tab="${k}">${t}</button>`).join("")}</div>`;
    if (RW.tab === "done") return tabs + rwDone();
    const cards = RW.list.map((x, n) => {
      const s = x.s, by = s.by && typeof s.by === "object" ? s.by : {}, fert = x.todo.some(i => FERT_KINDS.has(s.rows[i].kind) && x.dec[rowKey(s.rows[i])] === "approve");
      const todo = x.todo.map(i => s.rows[i]), nd = todo.filter(r => x.dec[rowKey(r)]).length, anyNo = todo.some(r => x.dec[rowKey(r)] === "decline");
      const eff = Array.isArray(s.effect) && s.effect.length ? `<p class="fine"><b>At the contributor's own field:</b> ${s.effect.filter(e => e && typeof e === "object").map(e => `${esc(String(e.what || ""))}: ${esc(String(e.before ?? ""))} → ${esc(String(e.after ?? ""))}`).join("; ")}</p>` : "";
      return `<div class="fp-rw" data-fp-rw="${n}"><h4>${n + 1}. ${by.name ? esc(by.name) : "Who sent it is not known here"}${by.role ? ` · ${esc(roleTxt(by.role))}` : ""}${by.institution ? ` · ${esc(by.institution)}` : ""}</h4>
        <p class="fine">${esc(FROM[x.from])} · ${esc(String(s.made || ""))} · ${esc(s.id)}${by.orcid ? ` · ORCID <a href="https://orcid.org/${esc(by.orcid)}" target="_blank" rel="noopener">${esc(by.orcid)}</a>` : ""}${by.name && !by.consent ? " · <b>no consent to show the name</b>" : ""}</p>
        ${s.credit ? `<p class="fine">${esc(String(s.credit))}</p>` : ""}
        ${x.from === "old" ? fillForm(x, n) : ""}
        <div class="fp-scroll"><table class="fp-y fp-rw-rows"><thead><tr><th>Value</th><th>Where</th><th>The guide (when sent)</th><th>Suggested</th><th>Why</th><th>Recommended by</th><th>Source</th><th>Accept or reject</th></tr></thead><tbody>${x.todo.map(i => rwRow(x, n, i)).join("")}</tbody></table></div>
        ${eff}
        <p class="fine">${nd} of ${todo.length} value${todo.length > 1 ? "s" : ""} to review decided${todo.length < s.rows.length ? ` (${s.rows.length - todo.length} decided before: under Reviewed)` : ""} · <button type="button" class="link" data-fp-rw-all="${n}:approve" ${x.from === "old" && !fillOk(x) ? "disabled" : ""}>Accept all</button> · <button type="button" class="link" data-fp-rw-all="${n}:decline">Reject all</button></p>
        <div class="fp-row fp-rv-form"><label>Note for the contributor${anyNo ? " (needed: why a value is declined)" : " (optional)"}<textarea rows="2" maxlength="${TEXT_MAX}" data-fp-rw-note="${n}">${esc(x.note)}</textarea></label></div>
        ${fert && !API ? `<label class="toggle"><input type="checkbox" data-fp-rw-ok="${n}" ${x.ownerOk ? "checked" : ""}><span>Release a large effect<small>A state guide's change that moves a result by more than 30% and by more than 10% of its cap is held unless this is ticked; the owner's checker releases it only when the owner agrees.</small></span></label>` : ""}</div>`;
    }).join("");
    const done = RW.list.filter(x => x.todo.every(i => x.dec[rowKey(x.s.rows[i])])).length;
    return `${tabs}${API ? `<p class="fine">Signed in as <b>${esc(RW.me.name)}</b>${RW.me.role === "owner" ? " (the owner)" : ""} · <button type="button" class="link" data-fp-rv-act="rw-signout">Sign out</button></p><p class="fine">The suggestions waiting for a decision, sent from any computer. For each value: <b>Accept</b> or <b>Reject</b>, with a note where a value is rejected; then <b>Save the decisions</b> below: as many or as few as you like (the others stay here, for later or for another moderator). An accepted value is used in everyone's plan at once, with its recommender's credit; a contributor's “sent for review” ends with the decision.</p>` : `<p class="fine">The suggestions waiting for a decision: those added to the app's data, and those sent from this browser. For each value: <b>Accept</b> or <b>Reject</b>, with a note where a value is rejected; then <b>Save the decisions</b> below: as many or as few as you like (the others stay here, for later or for another reviewer). In this browser the decisions show at once (an accepted value is used with its recommender's credit, no longer “sent for review”); for everyone once the app's owner publishes the saved file (the owner's checker checks every value again). Nothing is sent from this page.</p>`}
      ${API ? "" : `<div class="fp-row fp-rv-form"><label>Reviewer (the name written as who reviewed)<input type="text" maxlength="60" data-fp-rw-name value="${esc(RW.name)}" placeholder="e.g. owner"></label></div>`}
      ${RW.list.length ? cards : `<p class="fine"><b>No suggestion is waiting for a decision.</b>${API ? "" : " A suggestion made on another computer shows here once the app's owner adds it to the app's data."}</p>`}
      ${RW.list.length ? `<p class="fine">${done} of ${RW.list.length} suggestion${RW.list.length > 1 ? "s" : ""} fully decided.</p>` : ""}${RW.hidden ? `<p class="fine">${RW.hidden} decided already, not listed.</p>` : ""}
      ${(() => { try { const z = JSON.parse(localStorage.getItem("fg.fieldplan.lastreview")); return z && z.api && API ? (RW.me && z.by === RW.me.name ? `<p class="fine">Last decisions saved (${esc(String(z.n || 0))} value${z.n === 1 ? "" : "s"}) · <button type="button" class="link" data-fp-rw-last="undo">Undo them</button> (they wait for a decision again; a value an approval replaced comes back)</p>` : "") : z && z.name && !API ? `<p class="fine">Last decisions saved: ${esc(z.name)} · <button type="button" class="link" data-fp-rw-last="again">Download it again</button> · <button type="button" class="link" data-fp-rw-last="undo">Undo it in this browser</button> (its suggestions come back to the list)</p>` : ""; } catch (e) { return ""; } })()}
      ${API && RW.me && RW.me.role === "owner" ? rwMods() : ""}
      <p class="fp-rv-msg${RV.bad ? " bad" : ""}" role="status">${RV.msg}</p>`;
  }
  // Reviewed: the values accepted and those rejected, each with who recommended it, its source, and when and by whom it was decided
  function rwDone() {
    const tbl = (L, title, acc) => `<h4>${title} (${L.length})</h4>${L.length ? `<div class="fp-scroll"><table class="fp-y fp-rw-rows"><thead><tr><th>Value</th><th>Where</th><th>Value given</th><th>Recommended by</th><th>Source</th><th>Decided</th></tr></thead><tbody>${L.map(({ r, by, d, pubd }) => {
      const k = KIND[r.kind], it = k ? itemOf(k, r) : null, u = it ? rowUnit(r, it) : r.unit || "", b = by && typeof by === "object" ? by : {}, link = srcUrl(r.source), st = srcTxt(r.source);
      return `<tr><td><b>${esc(k ? markName({ kind: r.kind, row: r }) : String(r.kind))}</b>${r.crop && r.kind !== "crops-grown" ? ` (${esc(cropShort(r.crop).toLowerCase())})` : ""}</td><td>${esc(placeTxt(r))}</td><td><b>${esc(valTxt(u, r.value))}</b></td>
        <td>${esc([b.name, roleOf(b.role), b.institution].filter(Boolean).join(", ") || "not known")}</td><td>${st ? (link ? `<a href="${esc(link)}" target="_blank" rel="noopener">${esc(st)}</a>` : esc(st)) : "none given"}</td>
        <td>${esc([d.date, d.by ? `by ${d.by}` : "", d.note || ""].filter(Boolean).join(", "))}<br><small>${pubd ? (API ? (acc ? "in everyone's plan" : "decided for everyone") : "published") : "saved in this browser, not yet published"}</small></td></tr>`; }).join("")}</tbody></table></div>` : `<p class="fine">None yet.</p>`}`;
    return `<p class="fine">${API ? "The values decided so far: the accepted ones are in everyone's plan." : "The values decided so far: published ones are in the app for everyone; those saved in this browser only show here until the app's owner publishes the decisions file."}</p>${tbl(RW.done.accepted, "Accepted revisions", true)}${tbl(RW.done.rejected, "Rejected revisions", false)}<p class="fp-rv-msg${RV.bad ? " bad" : ""}" role="status">${RV.msg}</p>`;
  }
  function rwSave() {
    const name = RW.name.trim(), out = [], part = [];
    RW.list.forEach((x, n) => { // some values of a suggestion may be decided now, the others later (or by another reviewer)
      const yes = x.todo.filter(i => x.dec[rowKey(x.s.rows[i])] === "approve"), no = x.todo.filter(i => x.dec[rowKey(x.s.rows[i])] === "decline");
      if (yes.length || no.length) out.push({ x, n, yes, no });
    });
    void part;
    if (!out.length) return say("Approve or decline the values of at least one suggestion first.", true);
    const texts = [["the reviewer's name", name], ...out.map(o => [`the note on suggestion ${o.n + 1}`, o.x.note])];
    const mail = texts.find(([, t]) => EMAIL.test(t || "")), spot = texts.find(([, t]) => spotTxt(t));
    if (mail) return say(`No email address, please (in ${esc(mail[0])}): the app never keeps one.`, true);
    if (spot) return say(`In ${esc(spot[0])}, “${esc(spotTxt(spot[1]))}” looks like a place: change it.`, true);
    const unfilled = out.find(o => o.x.from === "old" && o.yes.length && !fillOk(o.x));
    if (unfilled) return say(`Type who recommended suggestion ${unfilled.n + 1}, the source and their consent, or reject all of its values.`, true);
    const noNote = out.find(o => o.no.length && !o.x.note.trim());
    if (noNote) return say(`Add a note to suggestion ${noNote.n + 1}: it tells the contributor why a value is declined.`, true);
    if (API) return rwSend(out); // the review service: saved in its database, for everyone at once
    const made = today(), fname = `fieldplan-review-${made}-${rid(4)}.json`;
    const file = { format: 1, type: "fieldplan-review", made, reviewer: name || "owner",
      decisions: out.map(({ x, yes, no }) => ({ decision: "decide", accept: yes, reject: no, note: x.note.trim(), ...(x.ownerOk && yes.some(i => FERT_KINDS.has(x.s.rows[i].kind)) ? { ownerOk: true } : {}), suggestion: x.s })) };
    WG.util.download(fname, JSON.stringify(file, null, 2), "application/json");
    // the decisions shown in this browser at once: the accepted values as approved rows with their credit
    const L = localDec(), L0 = JSON.parse(JSON.stringify(L)), ids = new Set(out.map(o => o.x.s.id)), rv = { by: name || "owner", date: made }; // L0: as before this save, for Undo
    const was = id => L.decided.find(d => d.suggestion === id), keyed = (x, L2, how) => Object.fromEntries(L2.map(i => [rowKey(x.s.rows[i]), how]));
    L.decided = [...L.decided.filter(d => !ids.has(d.suggestion)), ...out.map(({ x, yes, no }) => { const rows = { ...((was(x.s.id) || {}).rows || {}), ...keyed(x, yes, "approved"), ...keyed(x, no, "rejected") };
      return { suggestion: x.s.id, outcome: Object.values(rows).includes("approved") ? "approved" : "rejected", date: made, ...(x.note.trim() ? { note: x.note.trim() } : {}), rows }; })];
    const mk = (x, i, status) => ({ ...x.s.rows[i], id: `lc-${x.s.id}-${i}`, status, by: x.s.by, suggestion: x.s.id, reviewed: { ...rv, note: x.note.trim() } }), dup = (r, L2) => !L2.some(o => o.x.s.id === r.suggestion && [...o.yes, ...o.no].some(i => rowKey(o.x.s.rows[i]) === rowKey(r)));
    L.approved = [...L.approved.filter(r => dup(r, out)), ...out.flatMap(({ x, yes }) => yes.map(i => mk(x, i, "approved")))];
    L.rejected = [...L.rejected.filter(r => dup(r, out)), ...out.flatMap(({ x, no }) => no.map(i => mk(x, i, "rejected")))];
    try { localStorage.setItem(LOCAL_DEC, JSON.stringify(L)); localStorage.setItem("fg.fieldplan.lastreview", JSON.stringify({ name: fname, text: JSON.stringify(file, null, 2), ids: [...ids], before: L0 })); } catch (e) { /* storage full or off: the file still holds them */ }
    setDecided({ decided: natDecided });
    if (view && view.live()) refresh();
    const nv = k => out.reduce((t, o) => t + (k === "approve" ? o.yes.length : o.no.length), 0);
    out.forEach(({ x, yes, no }) => { [...yes, ...no].forEach(i => delete x.dec[rowKey(x.s.rows[i])]); x.note = ""; x.ownerOk = false; }); // decided: no longer carried to the next save
    say(`Saved ${esc(fname)}: ${out.length} suggestion${out.length > 1 ? "s" : ""}, ${nv("approve")} value${nv("approve") === 1 ? "" : "s"} accepted and ${nv("decline")} rejected. They show in this browser now; give the file to the app's owner to publish them for everyone.`);
    rwLoad(); // the list again: the ones decided here are no longer waiting
  }

  // the decisions to the review service: each value approved or rejected at once, for everyone
  async function rwSend(out) {
    if (RW.busy) return;
    RW.busy = true; say("Saving the decisions\u2026");
    // a suggestion new to the service goes with its undecided values only (those decided in the files stay as they are), numbered again
    const sub = x => (x.from === "db" ? null : x.todo), pos = (x, i) => (sub(x) ? sub(x).indexOf(i) : i);
    const q = await rwCall("/review/decide", { decisions: out.map(({ x, yes, no }) => ({ suggestion: x.s.id, accept: yes.map(i => pos(x, i)), reject: no.map(i => pos(x, i)), note: x.note.trim(),
      ...(sub(x) ? { whole: { ...x.s, rows: sub(x).map(i => x.s.rows[i]) } } : {}) })) });
    RW.busy = false;
    if (!q.ok) { say(q.say || "The decisions could not be saved just now.", true); if (!RW.me) drawRev(); return; }
    const j = q.j, refused = Array.isArray(j.refused) ? j.refused.map(String) : [], nOk = (+j.accepted || 0) + (+j.rejected || 0);
    const items = (Array.isArray(j.saved) ? j.saved : []).filter(v => v && typeof v.suggestion === "string" && Array.isArray(v.idx)).map(v => ({ suggestion: v.suggestion, idx: v.idx, at: String(j.at || "") }));
    try { if (items.length) localStorage.setItem("fg.fieldplan.lastreview", JSON.stringify({ api: true, n: nOk, by: RW.me ? RW.me.name : "", items })); } catch (e) { /* storage off: no undo */ }
    out.forEach(({ x, yes, no }) => { [...yes, ...no].forEach(i => delete x.dec[rowKey(x.s.rows[i])]); x.note = ""; });
    await liveNow();
    say(`Saved: ${+j.accepted || 0} value${+j.accepted === 1 ? "" : "s"} accepted and ${+j.rejected || 0} rejected, for everyone now.${refused.length ? ` Not saved: ${esc(refused.join("; "))}.` : ""}`, refused.length > 0);
    rwLoad();
  }
  async function rwUndo(z) {
    if (RW.busy) return;
    RW.busy = true;
    const q = await rwCall("/review/decide", { reset: Array.isArray(z.items) ? z.items : [] });
    RW.busy = false;
    if (!q.ok) { say(q.say || "Could not undo just now.", true); if (!RW.me) drawRev(); return; }
    try { localStorage.removeItem("fg.fieldplan.lastreview"); } catch (e) { /* storage off */ }
    await liveNow();
    say("The last decisions are undone: their values wait for a decision again."); rwLoad();
  }
  // the shared decisions read again (after a save or an undo): this page's plan and lists use them at once
  async function liveNow() { await liveData(true); const nat = await REVS().catch(() => null); if (nat) setDecided(nat); if (view && view.live()) refresh(); }
  // signing in to the review service: a moderator's name and pass code (the code stays in this page only)
  function rwSignIn() {
    const w = RW.who, f = (k, lab, type, ac) => `<label>${lab}<input type="${type}" maxlength="${k === "name" ? 60 : 200}" data-fp-rw-who="${k}" value="${k === "name" ? esc(w.name) : ""}" autocomplete="${ac}"></label>`;
    return `<p class="fine">${RW.setup ? "<b>No moderator is set up yet.</b> The name and pass code set here are the owner's; the owner then adds the other moderators. Use a pass code of 8 or more characters that you use nowhere else." : "For the app's moderators: sign in with your name and pass code to review the values suggested for everyone."}</p>
      <div class="fp-row fp-rv-form">${f("name", "Name", "text", "username")}${f("code", "Pass code", "password", RW.setup ? "new-password" : "current-password")}${RW.setup ? f("code2", "Pass code again", "password", "new-password") : ""}</div>
      <p><button type="button" class="btn primary" data-fp-rv-act="${RW.setup ? "rw-setup" : "rw-signin"}">${RW.setup ? "Set up as the owner" : "Sign in"}</button></p>
      <p class="fp-rv-msg${RV.bad || (RW.signMsg && !RW.setup) ? " bad" : ""}" role="status">${RV.msg || (RW.setup ? "" : RW.signMsg || "")}</p>`;
  }
  async function rwSignInGo(setup) {
    const w = RW.who; w.name = String(w.name || "").trim();
    if (!w.name || !w.code) return say("Type your name and pass code.", true);
    if (setup) {
      if (w.code.length < 8) return say("Use a pass code of 8 or more characters.", true);
      if (w.code !== w.code2) return say("The two pass codes differ: type them again.", true);
      const q = await rwCall("/review/setup", {});
      if (!q.ok && q.status !== 409) return say(q.say || "Could not set up just now.", true);
      RW.setup = false; w.code2 = ""; // set up (or set up already: the same name and code sign in)
    }
    RV.msg = ""; RV.bad = false; RW.signMsg = "";
    rwLoad(); // the queue signs in with them and lists the suggestions
  }
  // the owner's moderators: add one (a name and a pass code the owner tells them), or remove one
  function rwMods() {
    const m = RW.mods; RW.newMod.code = ""; // the code box is drawn empty: what is shown is what is sent
    return `<details class="fp-more" data-fp-rw-mods${RW.modsOpen ? " open" : ""}><summary>Moderators</summary>
      ${m ? `<ul>${m.map(x => `<li>${esc(x.name)} \u00b7 ${x.role === "owner" ? "the owner" : "moderator"}${x.active ? "" : " (removed)"}${x.role !== "owner" && x.active ? ` \u00b7 <button type="button" class="link" data-fp-rw-rm="${esc(x.name)}">Remove</button>` : ""}</li>`).join("")}</ul>` : `<p class="fine"><button type="button" class="link" data-fp-rv-act="rw-mods">Show the moderators</button></p>`}
      <div class="fp-row fp-rv-form"><label>New moderator's name<input type="text" maxlength="60" data-fp-rw-new="name" autocomplete="off" value="${esc(RW.newMod.name || "")}"></label><label>Their pass code (8 or more characters: tell them yourself)<input type="password" maxlength="200" data-fp-rw-new="code" autocomplete="one-time-code"></label></div>
      <p><button type="button" class="btn small" data-fp-rv-act="rw-add">Add the moderator</button></p></details>`;
  }
  async function rwModsGo(body) {
    if (body.add && (!body.add.name || body.add.code.length < 8)) return say("The new moderator needs a name and a pass code of 8 or more characters.", true);
    const q = await rwCall("/review/moderator", body);
    if (!q.ok) { say(q.say || "Could not change the moderators just now.", true); if (!RW.me) drawRev(); return; }
    if (body.add) RW.newMod = {};
    const l = body.add || body.remove ? await rwCall("/review/moderator", {}) : q;
    if (l.ok && Array.isArray(l.j.moderators)) RW.mods = l.j.moderators;
    RW.modsOpen = true;
    RV.msg = body.add ? (q.j.changed ? `${esc(body.add.name)}'s pass code is changed: tell them yourself.` : `Added ${esc(body.add.name)}: tell them the name and pass code yourself.`) : body.remove ? `Removed ${esc(body.remove)}.` : ""; RV.bad = false;
    drawRev();
  }

  /* ---------- the sheet ---------- */
  let rvSheet = null, rvFrom = null;
  function drawRev() {
    const s = rvSheet;
    if (!s || ((!view || !view.live()) && RV.view !== "review")) return; // the Reviewer page works with no field open (from the Methods window)
    const n = mineRows().length;
    s.querySelector(".seg-nav").innerHTML = [...(view && view.live() ? [["form", "Revise"], ["mine", `Your revised values (${n})`]] : []), ...(reviewOn ? [["review", `Reviewer (${RW.list.length})`]] : [])].map(([k, t]) => `<button type="button" data-fp-rv-view="${k}" class="${RV.view === k || (k === "form" && RV.view === "suggest") ? "on" : ""}">${t}</button>`).join("");
    s.querySelector("#fpRvTitle").textContent = RV.view === "suggest" ? "Suggest for everyone" : RV.view === "mine" ? "Your revised values" : RV.view === "review" ? "Review suggestions" : "Recommend revised values";
    s.querySelector("#fpRvBody").innerHTML = RV.view === "mine" ? rvMine() : RV.view === "suggest" ? rvSuggest() : RV.view === "review" ? rvReview() : rvForm();
    s.querySelector("#fpRvFoot").innerHTML = RV.view === "mine" ? `<button type="button" class="btn" data-fp-rv-act="import">Import a file</button><button type="button" class="btn" data-fp-rv-act="export" ${n ? "" : "disabled"}>Export to a file</button>`
      : RV.view === "review" ? (API && !RW.me ? "" : `<button type="button" class="btn primary" data-fp-rv-act="rw-save" ${RW.list.some(x => x.todo.some(i => x.dec[rowKey(x.s.rows[i])])) ? "" : "disabled"}>Save the decisions</button>`)
      : RV.view === "suggest" ? `<button type="button" class="btn" data-fp-rv-act="back">Back</button>${RV.sug && RV.sug.file ? `<button type="button" class="btn primary" data-fp-rv-close>Done</button>` : `<button type="button" class="btn primary" data-fp-rv-act="save">${API ? "Send for review" : "Save the suggestion"}</button>`}`
      : `<button type="button" class="btn" data-fp-rv-act="suggest">Suggest for everyone…</button><button type="button" class="btn primary" data-fp-rv-act="use">Use for my plan</button>`;
    if (RV.view === "form") RV.defs.forEach((d, j) => showChk(j));
    if (RV.view === "suggest") showCredit();
    if (RV.view === "mine") selShow();
  }
  function openRev(what) {
    if (!view || !view.live()) return;
    const s = sheetEl();
    if (RV.tok !== view.tok) Object.assign(RV, { tok: view.tok, where: "field", typed: {}, why: "", sug: null, also: false, name: (fieldHere().find(r => r.name) || {}).name || "" });
    RV.crop = S.crop; RV.msg = ""; RV.bad = false;
    if (what === "mine") RV.view = "mine"; else if (what === "review" && reviewOn) { RV.view = "review"; rwLoad(); } else { RV.view = "form"; if (RV_GROUPS.includes(what)) RV.group = what; }
    drawRev();
    if (s.hidden) { rvFrom = document.activeElement; s.hidden = false; $("#sheetBackdrop").hidden = false; }
    s.querySelector("#fpRvBody").scrollTop = 0;
    s.querySelector("#fpRvTitle").focus({ preventScroll: true });
  }
  // the Reviewer page from the Methods window (both apps, for everyone): no field needs to be open
  function openReviewer(back) {
    const s = sheetEl();
    reviewOn = true; RV.view = "review"; RV.msg = ""; RV.bad = false;
    rwLoad(); // the suggestions waiting, read again each time the page opens
    if (s.hidden) { rvFrom = back || document.activeElement; s.hidden = false; $("#sheetBackdrop").hidden = false; }
    s.querySelector("#fpRvBody").scrollTop = 0;
    s.querySelector("#fpRvTitle").focus({ preventScroll: true });
    if (view && view.live()) drawRevBar();
    // with no field drawn yet, the systems and products (their names in the rows) from params.json
    if (!SYSTEMS.length) PARAMS().then(p => { if (p && !SYSTEMS.length) useParams(p); if (!s.hidden && RV.view === "review") drawRev(); }, () => {});
  }
  function closeRev() {
    if (!rvSheet || rvSheet.hidden) return;
    rvSheet.hidden = true;
    if (![...document.querySelectorAll(".sheet:not(.area)")].some(x => !x.hidden)) $("#sheetBackdrop").hidden = true;
    /* the focus goes back to the button that opened the sheet; where it was drawn again meanwhile (a value saved), to the same
       button, or to Recommend Revised Values at the plan's foot where it is gone (2026-12-22) */
    const k = rvFrom && rvFrom.dataset ? rvFrom.dataset.fpRv : null, L = k && view && view.live() ? [...view.el.querySelectorAll("[data-fp-rv]")].filter(x => x.getClientRects().length) : [];
    const back = rvFrom && rvFrom.isConnected ? rvFrom : L.find(x => x.dataset.fpRv === k) || L.find(x => x.dataset.fpRv === "open");
    if (back) back.focus({ preventScroll: true });
    rvFrom = null;
  }
  function sheetEl() {
    if (rvSheet) return rvSheet;
    const s = rvSheet = document.createElement("div");
    s.id = "fpRvSheet"; s.className = "sheet wide fp-rv"; s.hidden = true;
    s.setAttribute("role", "dialog"); s.setAttribute("aria-modal", "true"); s.setAttribute("aria-labelledby", "fpRvTitle");
    s.innerHTML = `<div class="sheet-h"><h3 id="fpRvTitle" tabindex="-1">Recommend revised values</h3><button type="button" class="icon-btn" data-fp-rv-close aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>
      <nav class="seg-nav" aria-label="Revised values"></nav><div class="sheet-body" id="fpRvBody"></div><div class="sv-foot" id="fpRvFoot"></div>
      <input type="file" accept=".json,application/json" data-fp-rv-file hidden aria-label="A file of revised values to import">`;
    ($("#methodsSheet") || document.body.lastElementChild).after(s);
    const dateOf = j => { const box = s.querySelector(`[data-fp-rv-m="${j}"]`).closest(".fp-md"), mS = box.querySelector("[data-fp-rv-m]"), dS = box.querySelector("[data-fp-rv-d]");
      if (mS.value === "") return "";
      const m = +mS.value, d = Math.min(+dS.value || 1, DIM[m]);
      if (mS.options[0].value === "") mS.options[0].remove();
      dS.innerHTML = dayOpts(DIM[m], d);
      return mdStr({ m, d }); };
    s.addEventListener("click", e => {
      const b = e.target.closest("button");
      if (!b || b.disabled) return;
      const ds = b.dataset;
      if ("fpRvClose" in ds) closeRev();
      else if (ds.fpRvView) { if (ds.fpRvView === "review") { RV.view = "review"; RV.msg = ""; RV.bad = false; rwLoad(); } else openRev(ds.fpRvView === "mine" ? "mine" : RV.group); } // Revise and Your values through openRev: a live place, its own state
      else if (ds.fpRvWhere) { RV.where = ds.fpRvWhere; RV.msg = ""; drawRev(); }
      else if (ds.fpRvGroup) { RV.group = ds.fpRvGroup; RV.msg = ""; drawRev(); }
      else if (ds.fpSgSrc) { RV.sg.src = ds.fpSgSrc; drawRev(); }
      else if (ds.fpRvAct === "sel-copies") { RV.sel = new Set(RV.notNeeded || []); drawRev(); }
      else if (ds.fpRvAct === "del-sel") { // the ticked values, one or more (a suggestion's values one by one too)
        const rows = mineRows(), gone = rows.map((r, i) => [r, i]).filter(([r]) => RV.sel && RV.sel.has(r.id));
        if (!gone.length) return;
        RV.undo = gone; RV.sel = new Set(); keepMine(rows.filter(r => !gone.some(g => g[0] === r))); refresh(); drawRev();
        say(`Deleted ${gone.length} value${gone.length > 1 ? "s" : ""}. <button type="button" class="link" data-fp-rv-undo>Undo</button>`);
      }
      else if (ds.fpRvDel) { // a row, or every row of its suggestion
        const rows = mineRows(), r0 = rows.find(r => r.id === ds.fpRvDel);
        if (!r0) return;
        const gone = rows.map((r, i) => [r, i]).filter(([r]) => r === r0 || (r0.suggestion && r.suggestion === r0.suggestion));
        RV.undo = gone; keepMine(rows.filter(r => !gone.some(g => g[0] === r))); refresh(); drawRev();
        say(`Deleted${gone.length > 1 ? ` (${gone.length} values of one suggestion)` : ""}. <button type="button" class="link" data-fp-rv-undo>Undo</button>`);
      }
      else if ("fpRvUndo" in ds && RV.undo) { const rows = mineRows(); RV.undo.forEach(([r, i]) => rows.splice(Math.min(i, rows.length), 0, r)); RV.undo = null; keepMine(rows); refresh(); drawRev(); }
      else if (ds.fpRvAct === "use") useMine();
      else if (ds.fpRvAct === "suggest") startSuggest();
      else if (ds.fpRvAct === "back") { RV.view = "form"; RV.msg = ""; drawRev(); }
      else if (ds.fpRvAct === "save") saveSuggestion();
      else if (ds.fpRvAct === "export") WG.util.download(`fieldplan-my-values-${today()}.json`, JSON.stringify({ format: 1, rows: mineRows() }, null, 2), "application/json");
      else if (ds.fpRvAct === "import") s.querySelector("[data-fp-rv-file]").click();
      else if (ds.fpRvAct === "rw-save") rwSave();
      else if (ds.fpRvAct === "rw-signin" || ds.fpRvAct === "rw-setup") rwSignInGo(ds.fpRvAct === "rw-setup");
      else if (ds.fpRvAct === "rw-signout") { RW.me = null; RW.who = { name: RW.who.name, code: "", code2: "" }; RW.list = []; RW.mods = null; RV.msg = ""; RV.bad = false; drawRev(); }
      else if (ds.fpRvAct === "rw-mods") rwModsGo({});
      else if (ds.fpRvAct === "rw-add") rwModsGo({ add: { name: String(RW.newMod.name || "").trim(), code: String(RW.newMod.code || "") } });
      else if (ds.fpRwRm) rwModsGo({ remove: ds.fpRwRm });
      else if (ds.fpRwTab) { RW.tab = ds.fpRwTab === "done" ? "done" : "todo"; RV.msg = ""; drawRev(); }
      else if (ds.fpRwLast) { let z = null; try { z = JSON.parse(localStorage.getItem("fg.fieldplan.lastreview")); } catch (e) { /* none */ }
        if (z && z.api) { if (API && ds.fpRwLast === "undo") rwUndo(z); }
        else if (z && ds.fpRwLast === "again") WG.util.download(z.name, z.text, "application/json");
        else if (z) { const ids = new Set(z.ids || []), L = z.before && Array.isArray(z.before.decided) ? z.before : (L2 => ({ decided: L2.decided.filter(d => !ids.has(d.suggestion)), approved: L2.approved.filter(r => !ids.has(r.suggestion)), rejected: L2.rejected.filter(r => !ids.has(r.suggestion)) }))(localDec()); // the decisions as they were before that save
          try { localStorage.setItem(LOCAL_DEC, JSON.stringify(L)); localStorage.removeItem("fg.fieldplan.lastreview"); } catch (e) { /* storage off */ }
          setDecided({ decided: natDecided }); if (view && view.live()) refresh(); say("The last decisions are undone in this browser: their suggestions are on the list again."); rwLoad(); } }
      else if (ds.fpRwDec) { const [n, i, k] = ds.fpRwDec.split(":"), x = RW.list[+n], r = x && x.s.rows[+i]; if (r) { const key = rowKey(r); if (x.dec[key] === k) delete x.dec[key]; else x.dec[key] = k; RV.msg = ""; drawRev(); } }
      else if (ds.fpRwAll) { const [n, k] = ds.fpRwAll.split(":"), x = RW.list[+n]; if (x) { x.todo.map(j => x.s.rows[j]).forEach(r => { if (k === "decline" || !(checkRow({ ...r, id: "review", status: "approved" }, false) || (x.from === "old" && !fillOk(x)) || ownerOnly(r))) x.dec[rowKey(r)] = k; }); RV.msg = ""; drawRev(); } }
    });
    s.addEventListener("change", e => {
      const t = e.target, ds = t.dataset;
      if ("fpRvCrop" in ds) { RV.crop = t.value; drawRev(); }
      else if ("fpRvSys" in ds) { RV.sys = t.value; drawRev(); }
      else if ("fpRvProd" in ds) { RV.prod = t.value; drawRev(); }
      else if ("fpRvAlso" in ds) RV.also = t.checked;
      else if ("fpOrig" in ds) { S.orig = t.checked; refresh(); drawRev(); }
      else if (ds.fpRvSel !== undefined) { RV.sel = RV.sel || new Set(); if (t.checked) RV.sel.add(ds.fpRvSel); else RV.sel.delete(ds.fpRvSel); selShow(); }
      else if ("fpRvSelall" in ds) { RV.sel = new Set(t.checked ? [...rvSheet.querySelectorAll("[data-fp-rv-sel]")].map(x => x.dataset.fpRvSel) : []); rvSheet.querySelectorAll("[data-fp-rv-sel]").forEach(x => { x.checked = t.checked; }); selShow(); }
      else if (ds.fpRvOn) { const rows = mineRows(), r0 = rows.find(x => x.id === ds.fpRvOn); if (!r0) return; rows.filter(r => r === r0 || (r0.suggestion && r.suggestion === r0.suggestion)).forEach(r => { if (t.checked) delete r.off; else r.off = true; }); keepMine(rows); refresh(); drawRev(); }
      else if (ds.fpRvM !== undefined || ds.fpRvD !== undefined) { const j = +(ds.fpRvM ?? ds.fpRvD); RV.typed[rvKey(RV.defs[j])] = dateOf(j); showChks(j); }
      else if (t.matches("select[data-fp-rv-in]")) { const j = +ds.fpRvIn; RV.typed[rvKey(RV.defs[j])] = t.value; showChks(j); }
      else if (t.matches("select[data-fp-sg], input[type=checkbox][data-fp-sg]")) { RV.sg[ds.fpSg] = t.type === "checkbox" ? t.checked : t.value; showCredit(); }
      else if (ds.fpRwOk) { const x = RW.list[+ds.fpRwOk]; if (x) x.ownerOk = t.checked; }
      else if (ds.fpRwFill && t.matches("select, [type=checkbox]")) { const [n, k] = ds.fpRwFill.split(":"), x = RW.list[+n]; if (x) { x.fill = { ...(x.fill || {}), [k]: t.type === "checkbox" ? t.checked : t.value }; x.ok = fillOk(x); fillApply(x); drawRev(); } }
      else if ("fpRvFile" in ds && t.files && t.files[0]) { const f = t.files[0]; t.value = ""; if (f.size > 1e6) { say("This file is too large for a file of revised values.", true); return; } f.text().then(importRows, () => say("Could not read the file.", true)); }
    });
    s.addEventListener("input", e => {
      const t = e.target, ds = t.dataset;
      if (t.matches("select, [type=checkbox]")) return;
      if (ds.fpRvIn !== undefined) { const j = +ds.fpRvIn; RV.typed[rvKey(RV.defs[j])] = t.value; showChks(j); }
      else if ("fpRvWhy" in ds) RV.why = t.value;
      else if ("fpRvName" in ds) RV.name = t.value;
      else if ("fpRwName" in ds) RW.name = t.value;
      else if (ds.fpRwWho) RW.who[ds.fpRwWho] = t.value;
      else if (ds.fpRwNew) RW.newMod[ds.fpRwNew] = t.value;
      else if (ds.fpRwFill && !t.matches("select, [type=checkbox]")) { const [n, k] = ds.fpRwFill.split(":"), x = RW.list[+n]; if (x) { x.fill = { ...(x.fill || {}), [k]: t.value }; const was = !!x.ok; x.ok = fillOk(x); if (was !== x.ok) { fillApply(x); drawRev(); const e2 = rvSheet.querySelector(`[data-fp-rw-fill="${n}:${k}"]`); if (e2) { e2.focus(); e2.setSelectionRange(e2.value.length, e2.value.length); } } else if (x.ok) fillApply(x); } }
      else if (ds.fpRwNote !== undefined) { const x = RW.list[+ds.fpRwNote]; if (x) x.note = t.value; }
      else if (ds.fpSg) { RV.sg[ds.fpSg] = t.value; showCredit(); }
    });
    // Enter in the sign-in boxes signs in (or sets up the owner)
    s.addEventListener("keydown", e => { if (e.key === "Enter" && e.target.dataset && e.target.dataset.fpRwWho) { e.preventDefault(); rwSignInGo(RW.setup); } });
    s.addEventListener("toggle", e => { if (e.target.matches && e.target.matches("[data-fp-rw-mods]")) RW.modsOpen = e.target.open; }, true); // the Moderators fold stays as the owner left it
    // Tab stays in the sheet while it is open; Escape or the backdrop closes it
    s.addEventListener("keydown", e => {
      if (e.key !== "Tab") return;
      const f = [...s.querySelectorAll("button, select, input, textarea, summary, a[href]")].filter(x => !x.disabled && x.tabIndex >= 0 && x.getClientRects().length);
      const i = f.indexOf(document.activeElement);
      if (!f.length) return;
      if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); } else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
    });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && !s.hidden) closeRev(); });
    $("#sheetBackdrop").addEventListener("click", closeRev);
    return s;
  }
  // the contributors' buttons, your values and each card's Revise link; Show original
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("[data-fp-rv]");
    if (!b || !view || !view.el.contains(b)) return;
    openRev(b.dataset.fpRv);
  });
  document.addEventListener("change", e => {
    const t = e.target.closest && e.target.closest("input[data-fp-orig]");
    if (!t || !view || !view.el.contains(t)) return;
    S.orig = t.checked;
    refresh();
    const again = view.el.querySelector("#fpRevNote input[data-fp-orig]"); // the box was drawn again: it keeps the focus
    if (again) again.focus({ preventScroll: true });
  });
  /* the approved revised values for the Methods sheet's Data sources: how many (the national file's and, for the state
     at the location on show, its own file's) and those for that state, each with its credit */
  async function approved() {
    const site = WG.state.site, rec = site && WG.app && WG.app.stateAt ? WG.app.stateAt(site.lat, site.lon) : null, st = rec ? rec.code : null;
    const nat = await REVS().catch(() => null), sf = st && nat && (nat.states || []).includes(st) ? await data(`${st}/revisions.json`).catch(() => null) : null;
    const good = r => r && !checkRow(r, false), all = ((nat && nat.rows) || []).filter(good), N = all.filter(r => !isLive(r)), T = ((sf && sf.rows) || []).filter(good), V = all.filter(isLive);
    // the state guides that name these rows (a guide's numbers, cells, limits, results and choices), read first
    const FK = new Set(["fert-output", "fert-choice", "fert-coef", "fert-cell", "fert-key"]);
    await Promise.all([...new Set([...N, ...T, ...V].filter(r => FK.has(r.kind) && typeof r.state === "string" && /^[A-Z]{2}$/.test(r.state)).map(r => r.state))]
      .map(s => data(`${s}/fert_recipe.json`).then(R => { RECS.set(s, R || null); }, () => {})));
    const desc = r => { const i = itemOf(KIND[r.kind], r); return { what: `${KIND[r.kind].group}: ${markName({ kind: r.kind, row: r })}${r.crop && r.kind !== "crops-grown" ? ` (${cropShort(r.crop).toLowerCase()})` : ""}`, value: valTxt(rowUnit(r, i), r.value), where: placeTxt(r), credit: creditOf(r) }; };
    return { st, stName: rec ? rec.name : null, nation: N.length, state: T.length, shared: V.length, list: st ? [...N.filter(r => r.scope === "nation" || r.state === st), ...T, ...V.filter(r => r.state === st)].map(desc) : [] };
  }

  /* ---------- for the Ask box (js/ask_plan.js) ----------
     plan(): the plan on show, read only: what the cards have worked out, nothing new; null while there is none for the place
     on show. goalIn(): a yield in the reader's unit in the goal box's own unit (null: not this crop's). buyOf(): the amounts
     of named products as "Fertilizer to buy" gives them, none ticked. keepPlan() and putBack(): the choices as they are, and
     the plan put back to them (this place only), with what of them is kept on this device: the crop, the water, the system,
     the date, the season, the goals and the products ticked. Soil test values, prices and a field size typed since stay.
     hold(): "sys" or "sel" (the products) is about to be set by a question: used, not kept on this device; yours(): the
     reader has changed it by hand, so it is kept again. unset(): what an earlier question set, back to what it was. */
  function plan() {
    const v = view, s = WG.state.site;
    if (!v || !s || !v.live() || !v.P.crops[S.crop]) return null;
    const h = v.here, crop = S.crop, soil = soilModel(), L = cropList(v.P, h, soil), wet = !!S.irr || crop === "rice", W = windows(crop, h), a = mainWin(W, wet), r = mainRma(W, wet);
    const R = h.fert ? null : h.recipe, c = R && R.crops ? R.crops[crop] : null, box = !!goalUnitOf(crop, h) && (h.fert ? true : !!c && goalRead(R, crop, v)), dg = box ? goalDefault(crop, h, soil) : null, typed = fv(`goal:${crop}`);
    const forCrop = x => !x.crops || x.crops.includes(crop), ac = k => L.cc[k] || {}, sh = irrShare(crop, h);
    return {
      tok: v.tok, st: h.st, stName: h.stName, county: h.county ? h.county.name : null, failed: h.failed,
      crop, name: cropShort(crop), water: crop === "rice" ? "flooded" : S.irr ? "irrigated" : "dryland", sys: wet && crop !== "rice" ? { ...SYS[S.sys] } : null, start: (START.find(x => x[0] === S.start) || [])[1],
      plant: { ...S.plant, text: mdText(mdStr(S.plant)) }, season: S.gSeason, hay: HAY.has(crop),
      ready: { soil: !!WG.state.soil, soilError: !!(WG.state.soil && WG.state.soil.error), weather: !!v.w, weatherError: !!v.wErr, stages: stTok > 0 && stDrawn === stTok, fertig: fgTok > 0 && fgDrawn === fgTok },
      crops: { grown: L.grown.map(k => ({ k, name: cropShort(k), acres: ac(k).acres ?? null, withheld: !!(ac(k).d || ac(k).dPart), src: ac(k).src || null, yrs: ac(k).yrs || null })), rated: L.surveyed, other: L.other },
      irrigatedShare: sh, yields: yieldsHere(crop, h, soil).map(([who, dry, irr, all, unit, yrs]) => ({ who, dry, irr, all, unit: yUnit(unit), yrs })),
      goal: box ? { value: ok(typed) ? typed : dg ? dg.g : null, unit: goalUnitOf(crop, h), typed: ok(typed), from: ok(typed) ? "you" : dg ? dg.from : null, allFields: !ok(typed) && !!(dg && dg.all), word: goalWord(c) } : null,
      rule: h.fert ? "tx" : c ? "recipe" : "none", guide: h.fert ? "Texas A&M AgriLife soil lab" : c ? cropGuide(R, c) : null, org: h.fert ? "Texas A&M AgriLife Extension" : R ? R.org || null : null,
      hasTest: F.has, tested: !!v.tested, rates: v.rates ? v.rates.map(x => ({ ...x, up: x.up || (x.t === "N" && !!c && /\bup to\b/i.test(((c.outputs.N || {}).label || "") + ((c.outputs.Nfall || {}).label || ""))) })) : null, // some guides give their N as "up to" (WV, NC potatoes)
      inputs: c ? (R.inputs || []).filter(forCrop).map(i => ({ key: i.key, label: labelFor(i, crop), unit: i.unit || null, optional: !!i.optional, test: i.test !== false, value: rInput(i.key) })) : null,
      choices: c ? (R.choices || []).filter(forCrop).map(ch => { const on = rChoice(R, ch); return { key: ch.key, label: labelFor(ch, crop), on: on.id, onLabel: on.label, yours: F.v[`c:${ch.key}`] !== undefined, reads: Object.keys(c.outputs || {}).filter(k => readsOf(R, crop, k).has(ch.key)), options: ch.options.map(o => ({ id: o.id, label: o.label })) }; }) : null,
      window: a ? { from: a.from || null, best: a.optimum || null, latest: a.latest || a.to || null, soilTemp: a.soilTemp || null, otherState: !!a.nonState, org: winOrg(h, a) } : null, windowOtherWater: !a && W.agrilife.some(x => !lateOf(x, W.refs) && fitsWater(x, wet) === false),
      insurance: r ? { early: r.early || null, final: r.final, late: r.late || null, part: !!r.sub, year: (h.rma.source || {}).year || null } : null,
      freeze: typicalFreeze(), waterPlan: v.water ? { ...v.water } : null, ans: { ...v.ans } };
  }
  const goalIn = (v, unit) => (view && view.live() ? toGoal(S.crop, v, unit, goalUnitOf(S.crop, view.here)) : null);
  function buyOf(ids) {
    if (!buyNeed) return null;
    const sel = offered(buyNeed).filter(q => ids.includes(q[0])), { amt } = allocate(buyNeed, sel);
    return sel.map(q => { const x = amt.get(q[0]), w = x > 0 ? lbOf(q, x) : null; return { id: q[0], name: pname(q), grade: grade(q), lb: w, text: x > 0 ? (w !== null ? (w < 1 ? smallTxt(w) : mass(w)) : volTxt(galOf(q, x))) : "none", vol: x > 0 && volOK(q) ? volTxt(galOf(q, x)) : "", up: { P: !!buyNeed.upP, K: !!buyNeed.upK } }; });
  }
  const keepPlan = () => (view && view.live() ? { tok: view.tok, held: { ...held }, S: { ...S, plant: S.plant && { ...S.plant }, irrMine: { ...S.irrMine } }, F: { ...F, v: { ...F.v } }, pat: { ...FG_PAT }, mem: JSON.stringify(mem) } : null);
  const ofGoal = x => x.startsWith("goal:") || x === "cuts" || x === "c:cuts"; // a yield goal typed, or the hay cuttings that share it
  function putBack(k) {
    if (!k || !view || !view.live() || k.tok !== view.tok) return false;
    Object.assign(S, k.S, { plant: k.S.plant && { ...k.S.plant }, irrMine: { ...k.S.irrMine }, orig: S.orig });
    const goals = o => Object.keys(o).filter(ofGoal), was = JSON.parse(k.mem);
    goals(F.v).forEach(x => delete F.v[x]); goals(k.F.v).forEach(x => { F.v[x] = k.F.v[x]; });
    Object.keys(FG_PAT).forEach(x => delete FG_PAT[x]); Object.assign(FG_PAT, k.pat);
    ["crop", "sys", "start", "sel"].forEach(x => { if (was[x] === undefined) delete mem[x]; else mem[x] = was[x]; });
    Object.keys(held).forEach(yours); Object.assign(held, k.held); keepMem();
    drawTest(true); redraw(true); tellWater();
    return true;
  }
  const hold = k => { if (!(k in held)) held[k] = mem[k]; }, yours = k => { delete held[k]; };
  // o: { "goal:corn", "cuts": the text typed before, sys, sel, date: { m, d } }; undefined: nothing typed, the plan's own
  function unset(o) {
    if (!view || !view.live()) return;
    Object.keys(o).filter(ofGoal).forEach(x => { if (o[x] === undefined) delete F.v[x]; else F.v[x] = o[x]; });
    ["sys", "sel"].filter(x => x in o).forEach(x => { if (o[x] === undefined) delete mem[x]; else mem[x] = o[x]; yours(x); });
    if ("sys" in o) S.sys = mem.sys || "lepa";
    if ("date" in o) { S.plant = o.date ? { ...o.date, why: "you" } : defaultPlant(S.crop, view.P, windows(S.crop, view.here), S.irr); S.plantFor = `${view.tok}|${S.crop}|${S.irr}`; }
    keepMem();
    drawTest(true); redraw(true);
  }

  return { plan, goalIn, buyOf, keepPlan, putBack, hold, yours, unset, get SYSTEMS() { return SYSTEMS; }, runSeason, seasons, soilModel, freezes, quant, fertilize, checkRecipe, KINDS, applyRevisions, checkRow, fieldPoint, approved, openRev, openReviewer, irrigated };
})();
