/* The map on a chosen date. Rain and temperature: PRISM's 4 km grid for any day, 7 days, month, year or period since
   1981, read from ACIS GridData (NOAA Regional Climate Centers) for the chosen states' boxes (several states: a few
   larger tiles over them) and drawn here, cell by cell, in the map's projection, inside the chosen states. Drought:
   the U.S. Drought Monitor's map of any week since 2000 (its WMS keeps every week). The Rain, Temperature and Drought tabs send their chosen dates here; the bar on the map steps through them, one
   frame at a time. With the time slider (js/timeslider.js) the slider steps, plays and saves the frames: init() gives it
   the Drought Monitor's weeks and PRISM's frames, and the bar keeps only PRISM's choices (step, date, highs or lows).
   Loaded before weather.js, which puts these layers in its lists; app.js calls init() once the map exists. Sources and
   colour scales: docs/METHODS.md §8 and the Methods sheet. */
WG.timemap = (function () {
  const { $, esc, fmt, MONTHS } = WG.util;
  const Wd = WG.wind, UN = WG.units;
  const ACIS = "https://data.rcc-acis.org/GridData", CELL = 1 / 24; // PRISM's grid: 1/24 degree, about 4 km
  const LAT0 = 24 + 1 / 12, LON0 = -125; // the centre of PRISM's south-west cell: every cell centre is LAT0 + i/24, LON0 + j/24
  let states = []; // the chosen states' records (app.js setRegion): code, name, box [west, south, east, north], polys
  let tiles = null, sver = 0; // the boxes asked of ACIS for them (tilesOf, worked out when first needed); a count of state changes
  const USDM = map => `https://ndmcgeodata.unl.edu/cgi-bin/mapserv.exe?map=/ms4w/apps/usdm/map/${map}.map`;
  const USDM0 = Wd.epochDay(2000, 0, 4); // the Drought Monitor's first map, a Tuesday; every map since is a Tuesday
  const ymd = d => { const x = new Date(d * 864e5); return [x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()]; };
  const ep = Wd.epochDay, iso = Wd.isoDay, lastDay = () => Wd.prismLast(), DAY0 = Wd.PRISM_DAY0;
  const mEnd = (y, m) => ep(y, m + 1, 0);
  /* each map's layer in the Drought & weather theme (js/weather.js): its past-date layer, and the live map its bar's
     "Live map" goes back to (this week's Drought Monitor, the radar, tomorrow's forecast high) */
  const PAST_OF = { rain: "rainPast", temp: "tempPast", usdm: "usdmPast" }, LIVE_OF = { rain: "radar", temp: "hi1", usdm: "usdm" };
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  /* ---------- colour scales (this app's own; ColorBrewer ramps) ---------- */
  const hex = h => [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16));
  const YLGNBU = ["#ffffd9", "#edf8b1", "#c7e9b4", "#7fcdbb", "#41b6c4", "#1d91c0", "#225ea8", "#253494", "#081d58"]; // ColorBrewer YlGnBu, 9 classes
  const RDBU = ["#053061", "#2166ac", "#4393c3", "#92c5de", "#d1e5f0", "#f7f7f7", "#fddbc7", "#f4a582", "#d6604d", "#b2182b", "#67001f"]; // ColorBrewer RdBu, 11 classes, cold to hot
  // rain classes by the frame's length, in inches or millimetres as the units table shows rain; below the first: no colour
  const RAIN_IN = [[1, [0.01, 0.1, 0.25, 0.5, 1, 1.5, 2, 3, 4]], [10, [0.1, 0.25, 0.5, 1, 1.5, 2, 3, 4, 6]], [45, [0.25, 0.5, 1, 2, 3, 4, 6, 8, 10]],
    [120, [0.5, 1, 2, 4, 6, 8, 10, 15, 20]], [200, [1, 2, 4, 6, 8, 10, 15, 20, 30]], [400, [5, 10, 15, 20, 25, 30, 40, 50, 60]]];
  const RAIN_MM = [[1, [0.25, 2.5, 5, 10, 25, 40, 50, 75, 100]], [10, [2.5, 5, 10, 25, 40, 50, 75, 100, 150]], [45, [5, 10, 25, 50, 75, 100, 150, 200, 250]],
    [120, [10, 25, 50, 100, 150, 200, 250, 400, 500]], [200, [25, 50, 100, 150, 200, 250, 400, 500, 750]], [400, [100, 200, 300, 400, 500, 750, 1000, 1250, 1500]]];
  function rainEdges(len) { // in mm; a frame longer than 400 days takes the year's classes times its years
    const inch = UN.sym("precip") === "in", T = inch ? RAIN_IN : RAIN_MM, row = T.find(([n]) => len <= n), k = row ? 1 : Math.max(1, Math.round(len / 365.25));
    return (row || T[T.length - 1])[1].map(e => (inch ? e * 25.4 : e) * k);
  }
  const tempEdges = () => (UN.sym("temp") === "°F" ? [10, 20, 30, 40, 50, 60, 70, 80, 90, 100].map(f => (f - 32) / 1.8) : [-10, -5, 0, 5, 10, 15, 20, 25, 30, 35]); // °C
  function scaleOf(kind, len) {
    if (kind === "rain") { const e = rainEdges(len), c = YLGNBU.map(hex); return { edges: e, colors: YLGNBU, of: v => { const k = e.filter(x => v >= x - 1e-9).length; return k ? c[k - 1] : null; } }; }
    const e = tempEdges(), c = RDBU.map(hex);
    return { edges: e, colors: RDBU, of: v => c[e.filter(x => v >= x).length] };
  }

  /* ---------- PRISM grids from ACIS ----------
     A frame of calendar days a..b is PRISM's dates a+1..b+1 (PRISM's day ends at 1200 UTC on its date, so it is mostly
     the calendar day before; the Rain and Temperature tabs and the model files shift it the same way). One request a
     box (a state's, or a tile over several: tilesOf) on PRISM date b+1, the element summed (rain) or averaged
     (temperature) over the frame's days. ACIS starts the grid at the cell centre at or south-west of the box's corner
     (checked against its own latitudes and longitudes for boxes in Texas, Kansas, California and Delaware), so the
     grid's place is worked out here rather than read (the latitudes and longitudes would add about 2 MB a frame); an
     edge that falls on a cell centre is moved a little outward, so the rounding can't go either way. PRISM daily
     covers the 48 contiguous states only. */
  const centreSafe = (x, x0, dir) => { const k = (x - x0) * 24; return Math.abs(k - Math.round(k)) < 1e-4 ? x + dir * 0.001 : x; };
  function boxOf(box) {
    const [w, s, e, n] = box;
    const W = centreSafe(w, LON0, -1), S = centreSafe(s, LAT0, -1), E = centreSafe(e, LON0, 1), N = centreSafe(n, LAT0, 1);
    return { bbox: [W, S, E, N].map(x => x.toFixed(4)).join(","), lat0: LAT0 + Math.floor((+S.toFixed(4) - LAT0) * 24 + 1e-9) / 24, lon0: LON0 + Math.floor((+W.toFixed(4) - LON0) * 24 + 1e-9) / 24 };
  }
  const cache = new Map(); // bbox:elem:a:b -> promise of { nr, nc, v, lat0, lon0 }, the 40 last grids, kept by total cells below
  let cells = 0;
  function grid(box, elem, a, b) {
    const bx = boxOf(box), key = `${bx.bbox}:${elem}:${a}:${b}`;
    if (cache.has(key)) { const p = cache.get(key); cache.delete(key); cache.set(key, p); return p; }
    const len = b - a + 1, rain = elem === "pcpn";
    const e = { name: elem, units: rain ? "mm" : "degreeC", prec: 1, ...(len > 1 ? { interval: "dly", duration: len, reduce: rain ? "sum" : "mean" } : {}) };
    const body = { bbox: bx.bbox, sdate: iso(b + 1), edate: iso(b + 1), grid: "21", elems: [e] };
    const p = WG.util.fetchJSON(ACIS, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, 60000).then(j => {
      const g = j && Array.isArray(j.data) && j.data[0] && j.data[0][1];
      if (j.error || !Array.isArray(g) || !g.length || !Array.isArray(g[0]) || !g[0].length) throw new Error(j.error || "ACIS gave no grid for this area");
      const nr = g.length, nc = g[0].length, v = new Float32Array(nr * nc);
      let n = 0;
      g.forEach((row, r) => row.forEach((x, c) => { const ok = typeof x === "number" && x > -998; v[r * nc + c] = ok ? x : NaN; if (ok) n++; }));
      if (!n) throw Object.assign(new Error(`PRISM has no values on ${Wd.dayLabel(b)} yet`), { empty: true }); // or a box on the sea: render tells
      cells += nr * nc;
      return { nr, nc, v, lat0: bx.lat0, lon0: bx.lon0 };
    });
    p.catch(() => { if (cache.get(key) === p) cache.delete(key); }); // only its own entry: a newer request may have taken the key
    cache.set(key, p);
    // the last 40 grids, fewer when they are large (several states at once): at most about 4 million cells (16 MB)
    while (cache.size > 40 || (cache.size > 1 && cells > 4e6)) { const k0 = cache.keys().next().value, q = cache.get(k0); cache.delete(k0); q.then(G => { cells -= G.nr * G.nc; }, () => {}); }
    return p;
  }
  /* The cells of an nr × nc block of 1/24° cells (centre of its south-west one: lat0, lon0) that a chosen state's
     outline covers, even in part: the outlines filled on a canvas at a pixel a cell, any coverage counting (the cover
     over the rest of the map hides the part of a border cell outside). 1 inside, 0 outside, row by row from the south. */
  function cover(lat0, lon0, nr, nc) {
    const cv = document.createElement("canvas");
    cv.width = nc; cv.height = nr;
    const cx = cv.getContext("2d", { willReadFrequently: true }), W = lon0 - CELL / 2, S = lat0 - CELL / 2, E = W + nc * CELL, N = S + nr * CELL;
    states.forEach(st => (st.polys || []).forEach(({ rings, box }) => {
      if (box[0] > E || box[2] < W || box[1] > N || box[3] < S) return;
      cx.beginPath();
      rings.forEach(r => r.forEach(([x, y], k) => (k ? cx.lineTo((x - W) * 24, (y - S) * 24) : cx.moveTo((x - W) * 24, (y - S) * 24))));
      cx.fill("evenodd");
    }));
    const D = cx.getImageData(0, 0, nc, nr).data, m = new Uint8Array(nr * nc);
    for (let k = 0; k < m.length; k++) m[k] = D[k * 4 + 3] ? 1 : 0;
    return m;
  }
  /* The boxes asked of ACIS. One state: its own box, as always. Several: the box around them all cut into as few
     equal tiles of at most about TILE cells as will do, each shrunk to the cells of chosen states in it (a cell to
     spare on every side) and left out when it has none; so the whole US is five requests, not 49 overlapping ones. */
  const TILE = 2e5; // cells in one request at most, about 1 MB from ACIS
  function tilesOf(sts) {
    if (sts.length < 2) return sts.map(st => ({ box: st.box, sts: [st] }));
    const W = Math.min(...sts.map(x => x.box[0])), S = Math.min(...sts.map(x => x.box[1])), E = Math.max(...sts.map(x => x.box[2])), N = Math.max(...sts.map(x => x.box[3]));
    const nx = Math.ceil((E - W) * 24), ny = Math.ceil((N - S) * 24);
    let a = 1, b = 1; // tiles across and up
    for (let rows = 1; rows <= ny; rows++) {
      const cols = Math.ceil((nx * Math.ceil(ny / rows)) / TILE);
      if (rows === 1 || cols * rows < a * b) { a = cols; b = rows; }
      if (cols === 1) break;
    }
    const out = [], dx = (E - W) / a, dy = (N - S) / b, nc = Math.ceil(dx * 24), nr = Math.ceil(dy * 24);
    for (let i = 0; i < a; i++) for (let j = 0; j < b; j++) {
      const w = W + i * dx, s = S + j * dy, m = cover(s + CELL / 2, w + CELL / 2, nr, nc);
      let c0 = nc, c1 = -1, r0 = nr, r1 = -1;
      for (let r = 0; r < nr; r++) for (let c = 0; c < nc; c++) if (m[r * nc + c]) { if (c < c0) c0 = c; if (c > c1) c1 = c; if (r < r0) r0 = r; if (r > r1) r1 = r; }
      if (c1 < 0) continue; // no chosen state in this tile
      const box = [w + (c0 - 1) * CELL, s + (r0 - 1) * CELL, w + (c1 + 2) * CELL, s + (r1 + 2) * CELL];
      out.push({ box, sts: sts.filter(x => x.box[0] < box[2] && x.box[2] > box[0] && x.box[1] < box[3] && x.box[3] > box[1]) });
    }
    return out;
  }
  // a grid's place on PRISM's lattice: its first row and column there, and its size
  const lattice = G => ({ R0: Math.round((G.lat0 - LAT0) * 24), C0: Math.round((G.lon0 - LON0) * 24), nr: G.nr, nc: G.nc });
  /* the grid drawn row by row in Web Mercator, so each 4 km cell sits where it is on the map; only the cells inside the
     chosen states (G.inside, from cover); cells inside a grid of `prior` (already painted) are skipped, so overlapping
     boxes don't stack */
  function paint(G, of, prior = []) {
    const { nr, nc, v } = G, geo = G, H = nr * 2, cv = document.createElement("canvas"), me = lattice(G);
    cv.width = nc; cv.height = H;
    const cx = cv.getContext("2d"), img = cx.createImageData(nc, H), D = img.data;
    const latS = geo.lat0 - CELL / 2, latN = geo.lat0 + (nr - 0.5) * CELL, my = l => Math.log(Math.tan(Math.PI / 4 + (l * Math.PI) / 360)), mS = my(latS), mN = my(latN);
    for (let r = 0; r < H; r++) {
      const lat = ((2 * Math.atan(Math.exp(mN - ((r + 0.5) / H) * (mN - mS))) - Math.PI / 2) * 180) / Math.PI, gi = Math.min(nr - 1, Math.max(0, Math.floor((lat - latS) / CELL)));
      const R = me.R0 + gi, skip = prior.filter(q => R >= q.R0 && R < q.R0 + q.nr).map(q => [q.C0 - me.C0, q.C0 + q.nc - me.C0]); // columns already painted
      for (let c = 0; c < nc; c++) {
        if (skip.length && skip.some(([c0, c1]) => c >= c0 && c < c1)) continue;
        if (G.inside && !G.inside[gi * nc + c]) continue; // outside the chosen states
        const x = v[gi * nc + c];
        if (x !== x) continue; // NaN: no data (sea, Mexico)
        const col = of(x);
        if (!col) continue;
        const k = (r * nc + c) * 4;
        D[k] = col[0]; D[k + 1] = col[1]; D[k + 2] = col[2]; D[k + 3] = 255;
      }
    }
    cx.putImageData(img, 0, 0);
    return { url: cv.toDataURL("image/png"), bounds: L.latLngBounds([latS, geo.lon0 - CELL / 2], [latN, geo.lon0 + (nc - 0.5) * CELL]) };
  }
  const atPin = G => {
    const s = WG.state.site;
    if (!s || !G) return null;
    const r = Math.round((s.lat - G.lat0) / CELL), c = Math.round((s.lon - G.lon0) / CELL);
    if (r < 0 || r >= G.nr || c < 0 || c >= G.nc) return null;
    const x = G.v[r * G.nc + c];
    return x === x ? x : null;
  };

  /* ---------- frames ---------- */
  const STEPS = [["day", "Day"], ["week", "7 days"], ["month", "Month"], ["year", "Year"], ["period", "Chosen period"]];
  const S = { rain: { step: "day", a: null, b: null, period: null }, temp: { step: "day", a: null, b: null, period: null, v: "maxt" }, usdm: { d: null } };
  // the frame of a step that ends on (or holds) day `end`, kept inside PRISM's record
  function frame(st, step, end, len) {
    const L = lastDay();
    end = Math.min(Math.max(end, DAY0), L);
    const [y, m] = ymd(end);
    let a = end, b = end;
    if (step === "week") a = end - 6;
    else if (step === "month") { a = ep(y, m, 1); b = Math.min(mEnd(y, m), L); }
    else if (step === "year") { a = ep(y, 0, 1); b = Math.min(ep(y, 11, 31), L); }
    else if (step === "period") a = end - (len || 30) + 1;
    a = Math.max(a, DAY0);
    Object.assign(st, { step, a, b });
  }
  const kindOf = (a, b) => { const [y, m, d] = ymd(a), [y2, m2] = ymd(b); return a === b ? "day" : b - a === 6 ? "week" : d === 1 && y === y2 && m === m2 && (b === mEnd(y, m) || b === lastDay()) ? "month" : d === 1 && m === 0 && y === y2 && (b === ep(y, 11, 31) || b === lastDay()) ? "year" : "period"; };
  // one step earlier (-1) or later (+1); false at either end of the record
  function move(kind, dir) {
    const st = S[kind];
    if (dir > 0 && st.b >= lastDay()) return false;
    if (dir < 0 && st.a <= DAY0) return false;
    const [y, m] = ymd(st.b);
    if (st.step === "day") frame(st, "day", st.b + dir);
    else if (st.step === "week") frame(st, "week", st.b + 7 * dir);
    else if (st.step === "month") frame(st, "month", mEnd(y, m + dir));
    else if (st.step === "year") frame(st, "year", ep(y + dir, 11, 31));
    else { const len = st.b - st.a + 1; frame(st, "period", st.b + len * dir, len); }
    return true;
  }
  const NAME = { rain: "Rain", maxt: "Highs", mint: "Lows" };
  // the frame's title; st: another frame of the same kind (the time slider's dates)
  function label(kind, st = S[kind]) {
    if (kind === "usdm") return st.d === null ? "" : `Week of ${Wd.dayLabel(st.d)}`;
    if (st.a === null) return "";
    const [y, m] = ymd(st.a), [y2] = ymd(st.b), dl = Wd.dayLabel;
    const when = st.step === "day" ? dl(st.a) : st.step === "month" ? `${MONTHS[m]} ${y}${st.b < mEnd(y, m) ? ` (to ${dl(st.b)})` : ""}` : st.step === "year" ? `${y}${st.b < ep(y, 11, 31) ? ` (to ${dl(st.b)})` : ""}`
      : `${y === y2 ? dl(st.a).replace(/ \d{4}$/, "") : dl(st.a)} – ${dl(st.b)}${st.step === "period" ? ` (${st.b - st.a + 1} days)` : ""}`;
    const what = kind === "rain" ? "Rain" : st.a === st.b ? (st.v === "maxt" ? "High" : "Low") : st.v === "maxt" ? "Mean high" : "Mean low";
    return `${what}, ${when}`;
  }

  /* ---------- the layers weather.js lists ---------- */
  const layers = {}, legends = {
    rain: { title: "Rain on a past date", unit: () => UN.sym("precip"), scale: [], ticks: [] },
    temp: { title: "Temperature on a past date", unit: () => UN.sym("temp"), scale: [], ticks: [] },
  };
  let active = null, map = null, hooks = {}, rseq = 0, playing = false, playId = 0, status = "";
  // the layer: one image for each box read (a state's, or a tile over several), sharing one opacity
  const Frames = L.LayerGroup.extend({ setOpacity(o) { this._op = o; this.eachLayer(l => l.setOpacity(o)); return this; } });
  function prismLayer(kind) {
    const l = new Frames([], { attribution: "PRISM Group, Oregon State University, via ACIS (NOAA RCCs)" });
    l.getAttribution = () => "PRISM Group, Oregon State University, via ACIS (NOAA RCCs)";
    l.on("add", () => attach(kind)).on("remove", () => detach(kind));
    return (layers[kind] = l);
  }
  // its tiles asked for in CORS mode (NDMC's server allows it): a GIF's frames draw them as they are, not asked for twice
  function usdmLayer() {
    const l = L.tileLayer.wms(USDM("usdm_current_wms"), { layers: "usdm_current", format: "image/png", transparent: true, pane: "thematic", maxZoom: 19, crossOrigin: "anonymous", attribution: "U.S. Drought Monitor (NDMC, USDA, NOAA)" });
    l.on("add", () => attach("usdm")).on("remove", () => detach("usdm"));
    return (layers.usdm = l);
  }
  function attach(kind) {
    stop();
    active = kind;
    const st = S[kind];
    if (kind === "usdm") {
      if (st.d === null && usdmLatest) st.d = usdmLatest;
      if (st.d === null) { // this week's date first, so no map is drawn for a week nobody chose
        status = "Finding this week's map…"; bar();
        WG.weather.usdmDate().then(d => { usdmLatest = d; }, () => {}).then(() => { if (S.usdm.d === null) { S.usdm.d = topWeek(); if (active === "usdm") render(); } });
        return;
      }
    } else if (st.a === null) frame(st, "day", lastDay());
    render();
  }
  function detach(kind) {
    if (active !== kind) return;
    active = null; stop(); rseq++;
    bar();
  }

  /* ---------- drawing a frame ---------- */
  let drawing = Promise.resolve(); // the frame being drawn, which the time slider waits for
  function render() { return (drawing = draw()); }
  // the frame drawn last, once it is in (one asked for meanwhile is waited for instead)
  async function drawn() { let p; do { p = drawing; await p.catch(() => {}); } while (p !== drawing); }
  async function draw() {
    const kind = active, my = ++rseq;
    if (!kind) return bar();
    if (kind === "usdm") return renderUsdm(my);
    const st = S[kind], elem = kind === "rain" ? "pcpn" : st.v, len = st.b - st.a + 1;
    if (!tiles) tiles = tilesOf(states);
    const todo = tiles.slice();
    status = states.length > 1 ? `Reading PRISM's grid for ${states.length} states…` : "Reading PRISM's grid…";
    bar();
    try {
      if (!todo.length) throw new Error("no state is chosen");
      // the boxes two at a time, drawn together once all are in, so a frame never shows half old, half new
      const Gs = await WG.util.pool(todo, 2, x => (my !== rseq || active !== kind ? Promise.resolve({ t: x, skip: true }) // superseded: no more requests
        : grid(x.box, elem, st.a, st.b).then(G => ({ G, t: x }), err => ({ err, t: x }))));
      if (my !== rseq || active !== kind) return;
      const sc = scaleOf(kind, len), lg = legends[kind], got = Gs.filter(x => x.G), errs = Gs.filter(x => x.err);
      if (!got.length) throw errs[0].err;
      const bad = errs.filter(x => !x.err.empty); // a box with no PRISM value while others have some lies on the sea: nothing to say
      const set = layers[kind], op = set._op;
      set.clearLayers();
      const done = []; // the grids painted so far, on PRISM's lattice: a cell a box shares with them is left to them
      got.forEach(({ G }) => {
        if (G.sver !== sver) { G.inside = cover(G.lat0, G.lon0, G.nr, G.nc); G.sver = sver; } // the chosen states' cells, again when they change
        const p = paint(G, sc.of, done);
        done.push(lattice(G));
        set.addLayer(L.imageOverlay(p.url, p.bounds, { pane: "thematic", className: "tm-grid", interactive: false, ...(op !== undefined ? { opacity: op } : {}) }));
      });
      const v = got.reduce((y, x) => (y !== null ? y : atPin(x.G)), null); // from the first grid holding the pin, as painted
      const badNames = [...new Set(bad.flatMap(x => x.t.sts.map(s => s.name)))];
      lg.title = label(kind);
      lg.scale = sc.colors;
      const q = kind === "rain" ? "precip" : "temp", lab = x => (kind === "rain" ? String(+UN.conv(q, x).toFixed(2)) : fmt(UN.conv(q, x), 0)); // 0.25 in, 1.5 in, 2.5 mm as written
      // a tick at each class boundary: rain's classes start at the first edge, temperature's below it
      lg.ticks = kind === "rain" ? sc.edges.map((e, k) => [k / sc.colors.length, lab(e)]) : sc.edges.map((e, k) => [(k + 1) / sc.colors.length, lab(e)]).filter((_, k) => k % 2 === 0 || UN.sym("temp") === "°F");
      status = (WG.state.site ? (v === null ? "No PRISM value at the pin." : `At the pin: ${UN.fmt(q, v, kind === "rain" ? UN.dp("precip") : 1)}`) : "Tap the map for a place's own numbers in the panel.")
        + (bad.length ? ` ${badNames.length > 3 ? `Part of the map (${badNames.length} states)` : badNames.join(", ")}: ${bad[0].err.message || bad[0].err}.` : "");
      if (hooks.renderLegend) hooks.renderLegend();
    } catch (e) {
      if (my !== rseq) return;
      console.warn("past map", e);
      layers[kind].clearLayers();
      status = `Could not read this frame: ${e.message || e}`;
    }
    bar();
  }
  async function renderUsdm(my) {
    if (S.usdm.d === null) return bar();
    document.dispatchEvent(new Event("wg-mapdate")); // the drought Overview follows the week (js/weather.js mapDate)
    const st = S.usdm, l = layers.usdm, w = iso(st.d).replace(/-/g, "");
    status = "Loading the Drought Monitor's map…";
    bar();
    const loaded = new Promise(r => { l.once("load", r); setTimeout(r, 20000); });
    l.setUrl(USDM(`usdm_${w}_wms`), true);
    l.setParams({ layers: `usdm${w}` });
    await loaded;
    if (my !== rseq) return;
    status = `The map valid on Tuesday ${Wd.dayLabel(st.d)}, released two days later.`;
    if (hooks.renderLegend) hooks.renderLegend();
    bar();
  }

  /* ---------- the bar on the map ---------- */
  const yearsFrom = y0 => { const out = []; for (let y = ymd(lastDay())[0]; y >= y0; y--) out.push(y); return out; };
  function bar() {
    const el = $("#timeBar");
    if (!el) return;
    // the time slider steps, plays and saves the frames: the Drought Monitor needs no bar, PRISM's keeps its choices
    const ts = !!WG.timeslider;
    if (!active || (ts && active === "usdm")) { el.hidden = true; el.innerHTML = ""; return; }
    el.hidden = false;
    const nav = (lab, canBack, canFwd) => `<div class="tb-row tb-nav"><button data-tb="prev" aria-label="Earlier" ${canBack ? "" : "disabled"}>‹</button><span class="tb-label">${esc(lab)}</span>
      <button data-tb="next" aria-label="Later" ${canFwd ? "" : "disabled"}>›</button><button data-tb="play" class="tb-play">${playing ? "■ Stop" : "▶ Play"}</button></div>`;
    if (active === "usdm") {
      const st = S.usdm, [y, m] = st.d === null ? [2000, 0] : ymd(st.d);
      el.innerHTML = `<div class="tb-top"><b>Drought Monitor, a past week</b><button class="link" data-tb="live">Live map</button></div>
        <div class="tb-row"><select data-tb="year" aria-label="Year">${yearsFrom(2000).map(v => `<option ${v === y ? "selected" : ""}>${v}</option>`).join("")}</select>
          <select data-tb="month" aria-label="Month">${MONTHS.map((n, k) => `<option value="${k}" ${k === m ? "selected" : ""}>${n}</option>`).join("")}</select></div>
        ${nav(label("usdm"), st.d > USDM0, true)}<p class="tb-note">${esc(status)}</p>`;
      return;
    }
    const st = S[active], L = lastDay();
    el.innerHTML = `<div class="tb-top"><b>${active === "rain" ? "Rain" : "Temperature"} on a past date</b><button class="link" data-tb="live">Live map</button></div>
      <div class="tb-row"><select data-tb="step" aria-label="Each frame shows">${STEPS.filter(([k]) => k !== "period" || st.period).map(([k, n]) => `<option value="${k}" ${k === st.step ? "selected" : ""}>${n}</option>`).join("")}</select>
        <input type="date" data-tb="date" aria-label="Last day of the frame" min="${iso(DAY0)}" max="${iso(L)}" value="${iso(st.b)}">
        ${active === "temp" ? `<select data-tb="v" aria-label="Highs or lows"><option value="maxt" ${st.v === "maxt" ? "selected" : ""}>Highs</option><option value="mint" ${st.v === "mint" ? "selected" : ""}>Lows</option></select>` : ""}</div>
      ${ts ? "" : nav(label(active), st.a > DAY0, st.b < L)}<p class="tb-note">${esc(status)}</p>`;
  }
  const tsRefresh = () => { if (WG.timeslider) WG.timeslider.refresh(); }; // the frames changed (a new step, date or element): the slider reads them again
  const stop = () => { playing = false; playId++; };
  function onBar(e) {
    const t = e.target.closest("[data-tb]");
    if (!t || !active) return;
    const k = t.dataset.tb, kind = active, st = S[kind];
    if (e.type === "click") {
      if (k === "live") { stop(); if (hooks.setLive) hooks.setLive("drought", LIVE_OF[kind]); return; }
      if (k === "play") return play();
      if (k === "prev" || k === "next") { stop(); if (kind === "usdm") stepUsdm(k === "next" ? 1 : -1); else if (move(kind, k === "next" ? 1 : -1)) render(); return; }
      return;
    }
    if (e.type !== "change") return;
    stop();
    if (kind === "usdm") {
      const y = +$("#timeBar [data-tb=year]").value, m = +$("#timeBar [data-tb=month]").value;
      st.d = tuesdayIn(y, m);
      return render();
    }
    if (k === "step") { const v = t.value; if (v === "period" && st.period) Object.assign(st, { step: "period", a: st.period.a, b: st.period.b }); else frame(st, v, st.b); }
    if (k === "date") { if (!t.value || !t.validity.valid) return; frame(st, st.step, Wd.parseDay(t.value), st.b - st.a + 1); } // a date still being typed (0002-…) waits
    if (k === "v") st.v = t.value;
    render();
    tsRefresh();
  }
  // the last Drought Monitor week in a month (a Tuesday), kept between the first map and this week's
  const tuesday = d => d - ((((d - USDM0) % 7) + 7) % 7);
  let usdmLatest = null;
  const topWeek = () => usdmLatest || tuesday(Wd.today() - 3); // a Tuesday's map comes out on the Thursday after
  function tuesdayIn(y, m) {
    const top = topWeek();
    return Math.max(USDM0, Math.min(top, tuesday(mEnd(y, m))));
  }
  async function stepUsdm(dir) {
    const st = S.usdm, d = st.d + 7 * dir;
    if (st.d === null || d < USDM0 || d > topWeek()) return false;
    st.d = d;
    await render();
    return true;
  }
  // one frame after another, each shown for a moment once drawn: one request at a time, never a burst. Each play has
  // its own id; stopping, or any other control, ends it, so two can never run at once
  async function play() {
    if (playing) { stop(); return bar(); }
    const me = ++playId, kind = active;
    playing = true;
    bar();
    while (playId === me && active === kind) {
      const ok = kind === "usdm" ? await stepUsdm(1) : move(kind, 1) && (await render(), true);
      if (!ok || playId !== me) break;
      await sleep(1200);
    }
    if (playId === me) { playing = false; bar(); }
  }

  /* ---------- from the tabs ---------- */
  // show days a..b of rain or temperature (v: maxt or mint) on the map, turning the past layer on
  function showRange(kind, a, b, v) {
    const st = S[kind];
    stop();
    a = Math.max(a, DAY0); b = Math.min(b, lastDay());
    if (b < a) return;
    Object.assign(st, { step: kindOf(a, b), a, b });
    if (st.step === "period" && !st.period) st.period = { a, b }; // the tab's own period stays the bar's choice
    if (v) st.v = { tmax: "maxt", tmin: "mint" }[v] || v; // the tabs' series names, or ACIS's own
    if (hooks.setLive) hooks.setLive("drought", PAST_OF[kind]);
    if (active === kind) render();
    tsRefresh();
  }
  // the Drought Monitor week holding day d (or the nearest one in its record)
  function showWeek(d) {
    stop();
    S.usdm.d = Math.max(USDM0, Math.min(topWeek(), tuesday(d)));
    if (hooks.setLive) hooks.setLive("drought", "usdmPast");
    if (active === "usdm") render();
  }
  function setPeriod(kind, a, b) { S[kind].period = { a: Math.max(a, DAY0), b: Math.min(b, lastDay()) }; if (active === kind) bar(); }

  /* ---------- the time slider (js/timeslider.js) ----------
     The Drought Monitor: every Tuesday since 4 January 2000, on the past-week layer, which the slider drives. With this
     week's map on (or a year or five years ago) the slider shows that week, and its first step puts the past-week layer
     in its place, so one slider serves the four. PRISM rain and temperature: every frame of the step chosen on the bar
     since 1981 (days; 7 days and the tab's period through the frame on show; months; years); the bar keeps the step, the
     date and highs or lows, the slider the stepping, playing and the GIF. A PRISM frame is one ACIS request a box, which
     can take half a minute for several states: it is waited for that long. */
  const dLayers = () => (WG.weather && WG.weather.layers.drought) || [];
  const AGO = { usdm: 0, usdm1: 52, usdm5: 261 }; // weeks before this week's map
  const otherOn = () => (map ? dLayers().find(x => x.key in AGO && map.hasLayer(x.layer)) : null);
  function usdmAdapter() {
    const it = dLayers().find(x => x.key === "usdmPast");
    if (!it) return null;
    const ymd8 = d => iso(d).replace(/-/g, "");
    return { key: "usdm", item: it, label: "Drought Monitor", start: USDM0, step: "week", also: () => !!otherOn(),
      end: () => WG.weather.usdmDate().then(d => (usdmLatest = d), () => topWeek()),
      frames: (a, b) => { const out = []; for (let d = Math.max(USDM0, tuesday(a - 1) + 7), e = Math.min(b, topWeek()); d <= e; d += 7) out.push(d); return out; },
      show: day => {
        stop();
        S.usdm.d = Math.max(USDM0, Math.min(topWeek(), tuesday(day)));
        if (active === "usdm") render(); else if (hooks.setLive) hooks.setLive("drought", "usdmPast"); // the layer's add draws the week
        return Promise.race([drawn(), sleep(8000)]);
      },
      current: () => { const o = active === "usdm" ? null : otherOn(); return o ? topWeek() - AGO[o.key] * 7 : S.usdm.d !== null ? S.usdm.d : topWeek(); },
      dateLabel: d => `Week of ${Wd.dayLabel(d)}`,
      prefetch: d => WG.timeslider.prefetch(layers.usdm, s => s.replace(/usdm_(\d{8}|current)_wms/, `usdm_${ymd8(d)}_wms`).replace(/([?&]layers=)usdm(\d{8}|_current)/i, `$1usdm${ymd8(d)}`)) };
  }
  // the ends of the frames of a PRISM step in days a..b, inside PRISM's record
  function prismFrames(st, a, b) {
    const L = lastDay(), out = [];
    a = Math.max(a, DAY0); b = Math.min(b, L);
    if (st.step === "day") { for (let d = a; d <= b; d++) out.push(d); return out; }
    if (st.step === "month" || st.step === "year") {
      for (let [y, m] = ymd(a); ; st.step === "month" ? (m === 11 ? ((m = 0), y++) : m++) : y++) {
        const e = Math.min(st.step === "month" ? mEnd(y, m) : ep(y, 11, 31), L);
        if (e > b) break;
        if (e >= a) out.push(e);
        if (e >= L) break;
      }
      return out;
    }
    const len = st.step === "week" ? 7 : st.b - st.a + 1, lo = Math.max(a, DAY0 + len - 1), at = st.b === null ? L : st.b; // 7 days, or the period: every len days through the frame on show
    for (let d = at - Math.floor((at - lo) / len) * len; d <= b; d += len) out.push(d);
    return out;
  }
  function prismAdapter(kind) {
    const it = ((WG.weather && WG.weather.layers.drought) || []).find(x => x.key === PAST_OF[kind]);
    if (!it) return null;
    const st = S[kind], len = () => (st.a === null ? 1 : st.b - st.a + 1);
    return { key: `prism-${kind}`, item: it, start: DAY0,
      get label() { return kind === "rain" ? "Rain (PRISM)" : st.v === "mint" ? "Lows (PRISM)" : "Highs (PRISM)"; },
      get step() { return ["week", "month", "year"].includes(st.step) ? st.step : "day"; },
      end: () => Promise.resolve(lastDay()),
      frames: (a, b) => prismFrames(st, a, b),
      show: day => { stop(); frame(st, st.step, day, len()); if (active === kind) render(); return Promise.race([drawn(), sleep(30000)]); },
      current: () => (st.b === null ? lastDay() : st.b),
      dateLabel: d => { const t = { ...st }; frame(t, st.step, d, len()); return label(kind, t).replace(/^[^,]+, /, ""); } };
  }

  function init(m, h) {
    map = m; hooks = h;
    const el = $("#timeBar");
    if (el) { el.addEventListener("click", onBar); el.addEventListener("change", onBar); L.DomEvent.disableClickPropagation(el); L.DomEvent.disableScrollPropagation(el); }
    [usdmAdapter(), prismAdapter("rain"), prismAdapter("temp")].forEach(a => { if (a) (WG.tsAdapters = WG.tsAdapters || []).push(a); });
    WG.weather.usdmDate().then(d => { usdmLatest = d; }).catch(() => {});
    UN.on(() => { if (active && active !== "usdm") render(); });
  }
  const refresh = () => { if (active && active !== "usdm") render(); }; // a new pin: its value, from the frame already read
  function setStates(recs) { states = recs.filter(r => r && r.box); tiles = null; sver++; if (active && active !== "usdm") render(); } // the chosen states (app.js)
  return { prismLayer, usdmLayer, legends, init, showRange, showWeek, setPeriod, refresh, setStates, label, get active() { return active; }, get week() { return S.usdm.d; }, get latest() { return topWeek(); } };
})();
