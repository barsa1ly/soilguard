/* App controller: map, layers, search, site analysis, panel rendering. */
(function () {
  const U = WG.util, S = WG.soil, Wd = WG.wind, Ch = WG.charts, UN = WG.units;
  const { $, $$, esc, fmt, num } = U;
  const SI = window.WG_STATES, META = SI.meta; // every state's code, name, box and files; the statewide layers' legends
  const ASSET_V = ((document.querySelector('script[src*="data/states.js"]') || {}).src || "").split("v=")[1] || "1"; // the state files follow the page's version
  const app = $("#app");

  const state = {
    site: null,          // {lat, lon}
    token: 0,            // guards against out-of-order async results
    soil: null,          // fetched SSURGO profile
    edits: null,         // user surface overrides {sand, silt, clay, om, caco3, ph}
    windRaw: null,
    windSets: null,      // {model, cal, station} raw series
    windStation: null,   // station data used for calibration: an airport, or a West Texas Mesonet tower when on
    windAirport: null,   // airport data: gusts for a tower calibration and the "station only" series
    windTower: null,     // tower that ranks ahead of every airport, while its records load
    windSkipped: [],     // towers read but not used: they read low against the airport (probably sheltered)
    windSource: "cal",   // preferred source: cal | station | model
    gridModel: "merra2", // gridded wind: merra2 (NASA POWER, direct) | ecmwf (IFS/ERA5 via Open-Meteo, the backup)
    windKey: null,       // source actually shown
    windAll: null,       // analyses of every available source
    windCompare: null,   // reanalysis vs station statistics
    wind: null,
    thr: 8,
    period: { n: 10 },   // {n: 5|10|20} last n complete years, or {from, to} ISO dates
    windPeriod: null,    // the period resolved for the model in use (dates, label)
    nlcd: null,
    place: null,
    elev: null,
    landUse: null,
    answers: {},
  };
  WG.state = state;
  const KEEP_Q = Wd.wtmTrial ? "&wtm=1" : ""; // a local mesonet test survives a reload (the public site ignores ?wtm=1)
  const START_Q = new URLSearchParams(location.search); // the link as opened, before anything rewrites it
  let startTab = null; // the panel tab a link opens: its &tab= (linkTab), or a theme that is now a tab (map=rain, map=temp: Drought & weather opens on it)
  /* The theme bar's order. By default (the owner's of 2026-12-14): Field plan, Soil maps, Wind erosion, Drought & weather,
     then any other theme this copy has, in its own order. The reader can reorder the bar (themeDrag, below): the order is
     kept on this device (fg.tabOrder), and a saved order is used only when it holds each of this copy's themes once.
     The order kept until v=140 (fg.themeOrder, the old default order Wind erosion first) is removed, so every device
     starts on the new default. The app opens on the bar's first theme, unless the link names one (?map=); the address
     then names the theme on show (bareUrl at the first paint, windQ), and its panel tab when not its first (linkTab). A
     link with no theme but a location, states, a wind period or a model was made before v=141 on Wind erosion (links
     then left the default theme out, and named the states): it opens Wind erosion, whatever the reader's order. Only
     the bare address opens the bar's first theme. */
  const DEF_ORDER = ["fieldplan", "soilmaps", "erosion", "drought"], ORDER_KEY = "fg.tabOrder";
  try { localStorage.removeItem("fg.themeOrder"); } catch (e) { /* storage off */ }
  const themeKeys = () => WG.weather.THEMES.map(t => t.key), themeName = k => (WG.weather.THEMES.find(t => t.key === k) || {}).name || k;
  const defOrder = () => { const k = themeKeys(); return [...DEF_ORDER.filter(x => k.includes(x)), ...k.filter(x => !DEF_ORDER.includes(x))]; };
  function themeOrder() {
    let o = null;
    try { o = JSON.parse(localStorage.getItem(ORDER_KEY) || "null"); } catch (e) { o = null; }
    const k = themeKeys();
    return Array.isArray(o) && o.length === k.length && new Set(o).size === k.length && o.every(x => k.includes(x)) ? o : defOrder();
  }
  {
    const q = new URLSearchParams(location.search);
    if (/^\d{4}-\d{2}-\d{2}$/.test(q.get("from") || "") && /^\d{4}-\d{2}-\d{2}$/.test(q.get("to") || "")) state.period = { from: q.get("from"), to: q.get("to") };
    else if (["5", "10", "20"].includes(q.get("period"))) state.period = { n: +q.get("period") };
    if (q.get("model") === "ecmwf") state.gridModel = "ecmwf"; // checked against the dates with the period controls below
    let mq = q.get("map") === "soil" ? "soilmaps" : q.get("map"); // a hand-typed ?map=soil opens Soil maps
    if (mq === "rain" || mq === "temp") { startTab = mq; mq = "drought"; } // the old Rain and Temperature themes: their tabs under Drought & weather
    else if (/^[a-z]+$/.test(q.get("tab") || "")) startTab = q.get("tab"); // the link's panel tab (linkTab): opened at the first setTheme when it is one of the theme's
    const old = !q.has("map") && ((q.get("lat") && q.get("lon")) || ["states", "period", "from", "model"].some(k => q.has(k))) && themeKeys().includes("erosion"); // a link from before v=141
    state.theme = WG.weather.THEMES.some(t => t.key === mq) ? mq : old ? "erosion" : themeOrder()[0]; // no theme in the link: the bar's first
  }
  const L48 = SI.list.filter(x => x.l48).map(x => x.c); // the 48 contiguous states and DC: the picker's Whole US
  // the states this copy lets a visitor choose (js/config.js); the rest are left out of the state list and kept in the code and data
  const LIVE = WG.config && WG.config.live ? new Set(WG.config.live) : null, canLive = c => !LIVE || LIVE.has(c);
  const LIVE48 = L48.filter(canLive);
  const statesQ = codes => (codes.length === L48.length ? "US" : codes.join(",")); // the states in the link and on this device: US for all of them
  /* The panel's tab in the link (2026-12-15, the owner: use the lead's recommendations). The address names the tab on
     show when it is not the theme's first (&tab=irrigation, fertigation, rain, wind, soilmoist …), so a reloaded or shared link opens
     on it (the Field plan on Irrigation, not Fertilizer; a detail tab with the details out: setTheme), not on the theme's
     first tab. Fertigation aside (2026-12-21): the address names it while it is on show, but it is hidden while the
     water is dryland, as every page load starts, so its link opens Fertilizer and the address then names no tab (tabOf,
     fgOff). DOWNLOAD is never named, as a link opens the analysis, not the download sheet: with DOWNLOAD on show the
     address keeps the tab shown before it (tabOn, written by showTab) while that tab is still in the row, and a tab of
     another theme is not named. A tab put away is not named either (a detail tab hidden: the details put away while
     DOWNLOAD is on show), and DOWNLOAD kept across a change of theme, or on a new place that opens Wind erosion on its
     Overview, keeps none (setTheme, selectSite: tabOn null), so the address never names a tab the reader's row does
     not show (2026-12-15, the review's fix). The address follows the reader's tab from the first paint on (showTab); a
     link's tab is read into startTab above and opened by the first setTheme, which ignores one that is not of the
     link's theme, unknown, or DOWNLOAD, and opens Fertilizer for a Fertigation tab still hidden (tabOf). */
  let tabOn = null; // the panel tab on show, DOWNLOAD aside (showTab)
  let linkKeep = null; // the tab the link opened (startTab), until the first place shown: that place keeps it while it is the tab on show, Wind erosion's detail tab too (selectSite)
  let fgNote = false; // a link's &tab=fertigation opened Fertilizer: its note waits for the first plan drawn, given if the water is still dryland (fpWater, 2026-12-21)
  const tabOfTheme = (name, theme) => $(`.tabs button[data-tab="${name}"][data-for~="${theme}"]`); // index.html: each tab names its themes
  function linkTab() {
    const first = $(`.tabs button[data-tab][data-for~="${state.theme}"]`), b = tabOn && tabOn !== "download" && tabOfTheme(tabOn, state.theme);
    return b && !b.hidden && first && tabOn !== first.dataset.tab ? tabOn : "";
  }
  /* the period and, when not the default, the gridded model: a reloaded or shared link redoes the same analysis. The theme
     is always named (&map=): the bar's order, and so the theme a link without one opens on, is each reader's own; then
     the panel's tab when not the theme's first (&tab=, linkTab) */
  const windQ = () => (state.period.from ? `&from=${state.period.from}&to=${state.period.to}` : state.period.n !== 10 ? `&period=${state.period.n}` : "")
    + (state.gridModel !== "merra2" ? `&model=${state.gridModel}` : "") + `&map=${state.theme}` + (linkTab() ? `&tab=${linkTab()}` : "")
    + (state.region && state.region.join(",") !== "TX" ? `&states=${statesQ(state.region)}` : "");
  // the address without a location: the theme, the panel's tab, the states and the units kept in step with the choices
  let booted = false; // the first paint is done (until then the address is the link as opened)
  function bareUrl() {
    if (!booted) return;
    try {
      const q = new URLSearchParams(location.search);
      q.delete("lat"); q.delete("lon"); // no location on show
      q.set("map", state.theme); // always named, as in windQ: a shared link opens on the theme it was made on
      if (linkTab()) q.set("tab", linkTab()); else q.delete("tab"); // the panel's tab when not the theme's first, as in windQ
      if (state.region) q.set("states", statesQ(state.region)); // untouched until the states load; always named, so a shared link doesn't fall back on the reader's own last choice
      q.delete("units"); if (UN.query()) q.set("units", UN.preset);
      const s = q.toString();
      history.replaceState(null, "", location.pathname + (s ? `?${s}` : ""));
    } catch (e) { /* file:// */ }
  }
  const periodLabel = () => (state.windPeriod ? state.windPeriod.label : state.period.from ? `${state.period.from} to ${state.period.to}` : `the last ${state.period.n} years`);

  /* ============ MAP ============ */
  // reduced motion asked for (a system setting): the map jumps to a new view rather than gliding, and tiles do not fade in
  const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const map = L.map("map", { zoomControl: false, preferCanvas: true, worldCopyJump: false, tap: true, zoomAnimation: !RM, fadeAnimation: !RM, markerZoomAnimation: !RM })
    .setView([32.2, -100.6], 6);
  WG.map = map;
  /* reset view: a "[ ]" button under + and - (alone on phones, where + and - are hidden): the whole state or the chosen
     states again on the default map, with the point and the area put away (wholeView, below). Added before the zoom
     control, as Leaflet stacks later bottom controls above earlier ones. */
  const ResetView = L.Control.extend({ options: { position: "bottomright" }, onAdd() {
    const b = L.DomUtil.create("button", "map-reset");
    b.type = "button"; b.title = "Reset view: the chosen states on Satellite with place names, the point and area cleared"; b.setAttribute("aria-label", "Reset view: show the chosen states on Satellite with place names, and clear the point or area");
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>';
    L.DomEvent.disableClickPropagation(b);
    L.DomEvent.on(b, "click", e => { L.DomEvent.preventDefault(e); wholeView(); });
    return b;
  } });
  new ResetView().addTo(map);
  if (window.matchMedia("(min-width: 768px)").matches) L.control.zoom({ position: "bottomright" }).addTo(map);
  L.control.scale({ imperial: true, metric: true, position: "bottomright" }).addTo(map);

  const esri = p => `https://server.arcgisonline.com/ArcGIS/rest/services/${p}/MapServer/tile/{z}/{y}/{x}`;
  const usgs = p => `https://basemap.nationalmap.gov/arcgis/rest/services/${p}/MapServer/tile/{z}/{y}/{x}`;
  /* the Plain base, a choice in Layers: no tiles at all, a light background (css/app.css .plain-base) under the states'
     outlines and the layers on show, for a clean map to read or to save as an image (no imagery; the names and roads
     go off with it, setBase; rivers and county lines only when turned on) */
  const PlainBase = L.Layer.extend({
    onAdd(m) { m.getContainer().classList.add("plain-base"); },
    onRemove(m) { m.getContainer().classList.remove("plain-base"); },
    bringToBack() { return this; },
  });
  /* the pictures of the base maps in Layers, drawn here (no file, no tile asked for): fields from above with a center
     pivot, a road and a creek; contour lines, woods and a stream; a state's outline on the blank background */
  const basePic = d => `<svg viewBox="0 0 150 44" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${d}</svg>`;
  const BASE_PIC = {
    sat: basePic(`<path fill="#c9bc94" d="M0 0h150v44H0z"/><path fill="#6b7d47" d="M0 0h33v20.5H0z"/><path fill="#a08a5e" d="M0 22.5h33V44H0z"/><path fill="#7c6749" d="M35 0h44v44H35z"/><path fill="#93794f" d="M81 0h31v20.5H81z"/><path fill="#5a7340" d="M81 22.5h31V44H81z"/><path fill="#87905a" d="M114 0h36v44h-36z"/>
      <circle cx="57" cy="22" r="20.5" fill="#4b7437"/><path fill="#86a04e" d="M57 22V1.5A20.5 20.5 0 0 1 74.8 32.2z"/><path fill="none" stroke="#d9dfb8" stroke-width=".8" d="M57 22 40 10.5"/>
      <path fill="none" stroke="#000" stroke-opacity=".14" d="M0 4.5h33M0 8.5h33M0 12.5h33M0 16.5h33M85 0v20.5M89 0v20.5M93 0v20.5M97 0v20.5M101 0v20.5M105 0v20.5M109 0v20.5M81 27h31M81 31h31M81 35h31M81 39h31"/><path fill="none" stroke="#fff" stroke-opacity=".16" d="M4 22.5V44M9 22.5V44M14 22.5V44M19 22.5V44M24 22.5V44M29 22.5V44"/>
      <path fill="none" stroke="#38502f" stroke-width="7" stroke-linecap="round" stroke-dasharray="3 5.5" d="M145-2c-9 6-5 13-13 17s-3 15-13 31"/><path fill="none" stroke="#5f8088" stroke-width="2" d="M145-2c-9 6-5 13-13 17s-3 15-13 31"/>`),
    topo: basePic(`<path fill="#f4f0e2" d="M0 0h150v44H0z"/><path fill="#cfe2b6" d="M0 0h30c4 8-3 13-10 15S6 24 0 24zM100 44c-1-9 7-11 13-16s12-3 18-9 9-9 19-9v34z"/>
      <path fill="none" stroke="#b58553" stroke-width=".9" d="M46 19c1-5 9-7 13-4s3 9-3 10-11-1-10-6zM30 21C29 8 46 2 62 5s17 21 1 28-32 1-33-12zM14 46C10 22 26-5 52-4M84-2c10 12 6 34-14 48M118 30c1-5 8-7 12-4s2 8-3 9-10-1-9-5zM104 46c-3-16 12-28 26-27s20 12 14 27"/>
      <path fill="none" stroke="#a06f3f" stroke-width="1.7" d="M38 20c0-9 13-13 22-9s7 16-3 19-19-2-19-10zM22 46C15 18 34-1 56 0s26 24 5 46M111 30c1-8 12-13 20-9s6 16-3 19-18-2-17-10z"/>
      <path fill="none" stroke="#4d8fc4" stroke-width="1.8" stroke-linecap="round" d="M97-2c-4 9 5 13 1 22s-7 13-5 26M98 20c5-3 6-9 13-12"/>`),
    plain: basePic(`<path fill="#fcfbf8" d="M0 0h150v44H0z"/><path fill="none" stroke="#33403a" stroke-width="1.5" stroke-linejoin="round" d="M65.6 3.5 74.7 3.5 74.7 10.3 77.1 11.2 80.4 11.9 83.1 12.8 86.7 13 91.2 13.7 92.6 13.8 92.6 19.3 94 22.1 93.6 25.9 93.1 27.3 90.6 28.4 87 31.2 83.4 34 82.5 36.8 83.2 40.4 80.1 40.1 77.4 38.9 76.2 35 73.8 32.2 70.5 27.1 67.8 26.7 66.6 27.3 65.1 29.8 61.2 27.7 60 24.2 54.9 20 54.9 19.3 65.5 19.3Z"/>`),
  };

  /* labels: the place names come on with the base (Satellite), the roads only if a base change took them off; both go
     off with a base that has its own (Topographic) or none (Plain); setBase. USGS imagery + topo was taken out on
     2026-12-14: its tile service (USGSImageryTopo) answers HTTP 404. */
  const bases = {
    sat: { name: "Satellite", pic: BASE_PIC.sat,
      layer: L.tileLayer(esri("World_Imagery"), { maxZoom: 19, maxNativeZoom: 19, attribution: "Imagery © Esri, Maxar, USDA FSA, USGS" }),
      labels: true },
    topo: { name: "Topographic", pic: BASE_PIC.topo,
      layer: L.tileLayer(usgs("USGSTopo"), { maxZoom: 19, maxNativeZoom: 16, attribution: "USGS The National Map" }),
      labels: false },
    plain: { name: "Plain (no base map)", pic: BASE_PIC.plain, blank: true, layer: new PlainBase(), labels: false },
  };

  map.createPane("thematic").style.zIndex = 350;
  map.createPane("refs").style.zIndex = 420;
  map.createPane("labels").style.zIndex = 465; // the names (js/maplabels.js): above the cover of the other states (mask, 460), so a name at the edge is not cut
  map.getPane("labels").style.pointerEvents = "none";
  map.getPane("refs").style.pointerEvents = "none";

  /* County lines drawn by the Census TIGERweb map service for each tile. Its county layers 1–13 each cover a range of
     map scales, so asking for all of them gives the right detail at every zoom. */
  const TIGER_COUNTIES = "https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/export";
  const CensusCounties = L.TileLayer.extend({
    getTileUrl(c) {
      const a = L.CRS.EPSG3857.project(this._map.unproject([c.x * 256, c.y * 256], c.z));
      const b = L.CRS.EPSG3857.project(this._map.unproject([(c.x + 1) * 256, (c.y + 1) * 256], c.z));
      return `${this._url}?bbox=${a.x},${b.y},${b.x},${a.y}&bboxSR=3857&imageSR=3857&size=256,256`
        + "&layers=show:1,3,5,7,9,11,13&format=png32&transparent=true&f=image";
    },
  });

  const refs = {
    /* the names: cities, towns and counties drawn by the app (js/maplabels.js), white with a wide dark edge, so they read
       on the imagery and on a data layer. Until v=149 Esri's World_Reference_Overlay, drawn for light maps, whose dark
       text was hard to read on Satellite (Esri's World_Boundaries_and_Places, drawn for imagery, was tried: too small and
       thin on busy fields). No river names: the rivers layer shows where they run. */
    labels: { name: "Place and county names", sub: "cities, towns, counties (U.S. Census)",
      layer: WG.mapNames({ pane: "labels", version: ASSET_V }), on: true },
    roads: { name: "Roads and street names", sub: "highways, county roads, streets",
      layer: L.tileLayer(esri("Reference/World_Transportation"), { pane: "refs", maxZoom: 19, opacity: 0.95, attribution: "Roads © Esri, HERE, Garmin, © <a href='https://www.openstreetmap.org/copyright'>OpenStreetMap</a> contributors" }), on: false }, // off at first since v=149 (the owner's choice of 2026-12-16): one tap in Layers brings it
    hydro: { name: "Rivers, streams, lakes", sub: "USGS National Hydrography lines",
      layer: L.tileLayer(usgs("USGSHydroCached"), { pane: "refs", maxZoom: 19, maxNativeZoom: 16, opacity: 0.9, attribution: "USGS National Hydrography" }), on: false }, // off at first: one tap in Layers brings it
    counties: { name: "County lines", sub: "U.S. Census TIGER, exact at every zoom",
      layer: new CensusCounties(TIGER_COUNTIES, { pane: "refs", maxZoom: 19, opacity: 0.85, className: "county-lines", attribution: "Counties: U.S. Census TIGER" }),
      on: false }, // off at first, as the rivers
  };
  // the reference layers of the default map (defaultMap): the names on, the roads, rivers and county lines off
  const DEF_REFS = Object.fromEntries(Object.entries(refs).map(([k, r]) => [k, r.on]));

  const imgOpts = { pane: "thematic", opacity: 0.75, className: "thematic-img", interactive: false }; // at the slider's default (applyOpacity)
  /* A statewide layer is a set of pieces, one for each chosen state that has it. A state's piece is added only while
     the set is on the map and the state is in or near the view (fill, after every move), so the whole US doesn't load
     at once; pieces added stay until the states change. */
  let holdFill = false; // setRegion is moving the map: the pieces wait for the view it ends on
  const NearSet = L.LayerGroup.extend({
    setStates(recs, key) { this.clearLayers(); this._key = key; this._todo = recs.filter(r => this.has(r, key)); return this.fill(); },
    onAdd(m) { L.LayerGroup.prototype.onAdd.call(this, m); this.fill(); },
    fill() {
      if (holdFill || !this._map || !this._todo || !this._todo.length) return this;
      const view = this._map.getBounds().pad(0.5);
      this._todo = this._todo.filter(r => {
        if (!view.intersects(r.overlays.bounds)) return true;
        this.make(r, this._key);
        return false;
      });
      return this;
    },
  });
  // the statewide images (data/states/XX/*.png); the set takes its opacity like one image
  const OverlaySet = NearSet.extend({
    has: (r, key) => !!(r.overlays && r.overlays.files[key]),
    make(r, key) { this.addLayer(L.imageOverlay(`${r.overlays.files[key]}?v=${ASSET_V}`, r.overlays.bounds, { ...imgOpts, opacity: this._op ?? imgOpts.opacity })); },
    setOpacity(o) { this._op = o; this.eachLayer(l => l.setOpacity(o)); return this; },
  });
  // the spring wind layer's downwind arrows
  const ArrowSet = NearSet.extend({
    has: r => !!(r.overlays && r.overlays.windArrows),
    make(r) { windArrows(this, r.overlays.windArrows); },
  });
  const themes = {
    susceptibility: { layer: new OverlaySet(), meta: META.susceptibility, on: true },
    weg: { layer: new OverlaySet(), meta: META.weg, on: false },
    climate: { layer: new OverlaySet(), meta: META.climate, on: false },
    wind: { layer: new OverlaySet(), meta: META.wind, on: false, extra: new ArrowSet() },
  };
  const fillNear = () => Object.values(themes).forEach(t => { t.layer.fill(); if (t.extra) t.extra.fill(); });
  // the legend's % column (js/shares.js): each class measured on the statewide images themselves
  Object.entries(themes).forEach(([k, t]) => { t.shares = { id: `erosion-${k}`, png: k, none: k === "susceptibility" || k === "weg" ? "No data (water, built-up or not surveyed)" : "No data" }; });
  map.on("moveend", fillNear);

  /* Downwind arrows for the spring wind layer (direction soil is carried), length by speed: navy, with a white edge (a
     white line and head drawn under them, a little wider) so they read on Satellite as on Topographic and Plain; the
     saved image draws the same SVG (js/mapimage.js) */
  function windArrows(g, arrows) {
    (arrows || []).forEach(([lat, lon, from, mph]) => {
      const len = 10 + Math.max(0, mph - 8) * 3.2, head = `M0,${-len / 2 - 5} L-4,${-len / 2 + 2} L4,${-len / 2 + 2} Z`;
      const svg = `<svg width="2" height="2" viewBox="-1 -1 2 2"><g transform="rotate(${(from + 180) % 360})">
        <line x1="0" y1="${len / 2}" x2="0" y2="${-len / 2}" stroke="#fff" stroke-width="4" stroke-linecap="round"/>
        <path d="${head}" fill="#fff" stroke="#fff" stroke-width="2.5" stroke-linejoin="round"/>
        <line x1="0" y1="${len / 2}" x2="0" y2="${-len / 2}" stroke="#16324f" stroke-width="2"/>
        <path d="${head}" fill="#16324f"/></g></svg>`;
      L.marker([lat, lon], { pane: "refs", interactive: false, keyboard: false,
        icon: L.divIcon({ className: "wind-arrow", html: svg, iconSize: [2, 2], iconAnchor: [1, 1] }) }).addTo(g);
    });
    return g;
  }

  const soilLayers = {
    nlcd: { name: "Land cover (NLCD 2021)", sub: "cropland, rangeland, shrubland…",
      layer: L.tileLayer.wms("https://www.mrlc.gov/geoserver/mrlc_display/wms", {
        layers: "NLCD_2021_Land_Cover_L48", format: "image/png", transparent: true, pane: "thematic", opacity: 0.6,
        attribution: "NLCD / MRLC" }), on: false,
      // its legend and how its classes are measured (js/landcover.js: NLCD 2021, or the Annual NLCD year chosen on the time bar), for WG.shares.forLegend
      key: "nlcd", get legend() { return WG.landcover ? WG.landcover.ITEM.legend : null; }, get shares() { return WG.landcover ? WG.landcover.ITEM.shares : null; } },
    ssurgo: { name: "Soil map units (SSURGO)", sub: "polygon lines and map symbols, zoom 13+",
      layer: L.tileLayer.wms("https://SDMDataAccess.sc.egov.usda.gov/Spatial/SDM.wms", {
        layers: "mapunitpoly", format: "image/png", transparent: true, pane: "refs", minZoom: 13, maxZoom: 19, opacity: 0.85,
        attribution: "USDA-NRCS SSURGO" }), on: false },
  };

  let baseKey = "sat"; // the default map: Satellite, the data layers on it and the place names over them (defaultMap)
  let plainByRule = false, basePicked = false, plainSaid = false; // Drought & weather's Plain base on a point or an area (droughtBase)
  bases[baseKey].layer.addTo(map);
  Object.values(refs).forEach(r => r.on && r.layer.addTo(map));
  Object.values(themes).forEach(t => t.on && t.layer.addTo(map));
  Object.values(soilLayers).forEach(t => t.on && t.layer.addTo(map));
  /* ---------- the states on the map ----------
     data/states.js lists every state; a state's own file (data/states/XX.json: outline, nearby airports, statewide
     overlays where built) is fetched only when the state is chosen. Any number at once, up to the whole US (L48);
     their statewide images load as the map comes near them (NearSet). Everything outside them is covered and the map
     can't be panned or zoomed away from them. Alaska, Hawaii and Puerto Rico are listed for later: PRISM, gridMET and
     several NOAA maps cover the 48 contiguous states only. */
  const STATE_OF = Object.fromEntries(SI.list.map(x => [x.c, x]));
  const stateFiles = new Map(); // code -> promise of the state's file, with its polygons ready for the inside test
  function prepState(rec) {
    const g = rec.outline;
    rec.polys = (g.type === "MultiPolygon" ? g.coordinates : [g.coordinates]).map(rings => {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      rings[0].forEach(([x, y]) => { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; });
      return { rings, box: [x0, y0, x1, y1] };
    });
    return rec;
  }
  const loadState = code => {
    if (!stateFiles.has(code)) stateFiles.set(code, U.fetchJSON(`data/states/${code}.json?v=${ASSET_V}`, {}, 30000).then(prepState).catch(e => { stateFiles.delete(code); throw e; }));
    return stateFiles.get(code);
  };
  /* Even-odd ray test against a state's outline (Census 1:5M, mainland and islands, within about 0.2 km). */
  function inPolys(polys, lat, lon) {
    return polys.some(({ rings, box }) => {
      if (lon < box[0] || lon > box[2] || lat < box[1] || lat > box[3]) return false;
      let inside = false;
      rings.forEach(r => {
        for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
          const [xi, yi] = r[i], [xj, yj] = r[j];
          if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
        }
      });
      return inside;
    });
  }
  const region = { codes: [], recs: [] };
  const stateAt = (lat, lon) => region.recs.find(r => inPolys(r.polys, lat, lon)) || null; // the chosen state holding the point
  const inRegion = (lat, lon) => !!stateAt(lat, lon);
  /* any contiguous state holding the point: its box first, then its outline (its file is fetched to tell). The record,
     or null with why: "failed" (a state's file could not be read: try again), "edge" (inside a state's box but not its
     outline: water or just outside the coast or border), "outside" (in no contiguous state's box). */
  let whyNot = "outside";
  async function findState(lat, lon) {
    const boxes = SI.list.filter(x => x.l48 && lon >= x.b[0] && lon <= x.b[2] && lat >= x.b[1] && lat <= x.b[3]);
    let failed = null;
    for (const x of boxes) {
      const rec = await loadState(x.c).catch(() => { failed = failed || x.n; return null; });
      if (rec && inPolys(rec.polys, lat, lon)) {
        if (canLive(rec.code)) return rec;
        whyNot = `later:${rec.name}`; // a state this copy does not show yet
        return null;
      }
    }
    whyNot = failed ? `failed:${failed}` : boxes.length ? "edge" : "outside";
    return null;
  }
  const regionName = () => (region.recs.length === 1 ? region.recs[0].name : region.recs.length === L48.length ? "the 48 contiguous states and DC"
    : region.recs.length ? `the ${region.recs.length} chosen states` : "the chosen states");

  map.createPane("mask").style.zIndex = 460; // above every tile and overlay pane, below pins and tooltips
  map.getPane("mask").style.pointerEvents = "none";
  const maskRenderer = L.svg({ pane: "mask", padding: 1 }); // wide padding: no uncovered edge while dragging
  map.options.maxBoundsViscosity = 0.9;
  let regionLayer = null, regionBounds = null, regionSeq = 0, wanted = null, regionDone = Promise.resolve(true);
  /* Show these states: fetch their files, cover the rest, fit the map, fill the statewide layers. false if a file
     could not be read (the states on show stay). keepView: the map is not moved (a state added for a place found);
     at: [lat, lon], the map opens there instead when a chosen state holds it (a link's location). */
  async function setRegion(codes, opts = {}) {
    codes = [...new Set(codes.map(c => String(c).toUpperCase()).flatMap(c => (c === "US" ? L48 : [c])).filter(c => STATE_OF[c] && STATE_OF[c].l48 && canLive(c)))];
    if (!codes.length) codes = LIVE ? LIVE48.slice(0, 1) : ["TX"];
    const my = ++regionSeq;
    wanted = codes;
    let recs;
    const fresh = codes.filter(c => !stateFiles.has(c)).length;
    if (fresh > 6) U.toast(`Loading ${fresh} states…`);
    const done = Promise.all(codes.map(loadState));
    regionDone = done.then(() => true, () => false);
    try { recs = await done; } catch (e) { if (my === regionSeq) { wanted = null; U.toast(`Could not load the state's file (${e.message || e}). Try again.`); } return false; }
    if (my !== regionSeq) return false; // a later choice won: it holds these states too when it was an added one
    wanted = null;
    region.codes = codes; region.recs = recs; state.region = codes;
    if (regionLayer) map.removeLayer(regionLayer);
    const geos = recs.map(r => r.outline), gc = { type: "GeometryCollection", geometries: geos };
    const holes = geos.flatMap(g => (g.type === "MultiPolygon" ? g.coordinates : [g.coordinates]).map(p => p[0].map(([x, y]) => [y, x])));
    const world = [[-85, -180], [-85, 180], [85, 180], [85, -180]];
    const bg = getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() || "#f3f1ea";
    regionLayer = L.layerGroup([
      L.polygon([world, ...holes], { renderer: maskRenderer, stroke: false, fillColor: bg, fillOpacity: 1, interactive: false }),
      L.geoJSON(gc, { renderer: maskRenderer, interactive: false, style: { color: "#33403a", weight: 2, fill: false } }),
    ]).addTo(map);
    regionBounds = L.latLngBounds(recs.map(r => [[r.box[1], r.box[0]], [r.box[3], r.box[2]]]).flat());
    holdFill = true; // the statewide pieces: those in or near the view the map ends on
    try {
      Object.entries(themes).forEach(([k, t]) => { t.layer.setStates(recs, k); if (t.extra) t.extra.setStates(recs, k); });
      map.setMaxBounds(regionBounds.pad(0.2));
      fitMinZoom();
      // a link's location in a chosen state: the map opens on it, so only the pieces near it load (not the whole US)
      const at = opts.at && recs.some(r => inPolys(r.polys, opts.at[0], opts.at[1])) ? opts.at : null;
      if (at) map.setView(at, state.theme === "drought" ? DR_ZOOM : 13, { animate: false }); // Drought & weather's maps are read at a region's size (droughtZoom)
      else if (!opts.keepView) map.fitBounds(regionBounds, { animate: false });
      refs.labels.layer.setStates(codes.map(c => [c, STATE_OF[c].b])); // the names of the chosen states, for the view the map ends on
    } finally { holdFill = false; }
    fillNear();
    applyOpacity();
    const all = codes.length === L48.length && !LIVE;
    $("#regionLabel").textContent = all ? "Whole US" : recs.length > 1 ? `${recs.length} states` : recs[0].name;
    $("#regionLabel").dataset.short = all ? "US" : recs.length > 1 ? `${recs.length}` : recs[0].code;
    $("#regionBtn").title = `States on the map: ${all ? "the 48 contiguous states and DC" : recs.map(r => r.name).join(", ")}`;
    drawHint();
    renderLegend();
    document.dispatchEvent(new Event("wg-states")); // the Soil tab's Land cover card counts the new states (js/landcover.js)
    if (WG.timemap) WG.timemap.setStates(recs);
    try { localStorage.setItem("fg.states", statesQ(codes)); } catch (e) { /* storage off */ }
    if (state.site && !stateAt(state.site.lat, state.site.lon)) $("#closePanelBtn").click(); // the location's state was taken off
    if (state.site) { try { history.replaceState(null, "", `?lat=${state.site.lat.toFixed(5)}&lon=${state.site.lon.toFixed(5)}${windQ()}${UN.query()}${KEEP_Q}`); } catch (e) { /* file:// */ } }
    else bareUrl();
    return true;
  }
  /* The hint on the map while no place is open: what a tap gives in the theme on show, with two ways to start under it,
     the reader's own location and another state (left out where this copy shows some states only). 2026-12-22, the design
     round: "Tap anywhere in Texas" did not say what for. */
  const HINT = { fieldplan: w => `Tap your field in ${w} for its fertilizer and water plan`, soilmaps: w => `Tap anywhere in ${w} for its soil, moisture and watershed`,
    erosion: w => `Tap anywhere in ${w} for its wind-erosion risk`, drought: w => `Tap anywhere in ${w} for its drought, rain and forecast` };
  const drawHint = () => { $("#hintWhere").textContent = (HINT[state.theme] || (w => `Tap anywhere in ${w}`))(regionName()); };
  $('#hint [data-hint="loc"]').addEventListener("click", () => $("#locateBtn").click());
  $('#hint [data-hint="ask"]').addEventListener("click", () => openAsk());
  if (LIVE) $('#hint [data-hint="state"]').hidden = true;
  else $('#hint [data-hint="state"]').addEventListener("click", () => setTimeout(() => openPicker(true), 0)); // after this click, which would close it (the listener below)
  // a place outside the states on show: its state is added; the state's record, or null with the reason shown
  async function ensureState(lat, lon) {
    const here = stateAt(lat, lon);
    if (here) return here;
    const rec = await findState(lat, lon);
    if (!rec) {
      U.toast(whyNot.startsWith("later:") ? `${whyNot.slice(6)} comes later: ${WG.config.name} shows ${LIVE48.map(c => STATE_OF[c].n).join(", ")} for now.`
        : whyNot.startsWith("failed:") ? `Could not load ${whyNot.slice(7)}'s file. Check the connection and try again.`
        : whyNot === "edge" ? "That point is on water or just outside the state outlines. Pick a point on land."
        : `That point is outside the 48 contiguous states ${WG.config.name} covers so far (Alaska, Hawaii and Puerto Rico come later).`, 5000);
      return null;
    }
    const base = wanted || region.codes; // the states asked for last, so a choice still loading isn't dropped
    if (base.includes(rec.code)) { await regionDone; return stateAt(lat, lon); }
    if (!(await setRegion([...base, rec.code], { keepView: true }))) return null;
    U.toast(`${rec.name} added to the map.`);
    return stateAt(lat, lon);
  }
  function fitMinZoom() { // no zooming out past the chosen states; the old limit is cleared first, as getBoundsZoom is clamped by it
    if (!regionBounds) return;
    map.options.minZoom = 0;
    map.setMinZoom(Math.max(3, map.getBoundsZoom(regionBounds.pad(0.05))));
  }
  map.on("resize", fitMinZoom);

  /* the picker: a checklist of states, any number ticked, or the whole US at once; Show loads them */
  const pop = $("#regionPop");
  let pick = new Set(); // the states ticked while the picker is open (the filter hides some of them)
  function pickCount() {
    const n = pick.size, all = $("#regionAll");
    all.checked = n === LIVE48.length; all.indeterminate = n > 0 && n < LIVE48.length;
    $("#regionCount").textContent = n === L48.length ? "Whole US" : n ? `${n} chosen` : "Choose any number";
    $("#regionApply").disabled = !n;
  }
  /* A row a state: its box, for several at once with Show, and "only", which shows that state at once, as Enter in the
     filter does when one state matches or is named whole ("kansas", "NE"). 2026-12-22, the design round: Texas to Nebraska
     took four steps, and a dot beside every state (its statewide maps) told nothing, as each has them. A copy with some
     states only lists those (js/config.js live). */
  const pickList = () => {
    const f = $("#regionFilter").value.trim().toLowerCase();
    return SI.list.filter(x => canLive(x.c) && (!f || x.n.toLowerCase().includes(f) || x.c.toLowerCase() === f)).sort((a, b) => a.n.localeCompare(b.n));
  };
  function renderPicker() {
    $("#regionList").innerHTML = pickList().map(x => {
      const on = pick.has(x.c), off = !x.l48;
      return `<div class="rp-row"><label class="${off ? "off" : ""}"${off ? ' title="Later: several sources cover the 48 contiguous states only"' : ""}><input type="checkbox" value="${x.c}" ${on ? "checked" : ""} ${off ? "disabled" : ""}>${esc(x.n)}${off ? " <small>(later)</small>" : ""}</label>${off ? ""
        : `<button type="button" class="rp-only" data-only="${x.c}" aria-label="Show ${esc(x.n)} only">only</button>`}</div>`;
    }).join("") || '<p class="fine">No state here matches.</p>';
    pickCount();
  }
  function showOnly(code) { openPicker(false); $("#regionBtn").focus({ preventScroll: true }); setRegion([code]); }
  function openPicker(open) {
    if (open) { pop.hidden = true; pick = new Set(region.codes); $("#regionFilter").value = ""; renderPicker(); }
    pop.hidden = !open;
    $("#regionBtn").setAttribute("aria-expanded", String(open));
    if (open) $("#regionFilter").focus({ preventScroll: true });
  }
  $("#regionBtn").addEventListener("click", () => openPicker(pop.hidden));
  $("#regionCancel").addEventListener("click", () => openPicker(false));
  $("#regionFilter").addEventListener("input", renderPicker);
  $("#regionFilter").addEventListener("keydown", e => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    const t = e.target.value.trim().toLowerCase(), can = pickList().filter(x => x.l48), x = t && (can.find(s => s.n.toLowerCase() === t || s.c.toLowerCase() === t) || (can.length === 1 && can[0]));
    if (x) showOnly(x.c);
  });
  $("#regionList").addEventListener("click", e => { const b = e.target.closest("[data-only]"); if (b) showOnly(b.dataset.only); });
  if (LIVE) $("#regionNote").textContent = "The other states come later.";
  $("#regionList").addEventListener("change", e => { // in place, so the box just ticked keeps the focus
    const i = e.target;
    if (i.checked) pick.add(i.value); else pick.delete(i.value);
    pickCount();
  });
  if (LIVE) $("#regionAll").closest("label").hidden = true; // no Whole US while some states come later
  const tickAll = on => { pick = new Set(on ? LIVE48 : []); $$("#regionList input").forEach(i => { i.checked = pick.has(i.value); }); pickCount(); };
  $("#regionAll").addEventListener("change", e => tickAll(e.target.checked));
  $("#regionNone").addEventListener("click", () => tickAll(false));
  $("#regionApply").addEventListener("click", async () => {
    const codes = SI.list.map(x => x.c).filter(c => pick.has(c));
    openPicker(false);
    $("#regionBtn").focus({ preventScroll: true });
    if (codes.length) await setRegion(codes);
  });
  let pickerTap = false; // the pointer went down outside the open picker: that tap only closes it
  document.addEventListener("pointerdown", e => { pickerTap = !pop.hidden && !e.target.closest("#regionBox"); }, true);
  document.addEventListener("click", e => { if (!pop.hidden && !e.target.closest("#regionBox")) openPicker(false); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !pop.hidden) { openPicker(false); $("#regionBtn").focus(); } });
  L.DomEvent.disableClickPropagation($("#regionBox"));

  /* ---------- layer sheet ---------- */
  function buildLayerSheet() {
    $("#baseGrid").innerHTML = Object.entries(bases).map(([k, b]) =>
      `<button data-base="${k}" class="${k === baseKey ? "on" : ""}" aria-pressed="${k === baseKey}"><i${b.blank ? ' class="blank"' : ""}>${b.pic}</i>${esc(b.name)}</button>`).join("");
    const toggle = (group, key, item, swatch) => `<label class="toggle"><input type="checkbox" data-group="${group}" data-key="${key}" ${item.on ? "checked" : ""}>
      <span>${esc(item.name || item.meta.title)}<small>${esc(item.sub || (item.meta && (group === "themes" ? legendText(key, item.meta).unit : item.meta.unit)) || "")}</small></span>${swatch || ""}</label>`;
    $("#refToggles").innerHTML = Object.entries(refs).map(([k, r]) => toggle("refs", k, r)).join("");
    $("#themeToggles").innerHTML = Object.entries(themes).map(([k, t]) => toggle("themes", k, t,
      `<i class="sw2" style="background:linear-gradient(90deg,${(t.meta.legend || []).map(l => l.color).join(",")})"></i>`)).join("");
    $("#soilToggles").innerHTML = Object.entries(soilLayers).map(([k, r]) => toggle("soilLayers", k, r)).join("");
    const th = state.theme, T = WG.weather.THEMES.find(t => t.key === th);
    $("#themeSeg").innerHTML = themeOrder().map(k => WG.weather.THEMES.find(t => t.key === k)).map(t => `<button data-theme="${t.key}" class="${t.key === th ? "on" : ""}">${esc(t.name)}</button>`).join("");
    if ($("#orderReset")) { $("#orderReset").title = `The theme bar's tabs in the default order: ${defOrder().map(themeName).join(", ")}`; $("#orderBox").hidden = themeOrder().join() === defOrder().join(); } // only once the order was changed (2026-12-22)
    $("#themeNote").textContent = T.note;
    $("#erosionBox").hidden = th !== "erosion";
    $("#liveBox").hidden = th === "erosion";
    if (th !== "erosion") {
      $("#liveTitle").textContent = T.layersTitle;
      $("#liveToggles").innerHTML = Object.entries(live[th]).map(([k, it]) => (it.head ? `<h5 class="lv-head">${esc(it.head)}</h5>` : "") + toggle("live", k, it, it.swatch ? `<i class="sw2" style="background:${it.swatch}"></i>` : "")).join("")
        + (T.controls ? T.controls() : ""); // a theme's own choices under its layers (the soil maps' depths and element)
      $("#liveNote").textContent = T.layersNote || "";
    }
  }
  /* ---------- themes: what the map shows ----------
     Wind erosion, soil maps, or drought and weather. A theme puts its overlay on the map (one at a time, the last chosen) and
     gives the panel its tabs; the live layers and the tabs' data are in js/weather.js. */
  // grp: the group a layer is in (Drought, Rain, Temperature: its own head, else the last one above it)
  const live = Object.fromEntries(Object.entries(WG.weather.layers).map(([t, list]) => { let g = null; return [t, Object.fromEntries(list.map(x => [x.key, { ...x, on: false, grp: (g = x.head || g) }]))]; }));
  // the group each Drought & weather tab is about, and the layer last chosen in each group (showTab's mapFollows)
  const TAB_GRP = { rain: "Rain", temp: "Temperature", drought: "Drought", droughthist: "Drought" }, lastIn = {}, FIRST_IN = { Rain: "qpe7" }; // FIRST_IN: the layer a group opens on when not its first (mapFollows)
  const choice = { erosion: Object.keys(themes).find(k => themes[k].on) || null,
    // a theme marked startOff opens with none of its layers on (the Field plan's crop map is slow to draw: on by choice)
    ...Object.fromEntries(Object.entries(WG.weather.layers).map(([t, list]) => [t, (WG.weather.THEMES.find(T => T.key === t) || {}).startOff ? null : (list.find(x => x.def) || list[0] || {}).key || null])) };
  const START = { ...choice }; // each theme's first layer, which a theme chosen with no data layer on opens on again (setTheme)
  const groups = { refs, themes, soilLayers, live: new Proxy({}, { get: (_, k) => live[state.theme] && live[state.theme][k] }) };
  const showItem = (it, v) => { [it.layer, it.extra].filter(Boolean).forEach(l => (v ? l.addTo(map) : map.removeLayer(l))); };
  /* Wind erosion and Soil maps open on their Overview: their other tabs (data-detail in index.html) are the details.
     The Details card, last on the Overview, brings them out and puts them away. They are put away on each visit and
     whenever the theme changes, so a theme opens on its Overview, unless the address names one of its detail tabs
     (&tab=, linkTab: 2026-12-15), which opens with them out. A link to a detail tab (an Overview row's or card's link,
     Wind erosion › Soil's link to Soil maps › Soil, the land cover key) brings them out first. The choice is not kept:
     the one older versions saved (fg.details) is removed. */
  let details = false;
  try { localStorage.removeItem("fg.details"); } catch (e) { /* storage off */ }
  const isDetail = name => !!$(`.tabs button[data-tab="${name}"][data-detail]`);
  /* Tabs that share a panel. The Field plan's tabs, Fertilizer, Irrigation and Fertigation (the owner's choices of
     2026-12-15), show one panel (#tab-fieldplan) drawn once by js/fieldplan.js, so the crop, the water and the planting
     date chosen on one hold on the others. The tab on show only says which parts show: showTab writes it on the panel
     (data-fp-view, "fert", "water" or "fertig", FP_VIEW) before the panel is drawn, and css/app.css hides the other tabs'
     parts, so a switch between them is at once and draws nothing again. More tabs can share the panel the same way: a button in
     index.html, PANE and FP_VIEW here, the view's line in css/app.css's hide rule, and data-fp-for on its parts in
     js/fieldplan.js. pane(tab): the panel a tab shows, its "tab-" id and its drawing (wx); tabOf: the old single
     Field plan tab's name ("fieldplan", a link or a call by it) opens the first of its tabs, Fertilizer, and so does
     Fertigation while it is hidden (fgOff). Defined here, before the first showTab (setTheme at the start).
     The Fertigation tab shows only while the plan's water is irrigated (the owner, 2026-12-21: "Ferigation option should
     appear only if the user inputs that the planting system is irrigated in Fertilizer / water"); rice counts, as the
     plan grows it flooded. While dryland, and before a place has a plan, it is hidden (fgOff: js/fieldplan.js
     irrigated(); at a new place not drawn yet, the water its plan will start at), so nothing opens it then: a link's
     &tab=fertigation opens Fertilizer, as the water starts at dryland on every page load, and the address then names
     no tab. tabRow applies it, so a change of theme, Show or Hide details and the first paint keep it; js/fieldplan.js
     calls fpWater (below) after each drawing of its choices, and a new place (selectSite) calls it at once, as its
     water starts at dryland (rice aside). */
  const fgOff = () => !(WG.fieldplan && WG.fieldplan.irrigated && WG.fieldplan.irrigated());
  const PANE = { fertilizer: "fieldplan", irrigation: "fieldplan", fertigation: "fieldplan" }, FP_VIEW = { fertilizer: "fert", irrigation: "water", fertigation: "fertig" };
  const pane = name => PANE[name] || name, tabOf = name => (name === "fieldplan" || (name === "fertigation" && fgOff()) ? "fertilizer" : name);
  function tabRow() {
    $$(".tabs button[data-tab]").forEach(b => { b.hidden = !b.dataset.for.split(" ").includes(state.theme) || (!details && b.hasAttribute("data-detail")) || (b.dataset.tab === "fertigation" && fgOff()); });
    syncDetails();
  }
  /* The Details card: WG.app.detailsCard(theme) gives its HTML, "" for a theme without one. While the details are
     hidden it names the detail tabs and what they hold, with Show details: they come out and the first one opens. While
     they are out it says so, with Hide details. tabRow keeps every copy on the page in step, and one click handler
     (on [data-details]) serves them all. Drought's is its History card (js/weather.js). */
  const DETAIL_TABS = {
    erosion: ["Wind, Soil and Practices", "the wind month by month, the soil and your soil test, and a control plan for your land"],
    soilmaps: ["Soil, Soil moisture and Basin", "the soil's layers and chemistry, soil moisture over time, and the watershed's runoff and soil loss"],
  };
  const dcLine = t => (details ? `The ${DETAIL_TABS[t][0]} tabs are open in the row above.` : `${DETAIL_TABS[t][0]}: ${DETAIL_TABS[t][1]}.`);
  const dcBtn = () => (details ? "Hide details" : "Show details");
  function detailsCard(theme) {
    if (!DETAIL_TABS[theme]) return "";
    return `<div class="card cta dt-card" data-details-card="${theme}"><div><h3>More detail</h3><p class="fine">${esc(dcLine(theme))}</p></div>
      <button type="button" class="btn" data-details>${dcBtn()}</button></div>`;
  }
  function syncDetails() {
    $$("[data-details-card]").forEach(c => {
      const t = c.dataset.detailsCard, p = c.querySelector("p"), b = c.querySelector("[data-details]");
      if (!DETAIL_TABS[t] || !p || !b) return;
      p.textContent = dcLine(t);
      b.textContent = dcBtn();
    });
  }
  WG.app = { ...(WG.app || {}), detailsCard };
  $("#tab-overview").insertAdjacentHTML("beforeend", detailsCard("erosion"));
  $("#panel").addEventListener("click", e => {
    if (!e.target.closest("[data-details]")) return;
    details = !details;
    tabRow();
    const first = $(".tabs button[data-detail]:not([hidden])"), on = $(".tabs button.active");
    // out: the theme's first detail tab opens at its top, with keyboard focus on its tab
    if (details && first) { showTab(first.dataset.tab); first.focus({ preventScroll: true }); return; }
    if (!on || on.hidden) showTab($(".tabs button[data-tab]:not([hidden])").dataset.tab); // put away while one was on show: the Overview
    else { fitTabRow(); urlNow(); } // the row's length changed, not its box: its end fade is measured again; with DOWNLOAD on show, a detail tab shown before it and put away now drops from the address (linkTab)
    if (!details) WG.say("The detail tabs are hidden");
  });
  /* tab: the tab to open (a link to another theme's tab), else the one on show if it belongs, else the theme's first.
     picked: chosen by the reader (the theme bar, the layer sheet's themes, the theme on show too; Wind erosion › Soil's
     link to Soil maps › Soil). A theme chosen opens on the default map (defaultMap) with its own overlay alone on top:
     the land cover and the soil map units go off. The land cover key's link (not picked) opens Soil maps on the default
     map with the land cover kept as its map. */
  function setTheme(t, tab, picked) {
    const was = state.theme;
    tab = tab && tabOf(tab); // the old Field plan tab's name: its first tab, Fertilizer
    state.theme = WG.weather.THEMES.some(x => x.key === t) ? t : themeOrder()[0];
    if (state.theme !== was) U.toastHide(); // a message of the theme left (Drought's Plain base) does not stay over this one; before droughtBase, which may give its own
    /* The Field plan opens where it was left, its tab and its place on the page, when it is chosen again at the same point in
       this visit (2026-12-22: comparing drought with an irrigation plan meant finding the place each time). A new point
       forgets it (state.token); DOWNLOAD on show stays on show; the other themes open on their Overview */
    const btn = $(".tabs button.active"), dl = !!btn && btn.dataset.tab === "download";
    if (was === "fieldplan" && state.theme !== was && state.site) fpAt = { token: state.token, tab: tabOn, top: dl ? 0 : $("#panelBody").scrollTop };
    const back = state.theme === "fieldplan" && was !== "fieldplan" && !tab && !dl && state.site && fpAt && fpAt.token === state.token ? fpAt : null;
    if (back) tab = back.tab;
    if (picked) Object.entries(soilLayers).forEach(([k, s]) => { if (s.on) setToggle("soilLayers", k, false); });
    // chosen with no data layer on (its layers turned off, or after the logo's reset): its first layer again (none for the Field plan)
    if (picked && !choice[state.theme]) choice[state.theme] = START[state.theme];
    Object.entries(themes).forEach(([k, it]) => { const on = state.theme === "erosion" && k === choice.erosion; if (it.on !== on) { it.on = on; showItem(it, on); } });
    Object.entries(live).forEach(([tk, set]) => Object.entries(set).forEach(([k, it]) => { const on = tk === state.theme && k === choice[tk]; if (it.on !== on) { it.on = on; showItem(it, on); } }));
    if (picked || state.theme !== was) defaultMap(true);
    droughtBase(); // Drought & weather chosen with a point or an area set: the Plain base
    applyOpacity();
    renderLegend();
    renderThemeBar();
    if (!$("#layerSheet").hidden) buildLayerSheet();
    drawHint();
    /* the panel's tabs: those of this theme. Another theme opens with its details put away, and a link to one of its
       detail tabs brings them out; the tab on show stays if it belongs, else the theme's first opens */
    if (state.theme !== was) { details = false; tabOn = null; fgNote = false; } // tabOn: DOWNLOAD kept on show names no tab of the theme left or of this one (linkTab); fgNote: a link's Fertigation note is not given once the reader has gone to another theme
    if (tab && isDetail(tab)) details = true;
    tabRow();
    const on = $(".tabs button.active"), to = tab && $(`.tabs button[data-tab="${tab}"]:not([hidden])`);
    showTab(to ? tab : on && !on.hidden ? on.dataset.tab : $(".tabs button[data-tab]:not([hidden])").dataset.tab);
    if (back && to) { const pb = $("#panelBody"), top = back.top; pb.scrollTop = top; setTimeout(() => { if (state.theme === "fieldplan" && tabOn === back.tab && pb.scrollTop === 0) pb.scrollTop = top; }, 60); } // again once drawn
    droughtZoom(was);
    pageTitle();
    try {
      if (state.site) history.replaceState(null, "", `?lat=${state.site.lat.toFixed(5)}&lon=${state.site.lon.toFixed(5)}${windQ()}${UN.query()}${KEEP_Q}`);
      else bareUrl();
    } catch (e) { /* file:// */ }
  }
  let fpAt = null; // the Field plan as it was left: { token, tab, top }
  /* Drought & weather's maps show a region's pattern, not a field's: at zoom 13 the Drought Monitor is one flat colour
     (2026-12-22, the design round). Choosing the theme with a place open and the map at zoom 11 or nearer goes to 8;
     leaving it gives the zoom back, unless the reader has zoomed since. A new place opens in it at 8 or nearer
     (selectSite), and at its usual zoom once another theme is chosen. */
  const DR_ZOOM = 8;
  let drBack = null; // { z: the zoom to give back, now: the one the app set }
  function droughtZoom(was) {
    const inDr = state.theme === "drought";
    if (!state.site || inDr === (was === "drought")) return;
    const ll = L.latLng(state.site.lat, state.site.lon), z = pendingView ? pendingView.z : map.getZoom();
    const go = x => { if (pendingView) pendingView = { ll, z: x }; else map.setView(seat(ll, x), x, { animate: !RM }); };
    if (!inDr) { if (drBack && Math.abs(z - drBack.now) < 0.5) go(drBack.z); drBack = null; }
    else if (z >= 11) { drBack = { z, now: Math.max(DR_ZOOM, map.getMinZoom()) }; go(drBack.now); }
    else drBack = null;
  }
  // the page's title names the place and the theme, so a browser's tab, a bookmark or a link sent on says what it opens (2026-12-22)
  function pageTitle() {
    const s = state.site, at = s ? (state.place || "").replace(/^Near [^,]+, (?=.)/, "") || `${s.lat.toFixed(3)}, ${s.lon.toFixed(3)}` : "";
    document.title = at ? `${at} · ${themeName(state.theme)} · ${WG.config.name}` : WG.config.name;
  }
  /* The theme bar: a row of tabs (role tablist in index.html) in the reader's order (themeOrder, at the top). The theme
     on show is the selected tab and the bar's one stop for Tab; the arrow keys, Home and End move along the tabs, Enter
     or Space chooses the one reached. Its order is the reader's: drag a tab with the mouse, or press and hold it on a
     touch screen and slide it, or move the one in focus with Alt+← or Alt+→ (themeDrag); Layers' Default tab order puts
     it back. A tab with the focus keeps it when the bar is drawn again. */
  function renderThemeBar() {
    const bar = $("#themeBar"), had = bar.contains(document.activeElement) ? document.activeElement.dataset.theme : null;
    bar.innerHTML = themeOrder().map(k => WG.weather.THEMES.find(t => t.key === k)).map(t => { const on = t.key === state.theme;
      return `<button type="button" role="tab" data-theme="${t.key}" class="${on ? "on" : ""}" aria-selected="${on}" tabindex="${on ? 0 : -1}" aria-controls="map" aria-keyshortcuts="Alt+ArrowLeft Alt+ArrowRight" title="${esc(t.title)}">${t.icon}<span class="full">${esc(t.name)}</span><span class="short">${esc(t.short)}</span></button>`; }).join("");
    centreTheme();
    const f = had && bar.querySelector(`[data-theme="${had}"]`);
    if (f) f.focus({ preventScroll: true });
  }
  // a narrow screen scrolls the bar: the theme on show stays in view, also once the bar has another width (the results opened, the
  // map resized: 2026-12-22, its word was cut at the bar's edge), but not under a tab being dragged
  function centreTheme() { const bar = $("#themeBar"), on = $("#themeBar .on"); if (on) bar.scrollLeft = Math.max(0, on.offsetLeft - (bar.clientWidth - on.offsetWidth) / 2); }
  {
    let w = 0;
    if (window.ResizeObserver) new ResizeObserver(() => { const bar = $("#themeBar"); if (bar.clientWidth === w || bar.classList.contains("dragging")) return; w = bar.clientWidth; centreTheme(); }).observe($("#themeBar"));
  }
  // the order as the bar shows it, kept on this device (the default order is not kept: a later default then applies)
  function saveOrder(keys) {
    try { if (keys.join() === defOrder().join()) localStorage.removeItem(ORDER_KEY); else localStorage.setItem(ORDER_KEY, JSON.stringify(keys)); } catch (e) { /* storage off: for this visit */ }
    if (!$("#layerSheet").hidden) buildLayerSheet();
  }
  if ($("#orderReset")) $("#orderReset").addEventListener("click", () => { // (absent from a page cached before v=141)
    const was = themeOrder().join() === defOrder().join();
    saveOrder(defOrder());
    renderThemeBar();
    const msg = `${was ? "The tabs are already in the default order" : "The tabs are back in the default order"}: ${defOrder().map(themeName).join(", ")}`;
    U.toast(msg, 3000); WG.say(msg);
    const next = $("#themeSeg .on"); // the button has gone with the order it put back: the focus stays in the sheet
    if (next && $("#orderBox").hidden) next.focus({ preventScroll: true });
  });
  $("#themeBar").addEventListener("click", e => { const b = e.target.closest("[data-theme]"); if (b) setTheme(b.dataset.theme, null, true); });
  /* rows that scroll sideways (the theme bar, the Methods sheet's sections, the unit systems): the mouse wheel scrolls
     them too, and a fade marks the side that has more (css: .more-l, .more-r) */
  function sideScroll(el) {
    if (!el || el.dataset.side) return;
    el.dataset.side = "1";
    const mark = () => {
      const max = el.scrollWidth - el.clientWidth, some = max > 6; // a few pixels hidden need no fade
      el.classList.toggle("more-l", some && el.scrollLeft > 1);
      el.classList.toggle("more-r", some && el.scrollLeft < max - 1);
    };
    el.addEventListener("wheel", e => {
      if (e.ctrlKey || el.scrollWidth <= el.clientWidth + 1) return;
      const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      const x = el.scrollLeft;
      el.scrollLeft += e.deltaMode === 1 ? d * 16 : e.deltaMode === 2 ? d * el.clientWidth : d;
      if (el.scrollLeft !== x) { e.preventDefault(); mark(); } // at either end the page scrolls as usual
    }, { passive: false });
    el.addEventListener("scroll", mark, { passive: true });
    if (window.ResizeObserver) new ResizeObserver(mark).observe(el);
    if (window.MutationObserver) new MutationObserver(mark).observe(el, { childList: true, subtree: true, characterData: true });
    mark();
  }
  [$("#themeBar"), ...document.querySelectorAll(".seg-nav")].forEach(sideScroll);
  (function themeDrag() {
    const bar = $("#themeBar");
    let d = null, skipClick = false;
    const keep = () => saveOrder([...bar.querySelectorAll("[data-theme]")].map(b => b.dataset.theme));
    const begin = () => { d.on = true; d.b.classList.add("dragging"); bar.classList.add("dragging"); if (d.touch && navigator.vibrate) navigator.vibrate(10); };
    // the dragged theme goes before the first other one whose middle is right of the pointer; it follows the pointer
    const follow = x => {
      const others = [...bar.querySelectorAll("[data-theme]")].filter(b => b !== d.b);
      const next = others.find(b => { const r = b.getBoundingClientRect(); return x < r.left + r.width / 2; }) || null;
      if (next !== d.b.nextElementSibling) bar.insertBefore(d.b, next);
      const base = d.b.getBoundingClientRect().left - d.tx;
      d.tx = x - d.grab - base; d.b.style.transform = `translateX(${d.tx}px)`;
    };
    bar.addEventListener("pointerdown", e => {
      const b = e.target.closest("[data-theme]");
      if (!b || e.button > 0) return;
      d = { b, id: e.pointerId, x0: e.clientX, y0: e.clientY, grab: e.clientX - b.getBoundingClientRect().left, tx: 0, on: false, touch: e.pointerType !== "mouse" };
      if (d.touch) d.timer = setTimeout(() => { if (d && !d.on) begin(); }, 350); // press and hold: a quick swipe still scrolls the bar
    });
    window.addEventListener("pointermove", e => {
      if (!d || e.pointerId !== d.id) return;
      const dx = e.clientX - d.x0, dy = e.clientY - d.y0;
      if (!d.on) {
        if (d.touch) { if (Math.hypot(dx, dy) > 8) { clearTimeout(d.timer); d = null; } return; }
        if (Math.abs(dx) < 6) return;
        begin();
      }
      e.preventDefault();
      follow(e.clientX);
    });
    const end = e => {
      if (!d || (e && e.pointerId !== d.id)) return;
      clearTimeout(d.timer);
      if (d.on) {
        d.b.classList.remove("dragging"); bar.classList.remove("dragging"); d.b.style.transform = "";
        keep(); skipClick = true; setTimeout(() => { skipClick = false; }, 60); // the click that ends a drag opens nothing
        const all = [...bar.querySelectorAll("[data-theme]")];
        WG.say(`${themeName(d.b.dataset.theme)}: place ${all.indexOf(d.b) + 1} of ${all.length}`);
      }
      d = null;
    };
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    bar.addEventListener("click", e => { if (skipClick) { e.preventDefault(); e.stopImmediatePropagation(); skipClick = false; } }, true);
    bar.addEventListener("touchmove", e => { if (d && d.on) e.preventDefault(); }, { passive: false }); // a drag on a touch screen does not scroll the bar
    bar.addEventListener("contextmenu", e => { if (d && d.touch) e.preventDefault(); }); // the long press's menu
    bar.addEventListener("keydown", e => {
      const b = e.target.closest("[data-theme]");
      if (!b || e.ctrlKey || e.metaKey || e.shiftKey) return;
      const all = [...bar.querySelectorAll("[data-theme]")], i = all.indexOf(b);
      if (!e.altKey) { // along the tabs: the focus moves, the theme does not change until Enter or Space
        const j = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: all.length - 1 }[e.key];
        if (j === undefined) return;
        e.preventDefault();
        all[(j + all.length) % all.length].focus();
        return;
      }
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault();
      if (e.key === "ArrowLeft" && b.previousElementSibling) bar.insertBefore(b, b.previousElementSibling);
      if (e.key === "ArrowRight" && b.nextElementSibling) bar.insertBefore(b.nextElementSibling, b);
      b.focus(); keep();
      const now = [...bar.querySelectorAll("[data-theme]")];
      WG.say(`${themeName(b.dataset.theme)}: place ${now.indexOf(b) + 1} of ${now.length}`);
    });
  })();

  function setBase(k) {
    if (!bases[k]) k = "sat"; // a base no longer offered (USGS imagery + topo, taken out on 2026-12-14): Satellite
    map.removeLayer(bases[baseKey].layer);
    baseKey = k;
    bases[k].layer.addTo(map);
    bases[k].layer.bringToBack();
    /* the names and the roads overlays are drawn for imagery: off with a base that has its own names and roads
       (Topographic) or none (Plain), either can be turned on again in Layers. Satellite always brings the names back,
       and the roads only if a base change took them off (byBase), as they are off at first since v=149; a tick in
       Layers clears byBase (setToggle), so the reader's own choice wins */
    refs.labels.layer.setLight(k !== "sat"); // dark names with a white edge on a light base, if ticked there
    ["labels", "roads"].forEach(n => {
      const r = refs[n];
      if (!bases[k].labels && r.on) { map.removeLayer(r.layer); r.on = false; r.byBase = true; }
      if (bases[k].labels && !r.on && (n === "labels" || r.byBase)) { r.layer.addTo(map); r.on = true; }
      if (bases[k].labels) r.byBase = false;
    });
    buildLayerSheet();
  }

  function setToggle(group, key, on) {
    const item = groups[group][key], show = showItem;
    item.on = on;
    if (group === "refs") item.byBase = false; // a reference layer set here stays as set when Satellite comes back (setBase)
    show(item, on);
    // a switch from elsewhere (the Soil tab's tile, the Basin tab, the legend's link) ticks or unticks the sheet's box too, so the next tap there does the opposite
    const cb = $(`#layerSheet input[data-group="${group}"][data-key="${key}"]`);
    if (cb) cb.checked = on;
    if (group === "themes") choice.erosion = on ? key : null;
    if (group === "live") choice[state.theme] = on ? key : null;
    if (group === "live" && on && item.grp) lastIn[item.grp] = key; // the layer a tab of its group brings back (showTab)
    const set = group === "themes" ? themes : group === "live" ? live[state.theme] : null;
    if (set && on) {
      // one thematic overlay at a time keeps the map readable
      Object.entries(set).forEach(([k, t]) => { if (k !== key && t.on) { t.on = false; show(t, false); } });
      buildLayerSheet();
      applyOpacity();
    }
    if (group === "live") droughtBase(); // a Drought & weather layer turned on or off, or the map following a tab (mapFollows)
    renderLegend();
  }

  $("#layerSheet").addEventListener("click", e => {
    const b = e.target.closest("[data-base]");
    if (b) { basePicked = true; plainByRule = false; setBase(b.dataset.base); closeLabel(); } // a base chosen here stays until a theme is chosen, or the reset button or the logo is used (defaultMap); Drought & weather's Plain on a point leaves it too (droughtBase)
    const t = e.target.closest("[data-theme]");
    if (t) setTheme(t.dataset.theme, null, true);
  });
  $("#layerSheet").addEventListener("change", e => {
    const i = e.target;
    if (i.dataset.group) setToggle(i.dataset.group, i.dataset.key, i.checked);
  });
  /* The default map (the owner's choice of 2026-12-14): Satellite (Esri World Imagery) with the place and county names
     over it (DEF_REFS), above the data layer on show; the roads and street names off since v=149 (2026-12-16). Each
     theme chosen opens on it, the theme's own overlay alone on top (setTheme), the roads, rivers and county lines off too
     (all); a base or reference layer chosen in Layers stays until then. The reset button and the logo bring it back with
     the roads, rivers and county lines as they were.
     Until 2026-12-14 the blank Plain base was the default under a data layer, with Satellite only while none was on. */
  function defaultMap(all) {
    plainByRule = false; basePicked = false; // Drought & weather's Plain on a point (droughtBase) starts again from here
    if (baseKey !== "sat") setBase("sat"); // the names come on with it, and the roads if the base change took them off
    Object.entries(DEF_REFS).forEach(([k, on]) => { if ((all || on) && refs[k].on !== on) setToggle("refs", k, on); });
    closeLabel();
  }
  /* Drought & weather on a point or an area (the owner's choice of 2026-12-14: "on the drought map"): while that theme
     shows a drought layer (one of the Layers sheet's Drought group: the Drought Monitor, the drought indices, the
     drought outlooks) and a point (a tap, a search, coordinates, Locate, a link's location) or an area (drawn or
     uploaded) is set, the base map is Plain, so the drought layer reads on its own; the names and the roads go off with
     it (setBase). Choosing Drought & weather with a point or an area already set does the same. Removing the point (the
     panel's close, whose label then says so) and the area (Clear area), the reset button and the logo bring the default
     map back, and so does a map with no drought layer on (none at all, as after the logo, or a rain or temperature
     layer: radar with no echo or a dry day's rain would leave a blank map). Only a Plain this rule put there is undone:
     a base chosen in Layers (since the last theme chosen, reset or logo) is the reader's and stays. Another theme chosen
     opens on the default map as always (setTheme), and the other themes leave the base as it is on a point. */
  const hasArea = () => !!(WG.area && WG.area.boundary && WG.area.boundary());
  const droughtOn = () => Object.values(live.drought || {}).some(t => t.on && t.grp === "Drought");
  function droughtBase() {
    const pt = !!state.site, ar = hasArea(), want = state.theme === "drought" && (pt || ar) && droughtOn();
    if (want && !basePicked && !plainByRule && baseKey !== "plain") {
      setBase("plain"); plainByRule = true;
      if (!plainSaid) { // once a visit: what it is, and what brings Satellite back
        plainSaid = true;
        U.toast(`Plain background under the drought map while ${pt && ar ? "a point and an area are" : pt ? "a point is" : "an area is"} set. ${pt && ar ? "Close the point (×) and clear the area" : pt ? "Close the point (×)" : "Clear the area"} to go back to Satellite.`, 4000);
      }
    } else if (!want && plainByRule) { plainByRule = false; if (baseKey === "plain") setBase("sat"); }
    closeLabel();
  }
  function closeLabel() {
    const b = $("#closePanelBtn"), back = plainByRule && !hasArea();
    b.title = back ? "Remove the point and go back to the satellite map" : "Close";
    b.setAttribute("aria-label", back ? "Remove the point and go back to the satellite map" : "Close panel");
  }
  document.addEventListener("wg-boundary", () => droughtBase()); // an area drawn, uploaded or cleared (js/area.js)
  /* The whole state or the chosen states again (the map's reset button): the point and the area are put away (the
     panel's close, the area's Clear and its sheet, a USGS site's or pedon's pin; the Basin tab's watershed goes with the
     point), the map fits the states, and the default map comes back under the data layer on show (defaultMap). */
  function wholeView() {
    pickSeq++; map.getContainer().classList.remove("checking"); tapRing(); // a tap still being checked (buildings, roads, water) is dropped
    const open = !!state.site, resizes = open && (!app.classList.contains("map-big") || phone());
    if (open) $("#closePanelBtn").click();
    if (WG.soilmaps && WG.soilmaps.clearPin) WG.soilmaps.clearPin();
    if (WG.area && WG.area.reset) WG.area.reset();
    defaultMap(false);
    // at once, and again once the map has its new size after the panel closed (settleMap)
    if (regionBounds) { map.fitBounds(regionBounds, { animate: !RM }); if (resizes) pendingFit = regionBounds; } else map.setView([32.2, -100.6], 6);
  }
  /* The logo: a soft reset of the view. The reset button's work (wholeView: the point and the area put away, the
     states fitted, the default map), with every data layer off (the theme's own, the erosion overlays, the land cover,
     the soil map units); the roads, rivers and county lines stay as they were. The theme stays, its layers off until
     one is chosen in Layers or the theme is chosen again. */
  function softReset() {
    Object.entries(themes).forEach(([k, t]) => { if (t.on) setToggle("themes", k, false); });
    Object.entries(live[state.theme] || {}).forEach(([k, t]) => { if (t.on) setToggle("live", k, false); });
    Object.entries(soilLayers).forEach(([k, t]) => { if (t.on) setToggle("soilLayers", k, false); });
    wholeView();
    U.toast("Start view: Satellite with place names, no data layers. Choose layers in Layers.", 3500);
  }
  $("#brandBtn").addEventListener("click", softReset);
  /* Statewide overlays are 1 km grids: fade them as you zoom in so imagery, roads and soil lines read through. The
     slider (Overlay opacity, 0.6 at first) sets every data layer: the statewide Wind erosion overlays at 0.75 at first
     (since v=141, the owner's choice of 2026-12-14, as they read dark on Satellite; 0.6 before): 1.25 times the slider
     up to its first place, then evenly on to 1 at its top (erosionOp), so every step of the slider changes them; the
     live layers at their own factor (1.2 unless the layer has its own) and the land cover at it, each at most 1. */
  const OP0 = 0.6, EROSION0 = 0.75; // the slider's first place (index.html), and the erosion overlays' opacity there
  let userOpacity = OP0;
  const erosionOp = v => (v <= OP0 ? v * EROSION0 / OP0 : EROSION0 + (v - OP0) * (1 - EROSION0) / (1 - OP0));
  function applyOpacity() {
    const z = map.getZoom();
    const f = z >= 14 ? 0 : z >= 12 ? 0.4 : z >= 10 ? 0.75 : 1;
    Object.values(themes).forEach(t => t.layer.setOpacity(Math.min(1, erosionOp(userOpacity)) * f));
    Object.values(live).forEach(set => Object.values(set).forEach(t => t.layer.setOpacity(Math.min(1, userOpacity * (t.opacity || 1.2)))));
    soilLayers.nlcd.layer.setOpacity(Math.min(1, userOpacity * (z >= 12 ? 0.8 : 1)));
  }
  $("#opacityRange").addEventListener("input", e => { userOpacity = +e.target.value; applyOpacity(); });
  map.on("zoomend", applyOpacity);
  applyOpacity();
  // the layer sheet takes the focus as it opens and hands it back to what opened it as it closes; Escape closes it (the
  // Methods sheet first, when that is open over it)
  let layerFrom = null;
  const openSheet = open => {
    const was = !$("#layerSheet").hidden;
    if (open && !was) layerFrom = document.activeElement;
    if (!open) WG.methods.close(true); // the backdrop closes the Methods sheet too, the focus back to what opened it (js/methods.js)
    $("#layerSheet").hidden = !open;
    $("#sheetBackdrop").hidden = !open;
    if (open) { const f = $("#layerSheet button, #layerSheet input, #layerSheet select"); if (f) f.focus({ preventScroll: true }); }
    else if (was && layerFrom && layerFrom.isConnected) layerFrom.focus({ preventScroll: true });
    if (!open) layerFrom = null;
  };
  document.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#layerSheet").hidden && $("#methodsSheet").hidden) openSheet(false); }, true);
  $("#layersBtn").addEventListener("click", () => { buildLayerSheet(); openSheet(true); });
  $("#sheetClose").addEventListener("click", () => openSheet(false));
  $("#sheetBackdrop").addEventListener("click", () => openSheet(false));

  /* ---------- the map as an image (PNG): js/mapimage.js, loaded the first time the button is used ---------- */
  // the layers on show with their names, so the image can name one whose server keeps its pictures out of it
  const shownLayers = () => [bases[baseKey], ...Object.values(refs), ...Object.values(themes), ...Object.values(soilLayers), ...Object.values(live[state.theme] || {})]
    .filter(it => it.on !== false && map.hasLayer(it.layer)).flatMap(it => [it.layer, it.extra].filter(Boolean).map(layer => ({ name: it.name || (it.meta && it.meta.title) || "", layer })));
  let imgLib = null;
  $("#saveMapBtn").addEventListener("click", async () => {
    const b = $("#saveMapBtn");
    if (b.classList.contains("busy")) return;
    b.classList.add("busy");
    try {
      await (imgLib = imgLib || new Promise((res, rej) => {
        const s = document.createElement("script");
        // a failed load is forgotten, so the next tap tries again
        s.src = `js/mapimage.js?v=${ASSET_V}`; s.onload = res; s.onerror = () => { imgLib = null; s.remove(); rej(new Error("its script could not be loaded. Check the connection and try again.")); };
        document.head.appendChild(s);
      }));
      await WG.mapimage.save({ shown: shownLayers });
    } catch (e) { console.warn("map image", e); U.toast(`The map image could not be made: ${e.message || e}`, 6000); }
    finally { b.classList.remove("busy"); }
  });

  /* ---------- legend ---------- */
  /* legend text in the units table's units: the layer files label soil loss in t/ac/yr and wind in mph */
  function legendText(key, m) {
    const sl = v => UN.num("soilLoss", +v, 0), us = UN.sym("soilLoss") === "t/ac/yr", mph = UN.sym("wind") === "mph";
    const wnd = v => (mph ? v : UN.num("wind", +v * 0.44704, ["m/s", "kn"].includes(UN.sym("wind")) ? 1 : 0));
    const labels = m.legend.map(l => l.label);
    if (key === "susceptibility" && !us) return { unit: UN.sym("soilLoss"), labels: labels.map(t => t.replace(/\d+/g, v => UN.edge("soilLoss", +v))), note: m.note.replace("40 t/ac/yr", UN.fmt("soilLoss", 40, 0)).replace("T = 5", `T = ${UN.fmt("soilLoss", 5, 0)}`) };
    if (key === "weg" && !us) return { unit: m.unit, labels: labels.map(t => t.replace(/I ([\d–]+)/, (_, g) => `I ${g.replace(/\d+/g, sl)}`)), note: m.note.replace("(t/ac/yr, 0–310)", `(${UN.range("soilLoss", 0, 310, 0)})`).replace("share I = 86", `share I = ${sl(86)}`) };
    if (key === "wind" && !mph) return { unit: `${UN.sym("wind")} at 10 m`, labels: labels.map(t => t.replace(/\d+(\.\d+)?/g, wnd)), note: m.note };
    return { unit: m.unit, labels, note: m.note };
  }
  let legendMin = window.matchMedia("(max-width: 767px)").matches;
  /* with the NLCD overlay on, its colour key (js/landcover.js) is added under whatever legend the theme has */
  const lcKey = () => { if (soilLayers.nlcd.on && WG.landcover) WG.landcover.legend($("#legend"), legendMin, () => { legendMin = !legendMin; renderLegend(); }); };
  if (WG.landcover) WG.landcover.ITEM.layer = soilLayers.nlcd.layer; // for a class shown alone (js/shares.js, 2026-12-23)
  /* the land cover by year on the time bar (js/timeslider.js): Annual NLCD, a frame a year from 1985 (js/landcover.js);
     NLCD 2021 stays on the map until a year is chosen, and comes back with reset */
  {
    const yr = d => new Date(d * 864e5).getUTCFullYear(), jan1 = y => Date.UTC(y, 0, 1) / 864e5, A = () => WG.landcover.annual, lay = soilLayers.nlcd.layer;
    let ys = null;
    const drawn = () => new Promise(res => { if (!lay._map) { res(); return; } const fin = () => { clearTimeout(t); lay.off("load", fin); res(); }, t = setTimeout(fin, 8000); lay.on("load", fin); });
    // a year chosen, or the layer on or off: the Wind erosion Overview's Current land use row follows while no land use is chosen (renderOvPractice)
    const put = y => { const p = drawn(); A().set(y, lay); lcKey(); document.dispatchEvent(new Event("wg-mapdate")); return p; };
    lay.on("add remove", () => document.dispatchEvent(new Event("wg-mapdate")));
    (WG.tsAdapters = WG.tsAdapters || []).push({ key: "nlcd", item: soilLayers.nlcd, label: "Land cover (Annual NLCD)", start: jan1(1985), step: "year",
      end: () => A().years().then(l => { ys = l; return jan1(Math.max(...l)); }),
      frames: (a, b) => (ys || Array.from({ length: new Date().getUTCFullYear() - 1985 }, (_, k) => 1985 + k)).map(jan1).filter(d => d >= a && d <= b),
      show: d => put(yr(d)), current: () => jan1(A().year() || 2021), dateLabel: d => String(yr(d)), reset: () => put(null) });
  }
  function renderLegend() {
    drawBaseLegend();
    lcKey();
    drawErMaps();
  }
  /* The four statewide maps as tiles on the Wind erosion Overview, in the markup of the Soil maps' (js/soilmaps.js chips),
     with one line on the map that is on (2026-12-22: three of the four were only in Layers). The pressed tile follows the
     map, whichever way it was changed; a map the point's state lacks is left out. The images fade as the map comes near
     (applyOpacity) and are gone from zoom 14: a tile tapped there goes back to 11, so its map shows. */
  const ER_MAPS = {
    susceptibility: ["Bare-soil risk", () => `${UN.sym("soilLoss")} · 1 km`, "What a bare, smooth, unsheltered field could lose in a year."],
    weg: ["Erodibility group", () => "WEG 1 to 8", "How easily the surface soil blows, from the soil survey: 1 the most, 8 not erodible."],
    climate: ["Climatic factor C", () => "% of Garden City, KS", "How windy and dry the climate is, against Garden City, Kansas (100)."],
    wind: ["Spring wind", () => "speed and direction, Feb–May", "The mean wind from February to May; the arrows point where the soil is carried."],
  };
  function drawErMaps() {
    const box = $("#erMaps");
    if (!box) return;
    const files = ((state.siteState && state.siteState.overlays) || {}).files || {}, keys = Object.keys(ER_MAPS).filter(k => files[k] && themes[k]), sig = `${keys}|${UN.sym("soilLoss")}`;
    box.hidden = !keys.length;
    if (!keys.length) return;
    if (box.dataset.sig !== sig) { // drawn once for a state and a unit, so a tile pressed keeps the focus
      box.dataset.sig = sig;
      box.innerHTML = `<div class="card-h"><h3>Select map layers</h3></div><div class="sm-chips"><div class="sm-maptabs" role="group" aria-label="Wind erosion maps">${keys.map(k => `<button type="button" data-er-map="${k}"><b>${ER_MAPS[k][0]}</b><small>${esc(ER_MAPS[k][1]())}</small></button>`).join("")}</div><p class="sm-chip-note"></p></div>`;
    }
    box.querySelectorAll("[data-er-map]").forEach(b => { const on = themes[b.dataset.erMap].on; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
    const k = keys.find(x => themes[x].on);
    box.querySelector(".sm-chip-note").textContent = k ? ER_MAPS[k][2] : "Tap a map to show it on the map; its legend opens at the side.";
  }
  $("#erMaps").addEventListener("click", e => {
    const b = e.target.closest("[data-er-map]");
    if (!b) return;
    setToggle("themes", b.dataset.erMap, true);
    if (map.getZoom() >= 14 && state.site) map.setView([state.site.lat, state.site.lon], 11, { animate: !RM });
  });
  /* a layer's legend drawn again by its own file (a depth or a day chosen, its colour scale read: js/soilmaps.js,
     js/soilmoisture.js, js/weather.js) fills the whole box: the land cover key goes back under it while that overlay is on */
  /* a legend's long note (what the classes mean, the map's date, the credit) folds under one small button, as METHODS and
     the Sources sheet already give the details: the legend stays short. Open or shut is kept for the visit and on this device;
     notes that say something failed, or hold a link, are never folded (only the theme note, #legendNote or [data-fold]). */
  let notesOpen = false;
  try { notesOpen = localStorage.getItem("fg.lnotes") === "1"; } catch (e) { /* storage off: shut */ }
  document.body.classList.toggle("lnotes-open", notesOpen);
  const NOTE_TG = () => (notesOpen ? "Hide details" : "About this map: classes, date, source");
  function foldNotes() {
    $$("#legend > #legendNote, #legend > .lnote[data-fold]").forEach(n => {
      if (n.classList.contains("folded") || !n.textContent.trim()) return;
      n.classList.add("folded");
      const b = document.createElement("button");
      b.type = "button"; b.className = "lnote-tg"; b.textContent = NOTE_TG(); b.setAttribute("aria-expanded", notesOpen);
      n.before(b);
    });
  }
  document.addEventListener("click", e => {
    if (!e.target.closest || !e.target.closest(".lnote-tg")) return;
    notesOpen = !notesOpen;
    document.body.classList.toggle("lnotes-open", notesOpen);
    $$(".lnote-tg").forEach(b => { b.textContent = NOTE_TG(); b.setAttribute("aria-expanded", notesOpen); });
    try { localStorage.setItem("fg.lnotes", notesOpen ? "1" : "0"); } catch (err) { /* storage off */ }
  });
  new MutationObserver(() => { if (!$("#legend .lc")) lcKey(); foldNotes(); }).observe($("#legend"), { childList: true });
  function drawBaseLegend() {
    const entry = Object.entries(themes).find(([, t]) => t.on), el = $("#legend");
    const lv = state.theme !== "erosion" && Object.values(live[state.theme] || {}).find(t => t.on);
    if (lv) return (lv.drawLegend || WG.weather.legend)(el, lv, legendMin, () => { legendMin = !legendMin; renderLegend(); }); // a layer may draw its own (the soil maps add their choices)
    // no layer of the theme on: the box is emptied too, so the land cover key (or the next legend) is not added to the last one's
    if (!entry) { el.innerHTML = ""; el.hidden = true; return; }
    const [key, { meta: m }] = entry, L = legendText(key, m);
    el.hidden = false;
    el.classList.toggle("min", legendMin);
    el.innerHTML = `<h5><span>${esc(m.title)}${L.unit ? ` <small style="font-weight:400;color:#69716a">(${esc(L.unit)})</small>` : ""}</span>
      <button id="legendMin">${legendMin ? "show" : "hide"}</button></h5>
      <div class="rows">${m.legend.map((l, i) => `<div class="row"><i class="sw" style="background:${l.color}"></i>${esc(L.labels[i])}</div>`).join("")}</div>
      <p class="lnote" data-fold>${esc(L.note)}${key === "climate" || key === "susceptibility" ? estNote() : ""}${noMaps()}</p>`;
    $("#legendMin").onclick = () => { legendMin = !legendMin; renderLegend(); };
    if (WG.shares) WG.shares.attach(el, { key, name: m.title, layer: themes[key].layer, legend: { unit: L.unit, rows: m.legend.map((l, i) => [l.color, L.labels[i]]) }, shares: themes[key].shares });
  }
  // the chosen states whose statewide maps are not built yet: said in the legend, so a blank state doesn't read as no risk
  function noMaps() {
    const miss = (typeof region !== "undefined" ? region.recs : []).filter(r => !r.overlays).map(r => r.name);
    return miss.length ? ` <b>Not mapped yet: ${esc(miss.join(", "))}.</b> Tap any point there for its own results.` : "";
  }
  // the chosen states' share of area where SSURGO gives a county no usable C and the map's C is the estimate (tools/build_layers.py)
  function estNote() {
    const est = (typeof region !== "undefined" ? region.recs : []).filter(r => r.overlays && r.overlays.stats && r.overlays.stats.C_est_pct >= 0.5)
      .map(r => `${r.overlays.stats.C_est_pct >= 99.5 ? "all" : `${Math.round(r.overlays.stats.C_est_pct)}%`} of ${r.name}`);
    const many = est.length > 6 && `${est.length} of the ${region.recs.length} chosen states, in all or part`; // the whole US: a count, not 35 names
    return est.length ? ` <b>C estimated</b> where SSURGO gives a county no usable value: ${esc(many || est.join(", "))}.` : "";
  }
  renderLegend();
  /* a theme's live layer by key (null: its default), from the tabs and the date bar on the map (js/timemap.js) */
  function setLive(theme, key) {
    if (state.theme !== theme) setTheme(theme);
    const set = live[theme], k = key || (WG.weather.layers[theme].find(x => x.def) || WG.weather.layers[theme][0]).key;
    if (set && set[k] && !set[k].on) setToggle("live", k, true);
  }
  WG.timemap.init(map, { setLive, renderLegend });
  WG.app.setLive = setLive; // the Drought Overview's Back to this week (js/weather.js)
  WG.app.stateAt = stateAt; // js/soil.js: the state whose backup copy of the soil survey to read
  /* the Soil maps theme's tabs: their "show on the map" links, the dominant soil drawn into the Soil tab, a phone's results
     lowered so a place shown on the map can be seen, and the land cover overlay switched from the Soil tab's tile and the
     Basin tab: the same overlay as the layer sheet's (so never a second one), with the theme's own map taken off (liveOff)
     where the land cover takes its place */
  if (WG.soilmaps) WG.soilmaps.init({ setLive, renderLegend, profile: () => renderSoilDetail(), lower: () => { if (phone() && state.site) setLayout("peek"); },
    lcLayer: soilLayers.nlcd.layer, landCover: on => { if (soilLayers.nlcd.on !== on) setToggle("soilLayers", "nlcd", on); },
    liveOff: key => { const it = (live[state.theme] || {})[key]; if (it && it.on) setToggle("live", key, false); } });
  /* the land cover key's link: Soil maps › Soil, scrolled to its Land cover card. The land cover stays the map there (the
     theme's own map is not put over it). The tab is a place's: without one, it says so. */
  $("#legend").addEventListener("click", e => {
    if (!e.target.closest("[data-lc-go]")) return;
    if (!state.site) { U.toast("Tap a place on the map, then open Soil maps › Soil: its Land cover card gives each class's share and curve numbers.", 6000); return; }
    const big = app.classList.contains("map-big");
    if (state.theme !== "soilmaps") { choice.soilmaps = null; setTheme("soilmaps", "soilmaps"); } else showTab("soilmaps");
    if (big) raisePanel();
    // once lowered results have opened to their size (a .35 s transition): measured earlier, the card's place is wrong
    setTimeout(() => {
      const c = $("#smLc .card"), pb = $("#panelBody");
      if (!c || $("#tab-soilmaps").hidden) return;
      pb.scrollTo({ top: Math.max(0, c.getBoundingClientRect().top - pb.getBoundingClientRect().top + pb.scrollTop - 8), behavior: "smooth" });
      c.classList.remove("so-flash"); void c.offsetWidth; c.classList.add("so-flash");
    }, big ? 450 : 0);
  });
  /* the theme in the link, else the bar's first (Field plan by default): its overlay, legend, hint and tabs; and the
     link's tab (startTab: its &tab=, or Rain or Temperature for an old link to them) when it is one of that theme's
     other than DOWNLOAD (a link opens the analysis). A tab of another theme, an unknown one or DOWNLOAD is ignored: the
     theme's first tab opens. The old single Field plan tab (tab=fieldplan) is Fertilizer (tabOf). A tab opened so is
     kept by the first place shown while it is still on show (linkKeep, selectSite): the link's own, or the first chosen
     when it has none. Fertigation is hidden at first, as the water starts at dryland on every page load (fgOff,
     2026-12-21): its link opens Fertilizer and says how to bring the tab once a place's plan is drawn with dryland
     (fgNote, fpWater), not for rice, which is always irrigated. Said here, at the start, it was lost under the states'
     loading note and was wrong for rice (the review's fixes, 2026-12-21). */
  {
    const t = startTab && tabOf(startTab), use = t && t !== "download" && tabOfTheme(t, state.theme) ? t : null;
    linkKeep = use;
    setTheme(state.theme, use);
    fgNote = startTab === "fertigation" && t !== startTab && !!use;
  }

  /* ============ SEARCH / COORDINATES ============ */
  const input = $("#searchInput"), results = $("#searchResults");
  /* the box's hint in full where it fits, shorter on a phone or a narrow map; and with under 110 px left for typing, the
     globe button gives way ("tight"): coordinates can be typed in the box as they are */
  const HINTS = ["Place, address or a question", "Place or a question", "Place or question", "Place, question", "Search"], hintPen = document.createElement("canvas").getContext("2d");
  function fitSearch() {
    const f = $("#searchForm"), cs = getComputedStyle(input);
    if (!f.clientWidth) return;
    if (!f.matches(":focus-within")) f.classList.toggle("tight", f.clientWidth < 196); // not while typing: a tap on the globe would move it away
    hintPen.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
    const room = input.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    input.placeholder = HINTS.find(h => hintPen.measureText(h).width <= room) || ""; // no room for a word: the lens says it
  }
  new ResizeObserver(fitSearch).observe($("#searchForm"));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitSearch);
  /* Words that read as a question for the Ask box: a cheap test as one types, with nothing loaded for it (js/askparse.js,
     read when the box is first used, does the understanding). 2: they start or end as a question; 1: they name something
     the app answers ("cotton nitrogen rate"); 0: neither. The place list wins over both (isQuestion): Why, AZ, What Cheer, IA
     and Frost, TX are found as before. A question is sent to no street or address server. */
  const Q_START = /^[¿¡]|^(?:how|what|what['’]?s|when|which|where|why|who|(?:is|are|was|were|am|do|does|did|can|could|should|would)\s+(?:i|we|you|they|he|she|it|the|an?|my|our|your|their|this|that|these|those|there|any\w*|all|some|most|farmers|crops?|corn|cotton|sorghum|milo|wheat|soybeans?|peanuts?|rice|sunflowers?|potatoes|alfalfa|bermuda\w*|hay|soils?|\S+(?:\s+\S+)*\s+(?:an?|the|in|on|for|too|to|have|get|need|grow))(?=\s)|tell me|show me|explain|define|cu[aá]nt[oa]s?|cu[aá]ndo|cu[aá]l(?:es)?|qu[eé]|cómo|como (?:se|est\S+|va|van|es|son|puedo|puede|hago|hacer|cuando|le|lo|la|los|me|mido|calculo|saber|sé|funciona|controlo|evito|aplico|riego|siembro|\S+ (?:el|la|los|las|mi|mis|un|una))|d[oó]nde)\s+\S|^will\s+(?:an?|i|it|my|our|the|there|this|we)\b/i;
  // a street by its last word ("How Rd", "Can Do Lane", "Como Ave, St Paul"), not a question that ends in "the road"
  const Q_STREET = /^(?!.*[?¿¡])(?!.*\b(?:the|an?|my|our|this|that|which|to|on|in)\s+(?:\S+\s+)?(?:street|road|avenue|lane|highway)\b)(?:\S+\s+){1,4}(?:st|street|rd|road|ave?|avenue|blvd|boulevard|dr|ln|lane|ct|cir|pkwy|hwy|highway|fwy)\.?(?:\s*,.*)?$/i;
  /* words that name a topic, and as likely a business or a landmark ("Plains Fertilizer", "Harlingen Irrigation District",
     "Do Drop Inn"): looked for as a place too, and Enter looks for the place first */
  const Q_KIND = /\b(?:inn|motel|hotel|park|district|mines?(?!\s+(?:is|are|was|has|looks?)\b)|battlefield|lake|lakes|reservoir|bureau|co-?op|cooperative|gin|elevator|company|inc|llc|store|museum|school|church|cemetery|airport|farms|dairy|feed ?yard|feeders|supply|association|authority|center(?! pivot)|office|agency|library|station|bridge|dam|island|creek|river|canyon|mountain|trail|campground|club|nursery|mill|plaza|mall|stadium|arena|hospital|clinic|university|college|cafe|grill|diner|ranch)\b/i;
  const Q_FIRM = /^(?!(?:the|farm|mine|crops?|corn|cotton|sorghum|milo|wheat|soybeans?|peanuts?|rice|sunflowers?|potato(?:es)?|alfalfa|hay|pasture|hail|drip|pivot|furrow|center|sprinkler|starter|liquid|dry|nitrogen|phosph\w+|potash|best|cheap|organic|dryland|irrigated|winter|spring|summer|fall|soil|water|severe|extreme|current|recent|past|last|next|no|foliar|preplant|total|supplemental)\b)\S+(?:\s+\S+)?\s+(?:fertili[sz]ers?|insurance|irrigation|chemicals?)\b(?:,?\s+\S+(?:\s+\S+)?)?$/i;
  const Q_ASKED = /[?¿¡]|\b(?:my|we|you|your|how|what|when|which|why|much|many|enough|rates?|prices|yields?|dryland|should|need|needs|for|on|at|the|here|under|average|last|this|next)\b|\bi\b(?![\s-]*\d)/i;
  const named = t => t.split(/\s+/).length < 7 && !Q_START.test(t) && !Q_ASKED.test(t) && !/\b(?:drought|rain\w*|forecast|weather|nitrogen|phosph\w+|potash|salinity|erosion|moisture|soils?|texture|depth|dates?|ph)$/i.test(t) && (Q_KIND.test(t) || Q_FIRM.test(t));
  const Q_WORDS = /\b(?:nitrogen|nitr[oó]geno|phosph\w+|potash|potassium|fertili[sz]\w+|fertigat\w+|irrigat\w+|rainfall|drought|sequ[ií]a|forecast|salinity|soils? (?:ph|types?|textures?|moisture|tests?|temp\w*|salt\w*|salin\w*|organic|depth)|wind erosion|(?:last|first|average) (?:freeze|frost)|(?:freeze|frost|planting|plant) dates?|growing degree|heat units|yield goals?|(?:n|p|k) (?:rates?|rec\w*)|water (?:need|use|holding)\w*|bales?|bushels?|crop insurance|rain (?:last|this|next|so far|today|tomorrow)|chance of rain|gusts?|(?:planting|plant|seeding|sowing|drilling) (?:window|date\w*|corn|cotton|sorghum|milo|wheat|soybeans?|peanuts|rice|sunflowers?|potatoes|alfalfa)|(?:corn|cotton|sorghum|milo|wheat|soybean|peanut|rice|sunflower|potato|alfalfa) (?:sowing|planting|seeding|yields?|water|numbers)|sulfur rate|p2o5|k2o|organic matter|mehlich\S*)\b/i;
  const Q_UNIT = /^\d+(?:\.\d+)?\s*(?:bales?|bu|bushels?|lbs?|ppm|acres?|days?)\b/i;
  // words that only talk has ("my wheat", "rate for corn", "weeds in cotton", "will insurance"); "I 27" is a road
  const Q_CROP = "crops?|corn|cotton|sorghum|milo|wheat|soybeans?|peanuts?|rice|sunflowers?|potato(?:es)?|alfalfa|bermuda|hay|pasture";
  const Q_SAY = new RegExp(`\\b(?:my|(?:of|for|on|in|is|than|like|to)\\s+mine|mine(?=\\s+(?:is|are|was|has|looks?)\\b)|we|you|your|is|are|was|were|am|do|does|did|can|could|should|would|how|what|what['’]?s|when|which|why|much|many|enough|rates?|prices|insurance|yields?|dryland)\\b|\\bi\\b(?![\\s-]*\\d)|^will\\s+(?:rain|drought|${Q_CROP})\\b|\\s(?:for|in|on|of|to)\\s+(?:the\\s+|irrigated\\s+)?(?:${Q_CROP})\\b`, "i");
  const Q_TALK = /\b(?:i|my|we|our(?! lady)|you|it|is|are|was|were|do|does|did|can|should|will|what|what['’]?s|when|how|which|where)\b/i; // in six words or more: talk, not a name
  function reads(q) {
    const t = String(q).trim();
    if (!/\S\s+\S/.test(t) || Q_STREET.test(t)) return 0;
    if (Q_START.test(t)) return 2;
    if (/^\d/.test(t) ? !Q_UNIT.test(t) : WG.places.looksAddress(t)) return 0;
    return /\?\s*$/.test(t) ? 2 : Q_WORDS.test(t) || Q_SAY.test(t) || (t.split(/\s+/).length > 5 && Q_TALK.test(t)) ? 1 : 0;
  }
  // the last word still being typed, on its way to one of a question's ("will insu", "cotton nitr", "weeds in cot"): no server is asked yet
  const Q_NEXT = "nitrogen phosphorus potash potassium fertilizer irrigation irrigated rainfall drought forecast salinity insurance prices moisture erosion".split(" "), Q_GROWS = "crops corn cotton sorghum milo wheat soybeans peanuts rice sunflowers potatoes alfalfa bermuda hay pasture".split(" ");
  function halfAsked(t) {
    const m = /^(.*\S)\s+(\S+)$/.exec(t.toLowerCase());
    if (!m) return false;
    const on = L => L.some(w => w.startsWith(m[2]));
    return /^(?:for|in|on|of)$/.test(m[2]) || (/(?:^will|\s(?:for|in|on|of|to))$/.test(m[1]) ? on(Q_GROWS) || on(Q_NEXT) : m[2].length > 2 && on(Q_NEXT));
  }
  // coordinates in the US stay coordinates beside words that only name a topic
  const coordsIn = (q, r) => { const c = U.parseCoords(q); return c && (!r || (r === 1 && c.lat > 24 && c.lat < 50 && c.lon > -125 && c.lon < -66)) ? c : null; };
  const isQuestion = async q => { if (!reads(q)) return false; await WG.places.load(ASSET_V).catch(() => {}); return !findPlaces(q, 1).length; };
  const askRows = t => [{ ask: t, title: `Ask: ${t}`, sub: "Answered from this app's own numbers" }, { find: t, title: "Look for a place with this name", sub: "OpenStreetMap" }];
  // the box as a combobox for screen readers: whether its list is open (and, in showResults, how many places it holds)
  new MutationObserver(() => input.setAttribute("aria-expanded", String(!results.hidden))).observe(results, { attributes: true, attributeFilter: ["hidden"] });
  let searchSeq = 0;

  /* While typing, towns, cities and counties come from the app's own list and ZIP codes from its ZIP list (js/places.js),
     no server asked; streets and addresses come from Photon (OpenStreetMap; made for search as you type) once typing
     pauses. Enter asks Nominatim (OpenStreetMap), which also knows landmarks and finds a house number on a US street
     (from the Census Bureau's TIGER address ranges): its usage policy allows at most one request a second for the whole
     site, no search as you type, and asks for answers to be kept; so it is asked on Enter, or once when a street is
     picked to find the house number typed, each answer is kept for the session, and requests are spaced one second apart. */
  const NOMI = "https://nominatim.openstreetmap.org/";
  let nomiNext = 0;
  const nomiMemo = (() => { try { return new Map(JSON.parse(sessionStorage.getItem("fg.nominatim") || "[]")); } catch (e) { return new Map(); } })();
  const nomiNow = new Map(); // path -> promise, while a request is out
  function nominatim(path) {
    if (nomiMemo.has(path)) return Promise.resolve(nomiMemo.get(path));
    if (!nomiNow.has(path)) nomiNow.set(path, nomiAsk(path).finally(() => nomiNow.delete(path)));
    return nomiNow.get(path);
  }
  async function nomiAsk(path) {
    const wait = Math.max(0, nomiNext - Date.now());
    nomiNext = Math.max(Date.now(), nomiNext) + 1000;
    if (wait) await new Promise(r => setTimeout(r, wait));
    if (nomiMemo.has(path)) return nomiMemo.get(path);
    const j = await U.fetchJSON(NOMI + path, { headers: { "Accept-Language": "en" } }, 12000);
    nomiMemo.set(path, j);
    try { sessionStorage.setItem("fg.nominatim", JSON.stringify([...nomiMemo].slice(-200))); } catch (e) { /* storage full or off */ }
    return j;
  }
  function geocode(q) {
    const b = regionBounds; // preferred, not limiting: a place in another state can be found and its state added
    const params = new URLSearchParams({ q: q.trim().replace(/\s+/g, " "), format: "jsonv2", limit: "6", countrycodes: "us", addressdetails: "1",
      ...(b ? { viewbox: `${b.getWest().toFixed(2)},${b.getNorth().toFixed(2)},${b.getEast().toFixed(2)},${b.getSouth().toFixed(2)}` } : {}), bounded: "0" });
    return nominatim(`search?${params}`);
  }

  /* the list's buttons are type="button": inside the form, a plain button would submit it and search again for the name
     picked. wait: the last line (the note, or the hint under the items) turns while the streets are looked up. */
  function showResults(items, note, hint, wait) {
    const say = $("#searchSay"), past = !!(items.length && items[0].recent), head = past ? '<p class="sr-head" role="presentation">Recent places</p>' : "";
    results.classList.toggle("recent", past);
    results.setAttribute("aria-label", past ? "Recent places" : "Places found");
    if (say) say.textContent = past ? `Recent places: ${items.length - 1}` : items.length && items[0].ask ? "Press Enter to ask this question" : items.length ? `${items.length} ${items.length === 1 ? "place" : "places"} found` : note || "No matches";
    const tail = hint ? `<button type="button" class="enter-hint${wait ? " sr-wait" : ""}" disabled>${esc(hint)}</button>` : "";
    if (!items.length) { results.innerHTML = `<button type="button"${wait ? ' class="enter-hint sr-wait"' : ""} disabled>${esc(note || "No matches in the 48 contiguous states")}</button>${tail}`; results.hidden = false; return; }
    results.innerHTML = head + items.map((r, i) => r.clear ? `<button type="button" data-i="${i}" role="option" class="clear-row">${esc(r.title)}</button>`
      : `<button type="button" data-i="${i}" role="option"${r.ask ? ' class="ask-row"' : ""}><b>${esc(r.title)}</b><small>${esc(r.sub)}${r.adds ? ` · adds ${esc(r.adds)} to the map` : ""}${r.later ? " · comes later" : ""}</small></button>`).join("") + tail;
    results.hidden = false;
    results.onclick = e => {
      const b = e.target.closest("button[data-i]");
      if (!b) return;
      e.preventDefault();
      goToResult(items[+b.dataset.i]);
    };
  }
  async function goToResult(r) {
    clearTimeout(typeTimer); clearTimeout(streetTimer);
    if (r.lookup) { zipLookup(r.lookup); return; } // a ZIP code not in the list: looked up when its row is picked
    if (r.ask) { askFrom(r.ask); return; } // the words read as a question
    if (r.find) { runSearch(r.find, "place"); return; }
    if (r.clear) { clearRecent(); return; }
    const seq = ++searchSeq; // a suggestion or a search still on its way no longer shows
    results.hidden = true;
    input.value = r.recent ? "" : r.title; // after a recent place the box is left empty, so that it lists them again
    input.blur();
    r = await onLand(r);
    if (seq !== searchSeq) return;
    if (r.refine && !r.later) { // a house number on a street Photon knows only as a street (not asked where the state comes later)
      const h = await houseAt(r).catch(() => null);
      if (seq !== searchSeq) return; // something else was typed or picked meanwhile
      if (h) r = { ...r, ...h };
      else U.toast(`House number ${r.refine.house} was not found on ${r.refine.street}: the map shows the street.`, 5000);
    }
    if (await ensureState(r.lat, r.lon)) { selectSite(r.lat, r.lon, { zoom: r.zoom || 14, place: r.recent ? r.place : r.place || r.title }); if (r.moved) U.toast(`The listed point is on water: the map shows the nearest land point, near ${r.moved}.`, 6000); }
  }
  /* The last five places opened, listed newest first in the search box while it is empty, with a row that clears them.
     Kept in this browser only (fg.recent): name, latitude, longitude and state. A place within about 1 km of a newer one
     goes; one with no name yet (a tap, coordinates) is given the name the place search finds for it. */
  const RECENT = "fg.recent", RECENT_N = 5;
  function recentAll() {
    try { return JSON.parse(localStorage.getItem(RECENT) || "[]").filter(x => x && Number.isFinite(x.lat) && Number.isFinite(x.lon) && STATE_OF[x.st]).slice(0, RECENT_N); } catch (e) { return []; }
  }
  const keepRecent = list => { try { localStorage.setItem(RECENT, JSON.stringify(list.slice(0, RECENT_N))); } catch (e) { /* storage off */ } };
  const near1km = (a, lat, lon) => Math.hypot(a.lat - lat, (a.lon - lon) * Math.cos((lat * Math.PI) / 180)) < 0.009;
  const at5 = x => +x.toFixed(5);
  function addRecent(lat, lon, st, name) {
    keepRecent([{ name: name && !U.parseCoords(name) ? name : "", lat: at5(lat), lon: at5(lon), st }, ...recentAll().filter(x => !near1km(x, lat, lon))]);
  }
  function nameRecent(lat, lon, name) {
    const list = recentAll(), x = list.find(r => !r.name && r.lat === at5(lat) && r.lon === at5(lon));
    if (x) { x.name = name; keepRecent(list); }
  }
  function showRecent() {
    if (input.value.trim() || !results.hidden || !$("#coordForm").hidden) return;
    const items = recentAll().filter(x => STATE_OF[x.st].l48 && canLive(x.st)).map(x => {
      const at = `${x.lat.toFixed(4)}, ${x.lon.toFixed(4)}`, st = STATE_OF[x.st].n;
      return { recent: true, title: x.name || at, sub: !x.name ? st : x.name.includes(st) ? at : `${st} · ${at}`, lat: x.lat, lon: x.lon, st: x.st, place: x.name || null, adds: addsOf(x.st) };
    });
    if (items.length) showResults([...items, { clear: true, title: "Clear recent places" }]);
  }
  function clearRecent() {
    try { localStorage.removeItem(RECENT); } catch (e) { /* storage off */ }
    input.focus({ preventScroll: true });
    results.hidden = true; results.innerHTML = "";
    U.toast("Recent places cleared.", 2500);
  }
  /* The middle the Census gives a town or a county can lie on water (San Francisco's in the ocean, Corpus Christi's in its
     bay: 67 of the 35,138 listed), where no point can be opened: the middle one of its own ZIP code areas then, else the
     nearest one in its state, and the reader is told. A county takes the areas of the town of its name only where the two are
     one place (San Francisco; "Knox County, ME" is not the town of Knox), else the nearest one. From the app's own lists. */
  const ZIP_1 = ["CT MA ME NH NJ RI VT", "DE NY PA", "DC MD NC SC VA WV", "AL FL GA MS TN", "IN KY MI OH", "IA MN MT ND SD WI", "IL KS MO NE", "AR LA OK TX", "AZ CO ID NM NV UT WY", "CA OR WA"]; // the states by the first digit of their ZIP codes
  async function onLand(r) {
    const d = r.listed ? ZIP_1.findIndex(x => x.includes(r.st)) : -1, rec = d < 0 || !canLive(r.st) ? null : await loadState(r.st).catch(() => null);
    if (!rec || inPolys(rec.polys, r.lat, r.lon)) return r;
    const all = (await WG.places.zips(String(d), ASSET_V, 1e5).catch(() => [])).filter(z => z.st === r.st && inPolys(rec.polys, z.lat, z.lon));
    const same = s => s.toLowerCase().replace(/ (?:county|parish|town)$/, ""), county = / (?:county|parish)$/i.test(r.listed);
    // a county and a town of its name are one place only where they hold the same people (San Francisco)
    const people = n => { const p = WG.places.loaded() && WG.places.find(`${n}, ${r.st}`, { here: new Set([r.st]), states: stateNames, limit: 20 }).find(x => x.name.toLowerCase() === n.toLowerCase() && x.st === r.st); return p ? p.people : 0; };
    const one = !county || !!people(r.listed) && people(r.listed) === people(r.listed.replace(/ (?:county|parish)$/i, ""));
    const own = one ? all.filter(z => same(z.town) === same(r.listed)) : [], L = own.length ? own : all;
    const mid = own.length ? { lat: own.reduce((s, z) => s + z.lat, 0) / own.length, lon: own.reduce((s, z) => s + z.lon, 0) / own.length } : r, far = z => Math.hypot(z.lat - mid.lat, (z.lon - mid.lon) * Math.cos((mid.lat * Math.PI) / 180));
    const z = L.reduce((m, x) => (!m || far(x) < far(m) ? x : m), null);
    return z ? { ...r, lat: z.lat, lon: z.lon, listed: null, moved: own.length ? null : z.town } : r;
  }
  /* the house's own point from Nominatim, asked once when the street is picked (US house numbers come from the Census
     TIGER ranges there); null if it has no such number on that street near Photon's point */
  async function houseAt(r) {
    const f = r.refine, p = new URLSearchParams({ street: `${f.house} ${f.street}`, state: STATE_OF[r.st].n, countrycodes: "us", format: "jsonv2", limit: "1", addressdetails: "1" });
    if (f.city) p.set("city", f.city);
    if (f.postcode) p.set("postalcode", f.postcode);
    const h = ((await nominatim(`search?${p}`)) || [])[0], a = (h && h.address) || {};
    return h && a.house_number === f.house && Math.abs(h.lat - r.lat) < 0.1 && Math.abs(h.lon - r.lon) < 0.1 ? { lat: +h.lat, lon: +h.lon } : null;
  }

  /* suggestions while typing: "Tem" lists Temple, TX; Temple City, CA; ... (the most people first, the states on the
     map counting more); ", ok" or " oklahoma" at the end keeps one state. "765" lists the ZIP codes 76501, 76502, ...;
     "720 E Blackland Rd" or "Main St, Temple" the streets and addresses (Photon), under any town that matches. */
  const ENTER_HINT = "Press Enter to search OpenStreetMap for more places and landmarks";
  const WAIT = "Looking up streets and addresses…", CREDIT = "© OpenStreetMap contributors, via Photon. Enter searches more.";
  const stateNames = Object.fromEntries(SI.list.filter(x => x.l48).map(x => [x.c, x.n]));
  let typeTimer = 0, streetTimer = 0;
  const addsOf = st => (region.codes.includes(st) || !canLive(st) ? null : STATE_OF[st].n); // a state the place would add to the map
  const zipItem = z => ({ title: `ZIP ${z.zip}`, sub: `${z.town} area, ${z.st}`, lat: z.lat, lon: z.lon, zoom: 12, place: `${z.town} area, ${z.st} ${z.zip}`, adds: addsOf(z.st), later: !canLive(z.st), exact: z.exact });
  const streetItem = s => ({ ...s, place: s.town && s.kind !== "place" ? `${s.title}, ${s.town}` : s.title, adds: addsOf(s.st), later: !canLive(s.st) });
  /* Photon prefers what lies near the chosen states' middle (and how far that reaches, by their size): the states
     chosen, never the map's view or the user's whereabouts, go with the text typed */
  function streetsFor(t) {
    const mid = regionBounds && regionBounds.getCenter();
    return WG.places.streets(t, { states: stateNames, near: mid && [mid.lat, mid.lng], zoom: mid ? Math.max(4, Math.min(10, map.getBoundsZoom(regionBounds))) : 4 });
  }
  const findPlaces = (q, limit) => WG.places.find(q, { here: new Set(region.codes), states: stateNames, limit }).map(placeItem);
  function placeItem(p) {
    const x = STATE_OF[p.st], n = p.people;
    const ppl = n >= 1000 ? `about ${Number(n.toPrecision(2)).toLocaleString("en-US")} people` : n ? `${n} people` : "";
    return { title: `${p.name}, ${p.st}`, sub: [x.n, p.kind, ppl].filter(Boolean).join(" · "), lat: p.lat, lon: p.lon,
      zoom: p.county ? 10 : 13, adds: region.codes.includes(p.st) || !canLive(p.st) ? null : x.n, later: !canLive(p.st), exact: p.exact, st: p.st, listed: p.name }; // listed: its name in the list (onLand)
  }
  async function suggest() {
    const q = input.value, t = q.trim(), seq = ++searchSeq;
    clearTimeout(streetTimer);
    const asks = reads(t), c = coordsIn(q, asks);
    if (c) { showResults([{ title: `${c.lat.toFixed(5)}, ${c.lon.toFixed(5)}`, sub: "Go to coordinates", lat: c.lat, lon: c.lon, zoom: 14 }]); return; }
    if (t.length < 2) { results.hidden = true; if (document.activeElement === input) showRecent(); return; }
    const zip = WG.places.zipOf(t);
    if (zip) { // ZIP codes from the first 3 digits; fewer could still be a house number
      if (zip.length < 3) { showResults([], "Keep typing: a ZIP code, or a house number and street"); return; }
      let zs;
      try { zs = await WG.places.zips(zip, ASSET_V); } catch (e) { if (seq === searchSeq) showResults([], `${e.message || e}. ${ENTER_HINT}.`); return; }
      if (seq !== searchSeq) return;
      // a whole ZIP code not in the list (a PO box's, a university's own): OpenStreetMap is asked on Enter or when this row is picked, not while typing
      if (!zs.length && zip.length === 5) showResults([{ title: `ZIP ${zip}`, sub: "Not in the Census ZIP list: press Enter or pick this to look it up on OpenStreetMap", lookup: zip }]);
      else showResults(zs.map(zipItem), `No ZIP code starts with ${zip} in the 48 contiguous states. ${ENTER_HINT}.`);
      return;
    }
    let both = null; // a question, or a business or a landmark: the places found stand first, then the question
    if (asks) { const yes = await isQuestion(t); if (seq !== searchSeq) return; if (yes && !named(t)) { showResults(askRows(t)); return; } if (yes) both = askRows(t); }
    const addr = WG.places.looksAddress(t) || !!both;
    let items = [];
    if (!/^\d/.test(t)) { // a house number starts no town's name
      await WG.places.load(ASSET_V).catch(() => {}); // without the list, the streets may still be found
      if (seq !== searchSeq) return;
      items = WG.places.loaded() ? findPlaces(q, addr ? 3 : 10) : [];
    }
    // plain words that name a town stay with the towns; a street, an address or words no town matches ask Photon too
    // Photon only from 4 characters (fewer would ask its fair-use server for every short guess)
    if (t.length < 4 || (!addr && (items.length || halfAsked(t)))) { showResults(items, addr && !items.length ? "Keep typing: a house number and street" : `No town, city or county starts with "${t}". ${ENTER_HINT}.`, items.length ? ENTER_HINT : ""); return; }
    showResults(items, WAIT, items.length ? WAIT : "", true);
    // about 350 ms after the last key (80 ms went before this): Photon is asked once typing pauses, not for every letter
    streetTimer = setTimeout(async () => {
      let found = [], failed = null;
      /* those in the states on the map first, in Photon's order, and one from another state (it would add its state) only
         when the states on the map give a single one: more pushed the match down a phone's short list; with none on the
         map, the others; from a state that comes later, two at most and only when nothing else matches, to say so */
      try {
        const all = (await streetsFor(t)).map(streetItem), here = all.filter(s => region.codes.includes(s.st));
        const can = all.filter(s => !region.codes.includes(s.st) && canLive(s.st)), later = all.filter(s => !canLive(s.st));
        found = (here.length ? [...here, ...can.slice(0, here.length < 2 ? 1 : 0)] : can.length ? can : later.slice(0, 2)).slice(0, 5);
      } catch (e) { failed = e; }
      if (seq !== searchSeq) return;
      const all = [...items, ...found, ...(both || [])];
      if (failed) showResults(all, `The street search (Photon) did not answer: ${failed.message || failed}. ${ENTER_HINT}.`, all.length ? `The street search did not answer. ${ENTER_HINT}.` : "");
      else showResults(all, `No town, street or address matches "${t}". ${ENTER_HINT}.`, found.length ? CREDIT : ENTER_HINT);
    }, 270);
  }
  input.addEventListener("input", () => { clearTimeout(typeTimer); typeTimer = setTimeout(suggest, 80); });
  input.addEventListener("focus", () => {
    WG.places.load(ASSET_V).catch(() => {}); // read once, so it is ready by the first letters
    if (input.value.trim().length >= 2 && results.hidden && $("#coordForm").hidden) suggest();
    showRecent();
  });
  input.addEventListener("click", showRecent); // the box already had the focus, its list closed
  // the recent places, which open without a letter typed, close when the keyboard goes on past the box
  $("#searchForm").addEventListener("focusout", e => { if (results.classList.contains("recent") && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) results.hidden = true; });
  // the arrow keys move through the list (Enter or Space picks), Escape closes it
  const rowsShown = () => [...results.querySelectorAll("button[data-i]")];
  input.addEventListener("keydown", e => {
    if (e.key === "ArrowDown" && !results.hidden && rowsShown().length) { e.preventDefault(); rowsShown()[0].focus(); }
    else if (e.key === "Escape" && !results.hidden) { e.preventDefault(); results.hidden = true; }
    // the form has three boxes and no submit button, so a browser does not submit it on Enter by itself
    else if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); if (input.value.trim()) submitted(); }
  });
  results.addEventListener("keydown", e => {
    const list = rowsShown(), i = list.indexOf(document.activeElement);
    if (i < 0) return;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const j = i + (e.key === "ArrowDown" ? 1 : -1);
      (j < 0 ? input : list[Math.min(j, list.length - 1)]).focus();
    } else if (e.key === "Escape") { e.preventDefault(); input.focus(); results.hidden = true; } // the focus first: it would open the list again
  });

  /* as: "place", the words of a question looked for as a name; "both", words that may be either: with no place of that name,
     they are asked. In both, streets and landmarks from Photon where Nominatim has none */
  async function runSearch(q, as) {
    const c = U.parseCoords(q);
    if (c) {
      showResults([{ title: `${c.lat.toFixed(5)}, ${c.lon.toFixed(5)}`, sub: "Go to coordinates", lat: c.lat, lon: c.lon, zoom: 14 }]);
      return;
    }
    if (q.trim().length < 3) { results.hidden = true; return; }
    const seq = ++searchSeq;
    try {
      const rows = await geocode(q);
      if (seq !== searchSeq) return;
      // contiguous states only; a place in a state not on the map says it will be added
      const st = r => { const iso = r.address && r.address["ISO3166-2-lvl4"]; return iso && iso.startsWith("US-") ? STATE_OF[iso.slice(3)] : null; };
      const found = rows.filter(r => { const x = st(r); return x ? x.l48 && (!region.codes.includes(x.c) || inRegion(+r.lat, +r.lon)) : inRegion(+r.lat, +r.lon); });
      const own = found.length || !WG.places.loaded() ? [] : findPlaces(q, 8);
      if (own.length) { showResults(own, "", "OpenStreetMap found nothing more"); return; }
      if (!found.length && as) {
        // Photon answers with likely names too: only those with a word of this name's own ("Harlingen", not "Irrigation District")
        const its = (q.toLowerCase().match(/[a-z0-9\u00c0-\u024f]{3,}/g) || []).filter(w => !Q_KIND.test(w) && !Q_WORDS.test(w));
        const more = (await streetsFor(q.trim()).catch(() => [])).map(streetItem).filter(x => !its.length || its.some(w => `${x.title} ${x.sub}`.toLowerCase().includes(w))).slice(0, 5);
        if (seq !== searchSeq) return;
        if (more.length || as === "place") { showResults(as === "both" ? [...more, askRows(q)[0]] : more, "No place of that name was found", more.length ? CREDIT : ""); return; }
        askFrom(q.trim()); return;
      }
      showResults(found.map(r => {
        const x = st(r), a = r.address || {}, road = a.road && (a.house_number ? `${a.house_number} ${a.road}` : a.road);
        // an address has no name: its number and street, then its town, state and ZIP (not "720" over the rest)
        const title = r.name || road || r.display_name.split(",")[0], town = a.city || a.town || a.village || a.hamlet || "";
        return {
          title, sub: !r.name && road ? [town, x && `${x.c}${a.postcode ? ` ${a.postcode}` : ""}`].filter(Boolean).join(", ") : r.display_name.split(",").slice(1, 4).join(",").trim(),
          lat: +r.lat, lon: +r.lon, adds: x && !region.codes.includes(x.c) && canLive(x.c) ? x.n : null, later: !!x && !canLive(x.c), place: !r.name && road && town ? `${road}, ${town}` : title,
          zoom: r.type === "county" || r.addresstype === "county" ? 10 : r.place_rank < 16 ? 11 : r.place_rank >= 26 ? 17 : 14,
        };
      }).concat(as === "both" ? [askRows(q.trim())[0]] : []));
    } catch (e) {
      // a failed search is not "no matches": say so, and that coordinates still work
      if (seq === searchSeq) showResults([], `The place search (OpenStreetMap) did not answer: ${e.message || e}. Try again in a moment, or enter lat, lon.`);
    }
  }
  /* A ZIP code that is no Census ZIP code area (a PO box's, a university's or a firm's own: 79409 is Texas Tech
     University's) from Nominatim's postal code search, asked only on Enter or when its row is picked, within its usage
     policy (one request a second, answers kept: nominatim above). One in the states that can be shown goes there as
     "ZIP 79409 · Lubbock, TX"; more, or one in a state that comes later, are listed. */
  async function zipLookup(zip) {
    const seq = ++searchSeq;
    showResults([], `Looking up ZIP ${zip} on OpenStreetMap…`, "", true);
    let rows;
    try { rows = await nominatim(`search?${new URLSearchParams({ postalcode: zip, countrycodes: "us", format: "jsonv2", addressdetails: "1", limit: "5" })}`); }
    catch (e) { if (seq === searchSeq) showResults([], `The ZIP search (OpenStreetMap) did not answer: ${e.message || e}. Try again in a moment, or enter lat, lon.`); return; }
    if (seq !== searchSeq) return;
    const items = (rows || []).map(r => {
      const a = r.address || {}, iso = a["ISO3166-2-lvl4"] || "", x = iso.startsWith("US-") ? STATE_OF[iso.slice(3)] : null, town = a.city || a.town || a.village || a.hamlet || a.county || "";
      const title = `ZIP ${zip} · ${town ? `${town}, ` : ""}${x ? x.c : ""}`;
      return x && x.l48 ? { title, sub: "Postal code area from OpenStreetMap", lat: +r.lat, lon: +r.lon, zoom: 12, place: title, adds: !region.codes.includes(x.c) && canLive(x.c) ? x.n : null, later: !canLive(x.c) } : null;
    }).filter(Boolean);
    if (items.length === 1 && !items[0].later) goToResult(items[0]);
    else showResults(items, `ZIP ${zip} is neither in the ZIP list nor known to OpenStreetMap. Try a town name, or enter lat, lon.`);
  }
  $("#searchForm").addEventListener("submit", e => { e.preventDefault(); submitted(); });
  function submitted() {
    clearTimeout(typeTimer); clearTimeout(streetTimer);
    const asks = reads(input.value);
    if (!asks || coordsIn(input.value, asks)) { enter(); return; }
    const seq = ++searchSeq, q = input.value.trim();
    isQuestion(q).then(yes => { if (seq !== searchSeq) return; if (yes && named(q)) runSearch(q, "both"); else if (yes) askFrom(q); else enter(); });
  }
  // a question from the box goes to the Ask box, and leaves this one free for the next place
  function askFrom(q) { searchSeq++; results.hidden = true; input.value = ""; openAsk(q); }
  function enter() {
    const c = U.parseCoords(input.value);
    if (c) { results.hidden = true; input.blur(); ensureState(c.lat, c.lon).then(ok => ok && selectSite(c.lat, c.lon, { zoom: 14 })); return; }
    // a whole ZIP code goes there (the ZIP list, no server); one not in it asks OpenStreetMap
    const z = WG.places.zipOf(input.value);
    if (z && z.length === 5) { WG.places.zips(z, ASSET_V, 1).then(([hit]) => (hit && hit.exact ? goToResult(zipItem(hit)) : zipLookup(z)), () => zipLookup(z)); return; }
    // a whole name and its state ("Temple, TX", "temple texas") goes there; anything else asks OpenStreetMap
    const top = WG.places.loaded() && findPlaces(input.value, 1)[0];
    if (top && top.exact) { goToResult(top); return; }
    runSearch(input.value);
  }
  document.addEventListener("click", e => {
    if (!e.target.closest("#searchForm")) { results.hidden = true; $("#coordForm").hidden = true; }
  });
  $("#coordBtn").addEventListener("click", () => {
    const f = $("#coordForm");
    f.hidden = !f.hidden;
    results.hidden = true;
    if (!f.hidden) {
      if (state.site) { $("#latInput").value = state.site.lat.toFixed(5); $("#lonInput").value = state.site.lon.toFixed(5); }
      $("#latInput").focus();
    }
  });
  function goCoords() {
    const lat = U.parseCoords($("#latInput").value + " " + $("#lonInput").value)
      || { lat: parseFloat($("#latInput").value), lon: parseFloat($("#lonInput").value) };
    if (!Number.isFinite(lat.lat) || !Number.isFinite(lat.lon) || Math.abs(lat.lat) > 90 || Math.abs(lat.lon) > 180) {
      U.toast("Enter latitude and longitude in decimal degrees, e.g. 32.7357 and -101.955");
      return;
    }
    $("#coordForm").hidden = true;
    ensureState(lat.lat, lat.lon).then(ok => ok && selectSite(lat.lat, lat.lon, { zoom: 14 }));
  }
  $("#coordGo").addEventListener("click", goCoords);
  $$("#coordForm input").forEach(i => i.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); goCoords(); } }));

  // true once the place is open, false when there is none (a message says why)
  const locate = () => new Promise(res => {
    if (!navigator.geolocation) { U.toast("Location is not available in this browser"); res(false); return; }
    const b = $("#locateBtn");
    b.classList.add("busy");
    navigator.geolocation.getCurrentPosition(p => {
      b.classList.remove("busy");
      ensureState(p.coords.latitude, p.coords.longitude).then(ok => { if (ok) selectSite(p.coords.latitude, p.coords.longitude, { zoom: 15 }); res(!!ok); }, () => res(false));
    }, err => {
      b.classList.remove("busy");
      U.toast(err.code === 1 ? "Location is blocked for this site. Allow it in the browser, or search for a town or address." // 2026-12-22: what to do, not the browser's own words
        : err.code === 3 ? "No location yet. Try again, or search for a town or address." : "Your location could not be read. Try again, or search for a town or address.", 6000);
      res(false);
    }, { enableHighAccuracy: true, timeout: 15000 });
  });
  $("#locateBtn").addEventListener("click", locate);

  /* ============ LAYOUT ============ */
  function setLayout(mode) {
    /* mode: 'none' | 'split' | 'mapbig' | 'peek'. 'peek' is the bigger map of a phone, where the results drop to a bar at
       the foot that keeps the place's name and the grip (tap it or swipe it up to bring them back): the same class as
       'mapbig', which css/app.css draws as that bar on a phone and as the map alone, with the "Show results" pill, on a
       wider screen */
    const big = mode === "mapbig" || mode === "peek";
    app.classList.toggle("has-site", mode !== "none");
    app.classList.toggle("map-big", big);
    $("#mapToggle").hidden = !big;
    const g = $("#panelGrip");
    g.setAttribute("aria-expanded", String(mode === "split"));
    g.setAttribute("aria-label", mode === "split" ? "Lower the results to a bar and show the map" : "Show the results");
    // follow the grid transition, then settle (timers rather than rAF so background tabs still settle)
    // the map container animates; a ResizeObserver settles it once the size stops changing
    setTimeout(() => { if (pendingView || pendingFit) settleMap(); }, 1200); // fallback if the size never changed
  }
  let pendingView = null, pendingFit = null; // pendingFit: the chosen states, fitted again once the panel has closed (wholeView)
  function settleMap() {
    map.invalidateSize({ pan: false });
    if (pendingView) { map.setView(seat(pendingView.ll, pendingView.z), pendingView.z, { animate: !RM && !document.hidden }); pendingView = null; } // a short glide to the place, so the eye can follow it (2026-12-22); at once in a page in the background, whose frames wait
    else if (pendingFit) { map.fitBounds(pendingFit, { animate: false }); pendingFit = null; }
    else if (state.site) keepPinVisible();
    Ch.resizeAll();
  }
  const settleSoon = U.debounce(settleMap, 140);
  new ResizeObserver(() => { map.invalidateSize({ pan: false }); settleSoon(); }).observe($(".map-pane"));
  function keepPinVisible() {
    const ll = L.latLng(state.site.lat, state.site.lon), p = map.latLngToContainerPoint(ll), s = map.getSize(), { top, foot } = covered();
    if (p.x < s.x * .15 || p.x > s.x * .85 || p.y > (foot ? s.y - foot : s.y * .85) || p.y < (top ? top + 44 : s.y * .15)) map.panTo(seat(ll, map.getZoom()), { animate: !RM }); // 44: the pin's height
  }
  /* A phone with a place open: the theme bar and the row of tools cover the map's head (css "phones", 2026-12-22), the time
     slider its foot, so a place is put in the middle of what is left between them, not of the whole map, where a short
     screen's pin would lie under the tools. covered: how much of the map's head and foot they take, 0 elsewhere; seat:
     the map's centre that puts ll there */
  function covered() {
    const none = { top: 0, foot: 0 };
    if (!phone() || app.classList.contains("map-big") || !app.classList.contains("has-site")) return none;
    const box = s => $(s).getBoundingClientRect(), m = box(".map-pane"), t = box(".map-tools"), ts = $("#tsBar").hidden ? null : box("#tsBar");
    const top = Math.max(0, box("#themeBar").bottom - m.top, t.height < 120 ? t.bottom - m.top : 0); // the tools in a column at the side leave the middle free
    const foot = ts && ts.height ? Math.max(0, m.bottom - ts.top) : 0;
    return top + foot < m.height - 48 ? { top, foot } : top < m.height - 48 ? { top, foot: 0 } : none;
  }
  function seat(ll, z) { const { top, foot } = covered(); return top || foot ? map.unproject(map.project(ll, z).subtract([0, (top - foot) / 2 + 20]), z) : ll; } // 20: the pin stands above its point
  { // the slider comes a moment after the map: the pin is brought clear of it then, once
    let h = 0;
    new ResizeObserver(() => { const now = $("#tsBar").offsetHeight, came = now && !h; h = now; if (came && phone() && state.site && !pendingView) keepPinVisible(); }).observe($("#tsBar"));
  }
  // the focus goes with the pair (2026-12-22): from the button that hides the results to the one that shows them, and back
  const focusOn = (...ids) => { const x = ids.map(id => $(id)).find(e => e.getClientRects().length); if (x) x.focus({ preventScroll: true }); };
  $("#expandMapBtn").addEventListener("click", () => { setLayout("mapbig"); focusOn("#mapToggle", "#panelGrip"); });
  const raisePanel = () => { if (state.site) pendingView = { ll: L.latLng(state.site.lat, state.site.lon), z: map.getZoom() }; setLayout("split"); };
  $("#mapToggle").addEventListener("click", () => { raisePanel(); focusOn("#expandMapBtn"); });
  /* the phone's grip and the panel's head: a tap on the grip lowers the results to the bar or brings them back, a tap on
     the bar brings them back, and a swipe on either (down 40 px or more: the bar; up: the results) does the same. Only
     these two take the swipe (touch-action: none in css/app.css), so the results scroll as before. */
  const phone = () => window.matchMedia("(max-width: 767px)").matches, bar = () => app.classList.contains("map-big");
  /* the map's size (2026-12-22, the owner: "allow to incease or decrease the size of map showing window"): on a wide screen
     the bar between the map and the results is dragged (or moved with the arrow keys; Home and End to the ends), on a phone the grip;
     a double click on the bar, or Enter, gives the usual size back. Kept on this device as the results' share of the
     window's width and the map's share of its height (css: --panel-w; --map-fr and --res-fr) */
  const SIZE = { w: "fg.panelw", h: "fg.maph" }, split = $("#panelSplit");
  const share = k => { try { const x = +localStorage.getItem(k); return x > 0 && x < 1 ? x : null; } catch (e) { return null; } };
  const keepShare = (k, x) => { try { if (x === null) localStorage.removeItem(k); else localStorage.setItem(k, x.toFixed(4)); } catch (e) { /* storage off: for this visit */ } };
  const PANEL_MIN = 372, MAP_MIN = 280; // 372: a phone's width, which every card is laid out for (at 320 the class names were cut)
  function sizeW(x) { // the results' share of the width, null: the usual size
    if (x === null) app.style.removeProperty("--panel-w");
    else app.style.setProperty("--panel-w", `clamp(${PANEL_MIN}px, ${(x * 100).toFixed(2)}vw, max(${PANEL_MIN}px, calc(100vw - ${MAP_MIN}px)))`);
    const now = x === null ? $("#panel").offsetWidth / innerWidth : x;
    split.setAttribute("aria-valuenow", String(Math.round((1 - now) * 100)));
  }
  function sizeH(x) { // the map's share of the height on a phone, null: the usual size
    ["--map-fr", "--res-fr"].forEach((v, i) => (x === null ? app.style.removeProperty(v) : app.style.setProperty(v, `${((i ? 1 - x : x) * 100).toFixed(1)}fr`)));
  }
  const clampW = x => Math.min(Math.max(x, PANEL_MIN / innerWidth), Math.max(PANEL_MIN, innerWidth - MAP_MIN) / innerWidth);
  sizeW(share(SIZE.w)); sizeH(share(SIZE.h));
  // a drag's end: the size is laid out before the rows' and columns' smooth change comes back, so it is not animated from the old one
  const sized = () => { void app.offsetWidth; setTimeout(() => { if (!drag && !(swipe && swipe.h !== undefined)) app.classList.remove("sizing"); }, 60); }; // a timer, not rAF: background tabs settle too
  let drag = null;
  split.addEventListener("pointerdown", e => { if (e.button > 0) return; e.preventDefault(); drag = { id: e.pointerId, x: null }; split.setPointerCapture(e.pointerId); app.classList.add("sizing"); });
  split.addEventListener("pointermove", e => { if (drag && e.pointerId === drag.id) sizeW(drag.x = clampW((innerWidth - e.clientX) / innerWidth)); });
  const dropSplit = e => { if (!drag || e.pointerId !== drag.id) return; if (drag.x !== null) keepShare(SIZE.w, drag.x); drag = null; sized(); };
  split.addEventListener("pointerup", dropSplit); split.addEventListener("pointercancel", dropSplit);
  const usualW = () => { keepShare(SIZE.w, null); sizeW(null); };
  split.addEventListener("dblclick", usualW);
  split.addEventListener("keydown", e => {
    const now = $("#panel").offsetWidth / innerWidth, to = { ArrowLeft: now + .03, ArrowRight: now - .03, Home: 1, End: 0 }[e.key];
    if (e.key === "Enter") { e.preventDefault(); usualW(); return; }
    if (to === undefined) return;
    e.preventDefault(); const x = clampW(to); sizeW(x); keepShare(SIZE.w, x);
  });
  let swipe = null, swiped = 0;
  const lower = () => setLayout("peek");
  [$("#panelGrip"), $(".panel-head")].forEach(el => el.addEventListener("pointerdown", e => {
    if (!phone() || !state.site || e.button > 0 || e.target.closest(".head-actions")) return;
    if (e.pointerType === "mouse" && el !== $("#panelGrip")) e.preventDefault(); // a mouse drag on the head would select the place's name, and the next drag from that selection drags the text (pointercancel) instead
    swipe = { id: e.pointerId, x: e.clientX, y: e.clientY, t: Date.now() };
  }));
  /* a slow drag of the grip (or the head) sets the map's height; a quick swipe still lowers or raises the results */
  window.addEventListener("pointermove", e => {
    if (!swipe || e.pointerId !== swipe.id || bar()) return;
    if (swipe.h === undefined && (Math.abs(e.clientY - swipe.y) < 8 || Date.now() - swipe.t < 180)) return;
    app.classList.add("sizing");
    sizeH(swipe.h = Math.min(Math.max(e.clientY / innerHeight, .12), .9));
  });
  window.addEventListener("pointerup", e => {
    if (!swipe || e.pointerId !== swipe.id) return;
    const dx = e.clientX - swipe.x, dy = e.clientY - swipe.y, h = swipe.h;
    swipe = null;
    sized();
    if (h !== undefined) { // dragged: kept, or lowered to the bar when dragged to the foot (its size then as it was)
      swiped = Date.now();
      if (h > .84) { sizeH(share(SIZE.h)); lower(); } else keepShare(SIZE.h, h);
      return;
    }
    if (Math.abs(dy) < 40 || Math.abs(dy) < Math.abs(dx)) return;
    swiped = Date.now(); // the click that may follow the swipe is not a tap
    if (dy > 0 && !bar()) lower(); else if (dy < 0 && bar()) raisePanel();
  });
  window.addEventListener("pointercancel", () => { if (swipe && swipe.h !== undefined) sizeH(share(SIZE.h)); swipe = null; sized(); });
  $("#panelGrip").addEventListener("click", () => { if (Date.now() - swiped < 500) return; if (bar()) raisePanel(); else lower(); });
  $(".panel-head").addEventListener("click", e => { if (Date.now() - swiped < 500 || !phone() || !bar() || e.target.closest(".head-actions")) return; raisePanel(); });
  $("#closePanelBtn").addEventListener("click", () => {
    setLayout("none");
    if (marker) { map.removeLayer(marker); marker = null; }
    state.site = null;
    drBack = null;
    pageTitle();
    droughtBase(); // Drought & weather: the default map again when no area is left
    if (WG.timemap) WG.timemap.refresh(); // the past-date map's line no longer gives the closed pin's value
    tabRow(); // no place, no plan: the Fertigation tab goes (fgOff, 2026-12-21), so the address below does not name it
    bareUrl(); // a reload or a shared link no longer opens the closed location
  });
  window.addEventListener("resize", U.debounce(() => { map.invalidateSize(); Ch.resizeAll(); }, 150));

  /* ---------- tabs ---------- */
  /* the weather tab a panel tab is drawn with: Drought's History with Drought's own (js/weather.js RENDER.drought), the
     Field plan's Fertilizer and Irrigation with the Field plan's one (pane) */
  function wx(n) { return n === "droughthist" ? "drought" : pane(n); }
  /* Drought & weather: the map follows the tab to its group. Rain shows a rain layer and Temperature a temperature
     layer, Overview and History a drought layer: the one last chosen in that group, else its first. Only a layer of
     another group is swapped; with no layer on, or on Forecast (rain and temperature both), the map stays as it is. Rain
     opens on the last 7 days' rain (FIRST_IN; 2026-12-22), as the radar, the group's first layer, is empty on most days. */
  function mapFollows(name) {
    const g = TAB_GRP[name], set = live[state.theme];
    if (!g || !set) return;
    const on = Object.values(set).find(t => t.on);
    if (!on || !on.grp || on.grp === g) return;
    const k = lastIn[g] && set[lastIn[g]] ? lastIn[g] : set[FIRST_IN[g]] ? FIRST_IN[g] : (Object.entries(set).find(([, t]) => t.grp === g) || [])[0];
    if (k) setToggle("live", k, true);
  }
  function showTab(name) {
    name = tabOf(name); // the old Field plan tab: Fertilizer
    if (name !== "download") tabOn = name; // the tab the link names (linkTab): DOWNLOAD never, the tab shown before it stays
    if (!details && isDetail(name)) { details = true; tabRow(); } // a step to a detail tab brings the details out with it (until the theme changes)
    mapFollows(name);
    $$(".tabs button").forEach(b => b.classList.toggle("active", b.dataset.tab === name));
    $$('.tabs [role="tab"]').forEach(b => { const on = b.dataset.tab === name; b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1; });
    const box = $("#tab-" + pane(name)), btn = document.getElementById(`tabbtn-${name}`);
    /* a shared panel: the parts of the tab on show (the Field plan's data-fp-view, read by css/app.css), written before the
       drawing below, which returns at once when the panel is already drawn for this place; and the tab that names it */
    if (box && FP_VIEW[name]) box.dataset.fpView = FP_VIEW[name];
    if (box && btn) box.setAttribute("aria-labelledby", btn.id);
    $$("#panelBody > .tab").forEach(t => { t.hidden = t !== box; }); // the panels only: the Practices plan's own box is a .tab in a .tab
    $("#panelBody").scrollTop = 0;
    fitTabRow();
    if (name === "wind" && state.wind) setTimeout(renderWindCharts, 0);
    if (WG.weather.RENDER[wx(name)] && state.site) WG.weather.show(wx(name), $("#tab-" + wx(name))); // a tab drawn by js/weather.js or a theme module (soil maps, field plan)
    if (name === "download" && state.site) WG.datasheet.show();
    urlNow(); // the address follows the tab (linkTab, 2026-12-15)
  }
  /* the address now, as the other choices' writers write it: the place with the period, the model, the theme and its
     tab, the states and the units (windQ), else bareUrl's; not before the first paint (booted), while the address is
     still the link as opened. showTab and the details card's Hide details (DOWNLOAD on show) */
  function urlNow() {
    if (!booted) return;
    try {
      if (state.site) history.replaceState(null, "", `?lat=${state.site.lat.toFixed(5)}&lon=${state.site.lon.toFixed(5)}${windQ()}${UN.query()}${KEEP_Q}`);
      else bareUrl();
    } catch (e) { /* file:// */ }
  }
  /* The Fertigation tab follows the plan's water (fgOff, above; the owner's request of 2026-12-21), called by
     js/fieldplan.js after each drawing of its choices (a place's plan, a crop or the water chosen, the revised values)
     and by selectSite for a new place. Irrigated: the tab is back in its place, after Irrigation, not opened, and that is
     said. Dryland: it is hidden and that is said; while it was on show, Fertilizer opens in its place. keep, the list
     just changed (the water or the crop), stays where it was on the screen with the focus, as showTab's scroll to the
     top would lose the reader's place; y0 is its top before it was drawn again, as the drawing may shorten the page
     (Fertigation's card down to its dryland line), which scrolls it up first (the review's fix, 2026-12-21). A focus on
     the hidden tab goes to the tab on show. The row's length changed: its end fade is measured again (fitTabRow), and the
     address is written again (urlNow: linkTab names no hidden tab). drawn: from js/fieldplan.js, with a plan drawn: a
     link's &tab=fertigation note still waiting (fgNote) is given now if its water is dryland, and dropped if irrigated (rice) */
  function fpWater(keep, y0, drawn) {
    const fb = $('.tabs button[data-tab="fertigation"]');
    if (!fb) return;
    const was = !fb.hidden, on = was && fb.classList.contains("active"), focused = document.activeElement === fb;
    tabRow();
    if (drawn && fgNote) { fgNote = false; if (fgOff()) { const m = "The Fertigation tab shows once you choose Irrigated under 2. Water"; U.toast(m, 6000); WG.say(m); } }
    if (was === !fb.hidden) return;
    if (!fb.hidden) { fitTabRow(); urlNow(); WG.say("Irrigated: the Fertigation tab is shown, after Irrigation"); return; }
    const k = keep && keep.isConnected && keep.getClientRects().length ? keep : null, y = k ? (typeof y0 === "number" ? y0 : k.getBoundingClientRect().top) : 0;
    if (on) showTab("fertilizer"); else { fitTabRow(); urlNow(); }
    if (k) { if (on) $("#panelBody").scrollTop += k.getBoundingClientRect().top - y; k.focus({ preventScroll: true }); }
    else if (focused) { const b = $(".tabs button.active:not([hidden])"); if (b) b.focus({ preventScroll: true }); }
    WG.say(on ? "Dryland: the Fertigation tab is hidden, and the Fertilizer tab is on show" : "Dryland: the Fertigation tab is hidden");
  }
  WG.app.fpWater = fpWater;
  /* A tab row wider than the panel (tablets; some themes on phones) scrolls under the sticky DOWNLOAD at its right end.
     The active tab is scrolled clear of it, so a link to another theme's tab lands on a tab that shows. DOWNLOAD's fade
     marks tabs hidden under it, so it goes ("at-end") once the row is scrolled to its end or fits, where it would only
     pale the tab next to it. Not measured while the panel is not laid out (no site yet); measured again as the row
     changes size (the panel opening widens it over .35 s, a window resized). */
  function fitTabRow() {
    const row = $(".tabs"), dl = $(".tabs .tab-dl"), b = $(".tabs button.active");
    if (!row.clientWidth) return;
    if (b && b !== dl && row.scrollWidth > row.clientWidth) {
      const x = b.getBoundingClientRect(), left = row.getBoundingClientRect().left + parseFloat(getComputedStyle(row).paddingLeft), right = dl.getBoundingClientRect().left - 16;
      // its left end first: in a row still narrower than the tab (the panel opening), scrolled no further than keeps it
      if (x.left < left) row.scrollLeft -= left - x.left;
      else if (x.right > right) row.scrollLeft += Math.min(x.right - right, x.left - left);
    }
    tabRowEnd();
  }
  function tabRowEnd() { const row = $(".tabs"); if (row.clientWidth) row.classList.toggle("at-end", row.scrollLeft + row.clientWidth >= row.scrollWidth - 1); }
  $(".tabs").addEventListener("scroll", tabRowEnd, { passive: true });
  new ResizeObserver(() => fitTabRow()).observe($(".tabs"));
  /* Share: the address, which already names the place, the theme and its tab (urlNow), through a phone's own share sheet,
     else copied; when the browser lets neither, the address is in the message to copy (2026-12-22, in place of a second
     download button: an agent can send a grower the exact page) */
  $("#shareBtn").addEventListener("click", async () => {
    const url = location.href;
    if (phone() && navigator.share) {
      try { await navigator.share({ title: document.title, url }); return; } catch (e) { if (e && e.name === "AbortError") return; } // closed by the reader: nothing more
    }
    try { await navigator.clipboard.writeText(url); U.toast("Link copied. It opens this place on this page."); }
    catch (e) { U.toast(`Copy this link: ${url}`, 20000); }
  });
  $(".tabs").addEventListener("click", e => { const b = e.target.closest("button[data-tab]"); if (b) showTab(b.dataset.tab); });
  /* the tab row for the keyboard and screen readers: each tab names its panel, the open one is selected and is the row's
     one stop for Tab; the arrow keys, Home and End move along the tabs on show, and Enter or Space opens the one reached.
     A panel two tabs share (the Field plan's) is named by the first, or the one open, until showTab names it by the tab
     on show */
  $$('.tabs [role="tab"]').forEach(b => {
    const p = $("#tab-" + pane(b.dataset.tab)), on = b.classList.contains("active");
    b.id = `tabbtn-${b.dataset.tab}`;
    if (p) { b.setAttribute("aria-controls", p.id); if (on || !p.hasAttribute("aria-labelledby")) p.setAttribute("aria-labelledby", b.id); }
    b.setAttribute("aria-selected", String(on)); b.tabIndex = on ? 0 : -1;
  });
  $(".tabs").addEventListener("keydown", e => {
    const list = $$('.tabs [role="tab"]').filter(b => !b.hidden), i = list.indexOf(document.activeElement);
    const j = i < 0 ? undefined : { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: list.length - 1 }[e.key];
    if (j === undefined) return;
    e.preventDefault();
    list[(j + list.length) % list.length].focus();
  });
  // data-goto-theme: a link to a tab of another theme (Wind erosion › Soil to Soil maps › Soil) switches the map's theme too
  $("#panel").addEventListener("click", e => {
    const g = e.target.closest("[data-goto]");
    if (!g) return;
    if (g.dataset.gotoTheme && g.dataset.gotoTheme !== state.theme) setTheme(g.dataset.gotoTheme, g.dataset.goto, true); // as the theme chosen: its own map on the default map
    else showTab(g.dataset.goto);
    // keyboard focus off the link, now in a hidden tab: to the tab's first heading, else its button (js/soilmaps.js
    // moves it on to the card a data-so-go link names, once scrolled there)
    if (!g.getClientRects().length && !U.focusHead($("#tab-" + pane(tabOf(g.dataset.goto))))) { const b = $(".tabs button.active"); if (b) b.focus({ preventScroll: true }); }
  });

  /* ============ SITE SELECTION ============ */
  let marker = null;
  map.on("click", e => { if (pickerTap) { pickerTap = false; return; } if (!(WG.area && WG.area.drawing())) pickSite(e.latlng.lat, e.latlng.lng, { keepZoom: true }); });
  /* The keyboard on the map: while the map itself has the focus, a small cross stands where Enter opens a point, as a tap
     there does: the middle of what is left free (covered: a phone's bars and slider), the spot an opened place is put at.
     After the mouse or a finger on the map the cross is gone, and the next key brings it back before Enter opens a point. */
  {
    const el = map.getContainer(), cross = L.DomUtil.create("div", "map-cross", el);
    cross.setAttribute("aria-hidden", "true");
    cross.innerHTML = '<svg viewBox="0 0 32 32"><path d="M16 3v9M16 20v9M3 16h9M20 16h9"/><path d="M16 3v9M16 20v9M3 16h9M20 16h9"/><circle cx="16" cy="16" r="1.6"/></svg>';
    const aim = () => { const { top, foot } = covered(), s = map.getSize(); return L.point(s.x / 2, s.y / 2 + (top || foot ? (top - foot) / 2 + 20 : 0)); };
    const place = () => { if (el.classList.contains("by-key")) { const p = aim(); cross.style.left = `${p.x}px`; cross.style.top = `${p.y}px`; } };
    const byKey = on => { el.classList.toggle("by-key", on); place(); };
    let tapped = -1e4; // Leaflet gives the map the focus on a tap by script, which a browser may take for the keyboard's
    el.addEventListener("focus", () => byKey(performance.now() - tapped > 800 && el.matches(":focus-visible")));
    el.addEventListener("blur", () => byKey(false));
    el.addEventListener("pointerdown", () => { tapped = performance.now(); byKey(false); }, true);
    map.on("resize moveend", place);
    el.addEventListener("keydown", e => {
      if (e.target !== el || e.ctrlKey || e.altKey || e.metaKey || ["Tab", "Shift", "Escape"].includes(e.key)) return;
      const shown = el.classList.contains("by-key");
      byKey(true);
      if (e.key !== "Enter" || e.repeat || !shown || (WG.area && WG.area.drawing())) return;
      e.preventDefault();
      const ll = map.containerPointToLatLng(aim());
      pickSite(ll.lat, ll.lng, { keepZoom: true });
    });
  }
  // not-allowed cursor outside the outline, so the limit shows before a click
  map.on("mousemove", e => map.getContainer().classList.toggle("off-tx", !inRegion(e.latlng.lat, e.latlng.lng)));
  map.on("mouseout", () => map.getContainer().classList.remove("off-tx"));

  // for the area tool, the past-date map and the model files: the chosen states and the location's own
  /* A county's C on the state's maps (tools/build_layers.py), by SSURGO's county symbol ("KS055"): { C, est } with est
     true where SSURGO gives the county no usable value and C is the estimate; null where the symbol or the state's table is missing. */
  function countyC(sym) {
    if (!/^[A-Z]{2}\d{3}$/.test(sym || "")) return null;
    const rec = region.recs.find(r => r.code === sym.slice(0, 2)), v = rec && rec.overlays && rec.overlays.counties && rec.overlays.counties[sym.slice(2)];
    return v ? { C: v[0], est: !!v[1], pieces: v[2] || null } : null;
  }
  /* The C rule the point (cFactor) and the area tool (js/area.js) share. In a county with an estimate, the estimate:
     there the map unit's own symbol is none, 0 or Michigan's Upper Peninsula 100 (tools/build_layers.py NOT_RATED).
     Else the map unit's own NRCS areas (acre-weighted), which can be finer than the map: the map shows the county's
     mean, or its survey area's where they differ. Else that county or survey-area value. null without any. */
  function tableC(unitC, sym, survey) {
    const t = countyC(sym);
    if (t && t.est) return { C: t.C, kind: "est" };
    if (unitC) return { C: unitC, kind: "unit" };
    if (t) return { C: (t.pieces && t.pieces[survey]) || t.C, kind: "county" };
    return null;
  }
  // C to show: whole numbers, with a decimal below 10 when it has one (estimates go down to 0.1, which must not read as
  // the not-rated 0)
  const fmtC = v => fmt(v, Number.isInteger(+v) || v >= 10 ? 0 : 1);
  WG.fmtC = fmtC;
  WG.region = { inRegion, stateAt, countyC, tableC, codes: () => region.codes.slice(), recs: () => region.recs.slice(), site: () => state.siteState || null };

  /* ============ THE ASK BOX ============ */
  /* Questions in plain language, answered from the app's own cards (js/ask.js; docs/PLAN_ask.md). Its files are loaded the
     first time it is used. Its frame is made here, so that it opens at once and can say when the files did not come. */
  const ASK_FILES = ["askparse", "askwords", "ask_plan", "ask_place", "ask"], askHere = new Set();
  let askLib = null, askFor = null, askBack = null;
  function askBox() {
    let b = $("#askBox");
    if (b) return b;
    b = document.createElement("section");
    b.id = "askBox"; b.className = "ask"; b.hidden = true; b.tabIndex = -1;
    b.setAttribute("role", "dialog"); b.setAttribute("aria-labelledby", "askTitle");
    b.innerHTML = `<div class="ask-h">${$("#askBtn svg").outerHTML}<h2 id="askTitle">Ask</h2><span class="ask-hx"></span><button type="button" class="icon-btn" data-ask-x title="Close" aria-label="Close"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div><div class="ask-b" id="askBody"></div>`;
    b.addEventListener("click", e => { if (e.target.closest("[data-ask-x]")) showAsk(false); else if (e.target.closest("[data-ask-load]")) openAsk(askFor); });
    // Esc, heard in the box itself, so that it closes no sheet of the app's as well (js/ask.js takes it first for its own lists)
    b.addEventListener("keydown", e => { if (e.key === "Escape" && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); showAsk(false); } });
    $(".topbar").after(b); // the next stop for Tab after the button
    return b;
  }
  // shown or put away; closed, the focus goes back to what opened it (stay: it is moved elsewhere, to a card)
  function showAsk(on, stay) {
    const b = askBox(), was = !b.hidden;
    if (on && !was) {
      askBack = document.activeElement;
      if (document.body.classList.contains("area-open")) $("#areaClose").click(); // the area's panel stands in the same place
    }
    b.hidden = !on;
    $("#askBtn").setAttribute("aria-expanded", String(on));
    document.body.classList.toggle("ask-open", on);
    if (on || !was) return;
    if (WG.ask && WG.ask.closed) WG.ask.closed();
    const back = askBack && askBack !== document.body && askBack.isConnected && askBack.getClientRects().length ? askBack : $("#askBtn");
    askBack = null;
    if (!stay) back.focus({ preventScroll: true });
  }
  const askLoad = () => (askLib = askLib || Promise.all(ASK_FILES.filter(f => !askHere.has(f)).map(f => new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = `js/${f}.js?v=${ASSET_V}`; s.async = false; // in the order above, whichever comes first
    s.onload = () => { askHere.add(f); res(); };
    s.onerror = () => { s.remove(); if (f === "askwords") { askHere.add(f); res(); } else rej(new Error(f)); }; // without the word model the rules still answer
    document.head.appendChild(s);
  }))).catch(e => { askLib = null; throw e; })); // forgotten, so that Try again asks for what is missing
  async function openAsk(q) {
    q = typeof q === "string" ? q : "";
    if (WG.ask && askHere.size === ASK_FILES.length) { WG.ask.open(q); return; }
    const b = askBox(), body = $("#askBody");
    showAsk(true);
    askFor = q;
    body.innerHTML = '<p class="ask-lead">Opening…</p>';
    b.focus({ preventScroll: true });
    try { await askLoad(); } catch (e) {
      console.warn("ask", e);
      body.innerHTML = '<p class="ask-lead" role="alert">Ask could not be loaded. Check the connection.</p><button type="button" class="btn small" data-ask-load>Try again</button>';
      return;
    }
    if (!b.hidden && askFor === q) WG.ask.open(q); // not when it was closed meanwhile
  }
  $("#askBtn").addEventListener("click", () => {
    const q = input.value.trim();
    if (reads(q)) isQuestion(q).then(yes => (yes ? askFrom(q) : openAsk())); // a question typed in the search box
    else if (!askBox().hidden) showAsk(false);
    else openAsk();
  });
  WG.app.ask = { v: ASSET_V, live: LIVE48, stateNames: Object.fromEntries(SI.list.map(x => [x.c, x.n])), box: askBox, show: showAsk, phone, bar,
    setTheme, showTab, selectSite, ensureState, goToResult, onLand, findPlaces, placeItem, zipItem, locate, raisePanel, pane };

  /* Map clicks and pin drags: refuse points on a building, road or water body (area.js asks USA Structures, Census
     TIGER and USGS NHD; if they are slow the point is accepted). The point's soil survey and elevation, the slowest
     reads that need nothing but the point, start while it is checked: each is kept for the point (js/soil.js tablesAt,
     fetchElevation), so the analysis takes them up instead of asking again; a refused point leaves them unused. */
  let pickSeq = 0, ring = null;
  // a ring at the point tapped, at once, until the check has ended (0.3 to 3.5 s with no sign on a phone made people tap
  // again: 2026-12-22); no point takes the last one off
  function tapRing(lat, lon) {
    if (ring) { map.removeLayer(ring); ring = null; }
    if (lat !== undefined) ring = L.marker([lat, lon], { interactive: false, keyboard: false, icon: L.divIcon({ className: "tap-ring", html: "<i></i>", iconSize: [30, 30], iconAnchor: [15, 15] }) }).addTo(map);
  }
  async function pickSite(lat, lon, opts) {
    if (!inRegion(lat, lon) || !WG.area) return selectSite(lat, lon, opts);
    const my = ++pickSeq, el = map.getContainer();
    el.classList.add("checking");
    tapRing(lat, lon);
    S.fetchSoil(lat, lon).catch(() => {});
    fetchElevation(lat, lon).catch(() => {});
    let hit;
    try { hit = await WG.area.excludedAt(lat, lon); } finally { if (my === pickSeq) { el.classList.remove("checking"); tapRing(); } } // replaced by a later tap: that one's ring stays
    if (my !== pickSeq) return;
    if (!hit) return selectSite(lat, lon, opts);
    U.toast(`That spot is ${hit.label} according to ${hit.src}. Pick a point on open land.`, 4500);
    if (marker && state.site) marker.setLatLng([state.site.lat, state.site.lon]);
  }

  function selectSite(lat, lon, opts = {}) {
    const here = stateAt(lat, lon);
    if (!here) {
      // the button does what the message used to ask for (2026-12-22): the point's state added, then the point opened
      if (LIVE) U.toast(`That point is outside ${regionName()}. ${WG.config.name} shows ${LIVE48.map(c => STATE_OF[c].n).join(", ")} for now.`);
      else U.toast(`That point is outside ${regionName()}.`, 3500, { label: "Add its state", fn: async () => { if (await ensureState(lat, lon)) selectSite(lat, lon, opts); } });
      if (marker && state.site) marker.setLatLng([state.site.lat, state.site.lon]); // undo a drag across the line
      return;
    }
    state.site = { lat, lon };
    state.siteState = here;
    Wd.setZone(here.tz); // days and months in the state's standard time
    window.WE_STATIONS = here.stations; // the airports within about 150 km of the state, for the calibration
    state.token++;
    state.soil = null; state.edits = null; state.wind = null; state.windRaw = null; state.windSets = null; state.windStation = null; state.windAirport = null; state.windTower = null; state.windSkipped = []; state.nlcd = null; state.elev = null; state.elevErr = null;
    state.place = opts.place || null;
    addRecent(lat, lon, here.code, state.place);
    WG.say(state.place ? `Loading ${state.place}` : "Loading this location");

    const ll = L.latLng(lat, lon);
    if (!marker) {
      marker = L.marker(ll, { draggable: true, icon: L.divIcon({ className: "", html: '<div class="pin"></div>', iconSize: [30, 30], iconAnchor: [15, 30] }) }).addTo(map);
      marker.on("dragend", () => { const p = marker.getLatLng(); pickSite(p.lat, p.lng, { keepZoom: true }); });
    } else marker.setLatLng(ll);
    droughtBase(); // Drought & weather on a point: the Plain base

    const wasOpen = app.classList.contains("has-site") && !app.classList.contains("map-big");
    let z = opts.keepZoom ? Math.max(map.getZoom(), 9) : opts.zoom || Math.max(map.getZoom(), 12);
    if (state.theme === "drought") { // its maps at a region's size, 8 or nearer; the usual zoom (or the one kept) waits for another theme (droughtZoom)
      const now = Math.max(map.getZoom(), DR_ZOOM), usual = Math.max(z, drBack && Math.abs(drBack.now - map.getZoom()) < 0.5 ? drBack.z : 0);
      drBack = usual > now ? { z: usual, now } : null;
      z = now;
    } else drBack = null;
    if (wasOpen) map.setView(seat(ll, z), z, { animate: !RM });
    else { pendingView = { ll, z }; setLayout("split"); }

    try { history.replaceState(null, "", `?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}${windQ()}${UN.query()}${KEEP_Q}`); } catch (e) { /* file:// */ }
    renderHeader();
    resetPanels();
    drawErMaps(); // the maps this place's state has
    WG.timemap.refresh();
    /* a new place opens Wind erosion on its Overview, other tabs stay. The first place shown after a link that named a
       tab (linkKeep: the link's own place, or the first one chosen when the link has none) keeps the tab the link named
       while it is the tab on show, Wind erosion's too (2026-12-15); a tab chosen since, or another theme's, follows the
       rule above, so a Wind erosion tab the link did not name opens the new place on its Overview (the final review's
       fix of 2026-12-15). With DOWNLOAD kept on show, a Wind erosion tab shown before it is not the new place's, so the
       address names none (tabOn null; showTab writes the address), unless it is the link's own. The Field plan's water
       starts at dryland at a new place (rice, and a crop chosen irrigated at that point before, aside), so its
       Fertigation tab goes at once (fpWater, 2026-12-21): on show, Fertilizer opens in its place */
    fpWater();
    const WE = ["overview", "wind", "soil", "practices"], on = $(".tabs button.active"), keep = on && !on.hidden && (on.dataset.tab === linkKeep || !WE.includes(on.dataset.tab));
    if (tabOn !== linkKeep && WE.includes(tabOn)) tabOn = null;
    linkKeep = null;
    showTab(keep ? on.dataset.tab : $(".tabs button[data-tab]:not([hidden])").dataset.tab);
    analyzeSite(state.token);
  }

  function renderHeader() {
    // a late answer (the 1 m elevation, the place name) after the panel was closed
    if (!state.site) return;
    const { lat, lon } = state.site;
    $("#siteName").textContent = state.place || "Selected location";
    $("#siteCoords").textContent = `${lat.toFixed(5)}, ${lon.toFixed(5)}`;
    pageTitle();
    $("#siteElev").textContent = state.elev ? `${UN.fmt("elev", state.elev.z)} elev · ${fmt(state.elev.slope, 1)}% slope (${state.elev.src.replace(/ \d+ m.*$/, "")})` : "";
    ovSlope();
  }

  function resetPanels() {
    const rc = $("#riskCard");
    rc.className = "risk-card loading";
    $("#riskLevel").textContent = "Analyzing…";
    $("#riskText").textContent = `Fetching the soil survey and hourly wind for ${periodLabel()}…`;
    Ch.gauge($("#riskGauge"), null);
    renderRiskScale(0);
    $("#riskUnit").textContent = "";
    $("#riskFacts").innerHTML = "";
    $("#glance").innerHTML = ["Mean wind (10 m)", "Erosive wind", "Prevailing erosive wind", "Wind data"]
      .map(k => `<span class="k">${k}</span><span class="v"><span class="skeleton" style="width:80px"></span></span><span class="n"></span>`).join("");
    renderWegTable(null);
    Object.keys(OVG).forEach(k => ovRow(k));
    $("#ovWindSrc").textContent = "";
    $("#soilSummary").innerHTML = '<span class="skeleton"></span><span class="skeleton" style="width:60%"></span>';
    $("#soilDerived").innerHTML = "";
    $("#soilSrcTag").textContent = "SSURGO"; // the Soil maps theme's Soil tab is drawn anew for the new location (js/soilmaps.js)
    $$(EDIT_INPUTS).forEach(i => { i.value = ""; i.classList.remove("edited"); });
    $$(".reset-soil").forEach(b => { b.hidden = true; });
    clearWind();
    $("#planBox").innerHTML = "";
    renderPractices();
  }

  /* The Wind tab while a series loads: nothing of the last site or period stays on the page or in its downloads. */
  const WIND_CHARTS = ["chSeason", "chSpeed", "chWater", "chTrend", "chCal"];
  function clearWind() {
    $("#windSrcTag").textContent = "loading…";
    ["#moistTag", "#monthNote", "#roseBox", "#roseNote", "#trendTag", "#trendNote", "#calKv", "#calAns", "#windIdx", "#idxAns", "#windSource"].forEach(s => { $(s).textContent = ""; });
    $("#calCard").hidden = true;
    Ch.clear(WIND_CHARTS);
    ovWind(); // the Overview's wind rows and their heading wait for the new series too
  }

  async function analyzeSite(tok) {
    const { lat, lon } = state.site;
    const live = () => tok === state.token;

    const jobs = [
      reverseGeocode(lat, lon).then(p => { if (p) nameRecent(lat, lon, p); if (live() && p && !state.place) { state.place = p; renderHeader(); } }).catch(() => {}),
      fetchElevation(lat, lon).then(({ e, later }) => {
        const use = x => { if (x && live()) { state.elev = x; renderHeader(); renderSoilDetail(); } };
        use(e);
        later.then(use); // USGS 3DEP (1–10 m), when it answers after the Copernicus DEM was shown
      }).catch(e => { if (live()) { state.elevErr = e; ovSlope(); } }), // both DEMs failed: kept for the slope row
      fetchNLCD(lat, lon).then(n => { if (live()) { state.nlcd = n; renderStats(); renderPractices(); } }).catch(() => { if (live()) { state.nlcd = { code: null }; renderStats(); renderPractices(); } }),
      // "wg-soil": the survey read (or its failure) and the surface edits, for the Soil maps theme's tabs (js/soilmaps.js, js/basins.js)
      S.fetchSoil(lat, lon).then(s => {
        if (!live()) return;
        state.soil = s;
        renderSoil(); renderRisk(); renderStats(); renderPractices();
        document.dispatchEvent(new Event("wg-soil"));
      }).catch(err => {
        if (!live()) return;
        state.soil = { error: err.message || String(err) };
        renderSoil(); renderRisk(); renderStats();
        document.dispatchEvent(new Event("wg-soil"));
      }),
      loadWind(tok),
    ];
    await Promise.allSettled(jobs);
  }

  let windSeq = 0, stnSeq = 0; // a newer period/model request supersedes an older one; a newer station pick an older pick
  async function loadWind(tok) {
    const { lat, lon } = state.site;
    const seq = ++windSeq;
    stnSeq++;
    const live = () => tok === state.token && seq === windSeq;
    let failed = false;
    const towerLive = () => !failed && live() && !state.windStationChoice; // a pick, a newer load or a failed load stops the tower read
    try {
      // airport observations download in parallel; the gridded model shows first, calibration follows. A West Texas
      // Mesonet tower that ranks ahead of every airport (mesonet on) loads alongside and replaces the airport's speed
      // calibration if it passes the exposure check; gusts stay with the airport.
      state.windStationChoice = null;
      state.windStationPending = true;
      const P = state.windPeriod = Wd.resolvePeriod(state.period, state.gridModel), bad = periodIssue(state.period, state.gridModel);
      if (bad) throw new Error(bad); // refused when the dates or the model were chosen; never analyse days not asked for
      state.windTower = Wd.towerFirst(lat, lon, P);
      const tried = []; // every tower read, so a second try never reads one again
      const onTry = s => { tried.push(s.id); if (towerLive()) { state.windTower = s; renderWind(); } };
      const findAirport = per => Wd.findStation(lat, lon, per).catch(e => { console.warn("station lookup failed", e); return null; });
      let stationJob = findAirport(P);
      let job = state.windTower ? Wd.findStation(lat, lon, P, null, { towers: true, live: towerLive, onTry })
        .catch(e => { console.warn("tower lookup failed", e); return null; }) : null;
      const raw = await Wd.fetchWind(lat, lon, P, state.gridModel);
      if (!live()) return;
      const per = state.windPeriod = raw.period; // the other model may have answered, with its own limits
      if (per !== P) { // other dates: the airport's window must hold them for "station only" and the comparison
        const T = Wd.trainSpan(P);
        if (per.d0 < T.d0 || per.d1 > T.d1) stationJob = findAirport(per);
        U.toast(`${MODEL[state.gridModel].short} did not answer, so ${MODEL[raw.model].short} is used for ${per.label}.`, 6000);
      }
      state.windSets = { model: raw };
      state.windStation = null;
      state.windAirport = null; // reset with the sets: the old "station only" series and its airport go together
      state.windSkipped = [];
      chooseWind();
      renderWind(); renderRisk(); renderStats(); renderPractices();
      const st = await withModel(await stationJob, raw, live);
      if (!live()) return;
      applyStation(st, tok);
      // a tower is used if it passes the exposure check against the airport, or unchecked when no airport was found.
      // One that reads low (probably sheltered) or cannot be compared is skipped: one more is checked, then the airport stays.
      while (job) {
        const tw = await withModel(await job, raw, towerLive);
        if (!towerLive()) return;
        if (!tw || !tw.mod) break;
        const x = towerExposure(tw);
        if (x ? x.ero >= Wd.EXPOSURE_MIN : !state.windAirport) { state.windTower = null; applyStation(tw, tok); return; }
        state.windSkipped.push(tw.meta);
        job = state.windSkipped.length < 2 && Wd.towerFirst(lat, lon, P, tried)
          ? Wd.findStation(lat, lon, P, null, { towers: true, live: towerLive, skip: tried, onTry }).catch(() => null) : null;
      }
      state.windTower = null;
      renderWind(); renderStats(); // no usable tower: the airport calibration stays
    } catch (err) {
      failed = true;
      if (!live()) return;
      state.windStationPending = false;
      state.windTower = null;
      state.wind = { error: err.message || String(err) };
      renderWind(); renderRisk(); renderStats(); renderPractices();
    }
  }

  /* Tower vs the current airport, each relative to the model: {mean, ero} ratios, null without an airport. */
  function towerExposure(tw) {
    const ap = state.windAirport;
    tw.meta.exposure = ap && ap.mod ? Wd.exposure(tw, ap) : null;
    tw.meta.expAp = ap ? ap.meta.id : null;
    return tw.meta.exposure;
  }

  /* Add the site's gridded model at the station to train the calibration; on an Open-Meteo per-minute
     quota error wait a minute and try once more. Without it the station series is still usable. */
  async function withModel(st, raw, live) {
    if (!st) return null;
    const get = () => Wd.fetchModelAt(raw.model, st.meta.lat, st.meta.lon, st.meta.win);
    try {
      st.mod = await get();
    } catch (e) {
      if (!/limit/i.test(e.message || "")) { console.warn("model at station failed", e); return st; }
      state.windStationRetry = true;
      if (live()) renderWind();
      await new Promise(r => setTimeout(r, 65000));
      state.windStationRetry = false;
      if (!live()) return null;
      st.mod = await get().catch(() => null);
    }
    return st;
  }

  function applyStation(st, tok) {
    if (tok !== state.token || !state.windSets) return;
    state.windStationPending = false;
    const raw = state.windSets.model;
    state.windSets = { model: raw };
    state.windStation = st;
    if (st && !st.meta.tower) state.windAirport = st;
    const ap = state.windAirport;
    if (ap) state.windSets.station = Wd.stationRaw(raw, ap); // "station only" is always an airport (towers cover only their latest years)
    if (st && st.mod) state.windSets.cal = Wd.calibrate(raw, st, st.meta.tower ? ap : st);
    chooseWind();
    renderWind(); renderRisk(); renderStats(); renderPractices();
  }

  /* User picked another calibration station; a newer pick or a new load supersedes it (and stops a tower read). */
  $("#stnSel").addEventListener("change", async e => {
    const tok = state.token, seq = windSeq, my = ++stnSeq, id = e.target.value;
    if (!state.site || !state.windSets) return;
    const live = () => tok === state.token && seq === windSeq && my === stnSeq;
    state.windStationChoice = id;
    state.windStationPending = true;
    state.windTower = null;
    renderWind();
    const st = await Wd.findStation(state.site.lat, state.site.lon, state.windPeriod, id, { live }).catch(() => null);
    if (!live()) return;
    if (!st) U.toast(`No usable data at ${id} for this period.`);
    const withMod = st ? await withModel(st, state.windSets.model, live) : null;
    if (!live()) return;
    if (withMod && withMod.meta.tower && withMod.mod) towerExposure(withMod); // shown, not enforced: the user chose it
    applyStation(withMod || state.windStation, tok);
  });

  /* Pick the preferred available wind series and analyze every source for the comparison card. */
  function chooseWind() {
    const sets = state.windSets || {};
    const pref = state.windSource;
    const key = sets[pref] ? pref : sets.cal ? "cal" : "model";
    state.windKey = key;
    state.windRaw = sets[key];
    state.windAll = Object.fromEntries(Object.entries(sets).map(([k, r]) => [k, Wd.analyze(r, state.thr)]));
    state.wind = state.windAll[key];
    state.windCompare = state.windStation && state.windStation.mod ? Wd.compare(state.windStation, state.thr, sets.model.period) : null;
  }

  async function reverseGeocode(lat, lon) {
    const j = await nominatim(`reverse?lat=${lat.toFixed(2)}&lon=${lon.toFixed(2)}&format=jsonv2&zoom=12&addressdetails=1`); // the point to 0.01° (about 1 km; the town is asked): taps nearby share one answer, kept for the visit
    const a = j.address || {};
    const town = a.city || a.town || a.village || a.hamlet || a.locality;
    const county = a.county;
    if (town && county) return `Near ${town}, ${county}`;
    return county ? `${county}, ${a.state || ""}`.replace(/, $/, "") : (j.name || null);
  }

  /* Elevation, slope and aspect from 5 points ~100 m apart: USGS 3DEP (1–10 m lidar/DEM), else the Copernicus 90 m DEM
     via Open-Meteo. The five 3DEP points are one request to The National Map's 3DEP image service (getSamples at the
     nearest cell: the very values its Elevation Point Query Service gives one point a request, which took five; the
     same at Temple and Lubbock, 15 Nov 2026), kept in this browser for 15 days under the point. A point is looked up
     once while its answer is on its way (pickSite starts it while a tap is checked), and a 3DEP answer is kept for the
     last few points of the visit; the Copernicus stand-in or a failure is asked again next time. */
  // how long the USGS 3DEP answer (1–10 m) is waited for before the Copernicus DEM (90 m, about a second) is used instead
  const ELEV_WAIT = 4000;
  const DEP = "https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/getSamples";
  const elevAsked = new Map(); // "lat,lon" -> promise of { e, later }
  function fetchElevation(lat, lon) {
    const k = `${lat.toFixed(6)},${lon.toFixed(6)}`;
    let p = elevAsked.get(k);
    if (!p) {
      p = elevationAt(lat, lon);
      elevAsked.set(k, p);
      if (elevAsked.size > 6) elevAsked.delete(elevAsked.keys().next().value);
      const drop = () => { if (elevAsked.get(k) === p) elevAsked.delete(k); };
      p.then(({ e, later }) => later.then(x => {
        if (x) { if (elevAsked.get(k) === p) elevAsked.set(k, Promise.resolve({ e: x, later: Promise.resolve(null) })); } // the 3DEP answer, from now on at once
        else if (!e.src.startsWith("USGS")) drop();
      }), drop);
    }
    return p.then(({ e, later }) => ({ e: { ...e }, later: later.then(x => x && { ...x }) })); // copies: no caller sees another's changes
  }
  /* the DEM's cell size at the point, in metres, for the source label ("USGS 3DEP 3 m"): getSamples gives it in the
     raster's own units, metres for the 1 m lidar DEMs and degrees for the arc-second ones (1/9″, 1/3″, 1″, 2″), which
     are named by their usual size (3, 10, 30, 60 m; 1/9″ is 3.4 m north to south). Read as metres, a degree value
     rounded to "0 m" (Temple: 0.0000309°, 1/9″; central Nevada: 0.0000926°, 1/3″). null without a size. */
  const cellM = r => (!(r > 0) ? null : r >= 0.01 ? Math.max(1, Math.round(r)) : [3, 10, 30, 60].find(m => r * 111320 < m * 1.5) || Math.round(r * 111320));
  // the five points' 3DEP values in one request; throws where 3DEP has none (NoData leaves a point out of the answer).
  // Kept under "fg-pts2": what the older "fg-pts" kept was labelled "0 m" on an arc-second DEM
  async function dep(lats, lons) {
    const key = `${DEP}?fg-pts2=${lats[0].toFixed(6)},${lons[0].toFixed(6)}`, kept = await U.stashGet(key);
    if (kept) return kept;
    const q = new URLSearchParams({ geometry: JSON.stringify({ points: lats.map((y, k) => [+lons[k].toFixed(6), +y.toFixed(6)]), spatialReference: { wkid: 4326 } }),
      geometryType: "esriGeometryMultipoint", returnFirstValueOnly: "true", interpolation: "RSP_NearestNeighbor", f: "json" });
    const j = await U.fetchJSON(`${DEP}?${q}`, {}, 15000);
    if (j.error) throw new Error(j.error.message || "3DEP refused the request");
    const by = new Map((j.samples || []).map(s => [s.locationId, s])), p = lats.map((y, k) => num((by.get(k) || {}).value));
    if (p.some(v => v === null || v < -1000)) throw new Error("no 3DEP coverage");
    const c = cellM(num(by.get(0).resolution)), v = { pts: p, src: `USGS 3DEP${c ? ` ${c} m` : ""}` };
    U.stashPut(key, v);
    return v;
  }
  async function elevationAt(lat, lon) {
    const d = 0.0009, dl = d / Math.cos(lat * Math.PI / 180);
    const lats = [lat, lat + d, lat - d, lat, lat], lons = [lon, lon, lon, lon + dl, lon - dl];
    let pts, src;
    // the 3DEP request and the Copernicus DEM (one request for all five points) are asked at once. The 3DEP answer is
    // used when it arrives within ELEV_WAIT; otherwise the Copernicus one, which answers in about a second. A slow 3DEP
    // answer used to hold the lookup for its full 15 s timeout before the same fallback
    const settle = p => p.then(v => ({ ok: true, v }), e => ({ ok: false, e }));
    const usgs = settle(dep(lats, lons));
    const cop = settle(U.fetchJSON(`https://api.open-meteo.com/v1/elevation?latitude=${lats.map(v => v.toFixed(5)).join(",")}&longitude=${lons.map(v => v.toFixed(5)).join(",")}`, {}, 10000)
      .then(j => ({ pts: j.elevation, src: "Copernicus 90 m DEM" })));
    const shape = ({ pts, src }) => {
      const [z, zn, zs, ze, zw] = pts;
      const dy = 2 * d * 111320, dx = 2 * dl * 111320 * Math.cos(lat * Math.PI / 180);
      const gx = (ze - zw) / dx, gy = (zn - zs) / dy;
      const slope = Math.hypot(gx, gy) * 100;
      const aspect = (Math.atan2(-gx, -gy) * 180 / Math.PI + 360) % 360;
      return { z, slope, aspect, src };
    };
    // after the wait, whichever of the two answers first with data (both failed: the last failure)
    const firstOk = ps => new Promise(res => { let left = ps.length; ps.forEach(p => p.then(x => { if (x.ok || --left === 0) res(x); })); });
    const quick = await Promise.race([usgs, new Promise(r => setTimeout(() => r(null), ELEV_WAIT))]);
    const r = quick && quick.ok ? quick : await firstOk([cop, usgs]);
    if (!r.ok) throw r.e;
    // the Copernicus answer is shown at once; a 3DEP answer that comes later replaces it (later), so nothing waits on it
    const later = r.v.src.startsWith("Copernicus") ? usgs.then(x => (x.ok ? shape(x.v) : null)) : Promise.resolve(null);
    if (r.v.src.startsWith("Copernicus")) console.warn(quick && !quick.ok ? "USGS 3DEP failed, using Copernicus DEM" : "USGS 3DEP did not answer in time, using Copernicus DEM until it does");
    ({ pts, src } = r.v);
    return { e: shape({ pts, src }), later };
  }

  const NLCD = {
    11: "Open water", 12: "Perennial ice/snow", 21: "Developed, open space", 22: "Developed, low intensity",
    23: "Developed, medium intensity", 24: "Developed, high intensity", 31: "Barren land", 41: "Deciduous forest",
    42: "Evergreen forest", 43: "Mixed forest", 52: "Shrub/scrub", 71: "Grassland/herbaceous", 81: "Pasture/hay",
    82: "Cultivated crops", 90: "Woody wetlands", 95: "Emergent herbaceous wetlands",
  };
  /* Impact Observatory / Esri Sentinel-2 10 m classes, with the NLCD code the practice suggestions understand. */
  const IO_LULC = { 1: ["Water", 11], 2: ["Trees", 41], 4: ["Flooded vegetation", 95], 5: ["Crops", 82], 7: ["Built area", 22],
    8: ["Bare ground", 31], 9: ["Snow/ice", 12], 10: ["Clouds", null], 11: ["Rangeland", 71] };

  /* NLCD 2021 from the MRLC WMS; MRLC currently refuses cross-site requests, so the Sentinel-2 10 m land cover
     (Impact Observatory, Microsoft, Esri; latest year) answers instead. */
  async function fetchNLCD(lat, lon) {
    try {
      const d = 0.0005;
      const q = new URLSearchParams({ service: "WMS", version: "1.1.1", request: "GetFeatureInfo", layers: "NLCD_2021_Land_Cover_L48",
        query_layers: "NLCD_2021_Land_Cover_L48", srs: "EPSG:4326", bbox: `${lon - d},${lat - d},${lon + d},${lat + d}`,
        width: "3", height: "3", x: "1", y: "1", info_format: "application/json" });
      const j = await U.fetchJSON(`https://www.mrlc.gov/geoserver/mrlc_display/wms?${q}`, {}, 8000);
      const f = j.features && j.features[0];
      const code = f ? num(f.properties.PALETTE_INDEX ?? f.properties.GRAY_INDEX) : null;
      if (NLCD[code]) return { code, name: NLCD[code], src: "nlcd" };
    } catch (e) {
      console.warn("NLCD unavailable, using Sentinel-2 land cover", e);
    }
    const g = encodeURIComponent(JSON.stringify({ x: lon, y: lat, spatialReference: { wkid: 4326 } }));
    const j = await U.fetchJSON(`https://ic.imagery1.arcgis.com/arcgis/rest/services/Sentinel2_10m_LandCover/ImageServer/identify?geometry=${g}&geometryType=esriGeometryPoint&returnGeometry=false&returnCatalogItems=false&f=json`, {}, 12000);
    const c = IO_LULC[num(j.value)];
    return { code: c ? c[1] : null, name: c ? c[0] : null, src: "io" };
  }

  /* ============ RISK ============ */
  /* Bare-soil potential E = I × C/100 (t/ac/yr), C from SSURGO (official) else local estimate. */
  function currentSurface() {
    const s = state.soil && state.soil.surface;
    if (!s) return null;
    if (!state.edits) return { ...s, calc: null };
    const e = { ...s, ...state.edits };
    const texOf = v => S.refineCode(S.textureClass(v.sand, v.silt, v.clay), s.texCode);
    // unchanged sand/silt/clay keep the survey's own texture label (its RV fractions can classify differently)
    const sameTex = e.sand === s.sand && e.silt === s.silt && e.clay === s.clay;
    if (!sameTex) { e.texCode = texOf(e); e.texName = S.TEX[e.texCode] || e.texCode; }
    const w = S.wegFromSurface(e);
    // keep the survey's group unless the edit changes what the texture rules give (both worked out the same way):
    // a pH edit must not move Pullman clay loam (survey WEG 7) to the rules' 6, or a very stony Ector loam from 8 to 6
    const base = S.wegFromSurface(sameTex ? s : { ...s, texCode: texOf(s) });
    // "kept" puts a note under the edits that the survey's group stays: not after a pH edit alone, which edits none of them
    if (s.weg && w.weg === base.weg) { e.calc = null; e.kept = erodEdited(); }
    else { e.weg = w.weg; e.wei = w.I; e.calc = w; }
    return e;
  }
  // the edits change a value that sets the wind erodibility (sand to CaCO3, edited on Wind erosion › Soil; not pH);
  // a survey without CaCO3 reads as 0, as in the input
  function erodEdited() {
    const s = state.soil && state.soil.surface, ed = state.edits;
    return !!(s && ed) && ["sand", "silt", "clay", "om", "caco3"].some(k => (ed[k] ?? null) !== (s[k] ?? (k === "caco3" ? 0 : null)));
  }
  WG.currentSurface = currentSurface;

  /* The point's C from the survey and the state's county table (tableC), without the wind series: null when neither has
     one (the state's file not loaded, or a county code the table lacks). */
  function soilC(s) {
    const r = s && !s.error ? tableC(s.cFactor, s.countySym, s.mapunit && s.mapunit.areasymbol) : null;
    if (!r) return null;
    const syms = (s.cSyms || []).join(", ");
    if (r.kind === "est") return { C: r.C, src: "estimated for the county",
      how: `estimated for the county, as on the map: Chepil's formula with NASA POWER, scaled to the rated counties (${syms ? `SSURGO's ${syms} here is read as not assessed` : "SSURGO rates none here"})` };
    if (r.kind === "unit") return { C: r.C, src: "NRCS (SSURGO climate-factor area)",
      how: (s.cSyms || []).filter(x => +x > 0).length > 1 ? `NRCS climate-factor areas ${syms} of this map unit in SSURGO, ${s.cWeighted ? "weighted by its acres in each" : "their mean (SSURGO gives no acres)"} (direct)` : "NRCS climate-factor area in SSURGO (direct)" };
    return { C: r.C, src: "NRCS county value (SSURGO)", how: "NRCS value for the county (or its survey area) in SSURGO; this map unit has none" };
  }
  /* The point's C: as above (soilC), else an estimate from the hourly wind. */
  function cFactor() {
    const sc = soilC(state.soil);
    if (sc) return sc;
    if (state.wind && !state.wind.error && state.wind.annualized) {
      // local estimate from reanalysis: scale FAO monthly-sum C to Chepil-type C (rough), kept within the highest official
      // value (300, desert Southwest); it needs all 12 months, so a custom range shorter than a year gives no estimate
      return { C: Math.round(Math.min(300, state.wind.faoC * 0.9)), src: "estimated from reanalysis wind", how: "estimated from the wind series" };
    }
    return null;
  }

  function riskModel() {
    const surf = currentSurface();
    const cf = cFactor();
    if (!surf || surf.wei === null || surf.wei === undefined || !cf) return null;
    const E = (surf.wei * cf.C) / 100;
    const T = state.soil.dominant ? num(state.soil.dominant.tfact) : null;
    const EI = T ? E / T : null;
    // the exact E (t/ac/yr) against the class edges, in every unit; the headline's number follows it (UN.fmtCls)
    const level = 1 + UN.cls("soilLoss", E);
    const frac = level + Math.min(0.49, Math.max(-0.49,
      level === 1 ? E / 10 - 0.5 : level === 2 ? (E - 10) / 30 - 0.5 : level === 3 ? (E - 40) / 40 - 0.5 : level === 4 ? (E - 80) / 70 - 0.5 : (E - 150) / 150 - 0.5));
    return { E, EI, T, level, frac, C: cf.C, cSrc: cf.src, I: surf.wei, weg: surf.weg };
  }
  WG.riskModel = riskModel;

  const LEVEL_NAME = ["", "Low", "Moderate", "High", "Very high", "Extreme"];
  const LEVEL_EDGES = UN.Q.soilLoss.edges; // t/ac/yr, the app's classes; shown in the chosen soil-loss unit
  const levelRange = i => { const e = LEVEL_EDGES.map(v => UN.edge("soilLoss", v));
    return ["", `< ${e[0]}`, `${e[0]}–${e[1]}`, `${e[1]}–${e[2]}`, `${e[2]}–${e[3]}`, `≥ ${e[3]}`][i]; };
  const LEVEL_COLOR = ["", "#3f9a66", "#9bbf55", "#efc24a", "#ef8a3c", "#d8402f"]; // the gauge's colours

  /* The five classes under the headline, with this site's class lit, so the number has a scale. */
  function renderRiskScale(level) {
    const ss = state.siteState, tx = (ss && ss.overlays && ss.overlays.stats && ss.overlays.stats.E_pct_by_class) || [];
    $("#riskScale").innerHTML = LEVEL_NAME.slice(1).map((n, i) =>
      `<div role="listitem" class="${i + 1 === level ? "on" : ""}"${i + 1 === level ? ' aria-current="true"' : ""} style="--c:${LEVEL_COLOR[i + 1]}" title="${n}: ${levelRange(i + 1)} ${UN.sym("soilLoss")}${tx[i] !== undefined ? ` · ${fmt(tx[i], 0)}% of rated land in ${esc(ss.name)}` : ""}"><b>${n}</b><span>${levelRange(i + 1)}</span></div>`).join("");
    $("#riskScale").setAttribute("aria-label", `Risk classes, ${UN.sym("soilLoss")}`);
  }

  /* the card's More (its formulas): open or shut as last left on this device, kept over a redraw */
  let riskMoreOpen = false;
  try { riskMoreOpen = localStorage.getItem("fg.riskmore") === "1"; } catch (e) { /* storage off */ }
  $("#riskCard").addEventListener("click", e => {
    const b = e.target.closest(".risk-more-tg"), box = $("#riskMore");
    if (!b || !box) return;
    riskMoreOpen = box.hidden;
    box.hidden = !riskMoreOpen;
    b.setAttribute("aria-expanded", String(riskMoreOpen));
    b.textContent = riskMoreOpen ? "Less" : "More";
    try { localStorage.setItem("fg.riskmore", riskMoreOpen ? "1" : "0"); } catch (err) { /* storage off: for this visit */ }
  });
  /* the card's answer read out for screen readers (WG.say, js/util.js): once for a place, and again only when it
     changes (a new period, soil edits, the units); only in the Wind erosion theme, whose card it is */
  let riskSaid = "";
  function sayRisk(text) {
    const k = `${state.token}|${text}`;
    if (k === riskSaid || state.theme !== "erosion") return;
    riskSaid = k;
    WG.say(text);
  }
  /* the dominant soil, the first of the risk card's facts: the soil its class is worked out for, as the share of its map
     unit (the map unit's name gives its slope); null before the survey is in */
  function soilFact() {
    const s = state.soil, d = s && !s.error ? s.dominant : null;
    return d ? ["Dominant soil", d.compname, `${d.comppct_r === null || d.comppct_r === undefined ? "" : `${fmt(d.comppct_r, 0)}% of `}${s.mapunit.muname || `map unit ${s.mapunit.musym || s.mukey}`}`] : null;
  }
  function renderRisk() {
    const rc = $("#riskCard");
    const r = riskModel();
    if (!r) {
      const surf = currentSurface();
      const noGroup = !!surf && (surf.wei === null || surf.wei === undefined);
      if (state.soil && (state.soil.error || !state.soil.surface || noGroup)) {
        rc.className = "risk-card";
        Ch.gauge($("#riskGauge"), null);
        renderRiskScale(0);
        $("#riskUnit").textContent = "";
        $("#riskFacts").innerHTML = facts([soilFact()]);
        $("#riskLevel").textContent = noGroup ? "No erodibility group" : "Soil data unavailable";
        sayRisk(`Wind erosion: ${noGroup ? "no erodibility group" : "soil data unavailable"}`);
        $("#riskText").textContent = state.soil.error ? `Soil survey request failed (${state.soil.error}). Try again or enter your soil test on the Soil tab.`
          : !noGroup ? "No soil survey component with texture data here (water, urban or rock?). Enter your soil test on the Soil tab."
          : state.edits ? "These surface values don't place the soil in a Wind Erodibility Group. Enter sand, silt and clay on the Soil tab, or reset to the survey."
          : "The soil survey gives no Wind Erodibility Group for this soil (rock outcrop, urban land or water?). Enter your soil test on the Soil tab.";
      } else if (surf) { // a group but no climatic factor C yet: clear any older message
        rc.className = state.wind ? "risk-card" : "risk-card loading";
        Ch.gauge($("#riskGauge"), null);
        renderRiskScale(0);
        $("#riskUnit").textContent = "";
        $("#riskFacts").innerHTML = facts([soilFact()]);
        $("#riskLevel").textContent = state.wind ? "Climatic factor unavailable" : "Analyzing…";
        if (state.wind) sayRisk("Wind erosion: climatic factor unavailable");
        $("#riskText").textContent = state.wind ? (state.wind.annualized === false ? "NRCS gives no climatic factor C for this map unit, and estimating one needs a period that covers all 12 months."
          : "NRCS gives no climatic factor C for this map unit, and the wind history could not be used to estimate one.")
          : `Fetching hourly wind for ${periodLabel()}…`;
      }
      return;
    }
    /* WEG 8 (I = 0) where the survey names a miscellaneous area (urban land, pits, water): not farm soil, so the card gives
       no class rather than "Low · 0"; a stony or wet soil of WEG 8 keeps its Low, with a line on why */
    const dom = (state.soil && state.soil.dominant) || {};
    const notSoil = r.I === 0 && !state.edits && (/miscellaneous/i.test(dom.compkind || "") || /\b(urban land|pits?|dumps?|water|made land)\b/i.test(dom.compname || ""));
    rc.className = notSoil ? "risk-card" : `risk-card r${r.level}`;
    const E = UN.fmtCls("soilLoss", r.E, 0), lv = LEVEL_NAME[r.level];
    $("#riskLevel").textContent = notSoil ? `Not rated · ${dom.compname || "not soil"}` : `${lv} · ${E}`;
    sayRisk(notSoil ? `Wind erosion: not rated, ${dom.compname || "not soil"}` : `Wind erosion risk here: ${lv}, ${E}`);
    Ch.gauge($("#riskGauge"), notSoil ? null : r.frac);
    renderRiskScale(notSoil ? 0 : r.level);
    const est = !r.cSrc.startsWith("NRCS"), ap = est ? "≈ " : "", tDp = UN.sym("soilLoss") === "t/ha/yr" ? 1 : 0;
    /* the answer first: one plain sentence under the level and its scale, then the soil and the two facts that give the
       number its meaning (what this soil can lose, and how many times that it is: 2026-12-22), then the factors under plain
       names (the owner, 2026-12-23); the formulas wait under the card's More, which prints */
    const plain = notSoil ? `The soil survey maps this point as ${dom.compname || "a miscellaneous area"}, not farm soil, so a wind-erosion rate does not apply here (Wind Erodibility Group 8, I = 0). For a field nearby, tap it on the map, or enter its soil test on the Soil tab.`
      : r.I === 0 ? "This soil is in Wind Erodibility Group 8 (I = 0): stony, gravelly or wet ground that the wind does not move, so bare ground here rates no loss."
      : `Bare, smooth, unsheltered ground here could lose ${r.E < 0.5 ? `under ${UN.fmt("soilLoss", 0.5, 1)}` : `about ${E}`} of soil to wind, ${r.level === 5 ? "an" : "a"} ${lv.toLowerCase()} risk; cover, residue, roughness and barriers can cut that by 80–99%.`;
    const more = [
      `E = I × C ÷ 100: ${UN.fmt("soilLoss", r.I, 0)} × ${ap}${fmtC(r.C)} ÷ 100 = ${E}, the yearly loss from bare, smooth, unsheltered ground, not your field's.`,
      r.EI ? `Erodibility index = C·I/T, that is E ÷ T: ${UN.fmt("soilLoss", r.E, 1)} ÷ ${UN.fmt("soilLoss", r.T, tDp)} = ${ap}${fmt(r.EI, 1)}. NRCS counts land as highly erodible (HEL) from 8.` : null,
      `Soil erodibility I: the yearly loss from a wide, bare, smooth field of this soil where C is 100, set by its Wind Erodibility Group (WEG ${r.weg || "—"}; 1 most, 8 least erodible).`,
      `Wind factor C: ${r.cSrc}; Garden City, KS = 100, windier and drier = more. It is the wind erosion equation's climatic factor, not RUSLE's cover factor C.`,
    ].filter(Boolean);
    $("#riskFacts").innerHTML = `<p class="risk-plain">${esc(plain)}</p>${facts([
      soilFact(),
      r.T ? ["Tolerable loss (T)", UN.fmt("soilLoss", r.T, tDp), "the most this soil can lose each year (NRCS)"] : null,
      r.EI ? ["Erodibility index", `${ap}${fmt(r.EI, 1)}`, r.EI >= 8 ? `${fmt(r.EI, 0)} times the tolerable loss; 8 or more is highly erodible land (NRCS)` : "below 8: not highly erodible land (NRCS)"] : null,
      ["Soil erodibility (I)", UN.fmt("soilLoss", r.I, 0), "how easily this soil blows when bare"],
      ["Wind factor (C)", `${ap}${fmtC(r.C)}`, `${est ? "estimated" : "NRCS"} · windier and drier places score higher`],
      ["Erodibility group (WEG)", r.weg || "—", "1 most erodible, 8 least"],
    ])}<div class="risk-more" id="riskMore"${riskMoreOpen ? "" : " hidden"}>${more.map(t => `<p>${esc(t)}</p>`).join("")}</div><button type="button" class="risk-more-tg" aria-controls="riskMore" aria-expanded="${riskMoreOpen}">${riskMoreOpen ? "Less" : "More"}</button>`;
    $("#riskUnit").textContent = "";
    $("#riskText").textContent = "";
  }

  function monthsText(idx) {
    if (!idx.length) return "";
    const s = [...idx].sort((a, b) => a - b);
    // group contiguous (wrap Dec→Jan)
    const runs = [];
    s.forEach(i => { const last = runs[runs.length - 1]; if (last && last[last.length - 1] === i - 1) last.push(i); else runs.push([i]); });
    if (runs.length > 1 && runs[0][0] === 0 && runs[runs.length - 1].slice(-1)[0] === 11) runs[0] = runs.pop().concat(runs[0]);
    return runs.map(r => r.length === 1 ? U.MONTHS[r[0]] : `${U.MONTHS[r[0]]}–${U.MONTHS[r[r.length - 1]]}`).join(", ");
  }
  WG.monthsText = monthsText;

  const speedTxt = (ms, d) => UN.html("wind", ms, d);
  // erosive threshold as a label: one decimal in m/s and kn, whole numbers in mph and km/h
  const thrTxt = v => UN.fmt("wind", v, ["m/s", "kn"].includes(UN.sym("wind")) ? 1 : 0);

  function renderStats() {
    const w = state.wind;
    if (w && !w.error) {
      const share = w.eroHours / 87.6; // % of the 8,760 hours in a year
      const stn = state.windStation && state.windStation.meta, ap = airportMeta();
      const src = state.windKey === "cal" ? [`calibrated to ${stn.id}`, `${(MODEL[w.model] || MODEL.merra2).short} + ${stn.tower ? "mesonet tower" : "airport"}`]
        : state.windKey === "station" ? [`${ap.id} airport`, "measured"] : [state.windStationPending ? "calibrating…" : "reanalysis only", (MODEL[w.model] || MODEL.merra2).short];
      $("#glance").innerHTML = facts([
        ["Mean wind (10 m)", UN.fmt("wind", w.meanSpeed, UN.sym("wind") === "km/h" ? 0 : 1), w.period ? w.period.label : periodLabel()],
        w.annualized ? ["Erosive wind", `${fmt(w.eroHours, 0)} h/yr`, `${fmt(share, share < 10 ? 1 : 0)}% of hours ≥ ${thrTxt(w.thr)}`]
          : ["Erosive wind", `${fmt(w.eroHours, 0)} h`, `in the months covered, per year, ≥ ${thrTxt(w.thr)}`],
        w.prevailing === null ? ["Prevailing erosive wind", "none", `no wind ≥ ${thrTxt(w.thr)} in this period`]
          : ["Prevailing erosive wind", `${U.compass(w.prevailing)}, from ${fmt(w.prevailing, 0)}°`, w.rdd === null ? "" : `soil moves toward ${U.compass(w.rdd)}`],
        ["Wind data", src[0], src[1]], // the land cover is the Overview's Current land use row (2026-12-22)
      ]);
      // the months are ranked by their share of the year only when the period covers all 12
      const cells = w.months.map((m, i) => `<div class="m ${m.level}" title="${U.MONTHS_LONG[i]}: ${m.valid ? `${(m.share * 100).toFixed(0)}% of ${w.annualized ? "annual" : "the covered months'"} risk` : "no data in this period"}"><i></i>${U.MONTHS[i][0]}</div>`).join("");
      // the answer of the Wind tab's "When is erosive wind worst?", over its chart; the Overview's strip has the same months
      const [mLead, mRest] = !w.annualized
        ? [`Months covered: ${monthsText(w.months.flatMap((m, i) => (m.valid ? [i] : [])))}.`, " Months are ranked (red: 10% or more of the year's erosive wind energy, in dry conditions) only when the period covers all 12."]
        : w.riskMonths.length ? [`High-risk: ${monthsText(w.riskMonths)}.`, " Red: 10% or more of the year's erosive wind energy, in dry conditions."]
          : ["Erosive wind is spread evenly across the year here.", ""];
      $("#monthNote").innerHTML = `<b>${esc(mLead)}</b>${esc(mRest)}`;
      ovWind(w, src, cells, mLead + mRest, share);
    } else if (w && w.error) { // the series failed to load, or has no usable month in the period: a message, no numbers
      const what = w.insufficient ? "Not enough wind data" : "Wind history unavailable";
      $("#glance").innerHTML = facts([["Wind history", w.insufficient ? "not enough data" : "unavailable", w.error]]);
      $("#monthNote").textContent = `${what}: ${w.error}${w.insufficient ? " Each month is summarised from 20 or more days of hourly wind." : ""}`;
      ovWind(w);
    }
  }

  /* ---------- the Overview's At a glance table: the wind and the land at this point, as the Soil maps Overview's
     (js/soilmaps.js: the same classes, and its handlers for the → and a tap on the row). A row a value: its label, the
     value with a short note (the row's tip says more) and a → that opens its tab at its card. Each row waits on its own
     read (a skeleton) and is written again only when it changes: the wind rows from renderStats, the land use from
     renderOvPractice, the texture from the soil (renderSoilSummary, renderSoil), the slope from the elevation
     (renderHeader). The months row carries a small strip of the 12 months; its → opens the Wind tab's chart of them. ---------- */
  const OVG = { // id -> [label, the tab its → opens, its card there]; the slope has no card of its own
    months: ["Most wind-prone months", "wind", "#chSeason"], ero: ["Erosive wind", "wind", "#glance"], dir: ["Prevailing erosive wind", "wind", "#roseBox"],
    mean: ["Mean wind (10 m)", "wind", "#chSpeed"], lu: ["Current land use", "practices", "#luGrid"], tex: ["Surface texture", "soil", "#soilSummary"], slope: ["Slope", "", ""] };
  // v: undefined while read (a skeleton), else the value's html ("—" when none); side: the note's html; tip: the row's title
  function ovRow(id, v, side = "", tip = "") {
    const x = $(`#ov-${id}`), t = OVG[id];
    if (!x || !t) return;
    const h = `<th scope="row">${esc(t[0])}</th><td><div class="so-gv">${v === undefined ? '<span class="skeleton"></span>' : `${v}${side}`}</div></td><td class="so-ggo">${v === undefined || !t[1] ? ""
      : `<button type="button" class="so-go" data-goto="${t[1]}" data-so-go="${t[2]}" title="Details" aria-label="${esc(t[0])}: details"><span aria-hidden="true">→</span></button>`}</td>`;
    if (x.ovHtml !== h) { x.ovHtml = h; x.innerHTML = h; }
    if (x.title !== tip) x.title = tip;
  }
  // a value with its unit, and a short note (both may take two lines here: css/app.css #ovGlance)
  const ovVal = (v, unit = "") => `<span class="so-gval">${v}${unit ? ` <small>${esc(unit)}</small>` : ""}</span>`;
  const ovSide = text => (text ? `<span class="so-gm">${esc(text)}</span>` : "");
  const OV_WIND = ["months", "ero", "dir", "mean"];
  /* the wind rows: w the analysis (undefined while read, or with an error), src the wind data's [source, kind] (the
     group's heading gives it with the period), cells and note the 12-month strip's, share the erosive hours' % of the year */
  function ovWind(w, src, cells, note, share) {
    const gd = $("#ovWindSrc");
    if (gd) gd.textContent = w && !w.error ? ` · ${w.period ? w.period.label : periodLabel()}${src ? `, ${src[0]}` : ""}` : "";
    if (!w) return OV_WIND.forEach(k => ovRow(k));
    if (w.error) {
      const why = w.insufficient ? "not enough wind data" : "wind history unavailable";
      return OV_WIND.forEach(k => ovRow(k, "—", k === "months" ? ovSide(why) : "", `${why.charAt(0).toUpperCase()}${why.slice(1)}: ${w.error}`)); // the reason once, on the first row
    }
    ovRow("months", `<div class="month-strip ov-ms" aria-hidden="true">${cells}</div>`,
      ovSide(!w.annualized ? "not ranked: part of the year" : w.riskMonths.length ? `High-risk: ${monthsText(w.riskMonths)}` : "spread evenly over the year"), note);
    ovRow("ero", ovVal(fmt(w.eroHours, 0), w.annualized ? "h/yr" : "h"), ovSide(w.annualized ? `${fmt(share, share < 10 ? 1 : 0)}% of hours ≥ ${thrTxt(w.thr)}` : `months covered, ≥ ${thrTxt(w.thr)}`),
      `Hours ${w.annualized ? "a year " : ""}with the wind at 10 m at or above the erosive threshold, ${thrTxt(w.thr)}, the speed that starts bare soil moving (set on the Wind tab)`);
    if (w.prevailing === null) ovRow("dir", "—", ovSide(`no wind ≥ ${thrTxt(w.thr)}`), `No wind at or above ${thrTxt(w.thr)} in this period`);
    else ovRow("dir", ovVal(esc(U.compass(w.prevailing)), `from ${fmt(w.prevailing, 0)}°`), ovSide([w.rdd === null ? "" : `soil moves toward ${U.compass(w.rdd)}`, `run barriers ${barrierDirs(w)}`].filter(Boolean).join("; ")),
      `The direction the erosive wind blows from most, weighted by its strength; a barrier works best across it${w.rdd === null ? "" : `. Blown soil moves toward ${U.compass(w.rdd)} (resultant drift direction)`}`);
    ovRow("mean", `<span class="so-gval">${UN.html("wind", w.meanSpeed, UN.sym("wind") === "km/h" ? 0 : 1)}</span>`, "", `The mean wind speed at 10 m, ${w.period ? w.period.label : periodLabel()}`);
  }
  // the slope row: the DEM's slope at the point (renderHeader), or why there is none (state.elevErr, kept for the location)
  function ovSlope(err = state.elevErr) {
    const e = state.elev, flat = e && e.slope < 0.05; // level ground (0.0 %) faces no way
    if (e) ovRow("slope", ovVal(fmt(e.slope, 1), "%"), ovSide(flat ? "level" : `facing ${U.compass(e.aspect)}`), `${e.src.replace(/^USGS 3DEP (\d+) m$/, "USGS 3DEP, $1 m DEM")}: the ground's slope over about 200 m around the point (five elevations about 100 m apart)${flat ? "" : ", and the way it faces"}`);
    else if (err) ovRow("slope", "—", ovSide("could not be read"), `The elevation could not be read: ${err.message || err}`);
    else ovRow("slope");
  }

  /* rows [label, value, note] as aligned columns (null rows are skipped) */
  const facts = rows => rows.filter(Boolean).map(([k, v, n]) => `<span class="k">${esc(k)}</span><span class="v">${esc(v)}</span><span class="n">${esc(n || "")}</span>`).join("");


  /* ============ WIND TAB ============ */
  function renderWind() {
    const w = state.wind;
    if (!w) return;
    $("#thrVal").textContent = thrTxt(state.thr);
    const sets = state.windSets || {};
    if (sets.model) { // the selectors follow the series loaded, also when the one shown has too little data
      const was = shownModel();
      $("#modelSel").value = sets.model.model || state.gridModel;
      if (shownModel() !== was) syncPeriodUI(!$("#periodCustom").hidden); // the other model answered: the date limits follow
      const sel = $("#srcSel");
      [...sel.options].forEach(o => { o.disabled = !sets[o.value]; });
      sel.value = state.windKey;
    }
    if (w.error) return blankWind(w);
    const stn = state.windStation && state.windStation.meta, ap = airportMeta();
    const key = state.windKey;
    const mShort = (MODEL[w.model] || MODEL.merra2).short;
    const busy = state.windTower ? ` · reading ${state.windTower.id} tower…` : state.windStationPending && state.windStationChoice ? ` · loading ${state.windStationChoice}…` : "";
    const yl = w.period ? w.period.label : periodLabel(); // the analysis' own dates, never those of a load still running
    $("#windSrcTag").textContent = key === "cal" ? `calibrated to ${stn.id} · ${yl}${busy}`
      : key === "station" ? `${ap.id} station · ${yl}${busy}`
        : state.windStationRetry ? `${mShort} · data limit, retrying in 1 min` : state.windStationPending ? `${mShort} · calibrating…` : `${mShort} · ${yl}`;
    $("#moistTag").textContent = { gridmet: "gridMET 4 km", "nasa-power": "NASA POWER (fallback)", "open-meteo": "Open-Meteo (fallback)" }[(w.moisture || {}).source] || "";
    // colours rank the months only over a whole year
    $("#seasonLegend").innerHTML = w.annualized ? '<span><i class="sw red"></i>High-risk month</span><span><i class="sw amber"></i>Elevated</span><span><i class="sw gray"></i>Lower</span><span><i class="sw line"></i>Mean wind speed</span>'
      : '<span><i class="sw gray"></i>Month covered (not ranked)</span><span><i class="sw line"></i>Mean wind speed</span>';
    $("#seasonNote").textContent = w.annualized ? "Bars: average hours per year with wind above the erosive threshold. Color weighs wind energy above threshold by dryness (1 − precip/ET₀)."
      : "Bars: average hours per year with wind above the erosive threshold, in the months covered. Colors rank the months by their share of the year's risk only when the period covers all 12 months.";
    if (!$("#tab-wind").hidden) renderWindCharts();
    renderCalibration();
    const t = w.trend, partial = w.annual.some(a => !a.complete);
    const per10 = t ? Math.round(t.slope * 10) : 0, signed = `${per10 > 0 ? "+" : per10 < 0 ? "−" : ""}${fmt(Math.abs(per10), 0)}`;
    // a slope the t-test does not tell from none is not given as the answer (2026-12-22)
    $("#trendTag").textContent = !t ? "" : t.significant ? `${signed} h/decade` : `no clear trend (${signed} h/decade)`;
    $("#trendLegend [data-trend-line]").hidden = !t;
    $("#trendNote").textContent = (t
      ? `Erosive-wind hours per year, ${yl}. Linear trend ${signed} hours per decade (${t.significant ? "statistically significant at 95%" : "not statistically significant"} over ${w.completeYears} complete years).`
      : `Erosive-wind hours per year, ${yl}. A trend needs 5 or more complete calendar years (this period has ${w.completeYears}).`)
      + (partial ? " Pale bars are partial years, scaled to a year and left out of the trend." : "");
    const fmtS = v => UN.fmt("wind", v, UN.sym("wind") === "km/h" ? 0 : 1), pr = v => UN.fmt("precip", v, UN.sym("precip") === "in" ? 1 : 0);
    const dpClass = w.dp < 200 ? "low energy" : w.dp < 400 ? "intermediate" : "high energy", rr = w.rdp / Math.max(w.dp, 1e-9);
    const none = `none: no wind ≥ ${thrTxt(w.thr)} in this period`; // no erosive wind, so no direction
    $("#windIdx").innerHTML = [
      ["Mean wind speed (10 m)", fmtS(w.meanSpeed)],
      [w.annualized ? "Erosive-wind hours per year" : "Erosive-wind hours in the months covered (per year)", `${fmt(w.eroHours, 0)} h${w.annualized ? ` (${fmt(w.eroHours / 87.6, 1)}% of time)` : ""}`],
      [`Days ${w.annualized ? "per year" : "in the months covered, per year,"} with gusts ≥ ${thrTxt(17.9)}`, w.gustDays !== null ? fmt(w.gustDays, 0)
        : key === "cal" ? "n/a (the tower records no gusts and no airport could supply them)" : "n/a (MERRA-2 has no gusts)"],
      ["Prevailing erosive wind (from)", w.prevailing === null ? none : `${U.compass(w.prevailing)} (${fmt(w.prevailing, 0)}°)`],
      ["Resultant soil-transport direction (toward)", w.rdd === null ? none : `${U.compass(w.rdd)} (${fmt(w.rdd, 0)}°)`],
      ["Best barrier / strip orientation", w.prevailing === null ? "no erosive wind to set it by" : orientation(w)],
      ["Sand drift potential DP (Fryberger & Dean)", `${fmt(w.dp, 0)} VU · ${dpClass}`],
      ...(w.rddF !== null ? [["Resultant drift RDP / direction", `${fmt(w.rdp, 0)} VU toward ${U.compass(w.rddF)}; RDP/DP ${fmt(rr, 2)} (${rr < 0.3 ? "multidirectional" : rr < 0.8 ? "intermediate" : "unidirectional"})`]] : []),
      ...(w.annualized ? [["FAO wind-erosion climatic index (annual)", `${fmt(w.faoC, 0)} (no fixed top; higher = windier and drier)`]] : []),
      [w.annualized ? "Annual precipitation / ET₀" : "Precipitation / ET₀, months covered", `${pr(w.precip)} / ${pr(w.et0)} (P/ET₀ = ${fmt(w.aridity, 2)})`],
    ].map(([k, v]) => `<span class="k">${esc(k)}</span><span class="v">${esc(v)}</span>`).join("")
      + `<span class="d">${esc(sourceCaveat())}</span>`;
    $("#idxAns").textContent = `sand drift ${fmt(w.dp, 0)} VU, ${dpClass}`;
    $("#windSource").innerHTML = `Source: ${windSourceText()} ${esc(yl)}. <button class="link" data-methods="m-site">All sources and equations →</button>`;
  }

  /* The Wind tab without numbers: the series failed to load, or has no usable month in the period. */
  function blankWind(w) {
    const why = w.insufficient ? `Not enough wind data: ${w.error}. Each month is summarised from 20 or more days of hourly wind.`
      : `Wind history could not be loaded: ${w.error}`;
    $("#windSrcTag").textContent = w.insufficient ? "not enough data" : "unavailable";
    $("#moistTag").textContent = "";
    $("#windIdx").innerHTML = `<span class="d">${esc(why)}</span>`;
    $("#idxAns").textContent = w.insufficient ? "not enough wind data" : "wind history unavailable";
    $("#roseBox").innerHTML = "";
    $("#roseNote").textContent = "";
    $("#trendTag").textContent = "";
    $("#trendNote").textContent = "";
    $("#calCard").hidden = true;
    $("#windSource").textContent = why;
    Ch.clear(WIND_CHARTS);
  }

  /* ---- provenance: what supplied each piece of data for this site ---- */
  const A = (href, text) => `<a href="${href}" target="_blank" rel="noopener">${text}</a>`;
  const MODEL = {
    ecmwf: { short: "ECMWF", name: "ECMWF IFS 9 km analysis (2017 on) and ERA5 0.25° reanalysis (before 2017)",
      via: `the ${A("https://open-meteo.com/en/docs/historical-weather-api", "Open-Meteo archive")} (a copy of the ECMWF data)` },
    merra2: { short: "MERRA-2", name: "NASA MERRA-2 reanalysis (0.5° × 0.625°)",
      via: `${A("https://power.larc.nasa.gov/docs/services/api/temporal/hourly/", "NASA POWER")} (direct)` },
  };
  const MOIST = {
    gridmet: `gridMET 4 km (University of Idaho), read directly from its ${A("https://www.climatologylab.org/gridmet.html", "THREDDS server")}`,
    "nasa-power": `NASA POWER daily (MERRA-2 weather) with FAO-56 Penman–Monteith ET₀ computed in the app, direct (gridMET did not respond)`,
    "open-meteo": `ECMWF IFS/ERA5 via ${A("https://open-meteo.com/en/docs/historical-weather-api", "Open-Meteo")} (gridMET and NASA POWER did not respond)`,
  };
  const OBS = {
    ncei: `NOAA NCEI ${A("https://www.ncei.noaa.gov/products/global-historical-climatology-network-hourly", "GHCNh")} (direct)`,
    iem: `the ${A("https://mesonet.agron.iastate.edu/request/download.phtml", "Iowa Environmental Mesonet")} ASOS archive`,
    iemhads: `NWS Lubbock's hourly SHEF reports, archived by the ${A("https://mesonet.agron.iastate.edu/request/dcp/fe.phtml", "Iowa Environmental Mesonet")}`,
  };
  const WTM = A("https://www.mesonet.ttu.edu/", "West Texas Mesonet");
  // the airport behind "Airport station only" (the calibration station if no airport is recorded)
  const airportMeta = () => (state.windAirport || state.windStation || {}).meta;
  // "Lubbock Intl Airport, TX (LBB, 21 km away, 99% of hours)"; towers add their years and network
  const stationTxt = s => `${esc(s.name)} (${s.id}, ${UN.fmt("distance", s.km)} away, ${fmt(s.coverage * 100, 0)}% of hours${s.tower ? ` ${s.y0}–${s.y1}` : ""})`
    + `${s.tower ? `, a ${WTM} 10 m tower (Texas Tech),` : ""} from ${OBS[s.obsSource]}`;

  function windSourceText() {
    const model = state.windSets && state.windSets.model, stn = state.windStation && state.windStation.meta, key = state.windKey;
    const ap = airportMeta();
    if (!model) return "";
    const M = MODEL[model.model];
    const grid = `${M.name} via ${M.via}, grid cell ${fmt(model.lat, 3)}, ${fmt(model.lon, 3)}${model.fellBack ? " (the other model did not respond)" : ""}`;
    const moist = `Precipitation, grass reference ET₀ and temperature: ${MOIST[model.moisture.source]}.`;
    if (key === "cal") {
      const g = state.windRaw.gustStation;
      const gust = !stn.tower ? "" : g ? `; daily gusts calibrated to ${esc(g.name)} (${g.id}, ${UN.fmt("distance", g.km)} away), because the tower records no gusts` : "; no gusts (the tower records none and no airport could supply them)";
      return `hourly 10 m wind from ${grid}, calibrated month by month (quantile mapping) to hourly observations at ${stationTxt(stn)}${gust}. ${moist}`;
    }
    if (key === "station") return `hourly airport observations (2-minute mean wind at 10 m) at ${stationTxt(ap)}. ${moist}`;
    return `hourly 10 m wind from ${grid}. Not calibrated. ${moist}`;
  }

  /* Rows for the "This location" table of the Methods sheet. */
  function siteSources() {
    const s = state.soil, model = state.windSets && state.windSets.model, stn = state.windStation && state.windStation.meta;
    const cf = cFactor(), e = state.elev;
    const rows = [];
    if (model) {
      const M = MODEL[model.model];
      rows.push(["Hourly wind (gridded)", `${M.name}, cell ${fmt(model.lat, 3)}, ${fmt(model.lon, 3)}`, M.via + (model.fellBack ? "; automatic fallback" : "")]);
      const ap = state.windAirport && state.windAirport.meta, tw = stn && stn.tower ? stn : null;
      rows.push(["Airport observations", ap ? `${esc(ap.name)} (${ap.id}), ${UN.fmt("distance", ap.km)}, ${fmt(ap.coverage * 100, 0)}% of hours` : state.windStationPending ? "loading…" : `none within ${UN.fmt("distance", 150)}`, ap ? OBS[ap.obsSource] : ""]);
      if (tw || state.windTower) rows.push(["West Texas Mesonet tower", tw ? `${esc(tw.name)} (${tw.id}), ${UN.fmt("distance", tw.km)}, ${fmt(tw.coverage * 100, 0)}% of hours ${tw.y0}–${tw.y1}; ${checkTxt(tw)}` : "loading…",
        tw ? `${OBS[tw.obsSource]}; ${WTM} data policy: public use needs the mesonet's permission` : ""]);
      const skipped = state.windSkipped.filter(s => !stn || s.id !== stn.id), g = (state.windSets.cal || {}).gustStation;
      if (skipped.length) rows.push(["Towers not used", skipped.map(s => `${esc(s.name)} (${s.id}), ${UN.fmt("distance", s.km)}: ${skipTxt(s)}`).join("; "), "exposure check"]);
      rows.push(["Wind used for results", { cal: tw ? (g ? `Calibrated to the tower (gusts to ${g.id})` : "Calibrated to the tower (no gusts)") : "Calibrated to the airport", station: "Airport station only", model: "Gridded model only" }[state.windKey] || "—", ""]);
      rows.push(["Precipitation, ET₀, temperature", `${{ gridmet: "gridMET 4 km", "open-meteo": "ECMWF IFS/ERA5", "nasa-power": "NASA POWER MERRA-2" }[model.moisture.source]}, cell ${fmt(model.moisture.lat, 3)}, ${fmt(model.moisture.lon, 3)}`, MOIST[model.moisture.source]]);
    }
    if (s && !s.error) rows.push(["Soil profile, WEG, I, T", `SSURGO map unit ${esc(String(s.mukey))}${s.dominant ? `, ${esc(s.dominant.compname)}` : ""} (${esc(s.mapunit.areasymbol || "")})`, `USDA-NRCS ${A("https://sdmdataaccess.nrcs.usda.gov/", "Soil Data Access")} (direct)`]);
    if (cf) rows.push(["Climatic factor C", `${cf.src.startsWith("NRCS") ? "" : "≈ "}${fmtC(cf.C)}`, cf.how]);
    if (e) rows.push(["Elevation and slope", `${UN.fmt("elev", e.z)}, ${fmt(e.slope, 1)}% slope`, e.src.startsWith("USGS") ? `${e.src}, ${A("https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer", "3DEP elevation image service")} (direct)` : `${e.src} via Open-Meteo (USGS did not respond)`]);
    if (state.nlcd) rows.push(["Land cover", state.nlcd.name || "no answer", state.nlcd.src === "nlcd" ? `NLCD 2021, ${A("https://www.mrlc.gov/", "MRLC")} WMS (direct)`
      : state.nlcd.src === "io" ? `Sentinel-2 10 m land cover, ${A("https://livingatlas.arcgis.com/landcover/", "Impact Observatory, Microsoft, Esri")} (NLCD server refuses browser requests)`
        : "neither NLCD nor the Sentinel-2 land-cover service answered"]);
    return rows;
  }
  WG.siteSources = siteSources;

  function sourceCaveat() {
    const stn = state.windStation && state.windStation.meta;
    const ap = airportMeta(), x = stn && stn.tower && stn.exposure;
    const ground = !stn || !stn.tower ? "Airport winds are measured on open ground, so sheltered sites blow less."
      : !x ? "The tower was not checked against an airport, and sheltered towers read low."
        : x.ero < Wd.EXPOSURE_MIN ? "This tower reads low against the airport and may be sheltered, so these values may be low."
          : "The tower reads like the airport, on open ground, so sheltered sites blow less.";
    if (state.windKey === "cal") return `Speeds follow the measured distribution at ${stn.id} for each month; timing and direction come from the reanalysis at this point. ${ground}`;
    if (state.windKey === "station") return `Measured at the ${ap.id} airport, ${UN.fmt("distance", ap.km)} away; local terrain and surface can differ from this field.`;
    if (state.windStationPending) return "Calibrating to the nearest airport station…";
    const merra = state.windSets && state.windSets.model && state.windSets.model.model === "merra2";
    return (merra ? "Uncalibrated MERRA-2: at Lubbock it caught ~58% of the airport's erosive hours." : "Uncalibrated ECMWF: at Lubbock and Midland it caught only ~35–45% of erosive hours and shifted the peak months earlier.")
      + (state.windStation ? "" : ` No airport station with enough data within ${UN.fmt("distance", 150)}.`);
  }

  function renderCalibration() {
    const card = $("#calCard");
    const c = state.windCompare, st = state.windStation, all = state.windAll || {};
    const tw = state.windTower;
    card.classList.toggle("waiting", !st || !c); // only the message below: the stations, chart and table come with the comparison
    if (!st || !c) {
      card.hidden = !state.windStationPending && !tw;
      const wait = tw && !state.windStationPending ? `Reading the ${esc(tw.id)} mesonet tower…` : "Looking for the nearest airport station…";
      $("#calKv").innerHTML = `<span class="k">${wait}</span><span class="v"></span>`;
      $("#calAns").innerHTML = wait.charAt(0).toLowerCase() + wait.slice(1);
      return;
    }
    card.hidden = false;
    const m = st.meta, ap = state.windAirport && state.windAirport.meta, g = (state.windSets.cal || {}).gustStation;
    const skipped = state.windSkipped.filter(s => s.id !== m.id); // a skipped tower the user then picked is the station
    const cands = Wd.nearestStations(state.site.lat, state.site.lon, state.windPeriod);
    const want = state.windStationPending && state.windStationChoice ? cands.find(c => c.id === state.windStationChoice) : null; // picked, still loading
    $("#stnSel").innerHTML = cands.map(c => `<option value="${esc(c.id)}" ${c.id === (want || m).id ? "selected" : ""}>${esc(c.id)} · ${esc(c.name.replace(/,.*$/, ""))} · ${UN.fmt("distance", c.km)}${c.awos ? " · AWOS" : c.tower ? " · mesonet tower" : ""}</option>`).join("");
    $("#calAns").textContent = `${m.id} ${m.tower ? "mesonet tower" : "airport"}, ${UN.fmt("distance", m.km)}: r ${fmt(c.r, 2)}`;
    const sp = v => UN.fmt("wind", v, UN.sym("wind") === "m/s" ? 2 : 1);
    const tm = a => (!a ? "—" : a.error ? "too little data" : !a.annualized ? "not ranked" : WG.monthsText(a.riskMonths) || "—");
    $("#calKv").innerHTML = [
      ["Station", `${m.name} (${m.id}${m.awos ? ", AWOS" : ""})${m.tower ? " · West Texas Mesonet 10 m tower" : ""}`],
      ["Distance · data coverage", `${UN.fmt("distance", m.km)} · ${fmt(m.coverage * 100, 0)}% of hours${m.tower ? `, ${m.y0}–${m.y1}` : ""}`],
      ...(m.tower ? [["Gusts", g ? `from ${g.name.replace(/,.*$/, "")} (${g.id}), ${UN.fmt("distance", g.km)}: the tower records none`
        : ap ? `none: the tower records none and ${ap.id} has no model series to map them` : `none: the tower records none and no airport within ${UN.fmt("distance", 150)} has them`]] : []),
      ...(m.tower ? [["Exposure vs airport", checkTxt(m)]] : []),
      ...(skipped.length ? [["Towers not used", skipped.map(s => `${s.id}, ${UN.fmt("distance", s.km)}: ${skipTxt(s)}`).join("; ")]] : []),
      ...(tw ? [["Mesonet tower ranked ahead", `${tw.id}, ${UN.fmt("distance", tw.km)}: reading its last ${Wd.TOWER_YEARS} years (about a minute)`]] : []),
      ...(want ? [["Loading", `${want.id}, ${UN.fmt("distance", want.km)}${want.tower ? `: reading its last ${Wd.TOWER_YEARS} years (about a minute)` : "…"}`]] : []),
      ["Mean wind: station vs model", `${sp(c.meanObs)} vs ${sp(c.meanMod)} (${c.bias >= 0 ? "+" : ""}${fmt((c.bias / c.meanObs) * 100, 0)}%)`],
      ["Hourly agreement", `r = ${fmt(c.r, 2)}, RMSE ${sp(c.rmse)}`],
      ["Erosive hours caught by model", `${fmt((c.freqMod / Math.max(c.freqObs, 1e-9)) * 100, 0)}% (${fmt(c.freqMod * 100, 1)}% vs ${fmt(c.freqObs * 100, 1)}% of hours)`],
      state.wind.annualized ? [`High-risk months: ${ap ? `${ap.id} airport` : "station"} / model / calibrated`, `${tm(all.station)} / ${tm(all.model)} / ${tm(all.cal)}`]
        : ["High-risk months", "not ranked: the period covers part of a year"],
    ].map(([k, v]) => `<span class="k">${esc(k)}</span><span class="v">${esc(v)}</span>`).join("");
    if (!$("#tab-wind").hidden) Ch.calib(all, ap && `${ap.id} airport`);
  }

  const pctOff = x => `${x >= 1 ? "+" : "−"}${fmt(Math.abs(x - 1) * 100, 0)}%`; // 0.79 -> "−21%"
  // "−49% erosive hours, −21% mean wind against LBB, relative to the model"
  const expTxt = s => `${pctOff(s.exposure.ero)} erosive hours, ${pctOff(s.exposure.mean)} mean wind against ${s.expAp}, relative to the model`;
  const checkTxt = s => s.exposure ? `${expTxt(s)}${s.exposure.ero < Wd.EXPOSURE_MIN ? ": reads low, probably sheltered" : ""}`
    : s.expAp ? `not checked: could not be compared with ${s.expAp}` : `not checked: no airport within ${UN.fmt("distance", 150)}`;
  const skipTxt = s => s.exposure ? `${expTxt(s)} (probably sheltered)` : `could not be compared with ${s.expAp}`;

  function orientation(w) {
    // barriers/strips should run perpendicular to the prevailing erosive wind (callers check that there is one)
    return `${barrierDirs(w)} rows (perpendicular to ${U.compass(w.prevailing)} winds${w.annualized ? "" : " in the months covered"})`;
  }
  // the two ways such a row runs, "SSE–NNW"
  function barrierDirs(w) { const perp = (w.prevailing + 90) % 180; return `${U.compass(perp)}–${U.compass(perp + 180)}`; }
  WG.orientation = orientation;

  function renderWindCharts() {
    const w = state.wind;
    if (!w || w.error) return;
    Ch.season(w);
    Ch.speeds(w);
    Ch.water(w);
    Ch.trend(w);
    Ch.rose($("#roseBox"), w);
    if (state.windAll && (state.windAll.station || state.windCompare)) Ch.calib(state.windAll, state.windAirport && `${state.windAirport.meta.id} airport`);
    const tot = w.rose.reduce((a, r) => a + r.bins.reduce((x, y) => x + y, 0), 0);
    // how to read the rose, and the line a grower acts on, which was the sixth row of the index table (2026-12-22)
    $("#roseNote").innerHTML = w.prevailing === null ? `No wind at or above ${esc(thrTxt(w.thr))} in this period, so no erosive wind rose.`
      : `Petals point to where erosive wind comes from${w.rdd === null ? "" : "; the arrow shows where the soil goes"}. <b>Run barriers and strips ${barrierDirs(w)}, across the wind${w.annualized ? "" : " of the months covered"}.</b> Erosive winds blow ${fmt(tot, 1)}% of the time, mostly from the ${U.compass(w.prevailing)}.${w.rdd === null ? "" : ` Soil moves toward the ${U.compass(w.rdd)}.`}`;
  }
  // the station comparison's chart, drawn at no size while its card was folded, drawn again as the card opens or is printed
  // (js/util.js opens the folds of the tab on show for a print; this runs after it)
  $("#calCard").addEventListener("toggle", () => { if ($("#calCard").open && !$("#tab-wind").hidden && state.windAll && state.windCompare) Ch.calib(state.windAll, state.windAirport && `${state.windAirport.meta.id} airport`); });
  addEventListener("beforeprint", () => {
    if ($("#tab-wind").hidden) return;
    Ch.resizeAll();
    const c = window.Chart && Chart.getChart("chCal");
    if (c) { c.stop(); c.update("none"); } // whole at once, not on its way in
  });
  /* beside Erosive threshold, what it is, in the reader's unit; written again only when the unit changes, so an open box
     stays open while the slider moves */
  function thrInfo() {
    const box = $("#thrInfo"), text = `The wind speed at 10 m that starts bare soil moving: ${thrTxt(8)} (${UN.sym("wind") === "m/s" ? "18 mph" : "8 m/s"}) unless you move the slider (Lyles & Krauss 1971).`;
    if (box.dataset.text === text) return;
    box.dataset.text = text;
    box.innerHTML = U.info(`<p>${esc(text)}</p>`, "What the erosive threshold is");
  }

  $("#unitSel").addEventListener("change", e => UN.set("wind", e.target.value)); // shortcut for the wind row of the units table
  $("#thrRange").addEventListener("input", U.debounce(e => {
    state.thr = +e.target.value;
    if (state.windSets) { chooseWind(); renderWind(); renderStats(); renderRisk(); renderPractices(); }
    $("#thrVal").textContent = thrTxt(state.thr);
  }, 120));
  $("#srcSel").addEventListener("change", e => {
    state.windSource = e.target.value;
    if (state.windSets) { chooseWind(); renderWind(); renderStats(); renderRisk(); renderPractices(); }
  });
  /* Period: presets, or custom dates within the chosen model's record (MERRA-2 from 2001, ECMWF from 1979). */
  const otherModel = m => (m === "ecmwf" ? "merra2" : "ecmwf");
  const recordTxt = m => { const L = Wd.limits(m); return `${MODEL[m].short} record (${Wd.dayLabel(L.first)} – ${Wd.dayLabel(L.last)})`; };
  /* Why custom dates p ({from, to}) cannot be analysed with model m, or "". In this order: both are calendar dates (a
     link typed by hand may hold 2024-02-30), the start comes first, the dates span 30 days or more, 30 of them are
     inside the model's record, and 20 or more fall in one calendar month (analyze() summarises a month only from 20
     days of hourly wind). */
  function periodIssue(p, m) {
    if (!p.from) return "";
    const real = s => { const t = new Date(`${s}T00:00:00Z`); return !Number.isNaN(+t) && t.toISOString().slice(0, 10) === s; }; // any year, also 0024
    const bad = [p.from, p.to].find(s => !real(s));
    if (bad) return `${bad} is not a calendar date.`;
    const n = Wd.parseDay(p.to) - Wd.parseDay(p.from) + 1, P = Wd.resolvePeriod(p, m);
    if (n < 1) return "The start date is after the end date.";
    if (n < 30) return `These dates cover ${n} day${n > 1 ? "s" : ""}: choose at least 30.`;
    if (P.overlap < 30) return `${P.overlap > 0 ? `Only ${P.overlap} of these days ${P.overlap > 1 ? "are" : "is"}` : "These dates are not"} in the ${recordTxt(m)}: choose at least 30 days inside it.`;
    if (P.monthDays < 20) return "These dates have no calendar month with 20 or more days, and a month is summarised only from 20 days of hourly wind or more: include at least 20 days of one month (for example 1–20 March).";
    return "";
  }
  const movedTxt = (P, m) => `The days outside the ${recordTxt(m)} were left out: ${P.label}.`;
  // dates are checked against the model the select shows: after a fallback that is the one that answered, not state.gridModel
  const shownModel = () => $("#modelSel").value;
  function syncPeriodUI(choosing = false) { // choosing: "Custom dates…" picked, dates not applied yet
    const m = shownModel(), L = Wd.limits(m), custom = !!state.period.from || choosing;
    $("#periodSel").value = custom ? "custom" : String(state.period.n);
    $("#periodCustom").hidden = !custom;
    ["#periodFrom", "#periodTo"].forEach(s => { $(s).min = Wd.isoDay(L.first); $(s).max = Wd.isoDay(L.last); });
    // applied custom dates are shown; otherwise the inputs keep what was typed, and empty ones start at the preset's dates
    const P = state.period.from ? state.period : Wd.resolvePeriod(state.period, m);
    if (state.period.from || !$("#periodFrom").value) $("#periodFrom").value = P.from;
    if (state.period.from || !$("#periodTo").value) $("#periodTo").value = P.to;
    $("#periodLimits").textContent = `${m === "ecmwf" ? "ECMWF" : "NASA MERRA-2"}: ${Wd.dayLabel(L.first)} – ${Wd.dayLabel(L.last)}`;
  }
  function reloadWind() {
    if (!state.site) return;
    // the old period's series go: nothing re-analyses them or labels them with the new period while it loads
    Object.assign(state, { wind: null, windRaw: null, windSets: null, windAll: null, windCompare: null, windStation: null, windAirport: null, windTower: null, windSkipped: [] });
    clearWind();
    const { lat, lon } = state.site;
    try { history.replaceState(null, "", `?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}${windQ()}${UN.query()}${KEEP_Q}`); } catch (e) { /* file:// */ }
    loadWind(state.token);
  }
  $("#periodSel").addEventListener("change", e => {
    if (e.target.value === "custom") { syncPeriodUI(true); $("#periodFrom").focus(); return; }
    if (!state.period.from && state.period.n === +e.target.value) return syncPeriodUI(); // same preset: just close the date row
    state.period = { n: +e.target.value };
    syncPeriodUI();
    reloadWind();
  });
  $("#periodApply").addEventListener("click", () => {
    const a = $("#periodFrom").value, b = $("#periodTo").value, m = shownModel(), alt = otherModel(m);
    if (!a || !b) return U.toast("Choose a start and an end date.");
    const p = { from: a, to: b }, why = periodIssue(p, m);
    if (why) return U.toast(why + (periodIssue(p, alt) ? "" : ` The ${recordTxt(alt)} holds them.`), 8000);
    const P = Wd.resolvePeriod(p, m);
    if (P.moved) U.toast(movedTxt(P, m), 5000);
    state.gridModel = m; // the model they were checked against is the one to read them with
    state.period = { from: P.from, to: P.to }; // the dates analysed, which the inputs and the address then show
    syncPeriodUI();
    reloadWind();
  });
  $("#modelSel").addEventListener("change", e => {
    const m = e.target.value;
    if (state.period.from) { // custom dates: the new model must hold them
      const P = Wd.resolvePeriod(state.period, m), why = periodIssue(state.period, m);
      if (why) {
        e.target.value = otherModel(m); // what it showed: two models, and a change event means it held the other
        return U.toast(`${MODEL[m].short} not chosen. ${why}`, 8000);
      }
      if (P.moved) { U.toast(movedTxt(P, m), 5000); state.period = { from: P.from, to: P.to }; }
    }
    state.gridModel = m;
    syncPeriodUI(!$("#periodCustom").hidden);
    reloadWind();
  });
  // dates in a link that its model cannot serve (a link made before the model was kept in it, or typed by hand):
  // the other model when it can, else the last 10 years
  if (state.period.from) {
    const m = state.gridModel, alt = otherModel(m), why = periodIssue(state.period, m);
    if (why && !periodIssue(state.period, alt)) { state.gridModel = alt; U.toast(`The ${recordTxt(m)} cannot serve these dates, so ${MODEL[alt].short} is used.`, 6000); }
    else if (why) { U.toast(`${why} The last 10 years are shown instead.`, 8000); state.period = { n: 10 }; }
    const P = Wd.resolvePeriod(state.period, state.gridModel);
    if (P.moved) state.period = { from: P.from, to: P.to };
  }
  $("#modelSel").value = state.gridModel;
  syncPeriodUI();

  /* ============ SOIL TAB ============
     Wind erosion › Soil holds only what sets the wind erodibility: the dominant soil with its WEG, I and surface
     texture, the surface layer to edit and what it gives, and the WEG classes. The rest of the profile is in the Soil maps
     theme's Soil tab (renderSoilDetail), drawn from the same survey read. */
  // the surface layer's inputs: sand to CaCO3 on Wind erosion › Soil; pH, which does not set the erodibility, in the Soil
  // maps theme's Soil tab, which js/soilmaps.js draws only when shown: until then its value is the edit's or the survey's
  const EDIT_INPUTS = "#soilEdit input, #soilEditPh input";
  const EDIT_KEY = { inSand: "sand", inSilt: "silt", inClay: "clay", inOm: "om", inCaco3: "caco3", inPh: "ph" };
  let phHold; // Wind erosion › Soil's reset keeps a pH edit, though the pH box may not be drawn
  function phNow() {
    if (phHold !== undefined) return phHold;
    const i = $("#inPh");
    if (i) return i.value === "" ? null : +i.value;
    return state.edits ? state.edits.ph ?? null : (state.soil && state.soil.surface ? state.soil.surface.ph ?? null : null);
  }
  function renderSoil() {
    const s = state.soil;
    // no survey soil: the same message on the erosion Overview and Wind erosion › Soil; the Soil tab's is renderSoilDetail's
    const say = msg => { // msg: escaped html; the row's tip is its text
      $("#soilSummary").innerHTML = `<p class="fine">${msg}</p>`;
      ovRow("tex", "—", ovSide(s && s.error ? "could not be read" : "no survey data"), $("#soilSummary").textContent.trim());
      renderSoilDetail();
    };
    if (!s || s.error) return say(s && s.error ? `Soil survey request failed: ${esc(s.error)}` : "No soil survey map unit at this point.");
    const d = s.dominant;
    if (!d) return say(`Map unit ${esc(s.mapunit.muname)} has no component data.`);
    const surf = s.surface;
    if (surf) {
      $("#inSand").value = surf.sand ?? "";
      $("#inSilt").value = surf.silt ?? "";
      $("#inClay").value = surf.clay ?? "";
      $("#inOm").value = surf.om ?? "";
      $("#inCaco3").value = surf.caco3 ?? 0;
      if ($("#inPh")) $("#inPh").value = surf.ph ?? "";
    }
    renderSoilSummary();
    renderSoilDetail();
  }

  function renderSoilSummary() {
    const s = state.soil;
    if (!s || s.error || !s.dominant) return;
    const d = s.dominant, surf = currentSurface();
    const tex = surf ? (surf.texName || S.TEX[surf.texCode] || surf.texCode) : "—";
    // the erodibility chips of Wind erosion › Soil; the profile's own are in the Soil maps theme's Soil tab
    const chips = [
      surf && surf.weg ? `<span class="chip ${surf.wei >= 86 ? "warn" : surf.wei <= 38 ? "ok" : ""}" title="Wind Erodibility Group: nine classes from 1 (most erodible) to 8 (not erodible), with 4L between 4 and 5">WEG ${esc(surf.weg)} · I ${esc(UN.fmt("soilLoss", surf.wei, 0))}${surf.calc ? " (from your values)" : ""}</span>` : "",
      tex ? `<span class="chip">Surface: ${esc(tex)}</span>` : "",
    ].join("");
    $("#soilSummary").innerHTML = `<div><div class="nm">${esc(d.compname)} <span style="font-weight:500;color:#69716a;font-size:13px">${fmt(d.comppct_r, 0)}% of map unit</span></div>
      <div class="sub">${esc(s.mapunit.muname || "")}</div></div>
      <div class="chips">${chips}</div>
      ${!s.dominantIsTop ? `<p class="fine">Largest component (${esc(s.components[0].compname)}) has no horizon data; showing the largest soil component.</p>` : ""}
      <p class="linkrow"><button class="link" data-goto="soilmaps" data-goto-theme="soilmaps" data-so-go="#smHz">Full soil profile →</button></p>`;
    // the texture is the survey's unless sand, silt or clay was edited (a pH, OM or CaCO₃ edit keeps it)
    const tx = surf && tex && tex !== "—" ? String(tex) : "", texEd = !!surf && !!s.surface && ["sand", "silt", "clay"].some(k => surf[k] !== s.surface[k]);
    ovRow("tex", tx ? ovVal(esc(`${tx.charAt(0).toUpperCase()}${tx.slice(1)}`)) : "—", ovSide(!tx ? "no surface data" : texEd ? "from your soil test" : "soil survey, surface layer"),
      tx ? `${d.compname}'s surface layer${surf.weg ? `: Wind Erodibility Group ${surf.weg}` : ""}${texEd ? ", from the sand, silt and clay you entered" : ""}. The Soil tab takes your own soil test.` : "");
    $("#soilSrcTag").textContent = `SSURGO · ${s.mapunit.areasymbol || ""}`;
    renderWegTable(surf);
    $("#soilSource").innerHTML = `Source: USDA-NRCS Soil Survey Geographic Database (SSURGO) via ${s.backup ? "this app's backup copy of it (FY2027, as Soil Data Access did not answer)" : '<a href="https://sdmdataaccess.nrcs.usda.gov/" target="_blank" rel="noopener">Soil Data Access</a>'}, map unit key ${s.mukey}, ${esc(s.mapunit.areaname || "")}${s.mapunit.saverest ? `, survey dated ${esc(String(s.mapunit.saverest).split(/[ T]/)[0])}` : ""}. Groups for edited values: NRCS National Soil Survey Handbook §618.93; RWEQ factors: Fryrear et al. (1994, 1998). <button class="link" data-methods="m-erod">Equations →</button>`;
    renderDerived();
  }

  function renderDerived() {
    const s = state.soil;
    if (!s || !s.surface) return;
    const surf = currentSurface(), base = s.surface;
    // what sets the wind erodibility; the layer's water retention is in the Soil maps › Soil tab's horizons (survey
    // values, or Saxton & Rawls once sand, silt, clay or OM is edited)
    const ch = (a, b) => (state.edits && a !== b ? "chg" : "");
    const cells = [
      ["Texture class", surf.texName || S.TEX[surf.texCode] || "—", ch(surf.texCode, base.texCode)],
      ["Wind erodibility group (1 most – 8 least)", surf.weg || "—", ch(surf.weg, base.weg)],
      [`Erodibility index I (${UN.range("soilLoss", 0, 310, 0)})`, surf.wei !== null ? UN.both("soilLoss", surf.wei, 0) : "—", ch(surf.wei, base.wei)],
    ];
    const rw = S.rweq(surf), rw0 = S.rweq(base);
    if (rw) cells.push(
      ["RWEQ erodible fraction EF (more = blows easier)", `${fmt(rw.ef * 100, 0)}% < 0.84 mm${rw.inRange ? "" : " *"}`, ch(rw.ef.toFixed(3), rw0 && rw0.ef.toFixed(3)), "EF: the share of the surface soil in clods and grains finer than 0.84 mm, which wind can lift; more blows more easily (typically 20–80%)."],
      ["RWEQ crust factor SCF (1 = no crust, 0 = full crust)", `${fmt(rw.scf, 2)}${rw.inRange ? "" : " *"}`, ch(rw.scf.toFixed(3), rw0 && rw0.scf.toFixed(3)), "SCF: 1 = no crust, 0 = a crust that fully protects the soil; clay and lime crusts lower it. 0.80 means the crust takes little off."]);
    $("#soilDerived").innerHTML = cells.map(([k, v, c, t]) => `<div><span${t ? ` title="${esc(t)}"` : ""}>${esc(k)}</span><b class="${c}">${esc(v)}</b></div>`).join("")
      + (surf.calc ? `<div style="grid-column:1/-1"><span>WEG rule applied</span><b>${esc(surf.calc.why)}</b></div>` : "")
      + (surf.kept ? `<div style="grid-column:1/-1"><span>Wind erodibility group</span><b>The survey's group is kept: your values give the same texture-rule result as the survey's.</b></div>` : "")
      + (rw && !rw.inRange ? `<div style="grid-column:1/-1"><span>* RWEQ check</span><b>This soil is outside the range of soils the RWEQ equations were fitted to; read EF and SCF as rough.</b></div>` : "");
  }

  /* All nine groups with this soil's row marked (surf null: the plain table). */
  function renderWegTable(surf) {
    const g = surf && surf.weg;
    $("#wegTag").textContent = g ? `this soil: WEG ${g}` : "";
    const here = g ? `<span class="here">this soil${surf.texName ? `: ${esc(surf.texName)}` : ""}</span>` : "";
    const iTxt = I => String(I).replace(/\d+/g, n => UN.num("soilLoss", +n, 0)); // "160–310" in the chosen unit
    $("#wegTable").innerHTML = `<thead><tr><th>WEG</th><th class="l">Texture guide</th><th>I<small>${esc(UN.sym("soilLoss"))}</small></th></tr></thead><tbody>`
      + S.WEG_INFO.map(w => `<tr class="${w.g === g ? "on" : ""}"><td><b>${w.g}</b></td><td class="l"><b>${esc(w.name)}</b>${w.g === g ? ` ${here}` : ""}<span class="def">${esc(w.def)}</span></td><td>${iTxt(w.I)}</td></tr>`).join("")
      + "</tbody>";
  }

  $("#wegFull").addEventListener("click", e => {
    const full = $("#wegTable").classList.toggle("full");
    e.target.textContent = !full ? "Show all definitions" : $("#wegTable tr.on") ? "Show only this soil's definition" : "Hide definitions";
  });

  function onSoilEdit(e) {
    const s = state.soil;
    if (!s || !s.surface) return;
    const g = id => { const v = $("#" + id).value; return v === "" ? null : +v; };
    let sand = g("inSand"), silt = g("inSilt"), clay = g("inClay");
    if (e && (e.target.id === "inSand" || e.target.id === "inClay") && sand !== null && clay !== null) {
      silt = Math.max(0, +(100 - sand - clay).toFixed(1));
      $("#inSilt").value = silt;
    }
    if (sand !== null && clay !== null && silt !== null && Math.abs(sand + silt + clay - 100) > 1.5) {
      U.toast(`Sand + silt + clay = ${fmt(sand + silt + clay, 0)}%. Adjust so they add to 100.`);
    }
    const ed = { sand, silt, clay, om: g("inOm"), caco3: g("inCaco3") ?? 0, ph: phNow() };
    const b = s.surface;
    const same = Object.values(EDIT_KEY).every(k => (ed[k] ?? null) === (b[k] ?? (k === "caco3" ? 0 : null)));
    state.edits = same ? null : ed;
    $$(EDIT_INPUTS).forEach(i => {
      const k = EDIT_KEY[i.id];
      i.classList.toggle("edited", !!state.edits && (ed[k] ?? null) !== (b[k] ?? (k === "caco3" ? 0 : null)));
    });
    // each reset shows when it has something to undo: Wind erosion › Soil's its five values, the pH box's any edit
    $("#tab-soil .reset-soil").hidden = !erodEdited();
    if ($("#profPh .reset-soil")) $("#profPh .reset-soil").hidden = !state.edits;
    renderSoilSummary(); renderSoilDetail(); renderRisk(); renderStats(); renderPractices();
    document.dispatchEvent(new Event("wg-soil"));
  }
  // the pH box is drawn with the Soil tab, after this has run: its input and reset are listened to here, on the page
  document.addEventListener("change", e => { if (e.target.matches && e.target.matches(EDIT_INPUTS)) onSoilEdit(e); });
  // Wind erosion › Soil's reset: its five values back to the survey's, a pH edit kept; the pH box's: every edit
  document.addEventListener("click", e => {
    const r = e.target.closest && e.target.closest(".reset-soil");
    if (!r) return;
    phHold = r.closest("#tab-soil") ? phNow() : undefined;
    state.edits = null; renderSoil();
    if (phHold !== undefined && $("#inPh")) $("#inPh").value = phHold ?? "";
    onSoilEdit();
    phHold = undefined;
  });

  /* ============ THE DOMINANT SOIL IN THE SOIL MAPS THEME'S SOIL TAB ============
     The dominant soil, the physical and water view of its horizons, the pH box, its classification and site parameters,
     the map unit's components, yields and plants: from the survey read for the wind erosion (state.soil), no request of
     its own. js/soilmaps.js draws the tab with a box for each (hooks.profile calls this once it has), and the chemistry
     view of the horizons beside them; drawn again when the surface edits, the elevation or the units change. */
  function renderSoilDetail() {
    const s = state.soil, box = $("#profHz"), more = $("#profMore"), phBox = $("#profPh");
    if (!box || !$("#profSoil")) return; // the Soil tab not drawn for this page yet
    if (!s) return; // read: the tab's boxes keep their "reading" lines
    if (s.error || !s.dominant) {
      const msg = s.error ? `Soil survey request failed: ${esc(s.error)}` : s.mapunit ? `Map unit ${esc(s.mapunit.muname || "")} has no component data.` : "No soil survey map unit at this point.";
      $("#profSoil").innerHTML = `<p class="fine">${msg}</p>`;
      box.innerHTML = `<p class="fine">No horizons of a dominant soil here; the survey's chemistry by horizon, where it has one, is in the Chemistry view.</p>`;
      if (more) more.innerHTML = ""; if (phBox) phBox.innerHTML = ""; if ($("#profSource")) $("#profSource").innerHTML = "";
      if ($("#profDraw")) $("#profDraw").innerHTML = "";
      return;
    }
    const d = s.dominant, surf = currentSurface();
    const layers = S.profileLayers(d, state.edits ? { sand: surf.sand, silt: surf.silt, clay: surf.clay, om: surf.om, ph: surf.ph, caco3: surf.caco3 } : null);
    const site = S.siteParams(s, d, surf);
    const f = (v, n) => (v === null || v === undefined ? "—" : fmt(v, n));
    // the dominant soil and what the site is; its erodibility chips (WEG, I, surface texture) are Wind erosion › Soil's
    const others = s.components.filter(c => c.cokey !== d.cokey && c.comppct_r >= 5);
    const chips = [
      site.slope !== null ? `<span class="chip">Slope ${fmt(site.slope, 1)}%</span>` : "",
      site.drainage ? `<span class="chip">${esc(site.drainage)}</span>` : "",
      site.hydgrp ? `<span class="chip">Hydrologic group ${esc(site.hydgrp)}</span>` : "",
      site.depth ? `<span class="chip">${site.restriction ? `${esc(site.restriction.kind)} at ${UN.fmt("depth", site.restriction.depth)}` : `Deep (> ${UN.fmt("depth", site.depth)})`}</span>` : "",
      d.eco ? `<span class="chip">${esc(d.eco.ecoclassname)}</span>` : "",
      s.mlra ? `<span class="chip">MLRA ${esc(s.mlra.sym)} · ${esc(s.mlra.name)}</span>` : "",
    ].join("");
    $("#profSoil").innerHTML = `<div><div class="nm">${esc(d.compname)} <span style="font-weight:500;color:#69716a;font-size:13px">${fmt(d.comppct_r, 0)}% of map unit</span></div>
      <div class="sub">${esc(s.mapunit.muname || "")}</div>
      <div class="sub">${esc(d.taxclname || "")}</div></div>
      ${chips ? `<div class="chips">${chips}</div>` : ""}
      ${!s.dominantIsTop ? `<p class="fine">Largest component (${esc(s.components[0].compname)}) has no horizon data; showing the largest soil component.</p>` : ""}
      ${others.length ? `<p class="fine">Also in this map unit: ${others.map(c => `${esc(c.compname)} ${fmt(c.comppct_r, 0)}%`).join(" · ")}</p>` : ""}`;
    $("#profSrcTag").textContent = `SSURGO · ${s.mapunit.areasymbol || ""}`;
    // the physical and water view of the horizons; pH, CEC, OM, carbonates, salts and N are its Chemistry view (js/soilmaps.js)
    const cols = [
      ["Horizon", l => esc(l.hz) + (l.edited ? " ✎" : ""), ""], ["Depth", l => `${UN.num("depth", l.top)}–${UN.num("depth", l.bot)}`, UN.sym("depth")],
      ["Texture", l => esc(l.texture), ""], ["Sand", l => f(l.sand, 1), "%"], ["Silt", l => f(l.silt, 1), "%"],
      ["Clay", l => f(l.clay, 1), "%"], ["V.f. sand", l => f(l.vfs, 1), "%"], ["Coarse frag.", l => f(l.cf, 0), "%"], ["Bulk dens.", l => f(l.bd, 2), "g/cm³"], ["LL 15 bar", l => f(l.ll, 3), "cm³/cm³"],
      ["DUL ⅓ bar", l => f(l.dul, 3), "cm³/cm³"], ["Saturation", l => f(l.sat, 3), "cm³/cm³"], ["AWC", l => (l.awc === null || l.awc === undefined ? "—" : UN.num("awc", l.awc, ["mm/m"].includes(UN.sym("awc")) ? 0 : 3)), UN.sym("awc")],
      ["Ksat", l => (l.ksat === null || l.ksat === undefined ? "—" : UN.num("ksat", l.ksat / 0.36)), UN.sym("ksat")], ["Kw", l => f(l.kw, 2), ""], ["Root growth", l => f(l.srgf, 2), "factor"],
    ];
    const table = `<div class="table-wrap"><table class="grid"><thead><tr>${cols.map(c => `<th>${c[0]}${c[2] ? `<small>${c[2]}</small>` : ""}</th>`).join("")}</tr></thead>
      <tbody>${layers.map(l => `<tr>${cols.map((c, i) => `<td class="${i === 2 ? "l" : ""}">${c[1](l)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    const P = (k, v, row) => `<div${row ? ` data-row="${row}"` : ""}><span>${esc(k)}</span><b>${v}</b></div>`; // row: the Ask box finds it by this
    const e = state.elev;
    const params = [
      P("Soil order", esc(d.taxorder || "—")), P("Great group", esc(d.taxgrtgroup || "—")), P("Subgroup", esc(d.taxsubgrp || "—")),
      P("Particle-size class", esc(d.taxpartsize || "—")), P("Temperature regime", esc(d.taxtempregime || "—")), P("Moisture subclass", esc(d.taxmoistscl || "—")),
      P("Slope (survey)", site.slope !== null ? `${fmt(site.slope, 1)}% (${f(site.slopeRange[0], 0)}–${f(site.slopeRange[1], 0)})` : "—"),
      P("Slope (DEM, ±100 m)", e ? `${fmt(e.slope, 1)}%, facing ${U.compass(e.aspect)} · ${esc(e.src)}` : "—"),
      P("Elevation", e ? UN.fmt("elev", e.z) : (d.elev_r ? UN.fmt("elev", d.elev_r) : "—")),
      P("Soil depth", site.depth ? UN.fmt("depth", site.depth) : "—"),
      P("Restrictive layer", site.restriction ? `${esc(site.restriction.kind)} at ${UN.fmt("depth", site.restriction.depth)}` : "none reported"),
      P("Drainage class", esc(site.drainage || "—")), P("Hydrologic group", esc(site.hydgrp || "—"), "hsg"), P("Surface runoff", esc(site.runoff || "—")),
      P("Dry albedo", f(site.albedo, 2)), P("Stage-1 evaporation limit", site.u !== null && site.u !== undefined ? UN.fmt("waterDepth", site.u) : "—"), P("Drainage rate", site.drainRate !== null ? `${f(site.drainRate, 2)} /day` : "—"),
      P("Runoff curve number", f(site.cn, 0)), P(`Avail. water 0–${UN.fmt("depth", 150)}`, site.aws150 !== null ? UN.fmt("waterDepth", site.aws150 * 10) : "—", "aws"),
      P("T factor (tolerable loss)", site.tfact !== null ? UN.fmt("soilLoss", site.tfact, UN.sym("soilLoss") === "t/ha/yr" ? 1 : 0) : "—", "t"), P("Kw (surface)", f(site.kw, 2), "kw"),
      P(`WEG / I (${UN.range("soilLoss", 0, 310, 0)})`, surf ? `${esc(surf.weg || "—")} / ${surf.wei !== null && surf.wei !== undefined ? esc(UN.fmt("soilLoss", surf.wei, 0)) : "—"}` : "—"),
      P("Capability class (dry / irr.)", `${esc(site.lcc || "—")} / ${esc(site.lccIrr || "—")}`),
      P("Climatic factor C", (cf => cf ? `${cf.src.startsWith("NRCS") ? "" : "≈ "}${fmtC(cf.C)}` : "—")(soilC(s))), P("Rainfall factor R", s.rFactor ? fmt(s.rFactor, 0) : "—"),
      P("Mean annual precip", site.map ? UN.fmt("precip", site.map, 0) : "—"), P("Mean annual air temp", site.airtemp ? UN.fmt("temp", site.airtemp) : "—"),
      P("Frost-free days", site.ffd ? fmt(site.ffd, 0) : "—"),
      P("Range production (normal yr)", site.rsprod ? UN.fmt("massArea", site.rsprod) : "—"),
      P("Ecological site", d.eco ? `<a href="https://edit.jornada.nmsu.edu/catalogs/esd/${esc(d.eco.ecoclassid.slice(1, 5))}/${esc(d.eco.ecoclassid)}" target="_blank" rel="noopener">${esc(d.eco.ecoclassid)}</a>` : "—"),
      P("MLRA", s.mlra ? `${esc(s.mlra.sym)}` : "—"), P("Survey area", esc(s.mapunit.areasymbol || "—")), P("Map unit key", esc(String(s.mukey))),
    ].join("");
    const card = (title, body, tools) => `<div class="card"><div class="card-h"><h3>${title}</h3>${tools || ""}</div>${body}</div>`;
    /* the profile drawn to scale, at the top of the Horizons card (js/soil.js profileDraw; the box is js/soilmaps.js's), and
       the tables under the pH box as folds with their answer beside the title (js/util.js foldCard): 2026-12-22, the
       design round: the tab was 16 open cards and never drew the profile */
    if ($("#profDraw") && S.profileDraw) $("#profDraw").innerHTML = S.profileDraw(layers, { name: d.compname, restr: site.restriction });
    const grid = (head, rows) => `<div class="table-wrap"><table class="grid"><thead><tr>${head}</tr></thead>
      <tbody>${rows}</tbody></table></div>`;
    const siteCard = U.foldCard({ id: "site", title: "Site and classification", answer: esc([d.taxorder, (site.drainage || "").toLowerCase(), site.slope !== null ? `slope ${fmt(site.slope, 1)}%` : ""].filter(Boolean).join(" · ")),
      body: `<div class="param-grid">${params}</div>` });
    // in the summary, the first crop with both a dryland and an irrigated yield (else the first), with its unit
    const y0 = d.yields.find(y => num(y.nonirryield_r) !== null && num(y.irryield_r) !== null) || d.yields[0], yv = y0 && [[y0.nonirryield_r, "dryland"], [y0.irryield_r, "irrigated"]].filter(([v]) => num(v) !== null).map(([v, w]) => `${f(num(v), 0)} ${w}`).join(", ");
    const yields = !y0 ? "" : U.foldCard({ id: "yields", title: "Typical yields", answer: yv ? esc(`${y0.cropname} ${yv}${y0.yldunits ? ` (${y0.yldunits})` : ""}`) : "",
      body: `<p class="fine">The soil survey's estimates, an acre.</p>${grid("<th>Crop</th><th>Dryland</th><th>Irrigated</th><th>Units</th>",
        d.yields.map(y => `<tr><td>${esc(y.cropname)}</td><td>${f(num(y.nonirryield_r), 0)}</td><td>${f(num(y.irryield_r), 0)}</td><td>${esc(y.yldunits || "")}</td></tr>`).join(""))}` });
    const plants = d.plants.filter(p => p.plantsciname).slice(0, 12);
    const plantTbl = !plants.length ? "" : U.foldCard({ id: "plants", title: `Native plants (${plants.length})`, answer: esc(plants.slice(0, 2).map(p => p.plantcomname || p.plantsym).join(", ")),
      body: `<p class="fine">The reference native plant community, % of its production.</p>${grid("<th>Plant</th><th>Scientific name</th><th>%</th>",
        plants.map(p => `<tr><td>${esc(p.plantcomname || p.plantsym)}</td><td class="l"><i>${esc(p.plantsciname)}</i></td><td>${f(num(p.rangeprod), 0)}</td></tr>`).join(""))}` });
    const rest = s.components.filter(c => c.cokey !== d.cokey);
    const comps = U.foldCard({ id: "comps", title: rest.length ? `Other soils in this map unit (${rest.length})` : "Components in this map unit",
      answer: rest.length ? esc(rest.slice(0, 3).map(c => `${c.compname} ${f(c.comppct_r, 0)}%`).join(" · ") + (rest.length > 3 ? " …" : "")) : esc(`${d.compname} ${f(d.comppct_r, 0)}%`),
      body: grid(`<th>Component</th><th>%</th><th>WEG</th><th>I<small>${esc(UN.sym("soilLoss"))}</small></th><th>Slope<small>%</small></th><th>Drainage</th><th>Ecological site</th>`,
        s.components.map(c => `<tr><td>${esc(c.compname)}${c.cokey === d.cokey ? " ★" : ""}</td><td>${f(c.comppct_r, 0)}</td><td>${esc(c.weg || "—")}</td><td>${num(c.wei) === null ? "—" : UN.num("soilLoss", num(c.wei), 0)}</td><td>${f(num(c.slope_r), 1)}</td><td class="l">${esc(c.drainagecl || "—")}</td><td class="l">${esc(c.eco ? c.eco.ecoclassname : "—")}</td></tr>`).join("")) });
    box.innerHTML = `<p class="fine sm-hzwho"><b>${esc(d.compname)}</b>, the dominant soil: texture, density, water retention and conductivity of each horizon.</p>${table}<p class="fine">Water retention, conductivity and bulk density come from the survey; a row marked ✎ holds your edits, and where they change sand, silt, clay or organic matter its water retention, conductivity and bulk density are Saxton &amp; Rawls (2006) estimates (a pH edit alone keeps the survey's). Root growth factor = exp(−0.02 × mid-depth) below 15 cm, 0 below a restrictive layer. The profile CSV has every column of both views for this soil (pH, CEC, OM, organic C, total N, CaCO₃, gypsum, EC, SAR too) and keeps cm and cm/h whatever the units table says.</p>
        <div class="export-row"><button class="btn small" id="dlCsv">Download the profile (CSV)</button><button class="btn small" id="dlSol">Download DSSAT .SOL</button></div>`;
    // the pH box: drawn once per Soil tab (an input redrawn while typed in would lose its focus), then only its value follows
    if (phBox && !phBox.firstChild) phBox.innerHTML = card("Surface pH — edit with your soil test", `<div class="soil-edit" id="soilEditPh"><label>pH (1:1 water)<input type="number" id="inPh" min="3" max="10" step="0.1"></label></div>
      <p class="fine">pH goes into the surface horizon (✎ in Horizons › Chemistry) and the model files; it does not change the wind erodibility. Sand, silt, clay, organic matter and CaCO₃ are edited on Wind erosion › Soil, and show here too. Reset to survey undoes every edit of the surface layer.</p>`, `<button class="link reset-soil"${state.edits ? "" : " hidden"}>Reset to survey</button>`);
    const ph = $("#inPh");
    if (ph && document.activeElement !== ph) { const v = surf ? surf.ph : null; ph.value = v ?? ""; ph.classList.toggle("edited", !!state.edits && (v ?? null) !== (s.surface ? s.surface.ph ?? null : null)); }
    if ($("#profPh .reset-soil")) $("#profPh .reset-soil").hidden = !state.edits;
    if (more) more.innerHTML = siteCard + comps + yields + plantTbl;
    const csv = () => U.download(`soil_${s.mukey}_${d.compname.replace(/\W+/g, "_")}.csv`, S.toCSV(s, layers, site, cFactor(), surf), "text/csv");
    $("#dlCsv").onclick = csv;
    $("#dlSol").onclick = () => { // a component without water retention or bulk density (urban land, pits) has no DSSAT soil
      try { U.download("WG.SOL", WG.models.writers.dssatSol(WG.models.surveySoil(state))); }
      catch (e) { console.warn(e); U.toast(`No DSSAT soil file for ${d.compname}: ${e.message || e}.`, 6000); }
    };
    if ($("#profSource")) $("#profSource").innerHTML = `Source: USDA-NRCS Soil Survey Geographic Database (SSURGO) via ${s.backup ? "this app's backup copy of it (FY2027, as Soil Data Access did not answer)" : '<a href="https://sdmdataaccess.nrcs.usda.gov/" target="_blank" rel="noopener">Soil Data Access</a>'}, map unit key ${s.mukey}, ${esc(s.mapunit.areaname || "")}${s.mapunit.saverest ? `, survey dated ${esc(String(s.mapunit.saverest).split(/[ T]/)[0])}` : ""}. Elevation/slope: ${e ? esc(e.src) + (e.src.startsWith("USGS") ? " (3DEP elevation image service)" : " via Open-Meteo") : "loading"}. Water retention of a layer with edited sand, silt, clay or organic matter: Saxton &amp; Rawls (2006). <button class="link" data-methods="m-soil">Equations →</button>`;
  }

  /* ============ PRACTICES TAB ============ */
  /* Texas plans come from the Texas engine; another state's from its researched profile, data/practices/XX.json,
     loaded the first time its Practices tab is drawn (js/practices.js planState). A state without a profile gets a
     note pointing to the national NRCS standards and the state's Field Office Technical Guide. */
  function renderPractices() {
    if (!WG.practices) return;
    const ss = state.siteState, tx = !ss || ss.code === "TX";
    const pf = tx ? null : WG.practices.profile(ss.code);
    if (pf === undefined) WG.practices.loadProfile(ss.code, ASSET_V).then(() => { if (state.siteState === ss) renderPractices(); });
    const none = !tx && !pf;
    renderOvPractice(pf, none);
    $("#tab-practices").classList.toggle("elsewhere", none);
    $("#practicesElsewhere").hidden = !none;
    if (none) {
      const A = (h, t) => `<a href="${h}" target="_blank" rel="noopener">${t}</a>`;
      $("#practicesElsewhere").innerHTML = pf === undefined
        ? `<div class="card-h"><h3>Control practices in ${esc(ss.name)}</h3></div><p>Loading ${esc(ss.name)}'s practice guidance…</p>`
        : `<div class="card-h"><h3>Control practices in ${esc(ss.name)}</h3></div>
        <p>${esc(ss.name)}'s practice guidance could not be loaded.</p>
        <p>The NRCS ${A("https://www.nrcs.usda.gov/resources/guides-and-instructions/conservation-practice-standards", "national Conservation Practice Standards")} give each practice's purpose and criteria, and ${esc(ss.name)}'s own version, with its seeding lists, rates and dates, is in the state's ${A("https://efotg.sc.egov.usda.gov/", "Field Office Technical Guide (eFOTG)")}. Your NRCS field office or county extension office can help choose them.</p>`;
      return;
    }
    WG.practices.render({
      grid: $("#luGrid"), qWrap: $("#luQuestions"), qBox: $("#qBox"), plan: $("#planBox"), suggestTag: $("#lcSuggest"),
      state, surface: currentSurface(), risk: riskModel(), profile: pf, onChange: () => renderPractices(),
    });
  }
  /* The Overview's Current land use row (At a glance): the land use chosen on the Practices tab with its answers in a
     few words (js/practices.js summary), else what the land cover map shows here. Drawn with the Practices tab, so it
     follows each choice and answer and each new location; while a state's practice guidance loads, it waits. */
  /* With no land use chosen and the land cover on the map at a year chosen on its time slider (Annual NLCD), the row
     gives that year's class here instead (js/landcover.js annual.at), read once a location and year; it follows the
     year and the layer ("wg-mapdate") once they rest. */
  let ovLast = null;
  const lcYears = new Map(); // token|year -> { y, v: undefined while read, the class code or null, or an Error }
  function lcYear() {
    const y = WG.landcover && soilLayers.nlcd.on ? WG.landcover.annual.year() : null;
    if (y === null || y === undefined || !state.site) return null;
    const k = `${state.token}|${y}`;
    if (!lcYears.has(k)) {
      const o = { y, v: undefined };
      lcYears.set(k, o);
      while (lcYears.size > 40) lcYears.delete(lcYears.keys().next().value);
      WG.landcover.annual.at(state.site.lat, state.site.lon, y).then(c => { o.v = c; }, e => { o.v = e instanceof Error ? e : new Error(String(e)); }).then(() => { if (ovLast) renderOvPractice(...ovLast); });
    }
    return lcYears.get(k);
  }
  document.addEventListener("wg-mapdate", U.rested(() => { if (state.site && ovLast) renderOvPractice(...ovLast); }));
  function renderOvPractice(pf, none) {
    if (!state.site) return;
    ovLast = [pf, none];
    const s = none ? null : WG.practices.summary(state, pf), lc = state.nlcd, ly = s ? null : lcYear();
    const lcName = c => (WG.landcover.CLASSES.find(z => z[0] === c) || [])[1], go = "Choose your land use on the Practices tab (→) for a control plan.";
    if (none && pf === undefined) ovRow("lu");
    else if (s) ovRow("lu", ovVal(esc(s.name)), ovSide(s.answers.join(" · ") || "your choice"), `Chosen on the Practices tab: ${[s.name, ...s.answers].join(" · ")}`);
    else if (ly) {
      if (ly.v === undefined) ovRow("lu");
      else if (ly.v instanceof Error) ovRow("lu", "—", ovSide(`land cover of ${ly.y}: could not be read`), `The land cover map of ${ly.y} could not be read here: ${ly.v.message}`);
      else if (ly.v === null) ovRow("lu", "—", ovSide(`land cover of ${ly.y}: no class here`), go);
      else ovRow("lu", ovVal(esc(lcName(ly.v) || "")), ovSide(`land cover map of ${ly.y}`), `What the land cover map of ${ly.y} (Annual NLCD) shows at this point. ${go}`);
    } else if (!lc) ovRow("lu");
    else if (lc.name) ovRow("lu", ovVal(esc(lc.name)), ovSide(`land cover map, ${lc.src === "io" ? "Sentinel-2" : "NLCD 2021"}`), `What the land cover map shows at this point. ${go}`);
    else ovRow("lu", "—", ovSide(lc.src ? "no land cover class here" : "land cover could not be read"), go);
  }

  /* A change in the units table redraws every view that shows numbers. */
  UN.on(() => {
    $("#unitSel").value = UN.sym("wind");
    renderLegend(); buildLayerSheet();
    $("#thrVal").textContent = thrTxt(state.thr);
    thrInfo();
    if (!state.site) {
      bareUrl(); // keep ?units= in the address in step with the choice, so a reload does not bring an old one back
      return;
    }
    renderHeader(); renderStats(); renderRisk(); renderWegTable(currentSurface());
    if (state.wind && !state.wind.error) renderWind();
    renderSoilSummary(); renderSoilDetail(); renderPractices();
    const tab = $(".tabs button.active"); // a weather tab on show is drawn again in the new units, from the data read for this location
    if (tab && WG.weather.RENDER[wx(tab.dataset.tab)]) WG.weather.show(wx(tab.dataset.tab), $("#tab-" + wx(tab.dataset.tab)));
    const { lat, lon } = state.site;
    try { history.replaceState(null, "", `?lat=${lat.toFixed(5)}&lon=${lon.toFixed(5)}${windQ()}${UN.query()}${KEEP_Q}`); } catch (e) { /* file:// */ }
  });
  $("#unitSel").value = UN.sym("wind");
  $("#thrVal").textContent = thrTxt(state.thr);
  thrInfo();

  /* first paint: the states in the link; else the state of the location in it (an older link); else the states last
     chosen on this device; else Texas */
  buildLayerSheet();
  (async () => {
    const params = START_Q, lat = +params.get("lat"), lon = +params.get("lon"), has = params.get("lat") && params.get("lon");
    let codes = (params.get("states") || "").split(",").filter(Boolean);
    if (!codes.length && has) { const rec = await findState(lat, lon); if (rec) codes = [rec.code]; }
    if (!codes.length) { try { codes = (localStorage.getItem("fg.states") || "").split(",").filter(Boolean); } catch (e) { /* storage off */ } }
    try {
      await setRegion(codes.length ? codes : ["TX"], has ? { at: [lat, lon] } : {});
      if (has) {
        if (!stateAt(lat, lon) && region.codes.length) await ensureState(lat, lon);
        if (stateAt(lat, lon)) selectSite(lat, lon, { zoom: 13 }); // on the link's tab (linkKeep); else ensureState's toast says why, and the link keeps the location (and its tab, for the first place chosen)
      }
    } finally { booted = true; if (!has) bareUrl(); } // the address names the theme shown (the bar's first, a link's, or Drought & weather for map=rain), the panel's tab when not the theme's first (linkTab) and the states, so a copied address opens on the same whatever the reader's order
  })();
})();
