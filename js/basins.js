/* Basins: surface runoff and soil loss for the small watershed that holds the point, in the Soil maps theme's Basin tab.
   The watershed is the Watershed Boundary Dataset's 12-digit hydrologic unit (HU12, about 40 to 250 km²; USGS The National
   Map, wbd layer 6). Inside it the NHDPlus High Resolution network: its flowlines (NHDPlus_HR layer 3, asked by the HU12's
   polygon) and the catchments of those flowlines and of the sinks (layer 1), asked BY ID from layer 10: a spatial query on
   the catchment layer takes 40-100 s or times out, so none is ever made. Three results, each labelled for what it is:
   - mean annual runoff of each catchment and of the HU12 from NHDPlus HR's EROM step A (the McCabe-Wolock water-balance
     model): 893.6 x qincrama (cfs) / area (km²) = mm/yr, a model value;
   - design-storm runoff by the SCS curve number (TR-55) for a 24-hour depth (NOAA Atlas 14 from data/states/XX/atlas14.json:
     every state but Oregon and Washington, which no Atlas 14 volume covers yet, where it is typed), CN from the soil survey's hydrologic groups (SSURGO, area-weighted inside the HU12 on Soil Data
     Access's server) and the HU12's NLCD 2021 land cover (js/landcover.js's reader of the MRLC WCS); and at the point
     itself, from its own NLCD cell and the dominant soil's group (the survey read for the wind erosion, app.js);
   - gross sheet-and-rill soil loss by RUSLE, A = R K LS C P: R of the point's NHDPlus V2 catchment (USGS RF7100, pre-built
     per state into data/states/XX/rfactor.json by tools/build_basins.py; the COMID from USGS NLDI), K, slope and slope
     length from SSURGO, C from the NLCD classes, P from the support practice chosen (on cropland only).
   When The National Map's server does not answer (16 Nov 2026: 502s, NHDPlus HR silent), the HU12 comes from Esri's
   Living Atlas copy of WBD, else WBD's January 2025 copy on the USGS water data server, and the network from NHDPlus V2
   (1:100,000) on the USGS water data server, each catchment's own flow worked out from EROM's; the card says which.
   Two map layers join the theme: watershed boundaries (WBD) and NHDPlus HR streams, both drawn by the USGS servers.
   Loaded after soilmaps.js (whose layer list and tab it joins) and before landcover.js and app.js. */
WG.basins = (function () {
  const { esc, fmt, fetchJSON } = WG.util;
  const Wx = WG.weather, SM = WG.soilmaps, UN = WG.units;
  const num = v => (v === null || v === undefined || v === "" || !Number.isFinite(+v) ? null : +v);
  const ok = v => v !== null && v !== undefined && Number.isFinite(v);
  const V = ((document.querySelector('script[src*="data/states.js"]') || {}).src || "").split("v=")[1] || "1"; // the state files' version, as app.js
  const WBD = "https://hydro.nationalmap.gov/arcgis/rest/services/wbd/MapServer";
  const HR = "https://hydro.nationalmap.gov/arcgis/rest/services/NHDPlus_HR/MapServer";
  const NLDI = "https://api.water.usgs.gov/nldi/linked-data";
  /* the copies read when The National Map's server does not answer: Esri's Living Atlas copy of WBD's HU12s, and the
     USGS water data server's OGC API (the NHDPlus V2 tables and WBD as of January 2025, 3 to 13 s an answer). USGS
     retired the server's GeoServer (wmadata), read first for NHDPlus V2 until v=147, before its announced end of
     31 Dec 2026: HTTP 410 Gone, seen 2026-12-15; NHDPlus V2 comes from the OGC API alone since 2026-12-16. */
  const FAB = "https://api.water.usgs.gov/fabric/pygeoapi/collections";
  const WBD_ESRI = "https://services.arcgis.com/P3ePLMYs2RVChkJx/arcgis/rest/services/Watershed_Boundary_Dataset_HUC_12s/FeatureServer/0";
  /* EPA EnviroAtlas's soil loss for the HUC12 at the point: the Soil loss card's quick estimate and the Overview's soil
     loss row. RUSLE worked out for every 30 m cell of the 48 states and summed by HUC12 (R PRISM 1971-2000, K SSURGO, LS
     from the 3DEP 30 m DEM, C from MODIS greenness calibrated to NRCS's 2015 National Resources Inventory for crops and
     pasture, 2011 land cover, P = 1), in Mg/ha/yr (x 0.44609 = t/ac/yr). EPA's own point lookup (layer 0) gives its HUC12,
     as some of its codes along the Rio Grande name other watersheds than today's WBD; its table (layer 48) the value.
     EPA's public ArcGIS Online items: no key, CORS, about 0.4 s for the two, kept in this browser (js/util.js KEEP) as the
     values do not change. It needs neither the HU12 nor the soil survey, so it comes first and stays when Soil Data Access
     does not answer. -> { huc, mgha, a (t/ac/yr) }, or null where EPA has no HUC12 (open water, outside the 48 states) */
  const EA = "https://services.arcgis.com/cJ9YHowT8TU7DUyn/arcgis/rest/services/";
  async function eaAt(lat, lon) {
    const q = new URLSearchParams({ geometry: `${lon},${lat}`, geometryType: "esriGeometryPoint", inSR: 4326, spatialRel: "esriSpatialRelIntersects", outFields: "HUC_12", returnGeometry: false, f: "json" });
    const j = await fetchJSON(`${EA}Soilloss_Existinglandcover_tonnes_/FeatureServer/0/query?${q}`, {}, 20000);
    if (j && j.error) throw new Error(j.error.message || "EnviroAtlas answered with an error");
    const huc = String(((((j && j.features) || [])[0] || {}).attributes || {}).HUC_12 || "").replace(/\D/g, "");
    if (!huc) return null;
    const t = await fetchJSON(`${EA}RUSLE_SoilLossSedimentLoads_CONUS/FeatureServer/48/query?${new URLSearchParams({ where: `HUC_12='${huc}'`, outFields: "HUC_12,RUSLE_Base_Mgha", returnGeometry: false, f: "json" })}`, {}, 20000);
    if (t && t.error) throw new Error(t.error.message || "EnviroAtlas answered with an error");
    const v = num(((((t && t.features) || [])[0] || {}).attributes || {}).RUSLE_Base_Mgha);
    return { huc, mgha: v, a: ok(v) ? v * 0.44609 : null };
  }
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

  /* ---------- the map layers: an ArcGIS MapServer drawn as 512 px tiles of export images ----------
     dynamicLayers carry our own symbols, so the legend matches the map; a tile is an ordinary GET the browser keeps */
  const ArcTiles = L.TileLayer.extend({
    initialize(svc, layers, o) { this._svc = svc; this._dl = layers; L.TileLayer.prototype.initialize.call(this, "", { tileSize: 512, pane: "thematic", maxZoom: 19, ...o }); },
    getTileUrl(c) {
      const R = 20037508.342789244, span = (4 * R) / 2 ** c.z, x0 = -R + c.x * span, y1 = R - c.y * span, k = Math.min(2, window.devicePixelRatio || 1);
      /* f > 1 asks for a lower dpi: the server then takes the tile for a larger scale and draws a layer it would hide (its
         flowlines only below 1:100,000); the lines are drawn f times wider to look the same */
      const f = this.options.thin ? this.options.thin(c.z) : 1;
      return `${this._svc}/export?${new URLSearchParams({ bbox: [x0, y1 - span, x0 + span, y1].map(v => v.toFixed(1)).join(","), bboxSR: 3857, imageSR: 3857, size: `${512 * k},${512 * k}`,
        dpi: Math.round((96 * k) / f), format: "png32", transparent: true, dynamicLayers: JSON.stringify(this._dl(f)), f: "image" })}`;
    },
  });
  const outline = (hex, w) => ({ type: "simple", symbol: { type: "esriSFS", style: "esriSFSNull", outline: { type: "esriSLS", style: "esriSLSSolid", color: [...rgb(hex), 255], width: w } } });
  /* HU8, HU10, HU12: the server keeps its own scale ranges (one level at a time: HU8 to 1:867,000, HU10 to 1:433,000, HU12
     below), so zooms 6-8 are asked at a lower dpi to show the HU8s there; HU12s keep their HUC labels */
  const HUS = [[4, "#54278f", 2.4, "HU8 subbasin (8-digit, about 1,800 km²): zoom 6–9"], [5, "#756bb1", 1.6, "HU10 watershed (10-digit): zoom 10"], [6, "#807dba", 1.2, "HU12 subwatershed (12-digit, 40–250 km²): zoom 11 and in; the unit the tab uses"]];
  const wbdLayer = new ArcTiles(WBD, f => HUS.map(([id, c, w]) => ({ id, source: { type: "mapLayer", mapLayerId: id }, drawingInfo: { renderer: outline(c, w * f), showLabels: id === 6 } })),
    { minZoom: 6, thin: z => (z >= 9 ? 1 : 2 ** (9 - z)), attribution: "USGS Watershed Boundary Dataset" });
  // NHDPlus HR network flowlines by stream order (Strahler)
  const ORD = [[2, "#6baed6", 0.8, "Stream order 1–2"], [4, "#3182bd", 1.3, "Stream order 3–4"], [6, "#08519c", 2, "Stream order 5–6"], [99, "#08306b", 3, "Stream order 7 and up"]];
  const flowLayer = new ArcTiles(HR, f => [{ id: 3, source: { type: "mapLayer", mapLayerId: 3 }, drawingInfo: { renderer: { type: "classBreaks", field: "streamorde", minValue: -99,
    classBreakInfos: ORD.map(([classMaxValue, c, w]) => ({ classMaxValue, symbol: { type: "esriSLS", style: "esriSLSSolid", color: [...rgb(c), 255], width: w * f } })) } } }],
    { minZoom: 12, thin: z => (z >= 13 ? 1 : 2), attribution: "USGS NHDPlus High Resolution" });
  const HR_CREDIT = "USGS NHDPlus High Resolution (NHDPlus HR, 1:24,000 NHD with value-added attributes, public domain), drawn by The National Map's server";
  const V2_CREDIT = "USGS and EPA NHDPlus Version 2 (1:100,000 NHD with value-added attributes and EROM flows, public domain), read from the USGS water data server";
  const netName = N => (N && N.v2 ? "NHDPlus V2" : "NHDPlus HR");
  SM.layers.push(
    { key: "wbd", name: "Watershed boundaries (HU8, HU10, HU12)", sub: "USGS Watershed Boundary Dataset, drawn by its server", layer: wbdLayer, opacity: 2,
      legend: { title: "Watershed boundaries", unit: "hydrologic units", rows: HUS.map(h => [h[1], h[3]]) },
      note: "Hydrologic units of the Watershed Boundary Dataset (USGS and USDA-NRCS, public domain), drawn by The National Map's server, one level at a time: HU8 at zoom 6–9, HU10 at zoom 10, HU12 from zoom 11 in, with its 12-digit code. Each HU12 drains to the one named in its 'to HUC'. The tab works on the HU12 that holds the point." },
    { key: "flow", name: "Streams: NHDPlus HR flowlines", sub: "USGS, 1:24,000 network, from zoom 12", layer: flowLayer, opacity: 2,
      legend: { title: "Streams (NHDPlus HR)", unit: "Strahler stream order", rows: ORD.map(o => [o[1], o[3]]) }, alone: true, // a stream order can be shown alone (js/shares.js); not so a watershed level above: only one is drawn at a zoom
      note: `Network flowlines of ${HR_CREDIT}. Drawn from zoom 12 in; zoom in if the map is empty. Lines follow the 1:24,000 hydrography, including intermittent and ephemeral channels.` });

  /* ---------- small geometry ---------- */
  // even-odd over all rings (holes and several parts work); rings as [lon, lat]
  function inRings(x, y, rings) {
    let c = false;
    for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) { const [xi, yi] = r[i], [xj, yj] = r[j]; if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c; }
    return c;
  }
  const signed = r => r.reduce((s, [x, y], i) => { const [x2, y2] = r[(i + 1) % r.length]; return s + x * y2 - x2 * y; }, 0) / 2;
  // the centroid of the largest ring: a catchment counts as inside the HU12 when it is (HR catchments nest in HU12s, but
  // the flowlines that only touch the HU12's edge bring their neighbours' catchments too)
  function centroid(rings) {
    const r = rings.reduce((a, b) => (Math.abs(signed(b)) > Math.abs(signed(a)) ? b : a)), A = signed(r);
    let cx = 0, cy = 0;
    r.forEach(([x1, y1], i) => { const [x2, y2] = r[(i + 1) % r.length], k = x1 * y2 - x2 * y1; cx += (x1 + x2) * k; cy += (y1 + y2) * k; });
    return A ? [cx / (6 * A), cy / (6 * A)] : r[0];
  }
  // km² of rings in lon/lat, on the Albers equal-area plane of js/landcover.js
  const km2Of = rings => Math.abs(rings.reduce((s, r) => s + signed(r.map(([x, y]) => WG.landcover.albers(x, y))), 0)) / 1e6;
  // the HU12 as WKT for SQL Server: Esri's outer rings run clockwise, holes counter-clockwise; each hole joins the outer ring around it
  function wkt(rings) {
    const outer = rings.filter(r => signed(r) < 0), holes = rings.filter(r => signed(r) >= 0);
    const polys = outer.length ? outer.map(o => [o, ...holes.filter(h => inRings(h[0][0], h[0][1], [o]))]) : rings.map(r => [r]);
    const txt = r => r.map(([x, y]) => `${x.toFixed(5)} ${y.toFixed(5)}`).join(",");
    return `MULTIPOLYGON(${polys.map(p => `(${p.map(r => `(${txt(r)})`).join(",")})`).join(",")})`;
  }
  const ll = rings => rings.map(r => r.map(([x, y]) => [y, x]));
  // GeoJSON polygons as Esri rings, the order wkt() reads: each outer ring clockwise, its holes counter-clockwise
  const esriRings = g => (g.type === "MultiPolygon" ? g.coordinates : g.type === "Polygon" ? [g.coordinates] : [])
    .flatMap(p => p.map((r, i) => { const s = r.map(([x, y]) => [+x.toFixed(6), +y.toFixed(6)]); return (signed(s) < 0) === (i === 0) ? s : s.reverse(); }));
  const bboxOf = rings => rings.flat().reduce(([a, b, c, d], [x, y]) => [Math.min(a, x), Math.min(b, y), Math.max(c, x), Math.max(d, y)], [Infinity, Infinity, -Infinity, -Infinity]);
  // about 40 points of a polygon's longest ring, for a quick test of overlap
  const sample = rings => { const r = rings.reduce((a, b) => (a.length >= b.length ? a : b)), k = Math.max(1, Math.ceil(r.length / 40)); return r.filter((p, i) => i % k === 0); };

  /* ---------- the sources ---------- */
  /* A part of hydro.nationalmap.gov that fails is kept in this browser for 3 hours (fg.hydro), so the next point goes
     straight to its copy. Each part by its own failure: on 16 Nov 2026 its WBD layer gave 502s without a CORS header
     while NHDPlus HR gave no answer in 25 s, and later that day WBD gave none while HR answered in under a second.
     js/util.js's "busy" is not kept: that request was never sent (the server, or another of its services such as the
     area tool's water bodies, failed 3 times in a row just before), so it says nothing new; that point alone reads the
     copy. While a copy is read, the server is asked again quietly once a visit, 30 s in (when it was last asked over
     30 minutes ago, or failed in this visit): a part that answers is read first again from the next point on. A part
     passed over is still asked when its copies fail too (hu12At, netIn). */
  const HY_MEM = "fg.hydro", HY_DOWN = 3 * 36e5;
  const hyMem = () => { try { return JSON.parse(localStorage.getItem(HY_MEM)) || {}; } catch (e) { return {}; } };
  const hyKeep = o => { try { localStorage.setItem(HY_MEM, JSON.stringify({ ...hyMem(), ...o })); } catch (e) { /* storage off: this page still remembers */ } };
  const hy = hyMem(), hyOff = k => Date.now() - (hy[k] || 0) < HY_DOWN;
  let hyAt = null, hyRechecked = false, wbdAsked = false;
  const HY_NAME = { wbd: "The National Map's WBD", hr: "The National Map's NHDPlus HR" };
  // the parts marked down after the error e; false when nothing is kept (js/util.js's "busy")
  function hyDown(keys, e) {
    if (e && e.busy) return false;
    const why = (e && e.message) || String(e);
    if (!keys.every(hyOff)) console.warn(`basins: ${keys.map(k => HY_NAME[k]).join(" and ")} did not answer (${why}); the next source is read for 3 hours`);
    const t = Date.now();
    keys.forEach(k => { hy[k] = t; });
    hyKeep(Object.fromEntries(keys.map(k => [k, t])));
    return true;
  }
  const hyUp = k => { if (hy[k]) { hy[k] = 0; hyKeep({ [k]: 0 }); } };
  // asked again 30 s later at the last point: WBD's HU12 and NHDPlus HR's sinks, without geometry, once each
  function hyRecheck(now) {
    if (hyRechecked || !hyAt || (!now && Date.now() - Math.max(hy.probe || 0, hy.wbd || 0, hy.hr || 0) < 30 * 60e3)) return;
    hyRechecked = true;
    setTimeout(() => {
      hy.probe = Date.now(); hyKeep({ probe: hy.probe });
      const [lat, lon] = hyAt;
      [["wbd", `${WBD}/6`, "huc12"], ["hr", `${HR}/1`, "nhdplusid"]].filter(([k]) => hyOff(k)).forEach(([k, url, f]) =>
        fetchJSON(`${url}/query?${new URLSearchParams({ geometry: `${lon},${lat}`, geometryType: "esriGeometryPoint", inSR: 4326, spatialRel: "esriSpatialRelIntersects", outFields: f, returnGeometry: false, f: "json" })}`, { once: true }, 15000)
          .then(j => { if (j.error) throw new Error(j.error.message || "the query was refused"); hyUp(k); console.info(`basins: ${HY_NAME[k]} answers again; read first from the next point`); })
          .catch(e => hyDown([k], e)));
    }, 30000);
  }
  // ArcGIS query by POST (an HU12 polygon or an id list is too long for a URL), paged past the 2,000-record limit;
  // ms: the wait for each answer to start (the whole answer has 60 s); once: not asked again when it fails
  async function arcAll(url, params, ms = 60000, once = false) {
    let out = [];
    for (let page = 0; page < 20; page++) {
      const body = new URLSearchParams({ ...params, f: "json", ...(page ? { resultOffset: out.length, resultRecordCount: 2000 } : {}) });
      const j = await fetchJSON(url, { method: "POST", body, once }, 60000, ms);
      if (j.error) throw new Error(j.error.message || "the USGS map server refused the query");
      out = out.concat(j.features || []);
      if (!j.exceededTransferLimit || !(j.features || []).length) break;
    }
    return out;
  }
  /* the HU12 that holds the point from an ArcGIS layer, its polygon simplified to about 10 m: WBD's own (The National
     Map's layer 6) or Esri's copy; null when none holds it */
  async function hu12Arc(layer, lat, lon, ms, once = false) {
    const q = new URLSearchParams({ geometry: `${lon},${lat}`, geometryType: "esriGeometryPoint", inSR: 4326, outSR: 4326, spatialRel: "esriSpatialRelIntersects", outFields: "huc12,name,areasqkm,tohuc,states",
      returnGeometry: true, maxAllowableOffset: 0.0001, geometryPrecision: 6, f: "json" });
    const j = await fetchJSON(`${layer}/query?${q}`, { once }, ms);
    if (j.error) throw new Error(j.error.message || "the Watershed Boundary Dataset's server refused the query");
    const f = (j.features || [])[0];
    if (!f || !f.geometry || !f.geometry.rings) return null;
    const a = f.attributes, rings = f.geometry.rings;
    return { huc12: a.huc12, name: a.name, km2: num(a.areasqkm), tohuc: a.tohuc, states: a.states, rings, polys: [rings] };
  }
  // the same from WBD's copy on the USGS water data server (January 2025), in GeoJSON
  async function hu12Fab(lat, lon) {
    const e = 1e-6, q = new URLSearchParams({ f: "json", bbox: [lon - e, lat - e, lon + e, lat + e].map(v => v.toFixed(6)).join(","), properties: "huc12,name,areasqkm,tohuc,states", limit: 10 });
    const fs = ((await fetchJSON(`${FAB}/wbd12_20250107/items?${q}`, {}, 30000)).features || []).filter(f => f.geometry).map(f => ({ a: f.properties || {}, rings: esriRings(f.geometry) }));
    const f = fs.find(x => inRings(lon, lat, x.rings)) || fs[0];
    return f ? { huc12: f.a.huc12, name: f.a.name, km2: num(f.a.areasqkm), tohuc: f.a.tohuc, states: f.a.states, rings: f.rings, polys: [f.rings] } : null;
  }
  /* the HU12 at the point: WBD's own server first (12 s, asked once, so a 502 moves on at once), else Esri's copy
     (about 1 s), else the USGS water data server's (3 to 13 s); src says which. WBD passed over for an earlier failure
     is asked after all when both copies fail. */
  const HU_SRC = { wbd: "USGS Watershed Boundary Dataset (The National Map)", fab: "USGS Watershed Boundary Dataset, January 2025 copy (USGS water data server)", esri: "USGS Watershed Boundary Dataset, Esri Living Atlas copy" };
  const HU_WHY = { esri: " (Esri's Living Atlas copy, as The National Map's server did not answer)", fab: " (its January 2025 copy on the USGS water data server, as The National Map's server and Esri's copy did not answer)" };
  async function hu12At(lat, lon) {
    hyAt = [lat, lon];
    // last: asked after the copies failed (the card's "slow" line is then left out)
    const off = hyOff("wbd"), wbd = async last => {
      wbdAsked = !last;
      try { const h = await hu12Arc(`${WBD}/6`, lat, lon, 12000, true); hyUp("wbd"); return h && { ...h, src: "wbd" }; } finally { wbdAsked = false; }
    };
    let why = "", busy = false;
    if (!off) {
      try { return await wbd(false); } catch (e) { why = e.message || String(e); busy = !!e.busy; if (hyDown(["wbd"], e)) hyRecheck(true); }
    } else hyRecheck(false);
    for (const [src, read] of [["esri", () => hu12Arc(WBD_ESRI, lat, lon, 15000)], ["fab", () => hu12Fab(lat, lon)]]) {
      try { const h = await read(); return h && { ...h, src }; } catch (e) { busy = busy || !!e.busy; console.warn("basins: HU12 copy", src, e); }
    }
    if (off) {
      try { return await wbd(true); } catch (e) { why = e.message || String(e); busy = busy || !!e.busy; hyDown(["wbd"], e); }
    }
    throw new Error(`The National Map's watershed server did not answer${why ? ` (${why})` : ""}, nor its copies on Esri's Living Atlas and the USGS water data server${busy ? "; try again in 2 minutes" : ""}`);
  }
  const FL_FIELDS = "nhdplusid,gnis_name,streamorde,hydroseq,dnhydroseq,dnminorhyd,qincrama,qama,areasqkm,totdasqkm,ftype";
  /* the NHDPlus HR flowlines and sinks inside the HU12, then their catchments by id (500 ids a request); each answer
     must start within 15 s (the catchments' 20 s) and is asked once, else NHDPlus V2 is read (netIn) */
  async function hrIn(hu) {
    const geo = { geometry: JSON.stringify({ rings: hu.rings, spatialReference: { wkid: 4326 } }), geometryType: "esriGeometryPolygon", inSR: 4326, outSR: 4326, spatialRel: "esriSpatialRelIntersects" };
    const [fl, sk] = await Promise.all([
      arcAll(`${HR}/3/query`, { ...geo, outFields: FL_FIELDS, returnGeometry: true, maxAllowableOffset: 0.0001, geometryPrecision: 5 }, 15000, true),
      arcAll(`${HR}/1/query`, { ...geo, outFields: "nhdplusid,purpcode", returnGeometry: false }, 15000, true),
    ]);
    const ids = [...new Set([...fl, ...sk].map(f => Math.round(f.attributes.nhdplusid)).filter(Number.isFinite))], parts = [];
    for (let i = 0; i < ids.length; i += 500) parts.push(ids.slice(i, i + 500));
    const cats = (await Promise.all(parts.map(p => arcAll(`${HR}/10/query`, { where: `nhdplusid in (${p.join(",")})`, outFields: "nhdplusid,areasqkm", returnGeometry: true, outSR: 4326, maxAllowableOffset: 0.0002, geometryPrecision: 5 }, 20000, true)))).flat();
    return { fl, sk, cats };
  }
  /* NHDPlus V2 (1:100,000) from the USGS water data server when NHDPlus HR does not answer, in HR's shape so that
     network() and the card read either. The catchments over the HU12's box, kept when they reach into the HU12 (V2's
     are larger and do not follow its edge); the flowlines in the box, and a kept catchment's flowline outside it by
     COMID (sinks have negative ids). V2 gives each flowline's mean annual flow from EROM step A (QA_MA, the same
     McCabe-Wolock model as HR's), not the catchment's own part (HR's qincrama): that is QA_MA less the QA_MA of the
     flowlines that flow into it, asked by their dnhydroseq for each flowline that starts outside the box. */
  const FL2 = "comid,gnis_name,streamorde,hydroseq,dnhydroseq,dnminorhyd,uphydroseq,qa_ma,areasqkm,totdasqkm,ftype";
  // an OGC API collection's features, 1,000 a page (the server's most)
  async function fabAll(coll, params, pages = 10) {
    let out = [];
    for (let page = 0; page < pages; page++) {
      const fs = (await fetchJSON(`${FAB}/${coll}/items?${new URLSearchParams({ f: "json", limit: 1000, ...params, ...(page ? { offset: out.length } : {}) })}`, {}, 30000)).features || [];
      out = out.concat(fs);
      if (fs.length < 1000) break;
    }
    return out;
  }
  /* an NHDPlus V2 table's features, from the OGC API (USGS retired the GeoServer that was read first until v=147).
     sel: { bbox } or { field, ids } (whole numbers); props: the fields; geom: with the geometry */
  async function v2Get(coll, sel, props, geom = true, pages = 10) {
    const list = sel.ids && `${sel.field} IN (${[...new Set(sel.ids.map(x => Math.round(x)))].join(",")})`;
    return fabAll(coll, { properties: props, ...(sel.bbox ? { bbox: sel.bbox } : { filter: list, "filter-lang": "cql2-text" }), ...(geom ? {} : { skipGeometry: true }) }, pages);
  }
  const paths = g => (!g ? [] : g.type === "MultiLineString" ? g.coordinates : g.type === "LineString" ? [g.coordinates] : []);
  async function v2In(hu) {
    const [x0, y0, x1, y1] = bboxOf(hu.rings), bbox = [x0, y0, x1, y1].map(v => v.toFixed(6)).join(",");
    const [fl0, cs] = await Promise.all([v2Get("nhdflowline_network", { bbox }, FL2), v2Get("catchmentsp", { bbox }, "featureid,areasqkm")]);
    const hs = sample(hu.rings), reach = r => inRings(...centroid(r), hu.rings) || sample(r).some(p => inRings(p[0], p[1], hu.rings)) || hs.some(p => inRings(p[0], p[1], r));
    const cats = cs.map(c => ({ attributes: { nhdplusid: num((c.properties || {}).featureid), areasqkm: num((c.properties || {}).areasqkm) }, geometry: { rings: c.geometry ? esriRings(c.geometry) : [] } }))
      .filter(c => ok(c.attributes.nhdplusid) && c.geometry.rings.length && reach(c.geometry.rings));
    const by = new Map(fl0.map(f => [Math.round(f.properties.comid), f]));
    const miss = cats.map(c => Math.round(c.attributes.nhdplusid)).filter(id => id > 0 && !by.has(id));
    if (miss.length) (await v2Get("nhdflowline_network", { field: "comid", ids: miss }, FL2)).forEach(f => by.set(Math.round(f.properties.comid), f));
    const fl = [...by.values()].map(f => f.properties), geo = new Map([...by].map(([id, f]) => [id, paths(f.geometry)]));
    // a flowline whose upstream end is outside the box, or whose upstream main stem was not read: its inflows are asked
    const seq = new Set(fl.map(p => p.hydroseq)), outside = p => { const s = ((geo.get(Math.round(p.comid)) || [])[0] || [])[0]; return !s || s[0] < x0 || s[0] > x1 || s[1] < y0 || s[1] > y1; };
    const need = fl.filter(p => p.uphydroseq > 0 && (!seq.has(p.uphydroseq) || outside(p))).map(p => p.hydroseq);
    const ins = need.length ? (await v2Get("nhdflowline_network", { field: "dnhydroseq", ids: need }, "comid,hydroseq,dnhydroseq,qa_ma", false)).map(f => f.properties) : [];
    const into = new Map(), seen = new Set();
    [...fl, ...ins].forEach(p => { if (seen.has(p.comid)) return; seen.add(p.comid); if (p.dnhydroseq > 0) { if (!into.has(p.dnhydroseq)) into.set(p.dnhydroseq, []); into.get(p.dnhydroseq).push(p); } });
    // the catchment's own flow (cfs); a rounding step below 0 is 0, a larger one (a split channel) unknown
    const q0 = v => (ok(num(v)) && num(v) >= 0 ? num(v) : null);
    const own = p => { const q = q0(p.qa_ma), up = into.get(p.hydroseq) || []; if (!ok(q) || !up.every(u => ok(q0(u.qa_ma)))) return null; const d = q - up.reduce((s, u) => s + q0(u.qa_ma), 0); return d >= -0.01 ? Math.max(0, d) : null; };
    const kept = new Set(cats.map(c => Math.round(c.attributes.nhdplusid)));
    return { v2: true, sk: [], cats, fl: fl.filter(p => kept.has(Math.round(p.comid))).map(p => ({ attributes: { nhdplusid: Math.round(p.comid), gnis_name: String(p.gnis_name || "").trim(), streamorde: p.streamorde,
      hydroseq: p.hydroseq, dnhydroseq: p.dnhydroseq, dnminorhyd: p.dnminorhyd, qincrama: own(p), qama: q0(p.qa_ma), areasqkm: p.areasqkm, totdasqkm: p.totdasqkm, ftype: p.ftype }, geometry: { paths: geo.get(Math.round(p.comid)) || [] } })) };
  }
  /* the stream network inside the HU12: NHDPlus HR, else NHDPlus V2; to() tells the card when it turns to V2. HR passed
     over for an earlier failure is asked after all when V2 fails too. */
  async function netIn(hu, to) {
    const off = hyOff("hr");
    if (!off) {
      try { const r = await hrIn(hu); hyUp("hr"); return r; }
      catch (e) { if (hyDown(["hr"], e)) hyRecheck(true); }
    } else hyRecheck(false);
    if (to) to();
    try { return await v2In(hu); } catch (e) { if (!off) throw e; console.warn("basins: NHDPlus V2", e); }
    const r = await hrIn(hu);
    hyUp("hr");
    return r;
  }
  /* each catchment's EROM runoff, the one at the point, those upstream of it inside the HU12, and the HU12's mean */
  function network(hr, hu, lat, lon) {
    const F = new Map(hr.fl.map(f => [Math.round(f.attributes.nhdplusid), f.attributes]));
    const cats = hr.cats.filter(c => c.geometry && c.geometry.rings).map(c => {
      const id = Math.round(c.attributes.nhdplusid), a = F.get(id) || null, area = num(c.attributes.areasqkm), q = a ? num(a.qincrama) : null;
      return { id, area, a, q, mm: ok(q) && q >= 0 && area > 0 ? (893.6 * q) / area : null, rings: c.geometry.rings, sink: !a, inHu: inRings(...centroid(c.geometry.rings), hu.rings) };
    });
    const here = cats.find(c => inRings(lon, lat, c.rings)) || null;
    // upstream: every flowline whose main or minor downstream path leads to the point's flowline, inside what was loaded
    const up = new Set();
    if (here && here.a) {
      const by = new Map();
      hr.fl.forEach(f => [f.attributes.dnhydroseq, f.attributes.dnminorhyd].forEach(d => { if (d) { if (!by.has(d)) by.set(d, []); by.get(d).push(f.attributes); } }));
      const todo = [here.a.hydroseq], seen = new Set(todo);
      while (todo.length) (by.get(todo.pop()) || []).forEach(a => { if (!seen.has(a.hydroseq)) { seen.add(a.hydroseq); todo.push(a.hydroseq); up.add(Math.round(a.nhdplusid)); } });
    }
    cats.forEach(c => { c.here = c === here; c.up = up.has(c.id); });
    const run = cats.filter(c => c.inHu && ok(c.mm)), sinks = cats.filter(c => c.inHu && c.sink), upc = cats.filter(c => c.up);
    const sum = (a, k) => a.reduce((s, c) => s + (c[k] || 0), 0);
    /* the upstream catchments, the point's with them, are counted whole: upOut of them have their centre outside the HU12
       (V2's do not follow its edge, nor an HR neighbour's along it), so their area can pass the HU12's */
    return { v2: !!hr.v2, cats, here, flows: hr.fl, nIn: cats.filter(c => c.inHu).length, nRun: run.length, runKm2: sum(run, "area"), huMm: sum(run, "area") ? (893.6 * sum(run, "q")) / sum(run, "area") : null,
      sinkKm2: sum(sinks, "area"), nSink: sinks.length, upN: upc.length, upKm2: sum(upc, "area") + (here ? here.area : 0), upOut: [here, ...upc].filter(c => c && !c.inHu).length,
      upMm: here && ok(here.mm) ? (893.6 * (sum(upc.filter(c => ok(c.q)), "q") + here.q)) / (sum(upc.filter(c => ok(c.q)), "area") + here.area) : null };
  }

  /* the soil survey inside the HU12: SDA intersects the polygon with the map units on its server and sums each map unit's
     area there; every component with its share, hydrologic group, slope, USLE slope length, T and surface-horizon K. When
     SDA does not answer, the same from this app's backup copy of the survey (js/soil.js backupIn): its 30 m cells counted
     inside the HU12; the list then carries .backup ({ res, cover }) for the cards' caution */
  async function soilsIn(hu, st) {
    let rows, backup = null;
    try {
      rows = await SM.sda(`WITH a AS (SELECT geometry::STGeomFromText('${wkt(hu.rings)}', 4326).MakeValid() AS g),
      m AS (SELECT P.mukey, SUM(P.mupolygongeo.STIntersection(a.g).STArea()) AS ar FROM mupolygon P, a WHERE P.mupolygongeo.STIntersects(a.g) = 1 GROUP BY P.mukey)
      SELECT m.mukey, m.ar, mu.musym, mu.muname, c.cokey, c.compname, c.comppct_r, c.compkind, c.majcompflag, c.hydgrp, c.slope_r, c.slopelenusle_r, c.tfact, h.kwfact, h.kffact
      FROM m JOIN mapunit mu ON mu.mukey = m.mukey JOIN component c ON c.mukey = m.mukey LEFT JOIN chorizon h ON h.cokey = c.cokey AND h.hzdept_r = 0
      ORDER BY m.ar DESC, c.comppct_r DESC`);
    } catch (e) {
      const b = await soilsBackup(hu, st).catch(err => { console.warn("basins: the soil survey's backup copy", err); return undefined; });
      if (!b) throw e;
      ({ rows, backup } = b);
    }
    const tot = [...new Map(rows.map(r => [r.mukey, num(r.ar) || 0])).values()].reduce((s, v) => s + v, 0), seen = new Set();
    const out = rows.filter(r => !seen.has(r.cokey) && seen.add(r.cokey)).map(r => {
      const kw = num(r.kwfact), kf = num(r.kffact), s = num(r.slope_r), lam = num(r.slopelenusle_r), g = String(r.hydgrp || "").split("/").pop().trim().charAt(0).toUpperCase();
      const L0 = ls(s, lam);
      return { mukey: r.mukey, sym: r.musym, mu: r.muname, muShare: tot ? (num(r.ar) || 0) / tot : 0, name: r.compname, pct: num(r.comppct_r), kind: r.compkind, major: /yes/i.test(r.majcompflag || ""),
        hsg: "ABCD".includes(g) && g ? g : null, hydgrp: r.hydgrp, K: ok(kw) ? kw : kf, kSrc: ok(kw) ? "kw" : ok(kf) ? "kf" : "", slope: s, lam, T: num(r.tfact), ...L0,
        w: (tot ? (num(r.ar) || 0) / tot : 0) * ((num(r.comppct_r) || 0) / 100) };
    });
    if (backup) out.backup = backup;
    return out;
  }
  /* the backup copy's map units in the HU12 as SDA's rows: in the states WBD lists for the HU12 and the point's; each map
     unit's area = its 30 m cells inside, the surface horizon (top at 0 cm) of each component for K */
  async function soilsBackup(hu, st) {
    if (!WG.soil || !WG.soil.backupIn) return undefined;
    const B = await WG.soil.backupIn(hu.rings, [st, ...(String(hu.states || "").match(/[A-Z]{2}/g) || [])].filter(Boolean));
    if (!B) return undefined;
    const rows = [], mapped = B.units.reduce((s, u) => s + u.cells, 0);
    B.units.filter(u => u.rec).sort((a, b) => b.cells - a.cells).forEach(u => {
      const r = u.rec, mu = r.mu || {}, ar = u.cells * B.res * B.res;
      (r.comps || []).forEach(c => {
        const h = (r.hz || []).find(z => z.cokey === c.cokey && num(z.hzdept_r) === 0);
        rows.push({ mukey: String(u.mukey), ar, musym: mu.musym, muname: mu.muname, cokey: c.cokey, compname: c.compname, comppct_r: c.comppct_r, compkind: c.compkind, majcompflag: c.majcompflag,
          hydgrp: c.hydgrp, slope_r: c.slope_r, slopelenusle_r: c.slopelenusle_r, tfact: c.tfact, kwfact: h ? h.kwfact : null, kffact: h ? h.kffact : null });
      });
    });
    return { rows, backup: { res: B.res, cover: B.cells ? Math.min(1, mapped / B.cells) : null } };
  }
  /* the caution the cards give when the HU12's soils come from the backup copy: its title in view, why 30 m and what it
     changes folded under it (a details, as What the letters mean) */
  const bkNote = S => (S && S.backup ? `<details class="bs-help"><summary>Soils from the backup copy (30 m)</summary><p class="fine">Soil Data Access did not answer, so the HU12's soils come from this app's copy of the USDA soil survey (SSURGO FY2027). Each soil's share of the HU12 is counted on a ${S.backup.res} m grid instead of the survey's own map polygons: NRCS's 10 m soil map was made coarser so that every state's copy fits on free web hosting. Small or narrow map units (strips along streams, for example) can be missed or moved by a cell, so the shares, and the K, LS, T and soil groups averaged from them, can differ a little from Soil Data Access's; each soil's own values are the survey's.${ok(S.backup.cover) && S.backup.cover < 0.98 ? ` The copy maps ${fmt(100 * S.backup.cover, 0)}% of the HU12 (the rest is water, or a state without a copy).` : ""} Soil Data Access is asked first again at the next point.</p></details>` : "");
  /* RUSLE's topographic factor from the survey's slope (%) and USLE slope length (m): McCool et al. (1987) S, and
     L = (λ / 22.13)^m with Wischmeier & Smith's m by slope class */
  function ls(s, lam) {
    if (!ok(s) || !ok(lam) || lam <= 0) return { L: null, S: null, LS: null };
    const sin = Math.sin(Math.atan(s / 100)), S = s < 9 ? 10.8 * sin + 0.03 : 16.8 * sin - 0.5, m = s < 1 ? 0.2 : s < 3.5 ? 0.3 : s < 5 ? 0.4 : 0.5, L = (lam / 22.13) ** m;
    return { L, S, LS: L * S, m };
  }
  // the component-weighted mean of a value over the components that have it, and the share of the HU12 they cover
  function wmean(comps, f) {
    let s = 0, w = 0, all = 0;
    comps.forEach(c => { all += c.w; const v = f(c); if (ok(v) && c.w > 0) { s += v * c.w; w += c.w; } });
    return { v: w ? s / w : null, cover: all ? w / all : 0 };
  }

  /* the point's NHDPlus V2 COMID (USGS NLDI, the reach nearest the point) */
  async function comidAt(lat, lon) {
    const j = await fetchJSON(`${NLDI}/comid/position?coords=${encodeURIComponent(`POINT(${lon.toFixed(5)} ${lat.toFixed(5)})`)}`, {}, 30000);
    const p = ((j.features || [])[0] || {}).properties || {};
    const c = num(p.comid !== undefined ? p.comid : p.identifier);
    if (!ok(c)) throw new Error("NLDI found no NHDPlus V2 reach here");
    return c;
  }
  /* R per COMID: data/states/XX/rfactor.json (tools/build_basins.py). COMIDs sorted, the first and the steps between
     them; q = round(100 ln R), the first and the changes, zigzag-coded. Base 32, high digits first: a digit that ends a
     number is one of 0-9a-v, one before it of A-Z!#$%&* */
  const FIN = "0123456789abcdefghijklmnopqrstuv", CON = "ABCDEFGHIJKLMNOPQRSTUVWXYZ!#$%&*", DIG = new Int16Array(128).fill(-1);
  [...FIN].forEach((ch, i) => { DIG[ch.charCodeAt(0)] = i; });
  [...CON].forEach((ch, i) => { DIG[ch.charCodeAt(0)] = 32 + i; });
  function unb32(s, n) {
    const out = new Float64Array(n);
    let v = 0, k = 0;
    for (let i = 0; i < s.length && k < n; i++) { const d = DIG[s.charCodeAt(i)]; if (d >= 32) v = v * 32 + d - 32; else if (d >= 0) { out[k++] = v * 32 + d; v = 0; } }
    return out;
  }
  const rFiles = new Map();
  const rFile = st => {
    if (!rFiles.has(st)) rFiles.set(st, fetchJSON(`data/states/${st}/rfactor.json?v=${V}`, {}, 30000).then(j => {
      const n = j.n, ids = new Float64Array(n), q = new Float64Array(n), dc = unb32(j.c, n - 1), dq = unb32(j.q, n);
      ids[0] = j.c0;
      for (let i = 1; i < n; i++) ids[i] = ids[i - 1] + dc[i - 1];
      for (let i = 0, z = 0; i < n; i++) { const d = dq[i] % 2 ? -(dq[i] + 1) / 2 : dq[i] / 2; z = i ? z + d : d; q[i] = z; }
      return { ids, q, src: j.src };
    }, e => { rFiles.delete(st); throw e; }));
    return rFiles.get(st);
  };
  // StreamCat lists no COMID under DC, so no DC file is built (asking for it would only log a 404): its neighbours' files hold its catchments
  const R_IN = { DC: ["MD", "VA"] };
  async function rAt(st, comid) {
    for (const s of R_IN[st] || [st]) {
      const f = await rFile(s).catch(() => null);
      if (!f) continue;
      let a = 0, b = f.ids.length - 1;
      while (a <= b) { const m = (a + b) >> 1; if (f.ids[m] === comid) return { R: Math.exp(f.q[m] / 100), st: s }; if (f.ids[m] < comid) a = m + 1; else b = m - 1; }
    }
    return null;
  }
  /* R where the point's own catchment has none: a sink's catchment (the playas of the High Plains: NLDI finds no
     flowline there and RF7100 has no value), or NLDI not answering. The V2 catchments around the point from the USGS
     water data server (about 10 km, then 30 km), nearest first: the first with an RF7100 value. R changes slowly over
     such distances (the isoerodent maps' lines are tens of km apart). Up to 5 pages of 1,000 (a 30 km box can hold
     more than 1,000 V2 catchments where they are small, and the server's order is not by distance); a page past the
     first is asked only when the one before is full. */
  async function rNear(st, lat, lon) {
    const kx = Math.cos((lat * Math.PI) / 180), far = rings => Math.min(...rings.flat().map(([x, y]) => Math.hypot((x - lon) * kx, y - lat)));
    for (const d of [0.1, 0.3]) {
      const cs = await v2Get("catchmentsp", { bbox: [lon - d, lat - d, lon + d, lat + d].map(v => v.toFixed(5)).join(",") }, "featureid", true, 5);
      const near = cs.map(c => ({ id: Math.round(num((c.properties || {}).featureid)), d: c.geometry ? far(esriRings(c.geometry)) : Infinity })).filter(c => c.id > 0).sort((a, b) => a.d - b.d);
      for (const c of near) { const r = await rAt(st, c.id); if (r) return { ...r, comid: c.id, km: c.d * 111.2 }; }
    }
    return null;
  }
  /* NOAA Atlas 14 24-hour depths (mm) at the point from data/states/XX/atlas14.json: the 0.05° cell, or the nearest of its
     neighbours with a value (a point at the state's edge). Only the states in A14 have the file (tools/build_basins.py
     atlas14 all: Volumes 1, 2, 6, 8-12, every state but Oregon and Washington): elsewhere nothing is asked, as a missing
     file would log a 404 at every point. */
  const A14 = new Set(["AL", "AR", "AZ", "CA", "CO", "CT", "DC", "DE", "FL", "GA", "IA", "ID", "IL", "IN", "KS", "KY", "LA", "MA", "MD", "ME", "MI", "MN", "MO", "MS", "MT", "NC", "ND", "NE", "NH", "NJ", "NM", "NV", "NY", "OH", "OK", "PA", "RI", "SC", "SD", "TN", "TX", "UT", "VA", "VT", "WI", "WV", "WY"]);
  const a14Files = new Map();
  const a14File = st => { if (!a14Files.has(st)) a14Files.set(st, fetchJSON(`data/states/${st}/atlas14.json?v=${V}`, {}, 20000).catch(() => null)); return a14Files.get(st); };
  function a14At(j, lat, lon) {
    const at = (k, r, c) => { const row = (j.p[k] || [])[r]; if (!row || !row.length || c < row[0] || c > row[0] + row.length - 2) return null; let v = row[1]; for (let i = 2; i <= c - row[0] + 1; i++) v += row[i]; return v; };
    const c0 = Math.round((lon - j.x0) / j.d), r0 = Math.round((lat - j.y0) / j.d);
    for (const [dr, dc] of [[0, 0], [0, 1], [0, -1], [1, 0], [-1, 0], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const v = Object.fromEntries(Object.keys(j.p).map(k => [k, at(k, r0 + dr, c0 + dc)]));
      if (Object.values(v).every(ok)) return v;
    }
    return null;
  }

  /* ---------- the methods' tables ---------- */
  // TR-55 Table 2-2 curve numbers for each NLCD 2021 class, hydrologic soil groups A-D; open water and ice are left out;
  // wetlands, which the table lacks, take 78 for every group (an assumed value, labelled so)
  const CN = { 21: [49, 69, 79, 84], 22: [61, 75, 83, 87], 23: [77, 85, 90, 92], 24: [89, 92, 94, 95], 31: [77, 86, 91, 94], 41: [36, 60, 73, 79], 42: [36, 60, 73, 79], 43: [36, 60, 73, 79],
    52: [35, 56, 70, 77], 71: [49, 69, 79, 84], 81: [39, 61, 74, 80], 82: [67, 78, 85, 89], 90: [78, 78, 78, 78], 95: [78, 78, 78, 78] };
  const CN_AS = { 21: "open space, fair", 22: "residential, 1/4 ac lots (38% impervious)", 23: "residential, 1/8 ac lots (65%)", 24: "commercial (85%)", 31: "fallow, bare soil", 41: "woods, fair", 42: "woods, fair", 43: "woods, fair",
    52: "brush, fair", 71: "pasture or range, fair", 81: "pasture, good", 82: "row crops, straight row, good", 90: "wetland: not in TR-55, 78 assumed", 95: "wetland: not in TR-55, 78 assumed" };
  // RUSLE cover factor C by NLCD class: mid values of the literature ranges (cropland's is the user's, 0.24 by default)
  const C_OF = { 21: 0.005, 22: 0.003, 23: 0.001, 24: 0, 31: 0.45, 41: 0.003, 42: 0.003, 43: 0.003, 52: 0.025, 71: 0.03, 81: 0.035, 82: null, 90: 0.003, 95: 0.003 };
  const C_RANGE = { 21: "0.003–0.01", 22: "about 0", 23: "about 0", 24: "0", 31: "0.3–0.6", 41: "0.001–0.005", 42: "0.001–0.005", 43: "0.001–0.005", 52: "0.01–0.04", 71: "0.01–0.05", 81: "0.02–0.05", 82: "0.2–0.3 (yours)", 90: "about 0.003", 95: "about 0.003" };
  const HSG = ["A", "B", "C", "D"];
  // SCS runoff (mm) of a P mm storm on a CN: S = 25400/CN - 254, Ia = 0.2 S
  const scsQ = (P, cn) => { const S = 25400 / cn - 254, Ia = 0.2 * S; return P > Ia ? (P - Ia) ** 2 / (P - Ia + S) : 0; };
  // mean annual runoff classes (mm/yr) of the catchments on the map
  const RUN = { lims: [10, 25, 50, 100, 200, 400, 800], colors: ["#ffffd9", "#edf8b1", "#c7e9b4", "#7fcdbb", "#41b6c4", "#1d91c0", "#225ea8", "#0c2c84"],
    labels: ["< 10", "10–25", "25–50", "50–100", "100–200", "200–400", "400–800", "≥ 800"] };
  const runColor = v => (ok(v) ? RUN.colors[RUN.lims.filter(l => v >= l).length] : "#bdbdbd");

  /* the support practice factor P: the ratio of soil loss with the practice to that of farming straight up and down the
     slope. Contour farming by slope, with the longest slope it holds for (Wischmeier & Smith 1978, USDA Agriculture
     Handbook 537, Table 13: contours stop working on steep slopes, so P rises again above 8% and is 1 above 25%; on a
     slope longer than the limit, rows overtop and P is taken as 1). Contour strip cropping (Table 14, a 4-year rotation of
     row crop, small grain and 2 years of meadow): half of contouring, with twice its slope-length limits. Contour-farmed
     terraces with closed outlets: the contouring P by slope, its limit checked against the terrace spacing (the slope
     length the terraces leave), times the terrace sediment-delivery subfactor by spacing of Foster & Highfill (1983), as
     RUSLE uses it (AH 703, chapter 6): the soil that settles in the terrace channels is credited. AH 537's own Table 15
     is by slope only, so the spacing values are not from it. */
  const P_CONTOUR = [[2.5, 0.6, 400], [5.5, 0.5, 300], [8.5, 0.5, 200], [12.5, 0.6, 120], [16.5, 0.7, 80], [20.5, 0.8, 60], [25.5, 0.9, 50], [Infinity, 1, Infinity]];
  // ft: the slope length the practice is judged by (null: not known, no limit applied); strips hold for twice the length
  const pContour = (s, ft, k = 1) => { if (!ok(s)) return null; const r = P_CONTOUR.find(x => s < x[0]); return ok(ft) && ft > r[2] * k ? 1 : r[1]; };
  const pStrip = (s, ft) => { const p = pContour(s, ft, 2); return ok(p) ? (p >= 1 ? 1 : p / 2) : null; };
  // terraces: the widest spacing of the class (ft) and Foster & Highfill's subfactor for closed outlets
  const P_TERR = { t110: [110, 0.5], t140: [140, 0.6], t180: [180, 0.7], t225: [225, 0.8], t300: [300, 0.9] };
  /* [key, name, the P range it gives]: P is a fraction, soil lost with the practice ÷ soil lost farming up and down the
     slope, so 1 saves nothing and 0.5 halves the loss; the range is contouring's 0.5-0.9 (1 on slopes over 25%) times the
     strip or terrace subfactor */
  const terr = (k, from, to) => [k, `Terraces ${from}${to} ft apart`, `P ${(0.5 * P_TERR[k][1]).toFixed(2)}–${(0.9 * P_TERR[k][1]).toFixed(2)} (contour × ${P_TERR[k][1]})`];
  const PRACTICES = [["none", "None: farmed up and down the slope", "P 1, no saving"], ["contour", "Contour farming", "P 0.5–0.9 by slope"], ["strip", "Contour strip cropping", "P 0.25–0.45 by slope"],
    terr("t110", "under ", 110), terr("t140", "110–", 140), terr("t180", "140–", 180), terr("t225", "180–", 225), terr("t300", "225–", 300), ["own", "Your own P", "any value from 0.01 to 1"]];
  const P_SCALE = "P is a fraction from 0 to 1: the soil lost with the practice ÷ the soil lost when farmed up and down the slope. 1 = no saving; 0.85 = 15% less soil loss; 0.5 = half; 0.25 = a quarter. It is never above 1 (1.5 or 100 are not P values) and never 0.";

  /* the user's choices, kept on this device: the storm, cropland's C, the support practice and its own P */
  const pick = { storm: "2", cropC: 0.24, P: 1, ...(WG.util.cache.get("basins") || {}) };
  if (!["2", "10", "100", "own"].includes(pick.storm)) pick.storm = "2";
  if (!ok(pick.cropC) || pick.cropC <= 0 || pick.cropC > 1) pick.cropC = 0.24;
  if (!ok(pick.P) || pick.P <= 0 || pick.P > 1) pick.P = 1; // as the box: above 0 (a P of 0 kept by an older version would claim no soil loss at all)
  if (!PRACTICES.some(p => p[0] === pick.pm)) pick.pm = pick.P === 1 ? "none" : "own"; // a P typed before the practices were offered stays
  const keep = () => WG.util.cache.set("basins", { storm: pick.storm === "own" ? "2" : pick.storm, cropC: pick.cropC, P: pick.P, pm: pick.pm });
  /* a soil component's P on cropland under the practice chosen (null: no slope to choose it by); contouring and strips are
     judged by the component's USLE slope length (m, to ft), terraces by their spacing */
  const pOf = (c, pm = pick.pm) => {
    const ft = ok(c.lam) ? c.lam * 3.2808 : null, t = P_TERR[pm];
    if (pm === "own") return pick.P;
    if (pm === "none") return 1;
    if (t) { const p = pContour(c.slope, t[0]); return ok(p) ? p * t[1] : null; }
    return pm === "strip" ? pStrip(c.slope, ft) : pContour(c.slope, ft);
  };
  /* cropland's C, like P a fraction; the ranges are rough typical ones from the handbooks, not table values, so no preset sets one */
  const C_SCALE = "C = the soil lost under your crop and tillage ÷ the soil lost from tilled bare fallow, from 0 to 1: 1 = bare tilled soil; 0.24 = 76% less; lower = more cover or residue. Typical ranges (rough): conventional-till row crops about 0.2–0.5, conservation or mulch tillage about 0.1–0.25, no-till about 0.02–0.15, small grain about 0.05–0.2, hay or meadow under about 0.02. Your rotation, yields and residue change it: NRCS RUSLE2 gives exact values for a field.";
  const cNote = c => `C ${fmt(c, 2)}: ${fmt(100 * (1 - c), 0)}% less than bare tilled soil`;
  const R_SCALE = "higher = more erosive rain; the US yearly R runs from under 50 in the dry West to about 300–700 along the Gulf Coast (USDA AH 703); this point's value is USGS RF7100's";
  const pName = () => (PRACTICES.find(p => p[0] === pick.pm) || PRACTICES[0])[1];
  // the practice's P over this HU12's soils (K × LS-weighted, as drawRusle takes it), and the share of soil loss it saves
  const pHere = pm => { if (!M || !M.soils) return null; const a = wmean(M.soils, c => (ok(c.K) && ok(c.LS) && ok(pOf(c, pm)) ? c.K * c.LS * pOf(c, pm) : null)), b = wmean(M.soils, c => (ok(c.K) && ok(c.LS) ? c.K * c.LS : null)); return ok(a.v) && b.v ? a.v / b.v : null; };
  const saves = P => (P >= 0.995 ? "no saving" : `${fmt(100 * (1 - P), 0)}% less soil loss`);
  const pLabel = ([k, n, r]) => { const h = k === "own" ? pick.P : k === "none" ? null : pHere(k); return `${n} · ${r}${ok(h) ? ` · ${k === "own" ? "now" : "here"} P ${fmt(h, 2)}, ${saves(h)}` : ""}`; };
  // the list's labels follow the soils once they are in (the controls are drawn before)
  const relabel = () => { const s = M && M.el && M.el.querySelector('select[data-bs="pm"]'); if (s) [...s.options].forEach((o, i) => { o.textContent = pLabel(PRACTICES[i]); }); };

  /* ---------- the map overlay: the HU12, its catchments by runoff, its flowlines and the upstream outline ----------
     on the map while the Soil maps theme is on and the point is the same; off when the theme changes (back when it
     returns, the tab is not drawn again), gone with a new point */
  let shown = null, timer = null;
  // on the map only while it is what you are looking at: the Basin tab open, or Watersheds or Streams the layer on the map;
  // pH, land cover or another tab or theme clears it (it comes back on the Basin tab without being read again)
  const wantOn = () => {
    if (WG.state.theme !== "soilmaps") return false;
    const b = document.querySelector(".tabs button.active");
    if (b && b.dataset.tab === "soilbasin") return true;
    return ((WG.soilmaps && WG.soilmaps.layers) || []).some(x => (x.key === "wbd" || x.key === "flow") && x.layer && WG.map.hasLayer(x.layer));
  };
  function sync() {
    if (!shown) return;
    const m = WG.map;
    if (!WG.state.site || WG.state.token !== shown.tok) { m.removeLayer(shown.g); shown = null; clearInterval(timer); timer = null; return; }
    const want = wantOn();
    if (want !== m.hasLayer(shown.g)) { if (want) shown.g.addTo(m); else m.removeLayer(shown.g); }
  }
  function overlay(M) {
    if (shown && shown.tok !== M.tok) { WG.map.removeLayer(shown.g); shown = null; }
    if (!shown) { shown = { tok: M.tok, g: L.layerGroup(), cv: L.canvas({ padding: 0.3 }) }; if (wantOn()) shown.g.addTo(WG.map); } // the Overview draws this tab out of sight: no flash
    if (!timer) timer = setInterval(sync, 500);
    const g = shown.g, cv = shown.cv;
    g.clearLayers();
    if (M.net) {
      M.net.cats.forEach(c => L.polygon(ll(c.rings), { renderer: cv, color: c.here ? "#d7301f" : c.up ? "#e6550d" : "#4d4d4d", weight: c.here ? 3 : c.up ? 1.8 : 0.5, opacity: 0.9,
        fillColor: c.sink ? "#d9d9d9" : runColor(c.mm), fillOpacity: c.inHu ? 0.6 : 0.25, dashArray: c.sink ? "3 3" : null })
        .bindTooltip(`${c.here ? "<b>The point's catchment</b><br>" : c.up ? "Upstream of the point<br>" : ""}${c.a && c.a.gnis_name ? `${esc(c.a.gnis_name)}<br>` : ""}${netName(M.net)} catchment ${c.id}<br>${fmt(c.area, 2)} km² · ${c.sink ? "drains to a sink: no EROM runoff" : `runoff ${fmt(c.mm, 1)} mm/yr (model)`}`, { sticky: true })
        .addTo(g));
      M.net.flows.forEach(f => { const o = num(f.attributes.streamorde) || 1, s = ORD.find(x => o <= x[0]) || ORD[3]; if (f.geometry && f.geometry.paths) L.polyline(ll(f.geometry.paths), { renderer: cv, color: s[1], weight: s[2] * 1.6, opacity: 0.95, interactive: false }).addTo(g); });
    }
    if (M.nldi) L.geoJSON(M.nldi, { renderer: cv, style: { color: "#111", weight: 2, dashArray: "6 4", fill: false }, interactive: false }).addTo(g);
    L.polygon(ll(M.hu.rings), { renderer: cv, color: "#3f007d", weight: 3, fill: false, interactive: false }).addTo(g);
  }

  /* ---------- the tab's part ---------- */
  let M = null; // what the part shows now: its data and its own live()
  const T = () => SM.tables();
  const box = id => (M && M.live() ? M.el.querySelector(`#${id}`) : null);
  // a value in words (a land cover, "sink", a HUC) smaller than a number: class txt (2026-12-22)
  const words = v => { const t = String(v).replace(/<small[\s\S]*?<\/small>/g, "").replace(/<[^>]*>/g, "").trim(); return t.length > 2 && /^[A-Za-z]/.test(t); };
  const kv = items => `<div class="wx-kv">${items.filter(Boolean).map(([k, v, s]) => `<div><span>${k}</span><b${words(v) ? ' class="txt"' : ""}>${v}</b><span>${s || ""}</span></div>`).join("")}</div>`;
  const P_U = v => UN.fmt("precip", v), small = u => ` <small>${esc(u)}</small>`;
  const t2 = v => (ok(v) ? +v.toFixed(3) : null);

  // the HU12 and its catchments
  function drawNet() {
    const x = box("bsNet");
    if (!x) return;
    const N = M.net, hu = M.hu, h = N && N.here;
    if (M.err.net) { x.innerHTML = `<p class="fine">Could not read the stream network (NHDPlus HR, nor NHDPlus V2 on the USGS water data server): ${esc(M.err.net.message || String(M.err.net))}. <button type="button" class="wx-retry" data-wx-retry title="Reload this part" aria-label="Reload this part"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/></svg></button></p>`; return; }
    if (!N) { x.innerHTML = `<p class="fine">${M.v2try ? "The National Map's NHDPlus HR did not answer: reading NHDPlus V2 (1:100,000) from the USGS water data server (usually 5 to 15 s, at times 30 or more)…" : "Reading the NHDPlus HR flowlines and catchments inside the HU12 (about 5 s; NHDPlus V2 is read instead if the flowlines have not begun to answer in 15 s, or the catchments, asked next, in 20 s)…"}</p>`; return; }
    const ha = h && h.a, legend = `<div class="bs-leg">${RUN.colors.map((c, i) => `<span><i style="background:${c}"></i>${RUN.labels[i]}</span>`).join("")}<span><i class="sink"></i>drains to a sink</span><span><i class="here"></i>the point's catchment</span><span><i class="up"></i>upstream</span></div>`;
    x.innerHTML = `${kv([
      ["HU12 mean annual runoff", ok(N.huMm) ? `${fmt(N.huMm, 1)}${small("mm/yr")}` : "—", ok(N.huMm) ? `${P_U(N.huMm)}/yr over ${fmt(N.runKm2, 1)} km² that drain to streams` : "no EROM runoff"],
      ["The point's catchment", h ? (h.sink ? "sink" : `${fmt(h.mm, 1)}${small("mm/yr")}`) : "—", h ? `${fmt(h.area, 2)} km²${ha && ha.gnis_name ? ` · ${esc(ha.gnis_name)}` : ""}` : "the point is in no catchment read"],
      ha && ["Mean annual flow here", `${fmt(num(ha.qama), num(ha.qama) < 10 ? 2 : 1)}${small("cfs")}`, `${fmt(num(ha.qama) * 0.0283168, 3)} m³/s · drainage area ${fmt(num(ha.totdasqkm), 1)} km²`],
      h && [N.upOut ? "Upstream, whole catchments" : "Upstream in this HU12", `${N.upN + 1}${small(N.upN ? "catchments" : "catchment")}`, `${fmt(N.upKm2, 1)} km²${N.upOut ? ` · ${N.upOut} with ${N.upOut === 1 ? "its" : "their"} centre outside the HU12` : ""}${ok(N.upMm) ? ` · runoff ${fmt(N.upMm, 1)} mm/yr` : ""}`],
    ])}
      ${legend}
      ${N.v2 ? `<p class="fine"><b>Stream network: NHDPlus V2</b> (medium resolution, 1:100,000, from the USGS water data server), as The National Map's NHDPlus HR (1:24,000) did not answer. V2's catchments are larger, so its values differ from HR's; HR is asked first again later.</p>` : ""}
      <p class="fine">${N.nIn} ${netName(N)} catchment${N.nIn === 1 ? "" : "s"} ${N.v2 ? `${N.nIn === 1 ? "has its" : "have their"} centre in the HU12 (V2's do not follow its edge)` : "in the HU12"}: ${N.nRun} drain${N.nRun === 1 ? "s" : ""} to the stream network (${fmt(N.runKm2, 1)} km²)${N.nSink ? `, ${N.nSink} to sinks such as playas and stock ponds${N.v2 ? " or to no stream mapped in V2" : ""} (${fmt(N.sinkKm2, 1)} km², no runoff in EROM)` : ""}; the HU12 is ${fmt(hu.km2, 1)} km². Upstream catchments are traced through the flowlines' hydrologic sequence (hydroseq) inside this HU12 only${N.upOut ? ", and counted whole, a catchment that reaches past the HU12's edge with all its area" : ""}${ha && num(ha.totdasqkm) > N.upKm2 * 1.05 ? `; the stream here also gathers water from upstream HU12s (its whole drainage area is ${fmt(num(ha.totdasqkm), 1)} km²)` : ""}.</p>
      ${M.nldiNote ? `<p class="fine" data-nofold>Drawn on the map: ${M.nldiNote}.</p>` : ""}
      <p class="linkrow"><button type="button" class="link" data-bs-act="zoom">Zoom to this watershed</button><button type="button" class="link" data-bs-act="nldi" title="USGS NLDI">${M.nldi ? "Upstream basin drawn" : "Draw the whole upstream basin"}</button><button type="button" class="link" data-sm-csv="basin_catchments">Catchments (CSV)</button>${SM.showBtn("wbd", "Watershed boundaries")}${SM.showBtn("flow", "Streams")}</p>
      <p class="fine"><b>Model values, not measured:</b> mean annual runoff generated in each catchment by ${netName(N)}'s flow estimates (EROM step A: the McCabe-Wolock monthly water-balance model, 1971–2000 climate), 893.6 × ${N.v2 ? "the catchment's own flow (its flowline's QA_MA less the QA_MA of the flowlines that flow into it, cfs)" : "qincrama (cfs)"} ÷ area (km²) = mm/yr; the HU12's is the sum over its stream catchments. Other models can differ by a factor of two here (EPA StreamCat's runoff on the NHDPlus V2 network is one); check against a stream gauge before relying on it. ${N.v2 ? `${V2_CREDIT}; catchments` : `${HR_CREDIT}; catchments read by id,`} coloured on the map.</p>`;
  }
  // the design storm and its runoff by the curve number
  function cnModel() {
    const S = M.soils, LC = M.lc, P = M.P;
    if (!S || !LC || !ok(P)) return null;
    const hs = Object.fromEntries(HSG.map(g => [g, S.filter(c => c.hsg === g).reduce((s, c) => s + c.w, 0)])), known = HSG.reduce((s, g) => s + hs[g], 0), all = S.reduce((s, c) => s + c.w, 0);
    if (!known) return { noHsg: true };
    const h = Object.fromEntries(HSG.map(g => [g, hs[g] / known]));
    const cls = WG.landcover.CLASSES.map((c, i) => ({ code: c[0], name: c[1], color: c[2], km2: LC.km2[i] })).filter(c => CN[c.code] && c.km2 > 0);
    const land = cls.reduce((s, c) => s + c.km2, 0);
    if (!land) return { noLand: true };
    cls.forEach(c => { c.share = c.km2 / land; c.cnMix = HSG.reduce((s, g, i) => s + h[g] * CN[c.code][i], 0); c.q = HSG.reduce((s, g, i) => s + h[g] * scsQ(P, CN[c.code][i]), 0); });
    const cn = cls.reduce((s, c) => s + c.share * c.cnMix, 0), q = cls.reduce((s, c) => s + c.share * c.q, 0);
    return { h, hsgCover: all ? known / all : 0, cls, land, cn, q, qAtCn: scsQ(P, cn), water: LC.km2.reduce((s, v, i) => s + (CN[WG.landcover.CLASSES[i][0]] ? 0 : v), 0) };
  }
  const storm = () => (M.a14 ? pick.storm : "own"); // without an Atlas 14 grid, the depth is typed
  const stormP = () => (storm() !== "own" ? M.a14[storm()] : M.own);
  /* the point itself: its NLCD cell (M.ptLc) and the dominant soil's hydrologic group (the survey read for the wind
     erosion, app.js state.soil; dual groups as undrained, as in the HU12), its TR-55 curve number and the storm's runoff */
  function pointCn() {
    const lc = M.ptLc, s = WG.state.soil, d = s && !s.error ? s.dominant : null, g0 = d ? String(d.hydgrp || "").split("/").pop().trim().charAt(0).toUpperCase() : "";
    const g = g0 && "ABCD".includes(g0) ? g0 : null, cls = lc && !(lc instanceof Error) ? WG.landcover.CLASSES.find(c => c[0] === lc.code) || null : null;
    const cn = cls && g && CN[cls[0]] ? CN[cls[0]][HSG.indexOf(g)] : null, q = ok(cn) && ok(M.P) ? scsQ(M.P, cn) : null;
    return { lc, cls, s, d, g, cn, q, S: ok(cn) ? 25400 / cn - 254 : null };
  }
  // the letters of each method in plain words: [symbol, name, meaning, units, where the value comes from]
  const CN_VARS = [
    ["P", "Rainfall depth", "The storm's rain in 24 hours. The 2-, 10- and 100-year storms have a 50%, 10% and 1% chance of being reached or passed in any year.", "mm or in", "NOAA Atlas 14 at the point's 0.05° cell, or typed"],
    ["CN", "Curve number", "30 to 100: how readily the land sheds rain, from its cover and its soil group, for average wetness before the storm (AMC II). Higher means more runoff.", "none", "TR-55 Table 2-2 for the NLCD 2021 class and the soil group"],
    ["HSG", "Hydrologic soil group", "A: deep sand or gravel, takes water in fast (least runoff). B: loams. C: finer soils or a slowly permeable layer. D: clays, shallow or wet soils (most runoff). A/D, B/D, C/D: drained/undrained; undrained is used.", "A–D", "SSURGO component (hydgrp)"],
    ["S", "Potential retention", "The most water the land can still take in once runoff has begun: S = 1000/CN − 10 in (25400/CN − 254 mm).", "mm or in", "from CN"],
    ["Ia", "Initial abstraction", "Rain held before any runoff starts: caught by plants, stored in hollows, soaked in. Ia = 0.2 S.", "mm or in", "from S"],
    ["Q", "Runoff depth", "The rain that runs off: Q = (P − Ia)² ÷ (P − Ia + S) when P is more than Ia, else 0.", "mm or in", "computed"],
    ["V", "Runoff volume", "Q times the land area of the HU12.", "m³ or acre-feet", "computed"]];
  const helpBox = (title, vars, extra = "") => `<details class="bs-help"><summary>${esc(title)}</summary>${SM.grid([SM.th("Symbol"), SM.th("Name"), SM.th("Meaning"), SM.th("Units"), SM.th("Value here from")],
    vars.map(v => [`<b>${esc(v[0])}</b>`, esc(v[1]), esc(v[2]), esc(v[3]), esc(v[4])]))}${extra}</details>`;
  function drawCn() {
    const x = box("bsCnOut");
    if (!x) return;
    M.P = stormP();
    /* the point first: it needs only the storm, its own cell and the survey's dominant soil */
    const pt = pointCn(), hasP = ok(M.P);
    const lcK = pt.lc === undefined ? ["…", "reading the NLCD 2021 cell"] : pt.lc instanceof Error ? ["—", "the NLCD cell could not be read"]
      : pt.cls ? [`<i class="bs-sw" style="background:${pt.cls[2]}"></i>${esc(pt.cls[1])}`, `NLCD 2021, the 30 m cell${pt.lc.src ? ` (${esc(pt.lc.src)})` : ""}`] : ["—", "no NLCD class here"];
    const gK = !pt.s ? ["…", "reading the soil survey"] : !pt.d ? ["—", "no survey soil here"]
      : pt.g ? [`${pt.g}${String(pt.d.hydgrp || "").includes("/") ? small(`${pt.d.hydgrp}, undrained`) : ""}`, `${esc(pt.d.compname)}, the dominant soil (SSURGO)`] : ["—", `${esc(pt.d.compname)}: the survey gives no group`];
    const cnK = ok(pt.cn) ? [String(pt.cn), `TR-55: ${esc(CN_AS[pt.cls[0]])}`] : ["—", pt.cls && !CN[pt.cls[0]] ? "open water or ice: no curve number" : pt.lc === undefined || !pt.s ? "waiting for the cell and the soil" : "needs a land cover and a soil group"];
    const qK = ok(pt.q) ? [P_U(pt.q), `${fmt((100 * pt.q) / M.P, 0)}% of the rain · <span title="S: the water the soil can still store once runoff starts. Ia: the rain absorbed before any runoff starts (0.2 S).">S ${P_U(pt.S)}, Ia ${P_U(0.2 * pt.S)}</span>`] : ["—", !hasP ? "choose or type the storm above" : ""];
    const here = `<h4 class="sm-h">Here, at the point</h4>${kv([["Land cover", ...lcK], ["Hydrologic soil group", ...gK], ["Curve number", ...cnK], ["Runoff", ...qK]])}`;
    const foot = `${helpBox("What the letters mean", CN_VARS)}
      <p class="fine"><b>Method:</b> SCS curve number (NRCS TR-55, 1986): Q = (P − Ia)² ÷ (P − Ia + S), S = 1000/CN − 10 in, Ia = 0.2 S, with the curve numbers of TR-55 Table 2-2 for average wetness (AMC II) for each NLCD 2021 class (wetlands, which the table lacks, 78 assumed) and soil group. At the point: its own 30 m cell and the dominant soil of its map unit. In the HU12: its classes counted in 30 m cells inside it (MRLC WCS) and the survey's groups by area; runoff is worked out for each land cover and soil group and then averaged (Q is not linear in CN), with land cover and soils taken as independent (no cell-by-cell overlay). <b>Limits:</b> an event method for one storm on average wetness, not a forecast or a yearly total; crude for cracking clays such as the Vertisols of the Blackland Prairie, and for frozen or very wet ground.</p>`;
    /* then the whole HU12 in one line: its design storm needs the shares of every class and soil group */
    const hu = () => {
      if (M.err.soils || M.err.lc) return `<p class="fine">Could not read ${esc([M.err.soils && "the soil survey (SDA)", M.err.lc && "the land cover (MRLC)"].filter(Boolean).join(" or "))}: ${esc((M.err.soils || M.err.lc).message || "")}. <button type="button" class="wx-retry" data-wx-retry title="Reload this part" aria-label="Reload this part"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/></svg></button></p>`;
      const miss = [!M.soils && "the soil survey's hydrologic groups", !M.lc && "the HU12's land cover"].filter(Boolean);
      if (miss.length) return `<p class="fine">Reading ${esc(miss.join(" and "))}…</p>`;
      if (M.a14 === undefined) return `<p class="fine">Reading the NOAA Atlas 14 depths…</p>`;
      if (!hasP) return `<p class="fine">Type the storm's 24-hour depth above (NOAA's point estimate: ${pfds()}).</p>`;
      const R = cnModel();
      if (!R || R.noHsg || R.noLand) return `<p class="fine">${R && R.noLand ? "The HU12 has no land cover with a curve number (all water)." : "The soil survey gives no hydrologic group in this HU12."}</p>`;
      const vol = (R.q / 1000) * R.land * 1e6;
      M.cn = R;
      T().basin_landcover = { title: `Land cover and curve numbers, HU12 ${M.hu.huc12} (NLCD 2021; TR-55 Table 2-2; ${fmt(M.P, 0)} mm storm)`,
        header: ["NLCD code", "NLCD class", "Share of land (%)", "Area (km2)", "TR-55 cover type", "CN A", "CN B", "CN C", "CN D", "CN for the HU12's soil groups", `Runoff Q for ${r0(M.P)} mm (mm)`, "RUSLE C", "C literature range"],
        rows: R.cls.map(c => [c.code, c.name, t2(100 * c.share), t2(c.km2), CN_AS[c.code], ...CN[c.code], t2(c.cnMix), t2(c.q), c.code === 82 ? pick.cropC : C_OF[c.code], C_RANGE[c.code]]) };
      return `<p class="bs-hu">Curve number <b>${fmt(R.cn, 1)}</b> (area-weighted, land only) · runoff <b>${P_U(R.q)}</b>, ${fmt((100 * R.q) / M.P, 0)}% of the rain · <b>${fmt(vol / 1233.48, 0)} ac-ft</b> (${fmt(vol / 1e6, 2)} million m³) from ${fmt(R.land, 1)} km² of land</p>
        ${M.soils && M.soils.backup ? `<p class="fine" data-nofold>The soil groups come from the backup copy's ${M.soils.backup.res} m grid, as Soil Data Access did not answer: see the caution under Soil loss estimation (RUSLE method).</p>` : ""}
        <p class="fine">Hydrologic soil groups in the HU12 (SSURGO, by area): ${HSG.map(g => `${g} ${fmt(100 * R.h[g], 0)}%`).join(" · ")}${R.hsgCover < 0.995 ? `; ${fmt(100 * (1 - R.hsgCover), 0)}% of the area has no group (urban land, water, pits) and is left out` : ""}. ${R.water > 0.005 ? `Open water (${fmt(R.water, 1)} km²) is left out. ` : ""}The land cover table has each land cover's share and curve numbers in this HU12; the Land cover card in Soil, those of the states on the map or your own boundary.</p>
        <p class="linkrow"><button type="button" class="link" data-sm-csv="basin_landcover">Land cover table (CSV)</button><button type="button" class="link" data-goto="soilmaps" data-so-go="#smLc">Land cover card</button><button type="button" class="link" data-bs-act="nlcd">Land cover on the map</button></p>`;
    };
    x.innerHTML = `${here}<h4 class="sm-h">The whole HU12</h4>${hu()}${foot}`;
    summary();
  }
  const RUSLE_VARS = [
    ["A", "Soil loss", "The long-term average yearly loss by sheet and rill erosion on the slopes: A = R × K × LS × C × P. Not gullies, stream banks or the sediment that reaches a stream.", "t/ac/yr (× 2.2417 = t/ha/yr)", "computed"],
    ["R", "Rainfall-runoff erosivity", "How hard the rain hits: each storm's energy times its greatest 30-minute intensity, summed over the year and averaged over many years.", "hundreds of ft·tonf·in/(ac·h·yr) (× 17.02 = MJ·mm/(ha·h·yr))", "USGS RF7100 for the point's NHDPlus V2 catchment, or typed"],
    ["K", "Soil erodibility", "How easily the soil is detached and carried, measured on a standard bare plot: silts and very fine sands high (0.4 and up), clays and coarse sands low (under 0.2).", "t·ac·h/(hundreds·ac·ft·tonf·in)", "SSURGO surface horizon Kw (Kf where Kw is blank)"],
    ["LS", "Slope length and steepness", "The slope against the standard plot, 72.6 ft (22.1 m) long at 9%: longer and steeper slopes lose more (LS 1 on the standard plot).", "none", "SSURGO slope and USLE slope length; S of McCool et al. (1987), L = (λ ÷ 22.13)^m"],
    ["C", "Cover-management", "Loss under the plant cover and its management against tilled bare fallow (C 1): canopy, residue, roots and tillage. About 0.001–0.005 forest, 0.01–0.05 pasture and range, 0.1–0.4 crops, 0.3–0.6 bare land.", "none", "NLCD 2021 class values from the literature; cropland's is yours (0.24 by default)"],
    ["P", "Support practice", "Loss with a practice against farming straight up and down the slope (P 1). Contour farming (tillage and rows across the slope): 0.5–0.9 by slope, 1 where the slope is longer than contours hold. Contour strip cropping (strips of row crop and meadow or small grain across the slope): about half of contouring. Terraces (ridges and channels across the slope, contour-farmed): the contouring P times 0.5–0.9 by their spacing, for the soil that settles in the terrace channels.", "none", "your choice in the list, by each soil's slope and slope length; applied to cropland only (other land P = 1)"],
    ["T", "Tolerable soil loss", "The most a soil can lose each year and keep its productivity: 1 to 5 t/ac/yr, more for deep soils. A above T calls for a change of cover or practice.", "t/ac/yr", "SSURGO component (tfact)"]];
  // AH 537 Tables 13 and 14: P by slope for contour farming and contour strip cropping, each with the longest slope it holds for
  const P_TABLE = `<h4 class="sm-h">P by slope (Wischmeier &amp; Smith 1978, AH 537, Tables 13 and 14)</h4>${SM.grid([SM.th("Slope", "%"), SM.th("Contour farming"), SM.th("Longest slope", "ft"), SM.th("Strip cropping"), SM.th("Longest slope", "ft")],
    [["1–2", "0.60", "400", "0.30", "800"], ["3–5", "0.50", "300", "0.25", "600"], ["6–8", "0.50", "200", "0.25", "400"], ["9–12", "0.60", "120", "0.30", "240"], ["13–16", "0.70", "80", "0.35", "160"], ["17–20", "0.80", "60", "0.40", "120"], ["21–25", "0.90", "50", "0.45", "100"], ["over 25", "1.0", "—", "1.0", "—"]])}
    <p class="fine">Strip cropping: a 4-year rotation of row crop, small grain with meadow seeding and 2 years of meadow (alternate strips of row crop and winter grain: as contour farming). Where a soil's USLE slope length (SSURGO) is longer than the limit, rows overtop in big storms and the practice is taken to fail there: P 1. <b>Terraces</b> (contour-farmed, closed outlets): the contouring P for the slope, its limit checked against the terrace spacing, times a subfactor for the soil that settles in the terrace channels, by spacing: under 110 ft 0.5, 110–140 ft 0.6, 140–180 ft 0.7, 180–225 ft 0.8, 225–300 ft 0.9, over 300 ft 1.0 (Foster &amp; Highfill 1983, as in RUSLE, AH 703, chapter 6). Terraces also shorten the slope length to their spacing, which this app does not do, so A with terraces is on the high side. RUSLE works P out from ridge height, storm erosivity and furrow grade; these are the classic values.</p>`;
  // this app's RUSLE: its part of the card (what could not be read, what is still read, or the result), its A and T
  function ownRusle() {
    if (M.err.soils || M.err.lc) return { A: null, html: `<p class="fine">Could not read ${esc([M.err.soils && "the soil survey (SDA)", M.err.lc && "the land cover (MRLC)"].filter(Boolean).join(" or "))}. <button type="button" class="wx-retry" data-wx-retry title="Reload this part" aria-label="Reload this part"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/></svg></button></p>${helpBox("What the letters mean", RUSLE_VARS, P_TABLE)}` };
    const miss = [!M.soils && "the soil survey's K, slope and slope length", !M.lc && "the land cover", M.R === undefined && "the R factor (NLDI, RF7100)"].filter(Boolean);
    if (miss.length) return { A: null, html: `<p class="fine">Reading ${esc(miss.join(", "))}…</p>${helpBox("What the letters mean", RUSLE_VARS, P_TABLE)}` };
    const S = M.soils, K = wmean(S, c => c.K), Ls = wmean(S, c => c.LS), KLS = wmean(S, c => (ok(c.K) && ok(c.LS) ? c.K * c.LS : null)), Tf = wmean(S, c => c.T);
    // P on cropland: by each soil's slope, or one value; K × LS × P averaged as K × LS is
    const KLSP = wmean(S, c => (ok(c.K) && ok(c.LS) && ok(pOf(c)) ? c.K * c.LS * pOf(c) : null));
    const cls = WG.landcover.CLASSES.map((c, i) => ({ code: c[0], name: c[1], km2: M.lc.km2[i] })).filter(c => c.code in C_OF && c.km2 > 0), land = cls.reduce((s, c) => s + c.km2, 0);
    const cOf = c => (c.code === 82 ? pick.cropC : C_OF[c.code]), C = land ? cls.reduce((s, c) => s + (c.km2 / land) * cOf(c), 0) : null, crop = cls.find(c => c.code === 82);
    const cCrop = crop && land ? (crop.km2 / land) * pick.cropC : 0, P = ok(KLSP.v) && KLS.v ? KLSP.v / KLS.v : null, R = M.Rv, okAll = ok(R) && ok(KLS.v) && ok(C) && ok(P);
    const A = okAll ? R * (KLS.v * (C - cCrop) + KLSP.v * cCrop) : null, Ac = ok(R) && ok(KLSP.v) ? R * KLSP.v * pick.cropC : null, tons = ok(A) ? A * land * 247.105 : null;
    M.rusle = { R, K, Ls, KLS, Tf, C, P, A, Ac, land, tons, crop };
    const ta = v => (ok(v) ? `${fmt(v, v < 10 ? 2 : 1)}${small("t/ac/yr")}` : "—"), th_ = v => (ok(v) ? `${fmt(v * 2.2417, v * 2.2417 < 10 ? 2 : 1)} t/ha/yr` : "");
    const pct = v => `${fmt(100 * v, 0)}% of the area`, byS = !["own", "none"].includes(pick.pm);
    const rows = [
      ["R, rainfall erosivity", ok(R) ? fmt(R, 1) : "—", "hundreds ft·tonf·in/(ac·h·yr)", ok(R) ? fmt(R * 17.02, 0) : "—", "MJ·mm/(ha·h·yr)", M.Rsrc || "", "", "how hard the rain hits, a yearly sum"],
      ["K, soil erodibility", ok(K.v) ? fmt(K.v, 3) : "—", "t·ac·h/(hundreds·ac·ft·tonf·in)", ok(K.v) ? fmt(K.v * 0.1317, 4) : "—", "t·ha·h/(ha·MJ·mm)", "SSURGO surface horizon Kw (Kf where Kw is blank), by component and map-unit area", pct(K.cover), "how easily the soil washes off"],
      ["LS, slope length and steepness", ok(Ls.v) ? fmt(Ls.v, 3) : "—", "", "", "", "SSURGO slope and USLE slope length of each component; S of McCool et al. (1987), L exponent by slope class", pct(Ls.cover), "1 on a 72.6 ft slope of 9%"],
      ["K × LS, averaged by component", ok(KLS.v) ? fmt(KLS.v, 4) : "—", "", "", "", "the product of each component's K and LS, then averaged (used for A)", pct(KLS.cover), ""],
      ["C, cover and management", ok(C) ? fmt(C, 3) : "—", "", "", "", `NLCD 2021 classes with literature C values; cropland ${pick.cropC}`, `${fmt(land, 1)} km² of land`, "1 = tilled bare soil; plants and residue lower it"],
      ["P, support practice", ok(P) ? fmt(P, 2) : "—", "", "", "", `${pName()}${byS ? ", by each soil's slope and slope length (mean over the HU12's soils)" : ""}; cropland only`, crop ? `${fmt(crop.km2, 1)} km² of cropland` : "no cropland", "1 = farmed up and down the slope"],
    ];
    T().basin_rusle = { title: `RUSLE soil loss, HU12 ${M.hu.huc12} (gross sheet and rill erosion)`, header: ["Factor", "Value (US)", "US unit", "Value (SI)", "SI unit", "Source", "Coverage"],
      rows: [...rows.map(r => r.slice(0, 7).map((v, i) => (i === 1 || i === 3 ? num(String(v).replace(/,/g, "")) : v))),
        ["A, all land", t2(A), "t/ac/yr", t2(ok(A) ? A * 2.2417 : null), "t/ha/yr", "R × (K × LS) × C × P, P on cropland only", ""], ["A, cropland", t2(Ac), "t/ac/yr", t2(ok(Ac) ? Ac * 2.2417 : null), "t/ha/yr", `the same with C = ${pick.cropC}`, crop ? `${fmt(crop.km2, 1)} km² of cropland` : "no cropland"],
        ["T, tolerable soil loss", t2(Tf.v), "t/ac/yr", t2(ok(Tf.v) ? Tf.v * 2.2417 : null), "t/ha/yr", "SSURGO tfact, by component and map-unit area", pct(Tf.cover)],
        ["A / T, all land", t2(ok(A) && Tf.v ? A / Tf.v : null), "", "", "", "", ""], ["Soil moved each year, all land", t2(tons), "short tons/yr", t2(ok(tons) ? tons * 0.90718 : null), "t/yr", "A × the HU12's land area", ""]] };
    T().basin_soils = { title: `Soil components in HU12 ${M.hu.huc12} (${S.backup ? `SSURGO FY2027 from this app's backup copy, shares counted on its ${S.backup.res} m grid, as Soil Data Access did not answer` : "SSURGO by SDA"})`, header: ["Map unit", "Map unit name", "Map unit share of HU12 (%)", "Component", "Component (%)", "Kind", "Major", "Hydrologic group", "K", "K source", "Slope (%)", "USLE slope length (m)", "L", "S", "LS", "T (t/ac/yr)", "P on cropland"],
      rows: S.map(c => [c.sym, c.mu, t2(100 * c.muShare), c.name, c.pct, c.kind || "", c.major ? "yes" : "no", c.hydgrp || "", c.K, c.kSrc === "kw" ? "Kw" : c.kSrc === "kf" ? "Kf" : "", c.slope, c.lam, t2(c.L), t2(c.S), t2(c.LS), c.T, t2(pOf(c))]) };
    const noR = !ok(R) ? `<p class="fine"><b>No R factor${ok(M.comid) ? ` for NHDPlus V2 COMID ${M.comid}` : ""}</b>${M.err.R ? ` (USGS NLDI: ${esc(String(M.err.R.message || M.err.R).trim())})` : ""}: type one above (US units; the USGS RF7100 grid or NRCS AH 703's isoerodent maps).</p>` : "";
    return { A, T: Tf.v, html: `${noR}${bkNote(S)}${kv([
      ["Soil loss, all land", ta(A), th_(A)],
      crop && ["Cropland", ta(Ac), `${th_(Ac)} · C ${pick.cropC} · P ${ok(P) ? fmt(P, 2) : "—"}`],
      ["Compared with T", ok(A) && Tf.v ? `${fmt(A / Tf.v, A / Tf.v < 1 ? 2 : 1)}${small("× T")}` : "—", ok(Tf.v) ? `T ${fmt(Tf.v, 1)} t/ac/yr (survey)${crop && ok(Ac) ? ` · cropland ${fmt(Ac / Tf.v, 1)} × T` : ""}` : ""],
      ["Soil moved each year", ok(tons) ? `${fmt(tons / 1000, tons < 1e4 ? 1 : 0)}${small("thousand short tons")}` : "—", ok(tons) ? `short tons from ${fmt(land * 247.105, 0)} ac of land` : ""],
    ])}
      <details class="bs-fac"${M.facOpen ? " open" : ""}><summary>The factors (R, K, LS, C, P)</summary>
      ${SM.grid([SM.th("Factor"), SM.th("Value", "US units"), SM.th("SI"), SM.th("Source"), SM.th("Covers")], rows.map(r => [`${esc(r[0])}${r[7] ? `<small class="bs-mean">${esc(r[7])}</small>` : ""}`, `${r[1]}${r[2] ? ` <small>${esc(r[2])}</small>` : ""}`, r[3] ? `${r[3]} <small>${esc(r[4])}</small>` : "", esc(r[5]), esc(r[6])]))}</details>
      ${helpBox("What the letters mean", RUSLE_VARS, P_TABLE)}
      <p class="fine">A = R × K × LS × C × P (RUSLE, USDA Agriculture Handbook 703) in short tons per acre per year; × 2.2417 = metric tonnes per hectare. K and LS are taken together for each soil component, and land cover as independent of the soils inside the HU12; P applies to the cropland (NLCD cultivated crops), as the practices are ways of farming it.</p>
      <p class="linkrow"><button type="button" class="link" data-sm-csv="basin_soils">Soil components (CSV)</button><button type="button" class="link" data-sm-csv="basin_rusle">Factors (CSV)</button></p>
      <p class="fine"><b>Limits:</b> gross sheet and rill erosion on the slopes, a long-term yearly average; not gullies, stream banks or channels, and not the sediment that leaves the HU12 (only part of it reaches the stream). LS comes from the survey's representative slope and slope length for each soil, not from a terrain model; C from land-cover classes is coarse (crops, residue and tillage change it ten-fold, so set cropland's C from your rotation); RUSLE fits rangeland, urban land and wetlands poorly. R: USGS RF7100 (Wieczorek &amp; LaMotte 2010; the PRISM-based 1971–2000 R of Daly &amp; Taylor) for the point's NHDPlus V2 catchment (USGS NLDI), or the nearest catchment's where the point's has none (a sink's), kept to 1%.</p>` };
  }
  /* The Basin tab's soil loss: the Soil loss card gives EPA EnviroAtlas's for the HUC12 (eaAt; the Overview's row too),
     against the survey's T once the soils are read; the card below it, Soil loss estimation (RUSLE method), is this
     app's own calculation for the user's crop and practice (ownRusle) */
  const EA_NOTE = "EPA EnviroAtlas: RUSLE for every 30 m cell, averaged over the HUC12's land, with 2011 land cover, C from satellite greenness calibrated to NRCS's National Resources Inventory, slopes from a 30 m terrain model and no support practice (P = 1). A fixed national baseline that does not follow your crop, tillage or practice: Soil loss estimation (RUSLE method), below, does. Gross sheet and rill erosion, not the sediment that reaches a stream.";
  const RETRY_BTN = `<button type="button" class="wx-retry" data-wx-retry title="Reload this part" aria-label="Reload this part"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/></svg></button>`;
  const ta2 = v => `${fmt(v, v < 10 ? 2 : 1)}${small("t/ac/yr")}`;
  function drawEa(T) {
    const x = box("bsEaOut"), E = M.ea;
    if (!x) return;
    x.innerHTML = E === undefined ? `<p class="fine">Reading EPA EnviroAtlas's soil loss for the HUC12…</p>`
      : E instanceof Error ? `<p class="fine">Could not read EPA EnviroAtlas's soil loss: ${esc(E.message || String(E))}. ${RETRY_BTN}</p>`
      : !E || !ok(E.a) ? `<p class="fine">EPA EnviroAtlas gives no soil loss for this point (open water, or outside its map).</p>`
      : `${kv([
        ["Soil loss, all land", ta2(E.a), `${ok(E.mgha) ? `${fmt(E.mgha, E.mgha < 10 ? 2 : 1)} t/ha/yr · ` : ""}EPA EnviroAtlas`],
        E.huc !== M.hu.huc12 && ["EPA's watershed", `HUC12 ${esc(E.huc)}`, `EPA's map of this area differs from today's: the HU12 drawn is ${esc(M.hu.huc12)}`],
        ok(T) && T > 0 && ["Compared with T", `${fmt(E.a / T, E.a / T < 1 ? 2 : 1)}${small("× T")}`, `T ${fmt(T, 1)} t/ac/yr (survey)`],
      ])}<p class="fine">${esc(EA_NOTE)}</p>`;
  }
  function drawRusle() {
    const x = box("bsRusleOut");
    if (!x) return;
    relabel();
    const own = ownRusle();
    x.innerHTML = own.html;
    drawEa(own.T);
    summary();
  }
  /* the factors' table is folded each time the tab is drawn (a new point, other units); it stays as you left it while
     the card is drawn again for a new C, P or R */
  document.addEventListener("toggle", e => { if (M && e.target.classList && e.target.classList.contains("bs-fac")) M.facOpen = e.target.open; }, true);
  // the part's summary table: every result so far, with its unit and source
  function summary() {
    if (!M || !M.live()) return;
    const hu = M.hu, N = M.net, C = M.cn, R = M.rusle, rows = [
      ["HU12", hu.huc12, "", HU_SRC[hu.src] || HU_SRC.wbd], ["HU12 name", hu.name, "", ""], ["HU12 area", t2(hu.km2), "km2", ""], ["Flows to HU12", hu.tohuc || "", "", ""],
      ["Point", `${M.lat.toFixed(5)}, ${M.lon.toFixed(5)}`, "lat, lon", ""]];
    if (N) rows.push(["Stream network", N.v2 ? "NHDPlus V2 (1:100,000)" : "NHDPlus HR (1:24,000)", "", N.v2 ? "USGS water data server, as NHDPlus HR did not answer" : "The National Map"],
      ["HU12 mean annual runoff", t2(N.huMm), "mm/yr", `${netName(N)} EROM step A (model), stream catchments`], ["Area draining to streams", t2(N.runKm2), "km2", ""], ["Area draining to sinks", t2(N.sinkKm2), "km2", ""],
      [`Point's ${netName(N)} catchment`, N.here ? String(N.here.id) : "", "", ""], ["Point's catchment runoff", N.here ? t2(N.here.mm) : null, "mm/yr", "EROM step A (model)"], ["Point's reach mean annual flow", N.here && N.here.a ? t2(num(N.here.a.qama)) : null, "cfs", "EROM step A (model)"],
      ["Point's drainage area", N.here && N.here.a ? t2(num(N.here.a.totdasqkm)) : null, "km2", `${netName(N)} VAA`], [`Upstream catchments${N.upOut ? "" : " in the HU12"} (with the point's)`, N.here ? N.upN + 1 : null, "", "hydroseq"],
      [N.upOut ? "Upstream area, whole catchments" : "Upstream area in the HU12", N.here ? t2(N.upKm2) : null, "km2", N.upOut ? `${N.upOut} of the catchments with the centre outside the HU12` : ""]);
    if (ok(M.P)) rows.push(["Storm depth, 24 h", t2(M.P), "mm", storm() !== "own" ? `NOAA Atlas 14, ${storm()}-yr` : "typed"]);
    if (C && ok(M.P)) rows.push(["Curve number (area-weighted)", t2(C.cn), "", "TR-55, NLCD 2021 x SSURGO groups"], ["Storm runoff Q", t2(C.q), "mm", "per land cover and soil group, averaged"],
      ["Storm runoff volume", t2((C.q / 1000) * C.land * 1e6), "m3", ""], ...HSG.map(g => [`Hydrologic group ${g}`, t2(100 * C.h[g]), "% of area with a group", "SSURGO"]));
    const E = M.ea;
    if (E && !(E instanceof Error) && ok(E.a)) rows.push(["Soil loss, EPA EnviroAtlas", t2(E.a), "t/ac/yr", `EPA EnviroAtlas RUSLE (2011 land cover, P = 1), its HUC12 ${E.huc}${E.huc !== hu.huc12 ? ", not the HU12 above" : ""}`],
      ["Soil loss, EPA EnviroAtlas", t2(E.mgha), "t/ha/yr", ""]);
    if (M.soils && M.soils.backup) rows.push(["HU12 soils", `backup copy, ${M.soils.backup.res} m grid`, "", "SSURGO FY2027, this app's copy, as Soil Data Access did not answer"]);
    if (R) rows.push(["NHDPlus V2 COMID", ok(M.comid) ? String(M.comid) : "", "", "USGS NLDI"], ["R", t2(R.R), "hundreds ft-tonf-in/(ac-h-yr)", M.Rsrc || "USGS RF7100"], ["K", t2(R.K.v), "US", "SSURGO"], ["LS", t2(R.Ls.v), "", "SSURGO slope, slope length"], ["C", t2(R.C), "", "NLCD 2021"], ["P", t2(R.P), "", `${pName()}, cropland only`],
      ["Soil loss A, all land", t2(R.A), "t/ac/yr", "RUSLE, gross sheet and rill"], ["Soil loss A, all land", t2(ok(R.A) ? R.A * 2.2417 : null), "t/ha/yr", ""], ["Soil loss A, cropland", t2(R.Ac), "t/ac/yr", `C = ${pick.cropC}`], ["T", t2(R.Tf.v), "t/ac/yr", "SSURGO tfact"]);
    const pt = pointCn();
    if (ok(pt.cn)) rows.push(["Point: land cover", pt.cls[1], "", "NLCD 2021, the 30 m cell"], ["Point: hydrologic soil group", pt.d.hydgrp || pt.g, "", `SSURGO, ${pt.d.compname} (dominant soil)`],
      ["Point: curve number", pt.cn, "", `TR-55 Table 2-2, ${CN_AS[pt.cls[0]]}`], ["Point: storm runoff Q", t2(pt.q), "mm", ok(M.P) ? `for the ${t2(M.P)} mm storm` : ""]);
    if (ok(M.nldiKm2)) rows.push(["Whole upstream basin (NHDPlus V2)", t2(M.nldiKm2), "km2", `USGS NLDI basin of COMID ${M.nldiComid}, not split at the point`]);
    T().basin = { title: `Basin: runoff and soil loss, HU12 ${hu.huc12} ${hu.name}`, header: ["Quantity", "Value", "Unit", "Source"], rows };
  }
  // the part's results so far for the place on show, in base units, and what failed; null while it reads the watershed (js/ask_place.js)
  const now = () => (M && M.live() && M.tok === WG.state.token ? { hu: M.hu, net: M.net, a14: M.a14, P: M.P, storm: storm(), point: pointCn(), hu12: M.cn || null, ea: M.ea, rusle: M.rusle || null, err: M.err } : null);
  /* how the reads behind the Overview's three basin rows ended, told to js/soilmaps.js (say) as each read ends: yearly
     runoff needs the network; design-storm runoff the point's own reads (its land cover cell, the survey's soil at the
     point, the Atlas 14 depths), as the row gives the point's runoff, the Basin card's first value; the HU12's soils and
     land cover only where the point has none (open water); soil loss the soils, the land cover and the R factor. A row
     whose read failed shows it, with a reload button, as its card does. */
  function tell() {
    if (!M || !M.live()) return;
    const e = M.err.soils || M.err.lc, both = !!(M.soils && M.lc), pt = pointCn(), ptWait = M.a14 === undefined || pt.lc === undefined || !pt.s;
    M.say("basin", M.err.net || (M.net ? "done" : undefined));
    M.say("storm", ok(pt.q) ? "done" : ptWait ? undefined : e || (both ? "done" : undefined));
    M.say("loss", e || (both && M.R !== undefined ? "done" : undefined));
  }
  const r0 = v => (ok(v) ? Math.round(v) : "");
  const pfds = () => `<a href="https://hdsc.nws.noaa.gov/pfds/pfds_printpage.html?lat=${M.lat.toFixed(4)}&lon=${M.lon.toFixed(4)}&data=depth&units=english&series=pds" target="_blank" rel="noopener">NOAA PFDS at this point</a>`;
  function stormControls() {
    const a = M.a14, opts = (a ? ["2", "10", "100"].map(k => [k, `${k}-year, 24-hour: ${P_U(a[k])} (Atlas 14)`]) : []).concat([["own", "Your depth"]]);
    const val = ok(stormP()) ? UN.num("precip", stormP()).replace(/,/g, "") : "";
    return `<div class="form-grid"><label>Storm<select data-bs="storm">${opts.map(([k, n]) => `<option value="${k}"${k === storm() ? " selected" : ""}>${esc(n)}</option>`).join("")}</select></label>
      <label>24-hour depth (${esc(UN.sym("precip"))})<input type="number" min="0" step="any" inputmode="decimal" data-bs="depth" value="${val}"></label></div>
      <p class="fine" style="margin-top:2px">${a ? `NOAA Atlas 14 depths at this point's 0.05° cell (partial-duration series, the mean of the 30″ cells it holds). ` : `No NOAA Atlas 14 grid is built for ${esc(M.st || "this state")} in this app: `}Check or copy the depth from ${pfds()}.</p>`;
  }
  const rusleControls = () => `<div class="form-grid bs-ctl"><label>R, rainfall erosivity (US units)<input type="number" min="0" step="any" data-bs="R" value="${ok(M.Rv) ? +M.Rv.toFixed(1) : ""}" placeholder="${M.R === undefined ? "reading…" : "type R"}"><small>how hard the rain hits, a yearly sum; ${esc(R_SCALE)}</small></label>
      <label>C of cropland (more than 0, at most 1)<input type="number" min="0.01" max="1" step="0.01" data-bs="cropC" value="${pick.cropC}"><small>${esc(C_SCALE)}</small><small data-bs-cnote>${esc(cNote(pick.cropC))}</small></label>
      <label>P, support practice<select data-bs="pm">${PRACTICES.map(p => `<option value="${p[0]}"${p[0] === pick.pm ? " selected" : ""}>${esc(pLabel(p))}</option>`).join("")}</select><small>how the cropland is farmed across the slope. ${esc(P_SCALE)}</small></label>
      <label${pick.pm === "own" ? "" : " hidden"} data-bs-own>Your P (more than 0, at most 1)<input type="number" min="0.01" max="1" step="0.01" data-bs="P" value="${pick.P}"><small data-bs-pnote>${esc(`P ${fmt(pick.P, 2)}: ${saves(pick.P)} on cropland than farming up and down the slope`)}</small></label></div>`;

  /* a new point in the same HU12 reuses its network, soils and land cover (kept for the visit, the last few HU12s) */
  const huSeen = new Map();
  const perHu = (huc, k, f) => {
    const m = huSeen.get(huc);
    if (!m[k]) m[k] = f().catch(e => { delete m[k]; throw e; });
    return m[k];
  };
  async function render(el, live, lat, lon, say) {
    // EPA's quick estimate asked at once, beside the watershed: it needs neither the HU12 nor the soil survey
    const eaP = Wx.once("bs:ea", () => eaAt(lat, lon));
    eaP.catch(() => {});
    // The National Map's watershed server slow to answer: said after 5 s, as its copy is read only after 12 s
    const slow = setTimeout(() => { if (live() && wbdAsked) el.innerHTML = Wx.wait("the watershed (HU12) at the point. The National Map's server is slow to answer: a copy of its map is read if it has not answered in 12 s"); }, 5000);
    const h0 = await Wx.once("bs:hu12", () => hu12At(lat, lon)).finally(() => clearTimeout(slow));
    if (!live()) return;
    if (h0 && !huSeen.has(h0.huc12)) { huSeen.set(h0.huc12, { hu: h0 }); if (huSeen.size > 6) huSeen.delete(huSeen.keys().next().value); }
    const hu = h0 && huSeen.get(h0.huc12).hu; // the same object, so js/landcover.js's count of its polygon is kept too
    if (!hu) { el.innerHTML = `<div class="card">${SM.head("Basin: runoff and soil loss", "")}<p class="fine">No 12-digit hydrologic unit (WBD) holds this point.</p></div>`; return; }
    const st = (WG.state.siteState || {}).code || "";
    if (pick.storm === "own") pick.storm = "2"; // a typed depth belongs to its point
    M = { el, live, tok: WG.state.token, hu, lat, lon, st, net: null, soils: null, lc: null, R: undefined, Rv: null, a14: undefined, own: null, err: {}, nldi: null, v2try: hyOff("hr"), ea: undefined, say: say || (() => {}) };
    const me = M, mine = () => M === me && live();
    el.innerHTML = `<div class="card">${SM.head("Basin: watershed and mean annual runoff", "basin", `HU12 ${hu.huc12}`)}
        <p class="fine" data-nofold style="margin-top:0"><b>${esc(hu.name)}</b>, HUC ${esc(hu.huc12)}: ${fmt(hu.km2, 1)} km² (${UN.fmt("area", hu.km2 * 1e6)}), flows to HU12 ${esc(hu.tohuc || "—")}.${HU_WHY[hu.src] ? ` From the USGS Watershed Boundary Dataset${HU_WHY[hu.src]}.` : ""}</p>
        <div id="bsNet"></div></div>
      <div class="card">${SM.head("Design-storm runoff (curve number)", "basin_landcover", "TR-55")}<div id="bsCnCtl"></div><div id="bsCnOut"></div></div>
      <div class="card">${SM.head("Soil loss", "", "EPA EnviroAtlas")}<div id="bsEaOut"></div></div>
      <div class="card">${SM.head("Soil loss estimation (RUSLE method)", "basin_rusle", "sheet and rill")}<div id="bsRusleCtl">${rusleControls()}</div><div id="bsRusleOut"></div></div>`;
    overlay(M);
    const n0 = WG.state.nlcd;
    M.ptLc = n0 && n0.src === "nlcd" && n0.code ? { code: n0.code, src: "MRLC" } : undefined;
    summary();
    drawNet(); drawCn(); drawRusle();
    const done = (k, f) => v => { if (!mine()) return; M[k] = v; f(); tell(); }, fail = (k, f) => e => { console.warn("basins", k, e); if (!mine()) return; M.err[k] = e instanceof Error ? e : new Error(String(e)); f(); tell(); };
    const both = () => { drawCn(); drawRusle(); };
    const jobs = [
      eaP.then(v => { if (!mine()) return; M.ea = v; drawRusle(); }, e => { console.warn("basins: EnviroAtlas", e); if (mine()) { M.ea = e instanceof Error ? e : new Error(String(e)); drawRusle(); } }),
      perHu(hu.huc12, "net", () => netIn(hu, () => { if (mine()) { M.v2try = true; drawNet(); } })).then(hr => { if (!mine()) return; M.net = network(hr, hu, lat, lon); overlay(M); drawNet(); summary(); T().basin_catchments = catTable(); tell(); }, fail("net", drawNet)),
      // an answer from the backup copy is not kept for the HU12: Soil Data Access is asked first again at the next point
      perHu(hu.huc12, "soils", () => soilsIn(hu, st)).then(v => { if (v && v.backup) delete (huSeen.get(hu.huc12) || {}).soils; return v; }).then(done("soils", both), fail("soils", both)),
      M.ptLc ? null : Wx.once("bs:lcpt", () => WG.landcover.classAt(lat, lon)).then(code => { if (mine()) { M.ptLc = { code, src: "MRLC WCS" }; drawCn(); tell(); } }, e => { console.warn("basins point land cover", e); if (mine()) { M.ptLc = e instanceof Error ? e : new Error(String(e)); drawCn(); tell(); } }),
      WG.landcover.boundaryShares(hu.polys).then(done("lc", both), fail("lc", both)),
      (A14.has(st) ? a14File(st) : Promise.resolve(null)).then(j => { if (!mine()) return; M.a14 = j ? a14At(j, lat, lon) : null; const c = box("bsCnCtl"); if (c) c.innerHTML = stormControls(); drawCn(); tell(); }),
      Wx.once("bs:comid", () => comidAt(lat, lon)).then(c => rAt(st, c).then(r => ({ c, r })), e => ({ e })).then(async ({ c, r, e }) => {
        const n = r ? null : await rNear(st, lat, lon).catch(err => { console.warn("basins: R nearby", err); return null; });
        if (!mine()) return;
        M.comid = c; M.R = r || n; M.Rv = M.R ? M.R.R : null;
        if (!M.R && e) M.err.R = e;
        const why = ok(c) ? `COMID ${c}, the point's, has none` : e && /^404/.test(e.message || "") ? "the point's catchment drains to a sink, which RF7100 does not cover" : "USGS NLDI did not answer";
        M.Rsrc = M.Rsrc0 = r ? `USGS RF7100, NHDPlus V2 COMID ${c} (NLDI)${r.st !== st ? `, ${r.st} file` : ""}` : n ? `USGS RF7100 of the nearest catchment with a value (NHDPlus V2 COMID ${n.comid}, ${fmt(n.km, 1)} km away), as ${why}` : "";
      }).then(() => { if (!mine()) return; const x = box("bsRusleCtl"); if (x) x.innerHTML = rusleControls(); drawRusle(); tell(); }),
    ];
    await Promise.allSettled(jobs);
  }
  function catTable() {
    const N = M.net;
    return { title: `${netName(N)} catchments of HU12 ${M.hu.huc12}: mean annual runoff (EROM step A, model)`, header: [N.v2 ? "COMID" : "NHDPlus ID", "Stream name", "Area (km2)", N.v2 ? "Own flow, QA_MA less inflows (cfs)" : "qincrama (cfs)", "Runoff (mm/yr)", N.v2 ? "Mean annual flow QA_MA (cfs)" : "Mean annual flow qama (cfs)", "Stream order", "Drainage area (km2)", "hydroseq", "dnhydroseq", "Drains to", "Inside the HU12", "At the point", "Upstream of the point"],
      rows: N.cats.map(c => [String(c.id), c.a ? c.a.gnis_name || "" : "", t2(c.area), c.a ? t2(num(c.a.qincrama)) : null, t2(c.mm), c.a ? t2(num(c.a.qama)) : null, c.a ? num(c.a.streamorde) : null, c.a ? t2(num(c.a.totdasqkm)) : null,
        c.a ? String(c.a.hydroseq) : "", c.a ? String(c.a.dnhydroseq || "") : "", c.sink ? "sink" : "stream", c.inHu ? "yes" : "no", c.here ? "yes" : "", c.up ? "yes" : ""]) };
  }

  /* the part's choices and buttons */
  function onInput(t) {
    if (!M || !M.live()) return;
    const k = t.dataset.bs, v = num(t.value);
    if (k === "storm") {
      pick.storm = t.value;
      const d = M.el.querySelector('[data-bs="depth"]');
      if (pick.storm !== "own" && d && M.a14) d.value = UN.num("precip", M.a14[pick.storm]).replace(/,/g, "");
      if (pick.storm === "own" && d) M.own = ok(num(d.value)) ? UN.back("precip", num(d.value)) : null;
      keep(); drawCn();
    } else if (k === "depth") {
      pick.storm = "own"; M.own = ok(v) && v > 0 ? UN.back("precip", v) : null;
      const s = M.el.querySelector('[data-bs="storm"]');
      if (s) s.value = "own";
      drawCn();
    } else if (k === "cropC") {
      const good = ok(v) && v > 0 && v <= 1, n = M.el.querySelector("[data-bs-cnote]");
      t.setCustomValidity(good ? "" : "C is more than 0 and at most 1");
      if (n) { n.textContent = good ? cNote(v) : `${t.value || "This"} is not a C value: C is more than 0 and at most 1 (0.24 = 76% less than bare tilled soil). The last valid C, ${fmt(pick.cropC, 2)}, is kept.`; n.classList.toggle("bs-warn", !good); }
      if (good) { pick.cropC = v; keep(); drawRusle(); drawCn(); }
    }
    else if (k === "pm") { pick.pm = t.value; const o = M.el.querySelector("[data-bs-own]"); if (o) o.hidden = pick.pm !== "own"; keep(); drawRusle(); }
    else if (k === "P") {
      const good = ok(v) && v > 0 && v <= 1, n = M.el.querySelector("[data-bs-pnote]");
      t.setCustomValidity(good ? "" : "P is from 0.01 to 1");
      if (n) { n.textContent = good ? `P ${fmt(v, 2)}: ${saves(v)} on cropland than farming up and down the slope` : `${t.value || "This"} is not a P value: P is more than 0 and at most 1 (0.85 = 15% less soil loss, 0.5 = half). The last valid P, ${fmt(pick.P, 2)}, is kept.`; n.classList.toggle("bs-warn", !good); }
      if (good) { pick.P = v; keep(); drawRusle(); relabel(); }
    }
    else if (k === "R") { M.Rv = ok(v) && v > 0 ? v : null; M.Rsrc = M.R && ok(M.Rv) && Math.abs(M.Rv - M.R.R) < 0.06 ? M.Rsrc0 : "typed by you"; drawRusle(); }
  }
  // a list answers on "change", a box on "input" (each fires both, which would draw the results twice)
  ["input", "change"].forEach(ev => document.addEventListener(ev, e => { const t = e.target.closest && e.target.closest("[data-bs]"); if (t && (ev === "change") === (t.tagName === "SELECT")) onInput(t); }));
  document.addEventListener("wg-soil", () => { if (M && M.live() && M.tok === WG.state.token) { drawCn(); tell(); } });
  document.addEventListener("click", async e => {
    const b = e.target.closest && e.target.closest("[data-bs-act]");
    if (!b || !M || !M.live()) return;
    e.preventDefault();
    if (b.dataset.bsAct === "zoom") { WG.map.fitBounds(L.latLngBounds(ll(M.hu.rings).flat()), { padding: [24, 24] }); return; }
    if (b.dataset.bsAct === "nlcd") { SM.landCover(); return; }
    if (b.dataset.bsAct === "nldi" && !M.nldi) {
      const me = M;
      b.textContent = "Reading the upstream basin from USGS NLDI…";
      try {
        const c = await Wx.once("bs:comid", () => comidAt(me.lat, me.lon));
        const j = await Wx.once("bs:nldi", () => fetchJSON(`${NLDI}/comid/${c}/basin?simplified=true&splitCatchment=false`, {}, 45000));
        if (M !== me || !me.live()) return;
        const g = ((j.features || [])[0] || {}).geometry;
        if (!g) throw new Error("NLDI returned no basin");
        const polys = g.type === "MultiPolygon" ? g.coordinates : [g.coordinates], km2 = polys.reduce((s, p) => s + km2Of(p), 0);
        me.nldi = j; me.nldiKm2 = km2; me.nldiComid = c;
        me.nldiNote = `the whole upstream basin (dashed): ${fmt(km2, km2 < 100 ? 1 : 0)} km² on the NHDPlus V2 network (COMID ${c}, the V2 catchment's outlet, not split at the point; USGS NLDI)`;
        overlay(me); drawNet(); summary();
        WG.map.fitBounds(L.geoJSON(j).getBounds(), { padding: [24, 24] });
      } catch (err) { console.warn("nldi", err); if (M === me) { b.textContent = "Draw the whole upstream basin"; WG.util.toast(`USGS NLDI did not give the basin: ${err.message || err}`, 5000); } }
    }
  });

  SM.addPart({ key: "basin", wait: "the watershed (HU12) at the point", render, tab: "soilbasin" });
  return { hu12At, hrIn, v2In, netIn, network, soilsIn, comidAt, rAt, rNear, rFile, a14At, ls, scsQ, CN, CN_AS, C_OF, RUN, A14, pContour, pStrip, P_TERR,
    eaAt, now };
})();
