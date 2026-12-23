/* Drought and weather: the map's Drought & weather theme, its live overlays (drought, rain, temperature), and the panel
   tabs it brings (Overview, History, Rain, Temperature, Forecast). Every source and formula here is listed in the
   Methods sheet (js/methods.js) and docs/METHODS.md §8. Loaded before app.js, which builds the map from WG.weather.layers
   and calls WG.weather.show when a tab is shown. */
WG.weather = (function () {
  const { $, esc, fmt, MONTHS } = WG.util;
  const UN = WG.units, Wd = WG.wind, TM = WG.timemap;
  const ok = v => v !== null && v !== undefined && Number.isFinite(v);

  /* ---------- themes ---------- */
  const ICON = {
    erosion: `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9h11a3 3 0 1 0-3-3M3 14h15a3 3 0 1 1-3 3M3 19h7"/></svg>`,
    drought: `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="9" r="3.5"/><path d="M12 2v1.5M5 9H3.5M20.5 9H19M6.8 3.8l1 1M17.2 3.8l-1 1M3 21h18M6 17.5l2.5 2M11 16.5l1 2.5M16 17.5l-1.5 2"/></svg>`,
  };
  const THEMES = [
    { key: "erosion", name: "Wind erosion", short: "Erosion", title: "Wind erosion: bare-soil susceptibility, erodibility groups, wind climate and spring wind", icon: ICON.erosion,
      note: "Grids: 1 km images; spring wind 0.5° × 0.625°; climatic factor C by county or survey area." },
    /* Drought and the weather: the Drought Monitor, the drought indices and outlooks, and rain and temperature (radar, rain
       observed and forecast, forecast highs and lows, PRISM on a past date) in one theme. Its layers come in three groups
       (head: the first of each); the buttons under the Overview's headline open History, Rain, Temperature and Forecast. */
    { key: "drought", name: "Drought & weather", short: "Drought", title: "Drought and weather: the U.S. Drought Monitor, drought between years, rain, temperature and the forecast", icon: ICON.drought, layersTitle: "Drought, rain and temperature",
      note: "Grids: drought indices and PRISM 4 km; radar 1 km; rain observed about 4 km; forecast 2.5 km." },
  ];
  THEMES.forEach(t => { if (!t.layersNote) t.layersNote = ""; });

  /* ---------- live overlays ---------- */
  /* WMS overlays, each from the agency that makes it (methods: docs/METHODS.md §8). One is on the map at a time; the
     live ones are asked again every few minutes while shown, as their producers update them. */
  const NOAA = "https://mapservices.weather.noaa.gov/", NOWCOAST = "https://nowcoast.noaa.gov/geoserver/ows";
  const QPE = `${NOAA}raster/services/obs/rfc_qpe/MapServer/WMSServer`, QPF = `${NOAA}vector/services/precip/wpc_qpf/MapServer/WMSServer`;
  const NDFD = `${NOAA}raster/services/NDFD/NDFD_temp/MapServer/WMSServer`, DRO = `${NOAA}vector/services/outlooks/cpc_drought_outlk/MapServer/WMSServer`;
  const USDM = map => `https://ndmcgeodata.unl.edu/cgi-bin/mapserv.exe?map=/ms4w/apps/usdm/map/${map}.map`;
  const USDM_CREDIT = "The U.S. Drought Monitor is jointly produced by the National Drought Mitigation Center at the University of Nebraska-Lincoln, the U.S. Department of Agriculture, the National Oceanic and Atmospheric Administration and NASA. Map courtesy of NDMC, via https://droughtmonitor.unl.edu.";
  const legendImg = (url, layer) => `${url}${url.includes("?") ? "&" : "?"}service=WMS&version=1.3.0&request=GetLegendGraphic&sld_version=1.1.0&format=image/png&layer=${encodeURIComponent(layer)}`; // MapServer needs sld_version; the others accept it
  function wms(url, name, o = {}) {
    const l = L.tileLayer.wms(url, { layers: name, format: "image/png", transparent: true, pane: "thematic", maxZoom: 19, attribution: o.attribution, ...(o.params || {}) });
    if (o.refresh) setInterval(() => { if (l._map) l.setParams({ _t: Date.now() }); }, o.refresh * 60e3); // a fresh image while on the map
    return watched(l);
  }
  /* A map whose server is down (2026-12-22): when every tile of a load failed and none of an earlier one is left, the
     layer is marked (fgDown) and its legend says so, with a button that asks again (failNote); the first tile that comes
     takes the mark and the words away. A few failed tiles say nothing. Before, the map was blank with no word. */
  function watched(l) {
    let bad = 0;
    l.on("loading", () => { bad = 0; });
    l.on("tileload", e => { if (e.tile) e.tile.fgIn = true; if (l.fgDown) { l.fgDown = ""; failNote(l); } });
    l.on("tileerror", () => { bad++; });
    l.on("load", () => { if (bad && !tilesIn(l) && !l.fgDown) { l.fgDown = "tiles"; failNote(l); } });
    return l;
  }
  const tilesIn = l => Object.values(l._tiles || {}).some(t => t.el && t.el.fgIn && t.coords.z === l._tileZoom); // of the zoom on show: the last zoom's wait to be cleared
  const NWS_ATTR = "NOAA / National Weather Service";
  /* how each layer's classes are measured for the legend's % column (js/shares.js): the colours from the code's own
     tables (the Drought Monitor's classes), from the service's legend (ArcGIS legend JSON, GeoServer's JSON legend), or
     from the legend's own rows and scale; the image of the whole box from the same service as the map */
  const DRO_REST = `${NOAA}vector/rest/services/outlooks/cpc_drought_outlk/MapServer`, QPE_REST = `${NOAA}raster/rest/services/obs/rfc_qpe/MapServer`, QPF_REST = `${NOAA}vector/rest/services/precip/wpc_qpf/MapServer`;
  const DRO_NAMES = { persistence: "Drought persists", improvement: "Drought remains but improves", removal: "Drought removal likely", development: "Drought development likely", "no drought": "No drought" };
  // the area a drought map leaves uncoloured: normal or wet (no drought), but also no data (a week or a place the map does not cover)
  const DM_NONE = "Normal or wet / no data";
  const droShares = (name, id) => ({ id: `dro${id}`, wms: { url: DRO, layers: name }, legendJSON: { url: DRO_REST, id }, relabel: L => L.map(([c, l]) => [c, DRO_NAMES[l.toLowerCase()] || l]), none: DM_NONE });
  // QPE's legend gives ranges ("0.01 to 0.1", "Greater than or equal to 10"); its clear entry (under 0.01) is the uncoloured area
  const qpeShares = id => ({ id: `qpe${id}`, rest: { url: QPE_REST, id }, legendJSON: { url: QPE_REST, id }, none: "Under 0.01 in (not coloured)",
    relabel: L => L.map(([c, l]) => [c, l.replace(/^Greater than or equal to\s*/i, "≥ ").replace(/^Less than\s*/i, "< ").replace(/\s*\bto\b\s*/i, "–").replace(/\s+/g, " ")]) });
  // QPF's legend gives each class's lower limit ("20.00 (inches)", "0.01"): made into ranges, highest first as it lists them
  const qpfShares = (name, id) => ({ id: `qpf${id}`, wms: { url: QPF, layers: name }, legendJSON: { url: QPF_REST, id }, none: "No rain forecast",
    relabel: L => { const v = L.map(([c, l]) => [c, parseFloat(l)]).filter(([, x]) => Number.isFinite(x)).sort((a, b) => b[1] - a[1]); return v.map(([c, x], k) => [c, k ? `${x}–${v[k - 1][1]}` : `≥ ${x}`]); } });
  /* the radar's colours from nowCOAST's own legend (GeoServer's JSON legend), grouped by reflectivity; its faint lowest
     steps (drawn at 40% opacity) count as uncoloured, as on the map */
  const RADAR_BINS = [[20, "Under 20 dBZ: drizzle, light snow"], [35, "20–35 dBZ: light to moderate rain"], [50, "35–50 dBZ: heavy rain"], [65, "50–65 dBZ: very heavy rain, storms"], [Infinity, "65 dBZ and over: hail likely"]];
  let radarC = null;
  const radarClasses = () => (radarC = radarC || WG.util.fetchJSON(`${NOWCOAST}?service=WMS&version=1.3.0&request=GetLegendGraphic&format=application/json&layer=weather_radar:conus_base_reflectivity_mosaic`, {}, 20000).then(j => {
    const R = (((((((j.Legend || [])[0] || {}).rules || [])[0] || {}).symbolizers || [])[0] || {}).Raster || {}).colormap || {};
    const list = (R.entries || []).filter(e => +e.opacity >= 0.5).map(e => [+e.quantity, e.color]);
    if (!list.length) throw new Error("no colours in the radar's legend");
    return RADAR_BINS.map(([hi, label], k) => ({ label, colors: list.filter(([q]) => q < hi && q >= (k ? RADAR_BINS[k - 1][0] : -Infinity)).map(([, c]) => c) })).filter(b => b.colors.length);
  }).catch(e => { radarC = null; throw e; }));
  // the Drought Monitor's classes, D0 first as its own legend: the legend's rows too (its picture failed with its server, 2026-12-22)
  const dmClasses = () => DCLASS.slice().reverse().map(c => [c[3], `${c[0]} ${c[2]}`]);
  // the drawn frames of the past-date maps (js/timemap.js), images in Web Mercator rows
  const framesOf = l => () => l.getLayers().map(x => ({ url: x._url, bounds: x.getBounds() }));

  /* ---------- the date a layer shows ----------
     A layer of "this week", "the latest" or "now" gives the date or time it shows (dateOf: a string, or a promise of
     one), which the legend writes in brackets after its title, so a map saved or printed still says when it was. Each is
     read from the producer's own service in one small request, kept until the source's next update (fresh), so a legend
     drawn again and its note ask nothing twice. */
  const memo = new Map();
  const fresh = (key, min, f) => {
    const m = memo.get(key);
    if (m && Date.now() - m.t < min * 60e3) return m.p;
    const p = f();
    memo.set(key, { t: Date.now(), p });
    p.catch(() => { if ((memo.get(key) || {}).p === p) memo.delete(key); }); // a failed read is asked again next time
    return p;
  };
  // a time on the viewer's own clock, with its zone: "12 Nov 2026, 3 pm CST"; with to, a span: "12 Nov 2026, 6 pm – 13 Nov, 6 pm CST"
  const CLOCK = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
  function timeLabel(t, to) {
    const p = ms => { const o = {}; CLOCK.formatToParts(new Date(ms)).forEach(x => { o[x.type] = x.value; }); return { d: `${o.day} ${o.month}`, y: o.year, h: `${o.hour}${o.minute === "00" ? "" : `:${o.minute}`} ${(o.dayPeriod || "").toLowerCase()}`, z: o.timeZoneName }; };
    const a = p(t), b = to === undefined ? null : p(to);
    return b ? `${a.d} ${a.y}, ${a.h}${a.z === b.z ? "" : ` ${a.z}`} – ${b.d}${b.y === a.y ? "" : ` ${b.y}`}, ${b.h} ${b.z}` : `${a.d} ${a.y}, ${a.h} ${a.z}`;
  }
  const utc = s => (typeof s === "number" ? s : Date.parse(`${String(s).trim().replace(" ", "T")}Z`)); // the services' "2026-11-13 00:00:00" are UTC
  // a night by its evening and morning: "12–13 Nov 2026", "30 Nov – 1 Dec 2026"
  const night = d => { const [a, b] = [Wd.dayLabel(d - 1), Wd.dayLabel(d)].map(s => s.split(" ")); return a[2] !== b[2] ? `${a.join(" ")} – ${b.join(" ")}` : a[1] !== b[1] ? `${a[0]} ${a[1]} – ${b.join(" ")}` : `${a[0]}–${b.join(" ")}`; };
  // the first feature's fields in a layer of NOAA's map services, whose footprints hold the times their images show
  const restAt = (path, fields, min, where = "1=1") => fresh(`${path}|${fields}|${where}`, min, () => WG.util.fetchJSON(`${NOAA}${path}/query?where=${encodeURIComponent(where)}&outFields=${fields}&returnGeometry=false&f=json`, {}, 20000)
    .then(j => { const a = ((j.features || [])[0] || {}).attributes; if (!a) throw new Error(`no features in ${path}`); return a; }));
  /* the REST layer behind each WMS name (the services number the two the other way round): QPE's footprint gives its
     period's end, the QPF's polygons their 24 to 168 hours, NDFD's footprint its valid time, the drought outlooks' the
     month or day they run to and their issue date; the radar's time is the default of its time dimension */
  const qpeTo = fp => () => restAt(`raster/rest/services/obs/rfc_qpe/MapServer/${fp}`, "idp_issueddate", 30, "name like '%conus'").then(a => `to ${timeLabel(a.idp_issueddate)}`);
  const qpfSpan = id => () => restAt(`vector/rest/services/precip/wpc_qpf/MapServer/${id}`, "start_time,end_time", 60).then(a => timeLabel(utc(a.start_time), utc(a.end_time)));
  const ndfdDay = (fp, low) => () => restAt(`raster/rest/services/NDFD/NDFD_temp/MapServer/${fp}`, "idp_validtime", 30) // a high is valid at 00 UTC after its day, a low at 12 UTC after its night
    .then(a => (low ? `night of ${night(Math.floor(a.idp_validtime / 864e5))}` : Wd.dayLabel(Math.floor((a.idp_validtime - 432e5) / 864e5))));
  // the day an outlook runs to: its target is a month ("Dec 2026": its last day) or a day with no year ("January 31"), the year from its issue date; "" when not given so
  const droEnd = a => {
    const mo = /^([A-Za-z]{3,}) (\d{4})$/.exec(a.target || ""), q = mo ? MONTHS.findIndex(x => mo[1].startsWith(x)) : -1;
    if (q >= 0) return `to ${Wd.dayLabel(Date.UTC(+mo[2], q + 1, 0) / 864e5)}`;
    const [m, , y] = String(a.fcst_date).split("/").map(Number), t = /^([A-Za-z]+) (\d{1,2})$/.exec(a.target || ""), k = t ? MONTHS.findIndex(x => t[1].startsWith(x)) : -1;
    return k >= 0 && y ? `to ${Wd.dayLabel(Date.UTC(k < m - 1 ? y + 1 : y, k, +t[2]) / 864e5)}` : "";
  };
  const droTo = id => () => restAt(`vector/rest/services/outlooks/cpc_drought_outlk/MapServer/${id}`, "fcst_date,target", 360).then(a => {
    const [m, d, y] = String(a.fcst_date).split("/").map(Number);
    return `${droEnd(a) || a.target}, issued ${Wd.dayLabel(Date.UTC(y, m - 1, d) / 864e5)}`;
  });
  const radarAt = () => fresh("radar", 5, () => WG.util.fetchText(`${NOWCOAST.replace(/ows$/, "")}weather_radar/conus_base_reflectivity_mosaic/ows?service=WMS&version=1.3.0&request=GetCapabilities`, 20000)
    .then(t => { const m = /<Dimension name="time" default="([^"]+)"/.exec(t); if (!m) throw new Error("no time in the radar's capabilities"); return timeLabel(Date.parse(m[1])); }));

  const rain = (key, name, sub, url, layer, o = {}) => ({ key, name, sub, layer: wms(url, layer, { attribution: NWS_ATTR, ...o }), legend: { title: name, unit: "inches", img: legendImg(url, layer) }, ...o });
  // NDFD's colour ramp, 1 °F a step from -30 to 108 °F, read once from the service's own legend and drawn as a short scale
  let ramp = null;
  const legendJSON = () => WG.util.fetchJSON(`${NOAA}raster/rest/services/NDFD/NDFD_temp/MapServer/legend?f=json&for=${encodeURIComponent(location.origin)}`, {}, 30000); // the server echoes the origin in its CORS header, so each origin asks for its own copy
  const tempRamp = () => (ramp = ramp || legendJSON().catch(() => new Promise(r => setTimeout(r, 2000)).then(legendJSON)).then(async j => { // about 1.9 MB, once; a second try if the first fails
    const lg = j.layers.find(l => l.legend.length > 100).legend, cv = document.createElement("canvas"), cx = cv.getContext("2d", { willReadFrequently: true });
    const color = e => new Promise(res => { const im = new Image(); im.onload = () => { cv.width = im.width; cv.height = im.height; cx.drawImage(im, 0, 0); const p = cx.getImageData(im.width >> 1, im.height >> 1, 1, 1).data; res(`rgb(${p[0]},${p[1]},${p[2]})`); }; im.onerror = () => res(null); im.src = `data:${e.contentType};base64,${e.imageData}`; });
    const all = [];
    for (const e of lg) all.push({ f: +String(e.label).split(" - ").pop(), c: await color(e) }); // f: the step's upper end
    const has = all.filter(s => s.c), steps = has.filter(s => s.f % 5 === 0 && s.f >= -10 && s.f <= 110);
    return Object.assign(steps, { all: has });
  }).catch(e => { ramp = null; throw e; })); // asked again next time
  const temp = (key, name, sub, layer, fp, def) => ({ key, name, sub, def, layer: wms(NDFD, layer, { attribution: NWS_ATTR, refresh: 30 }), refresh: 30, dateOf: ndfdDay(fp, key[0] === "l"),
    // the classes: every 1 °F colour of the service's scale, cut at the legend's ticks (2026-12-23: cut from every fifth colour, as
    // the short scale is drawn, a class began about 2 °F too low, which a class shown alone on the map would show)
    shares: { id: `ndfd${layer}`, wms: { url: NDFD, layers: layer }, none: "No data", full: true,
      classes: it => tempRamp().then(({ all }) => WG.shares.bins({ scale: all.map(x => x.c), ticks: it.legend.ticks.map(([, t], i) => [all.findIndex(x => x.f > 20 * i) / all.length, t]) })) },
    note: "National Weather Service forecast (NDFD, 2.5 km), updated every 30 minutes. Day 1 is the next daytime high or night-time low.",
    legend: { title: name, unit: () => UN.sym("temp"), scale: [], ticks: [] },
    // ticks at 0, 20 ... 100 °F, each at its own place on the scale, written in the unit chosen when the legend is drawn
    // (made once until 2026-12-22, so after a change of unit the title said °F over numbers in °C)
    prep: async it => { const s = await tempRamp(), at = s.map((x, i) => [(i + 0.5) / s.length, x.f]).filter(([, f]) => f % 20 === 0 && f >= 0);
      it.legend.scale = s.map(x => x.c);
      Object.defineProperty(it.legend, "ticks", { configurable: true, enumerable: true, get: () => at.map(([p, f]) => [p, fmt(UN.conv("temp", (f - 32) / 1.8), 0)]) }); } });
  // the U.S. Drought Monitor: its week from the map's own title; a year ago and five years ago are the same week then
  let usdmWeek = null;
  const usdmDate = () => (usdmWeek = usdmWeek || WG.util.fetchText(`${USDM("usdm_current_wms")}&SERVICE=WMS&VERSION=1.3.0&REQUEST=GetCapabilities`, 20000).then(t => {
    const m = /Drought Monitor (\d\d)\/(\d\d)\/(\d{4})/.exec(t);
    if (!m) throw new Error("no date in the Drought Monitor's capabilities");
    return Date.UTC(+m[3], +m[1] - 1, +m[2]) / 864e5;
  }).catch(e => { usdmWeek = null; throw e; })); // a failed read is asked again next time
  const ymdStr = d => Wd.isoDay(d).replace(/-/g, "");
  const usdmLayer = (key, name, weeksBack, def) => {
    const layer = wms(USDM("usdm_current_wms"), "usdm_current", { attribution: "U.S. Drought Monitor (NDMC, USDA, NOAA)" });
    if (weeksBack) layer.on("add", () => usdmDate().then(d => { const w = ymdStr(d - weeksBack * 7); layer.setUrl(USDM(`usdm_${w}_wms`)); layer.setParams({ layers: `usdm${w}` }); }).catch(() => {}));
    return { key, name, def, layer, sub: weeksBack ? `the same week ${weeksBack === 52 ? "a year" : "five years"} before this week's map` : "this week's map, released Thursdays",
      note: `D0 abnormally dry, D1 moderate, D2 severe, D3 extreme, D4 exceptional drought. ${USDM_DATED} ${USDM_CREDIT}`,
      legend: { title: name, get rows() { return dmClasses(); } }, // a getter: DCLASS is defined further down
      down: "The Drought Monitor's map server is not answering.",
      dateOf: () => usdmDate().then(d => Wd.dayLabel(d - (weeksBack || 0) * 7)),
      // the week's own dated map (the same as usdm_current for this week; kept in the browser as a dated week);
      // kin: one map whatever the week, so a class shown alone (js/shares.js) stays from week to week (2026-12-23)
      shares: { id: key, kin: "usdm", tag: () => usdmDate().then(d => d - (weeksBack || 0) * 7), url: (b, W, H, t) => usdmMapUrl(+t, b, W, H), classes: dmClasses, none: DM_NONE } };
  };
  // the week chosen on the bar is in the past-week layer's name (usdm20261104); this week's until one is chosen
  const usdmPast = watched(TM.usdmLayer()), prismRain = TM.prismLayer("rain"), prismTemp = TM.prismLayer("temp");
  const pastWeek = () => { const m = /^usdm(\d{4})(\d\d)(\d\d)$/.exec(usdmPast.wmsParams.layers || ""); return m ? Date.UTC(+m[1], +m[2] - 1, +m[3]) / 864e5 : usdmDate(); };
  const USDM_DATED = "The date is the Tuesday the map is valid for; it comes out two days later.";
  /* the Drought & weather theme's layers: drought first (its default, this week's Monitor), then rain, then temperature;
     head starts each group in the Layers sheet, and app.js shows the group a tab is about (js/app.js showTab) */
  const RAIN = [
      { key: "radar", head: "Rain", name: "Radar now", sub: "NOAA MRMS reflectivity, every few minutes (nowCOAST)", opacity: 1.3, refresh: 5, dateOf: radarAt,
        layer: wms(NOWCOAST, "weather_radar:conus_base_reflectivity_mosaic", { attribution: "NOAA nowCOAST, MRMS", refresh: 5 }),
        note: "Radar reflectivity shows where rain, hail or snow is falling now, not how much has fallen. NOAA MRMS mosaic through nowCOAST, refreshed every 5 minutes here.",
        legend: { title: "Radar reflectivity", unit: "dBZ", img: legendImg(NOWCOAST, "weather_radar:conus_base_reflectivity_mosaic") },
        shares: { id: "radar", wms: { url: NOWCOAST, layers: "weather_radar:conus_base_reflectivity_mosaic" }, classes: radarClasses, none: "No echo: no rain or snow seen" } },
      rain("qpe24", "Rain, last 24 hours", "NWS River Forecast Centers: radar, gauges and satellite", QPE, "233", { refresh: 30, dateOf: qpeTo(27), shares: qpeShares(28), note: "Observed rain (QPE) from the NWS River Forecast Centers: radar corrected with rain gauges, about 4 km. Updated hourly." }),
      rain("qpe72", "Rain, last 3 days", "the same, 72 hours", QPE, "221", { refresh: 30, dateOf: qpeTo(39), shares: qpeShares(40), note: "Observed rain (QPE) from the NWS River Forecast Centers: radar corrected with rain gauges, about 4 km." }),
      rain("qpe7", "Rain, last 7 days", "the same, 7 days", QPE, "205", { refresh: 60, dateOf: qpeTo(55), shares: qpeShares(56), note: "Observed rain (QPE) from the NWS River Forecast Centers: radar corrected with rain gauges, about 4 km." }),
      rain("qpe30", "Rain, last 30 days", "the same, 30 days", QPE, "193", { refresh: 60, dateOf: qpeTo(67), shares: qpeShares(68), note: "Observed rain (QPE) from the NWS River Forecast Centers: radar corrected with rain gauges, about 4 km." }),
      rain("qpeytd", "Rain since 1 January", "the same, year to date", QPE, "165", { refresh: 60, dateOf: qpeTo(95), shares: qpeShares(96), note: "Observed rain (QPE) from the NWS River Forecast Centers: radar corrected with rain gauges, about 4 km." }),
      rain("qpf1", "Forecast rain, day 1", "NWS Weather Prediction Center, next 24 hours", QPF, "25", { refresh: 60, dateOf: qpfSpan(1), shares: qpfShares("25", 1), note: "NWS Weather Prediction Center quantitative precipitation forecast (QPF), issued twice a day." }),
      rain("qpf3", "Forecast rain, next 3 days", "the same, 72 hours", QPF, "17", { refresh: 60, dateOf: qpfSpan(9), shares: qpfShares("17", 9), note: "NWS Weather Prediction Center quantitative precipitation forecast (QPF), issued twice a day." }),
      rain("qpf7", "Forecast rain, next 7 days", "the same, 168 hours", QPF, "15", { refresh: 60, dateOf: qpfSpan(11), shares: qpfShares("15", 11), note: "NWS Weather Prediction Center quantitative precipitation forecast (QPF), issued twice a day." }),
      { key: "rainPast", name: "Rain on a past date", sub: "PRISM 4 km: any day, 7 days, month, year or period since 1981", opacity: 1.3, layer: prismRain, legend: TM.legends.rain,
        shares: { id: "prism-rain", frames: framesOf(prismRain), tag: () => TM.legends.rain.title, none: () => { const t = TM.legends.rain.ticks || []; return t.length ? `Under ${t[0][1]} ${UN.sym("precip")} (not coloured)` : "Under the first class (not coloured)"; } },
        note: `PRISM's 4 km rain (Oregon State University) read through ACIS and drawn here; a calendar day holds PRISM's next date, as in the Rain tab. Colours: ColorBrewer YlGnBu, classes by the frame's length. The bar on the map chooses the step and the date; the time slider at the map's foot steps through the frames, plays them and saves them as a GIF.` },
  ];
  const TEMP = [
      { ...temp("hi1", "Forecast high, day 1", "NWS National Digital Forecast Database, 2.5 km", "19", 126), head: "Temperature" },
      temp("lo1", "Forecast low, night 1", "the same, next night", "6", 139),
      temp("hi2", "Forecast high, day 2", "the same", "15", 130),
      temp("lo2", "Forecast low, night 2", "the same", "2", 143),
      temp("hi3", "Forecast high, day 3", "the same", "11", 134),
      { key: "tempPast", name: "Highs or lows on a past date", sub: "PRISM 4 km: any day, 7 days, month, year or period since 1981", opacity: 1.3, layer: prismTemp, legend: TM.legends.temp,
        shares: { id: "prism-temp", frames: framesOf(prismTemp), tag: () => TM.legends.temp.title, none: "No data", full: true },
        note: `PRISM's 4 km daily highs or lows (Oregon State University) read through ACIS and drawn here; over more than a day, their mean. A calendar day holds PRISM's next date, as in the Temperature tab. Colours: ColorBrewer RdBu.` },
  ];
  const layers = {
    drought: [
      { ...usdmLayer("usdm", "Drought Monitor, this week", 0, true), head: "Drought" },
      usdmLayer("usdm1", "Drought Monitor, a year ago", 52),
      usdmLayer("usdm5", "Drought Monitor, five years ago", 261),
      { key: "usdmPast", name: "Drought Monitor, a past week", sub: "any week since January 2000: on the time slider at the map's foot", layer: usdmPast,
        note: `D0 abnormally dry, D1 moderate, D2 severe, D3 extreme, D4 exceptional drought. ${USDM_DATED} ${USDM_CREDIT}`,
        legend: { title: "Drought Monitor, a past week", get rows() { return dmClasses(); } }, down: "The Drought Monitor's map server is not answering.", dateOf: () => TM.label("usdm").replace(/^Week of /, "") || null, // the week chosen on the time slider or the Drought tab's charts
        shares: { id: "usdmPast", kin: "usdm", tag: pastWeek, url: (b, W, H, t) => usdmMapUrl(+t, b, W, H), classes: dmClasses, none: DM_NONE } },
      { key: "dro1", name: "Drought outlook, this month", sub: "NOAA Climate Prediction Center", layer: wms(DRO, "5", { attribution: "NOAA CPC" }), dateOf: droTo(1),
        note: "Where drought is expected to persist, improve, end or develop by the end of the month: NOAA Climate Prediction Center's monthly drought outlook, issued on the month's last day.",
        legend: { title: "Monthly drought outlook", img: legendImg(DRO, "5") }, shares: droShares("5", 1) },
      { key: "dro3", name: "Drought outlook, this season", sub: "NOAA Climate Prediction Center, three months", layer: wms(DRO, "2", { attribution: "NOAA CPC" }), dateOf: droTo(4),
        note: "The same over the next three months: NOAA Climate Prediction Center's seasonal drought outlook, issued on the third Thursday of the month.",
        legend: { title: "Seasonal drought outlook", img: legendImg(DRO, "2") }, shares: droShares("2", 4) },
    ],
  };
  layers.drought.push(...RAIN, ...TEMP);


  /* ---------- legend ---------- */
  /* a live overlay's legend: colour rows, a continuous scale with ticks, or the producer's own legend image. Its title
     carries the date the layer shows (dateOf): at once when known, else as soon as it is read (a read already made
     answers before the page is painted); a layer that updates reads it again at its own interval while its legend is up. */
  // a date after a title, in brackets; a title that ends in its source's brackets takes it inside them: "(NWM, 12 Nov 2026, 2 pm CST)"
  const dated = (t, d) => (!d ? t : /\)$/.test(t) ? `${t.slice(0, -1)}, ${d})` : `${t} (${d})`);
  let dseq = 0, dateT = null; // the legend drawn last, and the timer that dates it again
  let legNow = null; // the live legend on show: its box, its item, and what dates it again (failNote)
  /* the words over a legend's note while its map's server is down (watched, above; GM_ITEM's when), and the button that
     asks for the tiles again. Its own paragraph, without the note's id, so that js/app.js's foldNotes leaves it in view */
  function failNote(l) {
    if (!legNow || legNow.it.layer !== l || !legNow.el.isConnected) return;
    const { el, it } = legNow, old = el.querySelector(":scope > .lnote.fail"), note = el.querySelector(":scope > .lnote-tg") || el.querySelector(":scope > .lnote:not(.fail)"); // over the note, and its button (js/app.js foldNotes)
    if (!l.fgDown) { if (old) { old.remove(); legNow.redate(); } return; }
    const says = l.fgDown !== "tiles" ? l.fgDown : it.down || `The map server of “${it.name}” is not answering.`;
    if (old) { if (old.dataset.says !== says) { old.dataset.says = says; old.firstChild.textContent = `${says} `; } return; }
    const p = document.createElement("p");
    p.className = "lnote fail"; p.style.display = "block"; // also in a legend shut to its title, as a phone's is at first
    p.setAttribute("role", "status"); p.dataset.says = says;
    p.innerHTML = `<span>${esc(says)} </span><button type="button" class="link" data-lyr-again>Try again</button>`;
    if (note) note.before(p); else el.append(p);
  }
  document.addEventListener("click", e => {
    if (!e.target.closest || !e.target.closest("[data-lyr-again]") || !legNow) return;
    e.preventDefault();
    WG.say("Asking for the map again");
    legNow.it.layer.redraw();
  });
  function legend(el, it, min, toggle) {
    const g = it.legend || {}, my = ++dseq;
    clearInterval(dateT);
    const dateNow = () => { try { return it.dateOf ? it.dateOf() : null; } catch (e) { console.warn("legend date", e); return null; } };
    const head = d => `${esc(dated(g.title || it.name, d))}${g.unit ? ` <small style="font-weight:400;color:#69716a">(${esc(typeof g.unit === "function" ? g.unit() : g.unit)})</small>` : ""}`;
    const put = d => Promise.resolve(d).then(t => { const s = el.querySelector("h5 > span"); if (my === dseq && it.on && t && s) s.innerHTML = head(t); }, () => {}); // not once another legend is drawn
    if (it.prep && !it.prepped) it.prepped = it.prep(it).then(() => { g.failed = false; if (it.on) legend(el, it, min, toggle); }, e => { console.warn("legend", e); it.prepped = null; g.failed = true; if (it.on) legend(el, it, min, toggle); });
    el.hidden = false;
    el.classList.toggle("min", min);
    const body = g.img ? `<div class="rows"><img src="${esc(g.img)}" alt="Legend: ${esc(it.name)}"></div>`
      : g.scale && !g.scale.length ? `<p class="lnote">${g.failed ? "The colour scale could not be read from the NWS map service; choose the layer again to retry." : "Reading the colour scale…"}</p>`
      : g.scale ? `<div class="rows"><div class="lscale">${g.scale.map(c => `<i style="background:${c}"></i>`).join("")}</div><div class="lticks">${g.ticks.map(([at, t]) => `<span style="left:${(100 * at).toFixed(1)}%">${esc(t)}</span>`).join("")}</div></div>`
        : `<div class="rows">${(g.rows || []).map(([c, l]) => `<div class="row"><i class="sw" style="background:${c}"></i>${esc(l)}</div>`).join("")}</div>`;
    const d0 = dateNow();
    el.innerHTML = `<h5><span>${head(typeof d0 === "string" ? d0 : null)}</span>
      <button id="legendMin">${min ? "show" : "hide"}</button></h5>${body}<p class="lnote" id="legendNote">${esc(it.note || "")}</p>`;
    $("#legendMin").onclick = toggle;
    if (d0 && typeof d0 !== "string") put(d0);
    legNow = { el, it, redate: () => { if (my === dseq) put(dateNow()); } };
    if (it.layer && it.layer.fgDown) failNote(it.layer);
    // a layer that updates: its date read again at its own interval, and its % column (a new image is measured anew)
    if (it.dateOf && it.refresh) dateT = setInterval(() => { if (!it.on) { clearInterval(dateT); return; } put(dateNow()); if (WG.shares && my === dseq) WG.shares.attach(el, it); }, it.refresh * 60e3);
    if (it.whenDown) it.whenDown().then(t => { const l = it.layer; if (t && my === dseq && !tilesIn(l)) { l.fgDown = t; failNote(l); } }).catch(() => {});
    if (it.when) it.when().then(t => { const n = $("#legendNote"); if (n && t && el.contains(n)) n.textContent = `${it.note || ""} ${t}`.trim(); }).catch(() => {});
    if (WG.shares) WG.shares.attach(el, it); // each class's % of the states or your boundary (js/shares.js)
  }

  /* ---------- the panel's tabs ---------- */
  const cache = new Map(); // token:what -> promise, so a tab shown again reads nothing twice for the same location
  const once = (what, f) => { const k = `${WG.state.token}:${what}`; if (!cache.has(k)) { const p = f().catch(e => { if (cache.get(k) === p) cache.delete(k); throw e; }); cache.set(k, p); } return cache.get(k); };
  // a read to be asked again at its next once(): the Soil moisture tab's ⟳ (js/soilmoisture.js fresh)
  const forget = what => { cache.delete(`${WG.state.token}:${what}`); };
  const DL = `<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10.5l5 5 5-5M5 20h14"/></svg>`;
  function card(id, title, height, fig) {
    const f = { own: true, title, file: fig.file, x: fig.x, sub: fig.sub, table: fig.table };
    if (WG.downloads) WG.downloads.addFig(id, f); else document.addEventListener("DOMContentLoaded", () => WG.downloads.addFig(id, f), { once: true }); // a link with a location draws the tab before downloads.js has loaded
    return `<div class="card"><div class="card-h"><h3>${esc(title)}</h3><button class="dl-btn" data-fig="${id}" title="Download this figure or its data" aria-label="Download ${esc(title)}">${DL}</button></div>
      <div class="chart-box" style="height:${height}px"><canvas id="${id}" role="img" aria-label="${esc(title)}"></canvas></div>${[].concat(fig.foot || []).filter(Boolean).map(f => `<p class="fine">${f}</p>`).join("")}</div>`;
  }
  /* after a chart is drawn (2026-12-22): until its own series (the first n datasets) has a value, its box says Reading…, or
     No data read once the reads have ended, in place of empty axes that read as no rain; label: the result in words on the
     canvas, for a screen reader, which found nothing in a chart; read: true when a chart with no bar is itself an answer (no
     week in a drought class) */
  const TABLE_TIP = "The download button gives the table.";
  function chartSay(id, { n = Infinity, ended = false, read = false, label = "" } = {}) {
    const cv = document.getElementById(id), box = cv && cv.closest(".chart-box"), ch = cv && window.Chart ? Chart.getChart(cv) : null;
    if (!box) return;
    const has = read || (!!ch && ch.data.datasets.slice(0, n).some(d => d.data.some(v => v !== null && v !== undefined)));
    let p = box.querySelector(":scope > .chart-wait");
    if (has && p) p.remove();
    if (!has) { if (!p) { p = document.createElement("p"); p.className = "chart-wait"; p.style.margin = "0"; box.append(p); } p.textContent = ended ? "No data read" : "Reading…"; }
    if (has && label) cv.setAttribute("aria-label", `${label} ${TABLE_TIP}`);
  }
  // °F or °C in one tap, on the heads of Highs and lows and The next seven days: the Units list's choice, so the whole app follows
  const tempUnit = () => `<div class="seg wx-tu" role="group" aria-label="Temperature unit">${["°F", "°C"].map(u => `<button type="button" data-wx-tu="${u}" class="${UN.sym("temp") === u ? "on" : ""}" aria-pressed="${UN.sym("temp") === u}">${u}</button>`).join("")}</div>`;
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("[data-wx-tu]"), sec = b && b.closest("section.tab"), u = b && b.dataset.wxTu;
    if (!b) return;
    UN.set("temp", u); // js/app.js then draws the tab again: the focus goes back to the button pressed
    setTimeout(() => { const x = sec && !sec.hidden && sec.querySelector(`[data-wx-tu="${u}"]`); if (x && !document.activeElement.closest("section.tab")) x.focus({ preventScroll: true }); }, 30);
  });
  const siteLine = () => { const s = WG.state; return `${s.place ? `${s.place} · ` : ""}${s.site.lat.toFixed(4)}, ${s.site.lon.toFixed(4)}`; };
  const wait = what => `<div class="card"><p class="fine"><span class="skeleton" style="width:60%"></span></p><p class="fine">Reading ${esc(what)}…</p></div>`;
  const RETRY = `<button type="button" class="wx-retry" data-wx-retry title="Reload this part" aria-label="Reload this part"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.3-5.7"/><path d="M20 4v5h-5"/></svg></button>`;
  const why = e => WG.util.why(e); // plain words for the card (js/util.js); the error itself is in the console
  const failed = (what, e) => `<div class="card"><p class="fine">Could not read ${esc(what)}: ${esc(why(e))}. ${RETRY}</p></div>`;
  /* Reload on a part that could not be read: its tab is drawn again for this location. What was read is kept (once() and
     the keep cache), so only the failed parts are asked again; the Soil maps tabs draw each other, so all four are redrawn. */
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("[data-wx-retry]"), sec = b && b.closest("section.tab");
    if (!sec || !WG.state.site) return;
    const id = sec.id.replace(/^tab-/, ""), name = id === "droughthist" ? "drought" : id; /* Drought's History is drawn with Drought */
    if (!RENDER[name]) return;
    e.preventDefault();
    WG.say("Reloading");
    (name.startsWith("soil") ? ["soiloverview", "soilmaps", "soilbasin", "soilmoist"] : [name]).forEach(n => { const s = document.getElementById(`tab-${n}`); if (s) s.dataset.key = ""; });
    show(name, document.getElementById(`tab-${name}`) || sec);
  });

  const RENDER = {}; // tab -> async (el, live) => void, below
  const C = WG.charts.C, Ch = WG.charts;
  const sum = a => a.reduce((s, x) => s + x, 0), mean = a => (a.length ? sum(a) / a.length : null);
  const dT = v => (ok(v) ? (UN.sym("temp") === "°F" ? v * 1.8 : v) : null); // a temperature difference in the chosen unit
  const pv = v => (ok(v) ? +UN.conv("precip", v).toFixed(UN.dp("precip") + 1) : null), tv = v => (ok(v) ? +UN.conv("temp", v).toFixed(1) : null);
  const mdays = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const ymd = d => { const x = new Date(d * 864e5); return [x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()]; };
  const axis = (text, extra = {}) => ({ title: { display: true, text }, ...extra });
  const xTime = { grid: { display: false }, ticks: { maxRotation: 0, autoSkipPadding: 14, maxTicksLimit: 8 } };

  /* ---------- rain and temperature at the point: PRISM daily through ACIS, over a chosen period ----------
     The Rain and Temperature tabs share one period: its dates, its steps (daily, weekly, monthly or yearly), the years its
     average is taken over (5, 10, 15 or 20 years before it, or any span) and the years it is compared with. PRISM's days
     are read a calendar year at a time (about 0.7 s a year from ACIS) and kept for the location, so a new choice reads only
     the years it adds; each part of the tab is drawn as soon as its years are in. The 1991-2020 normals are PRISM's monthly
     totals and means at the same 4 km cell, averaged (a WMO-style 30-year normal of the same series). ACIS reads PRISM's
     days as PRISM labels them; the daily series here, as in the model files, puts PRISM's date D+1 on calendar day D. */
  const ACIS = "https://data.rcc-acis.org/GridData", NORM = [1991, 2020], DAY0 = Wd.PRISM_DAY0;
  const HOT = (100 - 32) / 1.8, FROST = 0; // °C: the Temperature card's 100 °F days and freezing nights
  const normals = (lat, lon) => once("normals", async () => {
    const el = (name, reduce, units) => ({ name, interval: "mly", duration: "mly", reduce, units, prec: 2 });
    const body = { loc: `${lon.toFixed(5)},${lat.toFixed(5)}`, sdate: `${NORM[0]}-01`, edate: `${NORM[1]}-12`, grid: "21", elems: [el("pcpn", "sum", "mm"), el("maxt", "mean", "degreeC"), el("mint", "mean", "degreeC")] };
    const j = await WG.util.fetchJSON(ACIS, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, 90000);
    if (j.error) throw new Error(j.error);
    const acc = Array.from({ length: 12 }, () => ({ p: [], tx: [], tn: [] }));
    (j.data || []).forEach(([ym, p, tx, tn]) => { const a = acc[+ym.slice(5, 7) - 1]; [[a.p, p], [a.tx, tx], [a.tn, tn]].forEach(([arr, v]) => { if (ok(+v)) arr.push(+v); }); });
    if (acc.some(a => a.p.length < 25 || a.tx.length < 25)) throw new Error("PRISM has fewer than 25 of the 30 years at this point");
    return acc.map(a => ({ p: mean(a.p), tx: mean(a.tx), tn: mean(a.tn), n: a.p.length }));
  });
  /* the days at the point, one calendar year (to yesterday in the current one), from the source chosen on the Period
     card: PRISM through ACIS, or gridMET (University of Idaho, its rain and daily highs and lows, read as the model files
     read it). Both tabs and the comparisons use the one source; the normal stays PRISM's (gridMET publishes none). */
  const SRC = { prism: "PRISM (Oregon State University, through ACIS)", gridmet: "gridMET (University of Idaho)" };
  const SRC_SHORT = { prism: "PRISM", gridmet: "gridMET" };
  const yearData = (y, src) => once(`${src === "gridmet" ? "gy" : "py"}:${y}`, async () => {
    const { lat, lon } = WG.state.site, a = Wd.epochDay(y, 0, 1), b = Math.min(Wd.epochDay(y, 11, 31), Wd.today() - 1);
    const w = await Wd.dailyWeather(lat, lon, a, b, src, null, src === "gridmet" ? ["pr", "tmmx", "tmmn"] : true);
    return { a, prcp: w.prcp, tmax: w.tmax, tmin: w.tmin };
  });
  // a normal on each day: rain as the month's normal spread evenly over its days; temperature linear between mid-months
  const normalRain = (N, d) => { const [y, m] = ymd(d); return N[m].p / mdays(y, m); };
  function normalTemp(N, d, k) {
    const [y, m, day] = ymd(d), len = mdays(y, m), pos = day - 0.5, before = pos < len / 2; // the day's middle, in days into the month
    const o = before ? (m + 11) % 12 : (m + 1) % 12, oLen = mdays(before && m === 0 ? y - 1 : !before && m === 11 ? y + 1 : y, o);
    return N[m][k] + (N[o][k] - N[m][k]) * (Math.abs(pos - len / 2) / (len / 2 + oLen / 2));
  }
  const prismSource = () => (per.src === "gridmet"
    ? `gridMET daily at this 4 km cell (Abatzoglou 2013, University of Idaho; rain and the day's high and low), read directly from its server. Normals: PRISM's own monthly values at the cell, ${NORM[0]}–${NORM[1]}, averaged (gridMET publishes no normals): ${Wd.prismCredit()}.`
    : `PRISM daily at this 4 km cell, read through ACIS: ${Wd.prismCredit()}. Normals: PRISM's own monthly values at the cell, ${NORM[0]}–${NORM[1]}, averaged. The last six months are provisional.`);

  /* the period: dates, steps, average years, the normal, and the years to compare (each keeps its colour while shown) */
  const STEP_AUTO = [[120, "day"], [731, "week"], [3653, "month"], [Infinity, "year"]]; // daily to 120 days, weekly to 2 years, monthly to 10, then yearly
  const STEP_WORD = { day: ["Daily", "day"], week: ["Weekly", "week"], month: ["Monthly", "month"], year: ["Yearly", "year"] };
  const PRESETS = [["30", "Last 30 days"], ["90", "Last 90 days"], ["365", "Last 12 months"], ["ytd", "Since 1 January"], ["lastyear", "Last calendar year"], ["5y", "Last 5 years"], ["20y", "Last 20 years"], ["custom", "Chosen dates"]];
  const YEAR_COLORS = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#6250d6", "#e34948"]; // a validated categorical order, by slot
  const CHIPS = [["30", "30 days"], ["90", "90 days"], ["365", "12 months"], ["ytd", "Since 1 Jan"]]; // the usual periods, one tap each, over the answer (2026-12-22)
  // avgLine: whether a daily chart shows its average line, a jagged one, left out at first (a tap on it in the chart's key)
  const per = { preset: "90", avgLine: false, d0: null, d1: null, step: "auto", avg: "10", ay0: null, ay1: null, normal: true, years: null, slot: new Map(), cmp: "tmax", ver: 0,
    src: (() => { try { return localStorage.getItem("fg.wxsrc") === "gridmet" ? "gridmet" : "prism"; } catch (e) { return "prism"; } })() }; // the data source, kept on this device
  const lastFull = () => ymd(Wd.prismLast())[0] - 1; // the last whole year PRISM has
  function setPreset(p) {
    const L = Wd.prismLast(), [y, m, d] = ymd(L);
    per.preset = p;
    if (p === "custom") return;
    per.d1 = p === "lastyear" ? Wd.epochDay(y - 1, 11, 31) : L;
    per.d0 = p === "ytd" ? Wd.epochDay(y, 0, 1) : p === "lastyear" ? Wd.epochDay(y - 1, 0, 1) : p === "5y" ? Wd.epochDay(y - 5, m, d) + 1 : p === "20y" ? Wd.epochDay(y - 20, m, d) + 1 : L - +p + 1;
    per.d0 = Math.max(per.d0, DAY0);
  }
  const spanYears = (a, b) => { const out = []; for (let y = ymd(a)[0]; y <= ymd(b)[0]; y++) out.push(y); return out; };
  const stepOk = (s, len) => s === "auto" || (s === "day" ? len <= 1096 : s === "week" ? len >= 14 && len <= 5479 : s === "month" ? len >= 28 : ymd(per.d0)[0] !== ymd(per.d1)[0]);
  const stepOf = () => { const len = per.d1 - per.d0 + 1; return per.step !== "auto" && stepOk(per.step, len) ? per.step : STEP_AUTO.find(([n]) => len <= n)[1]; };
  // the average's years: the n whole years before the period starts, or the chosen span; none before 1981
  function avgYears() {
    if (per.avg === "0") return [];
    let a, b;
    if (per.avg === "custom") { a = per.ay0; b = per.ay1; } else { b = Math.min(ymd(per.d0)[0] - 1, lastFull()); a = b - +per.avg + 1; }
    const out = [];
    for (let y = Math.max(a, 1981); y <= Math.min(b, lastFull()); y++) out.push(y);
    return out;
  }
  function addYear(y) {
    if (per.years.includes(y) || per.years.length >= YEAR_COLORS.length) return;
    const used = new Set(per.years.map(x => per.slot.get(x)));
    per.slot.set(y, YEAR_COLORS.findIndex((_, k) => !used.has(k)));
    per.years.push(y);
  }
  // steps over days a..b: each day, 7-day steps from a, calendar months or calendar years (the ends may be part of one)
  function binsOf(a, b, s) {
    const out = [];
    if (s === "day") for (let d = a; d <= b; d++) out.push({ a: d, b: d });
    else if (s === "week") for (let d = a; d <= b; d += 7) out.push({ a: d, b: Math.min(d + 6, b) });
    else for (let d = a; d <= b;) { const [y, m] = ymd(d), e = Math.min(s === "month" ? Wd.epochDay(y, m + 1, 0) : Wd.epochDay(y, 11, 31), b); out.push({ a: d, b: e }); d = e + 1; }
    return out;
  }
  const short = d => { const [, m, dd] = ymd(d); return `${dd} ${MONTHS[m]}`; };
  const spanText = (a, b) => `${ymd(a)[0] === ymd(b)[0] ? short(a) : Wd.dayLabel(a)} to ${Wd.dayLabel(b)}`; // "21 Sep to 19 Dec 2026"
  function binLabel(bn, s, many) {
    const [y, m] = ymd(bn.a);
    return s === "year" ? `${y}` : s === "month" ? `${MONTHS[m]} ${y}` : `${short(bn.a)}${many ? ` ${y}` : ""}`;
  }
  // a step in words: a whole month or year by its name, else its first and last days
  function binText(bn, s) {
    const [y, m, d] = ymd(bn.a);
    if (bn.a === bn.b) return Wd.dayLabel(bn.a);
    if (s === "month" && d === 1 && bn.b === Wd.epochDay(y, m + 1, 0)) return `${MONTHS[m]} ${y}`;
    if (s === "year" && d === 1 && m === 0 && bn.b === Wd.epochDay(y, 11, 31)) return `${y}`;
    return `${Wd.dayLabel(bn.a)} – ${Wd.dayLabel(bn.b)}`;
  }
  // the days' values: Y holds each year read for the location; undefined: not read yet, null: missing
  const Y = new Map();
  let Ytok = null;
  const val = (k, d) => { const r = Y.get(ymd(d)[0]); if (!r) return undefined; const i = d - r.a; return i < r[k].length ? r[k][i] : null; };
  // the average of a calendar day over the years A (29 February from the leap years, or 28 February when there are none)
  function avgDay(A, k, d) {
    const [, m, dd] = ymd(d);
    const of = list => { let s = 0, n = 0; for (const y of list) { const x = val(k, Wd.epochDay(y, m, dd === 29 && m === 1 && mdays(y, 1) === 28 ? 28 : dd)); if (x === undefined) return undefined; if (ok(x)) { s += x; n++; } } return n ? s / n : null; };
    if (m === 1 && dd === 29) { const leap = A.filter(y => mdays(y, 1) === 29); return of(leap.length ? leap : A); }
    return of(A);
  }
  // a step's total (rain) or mean (temperature); null when more than a tenth of its days are missing
  function agg(f, bn, how) {
    let s = 0, n = 0;
    for (let d = bn.a; d <= bn.b; d++) { const v = f(d); if (v === undefined) return undefined; if (ok(v)) { s += v; n++; } }
    const len = bn.b - bn.a + 1;
    return !n || len - n > Math.floor(len / 10) ? null : how === "sum" ? s : s / n;
  }
  const cumul = arr => { let c = 0, gap = false; return arr.map(v => { if (gap || v === undefined) { gap = true; return undefined; } if (ok(v)) c += v; return c; }); }; // nothing after a step not read yet
  /* the comparison: the period's own calendar days in each chosen year (the window ending in that year), in daily or
     weekly steps; a period longer than a year compares calendar months instead */
  function cmpPlan() {
    const len = per.d1 - per.d0 + 1;
    if (len > 366) {
      const ref = 2001; // a common year: the months' days for the average and the normal
      return { months: true, x: MONTHS, bins: y => MONTHS.map((_, m) => ({ a: Wd.epochDay(y, m, 1), b: Wd.epochDay(y, m + 1, 0) })), base: MONTHS.map((_, m) => ({ a: Wd.epochDay(ref, m, 1), b: Wd.epochDay(ref, m + 1, 0) })), need: y => [y] };
    }
    const s = len <= 120 ? "day" : "week", [, m1, d1] = ymd(per.d1), off = binsOf(0, len - 1, s);
    const end = y => Wd.epochDay(y, m1, d1), start = y => end(y) - len + 1;
    return { months: false, step: s, x: off.map(o => short(per.d0 + o.a)), bins: y => off.map(o => ({ a: start(y) + o.a, b: start(y) + o.b })), base: off.map(o => ({ a: per.d0 + o.a, b: per.d0 + o.b })), need: y => spanYears(start(y), end(y)), win: `${short(per.d0)} – ${short(per.d1)}` };
  }
  const yearsNeeded = () => {
    const A = avgYears(), plan = cmpPlan(), L = Wd.prismLast(), want = [...spanYears(per.d0, per.d1), ...per.years.flatMap(plan.need), ...A];
    return [...new Set(want)].filter(y => y >= 1981 && Wd.epochDay(y, 0, 1) <= L);
  };

  /* the choices of the period, folded under the answer with what is chosen beside the title (2026-12-22: on a phone the
     rain total was 701 px down, under seven controls) */
  function periodCard() {
    const L = Wd.prismLast(), len = per.d1 - per.d0 + 1, s = stepOf(), A = avgYears(), lf = lastFull();
    const yearOpts = sel => { let o = ""; for (let y = lf; y >= 1981; y--) o += `<option ${y === sel ? "selected" : ""}>${y}</option>`; return o; };
    const steps = [["auto", `Follow the period (${STEP_WORD[STEP_AUTO.find(([n]) => len <= n)[1]][0].toLowerCase()})`], ["day", "Daily"], ["week", "Weekly"], ["month", "Monthly"], ["year", "Yearly"]].filter(([k]) => stepOk(k, len));
    const body = `<div class="form-grid">
        <label>Data<select id="wxSrc">${Object.entries(SRC).map(([k, n]) => `<option value="${k}" ${k === per.src ? "selected" : ""}>${n}</option>`).join("")}</select></label>
        <label>Show<select id="wxPreset">${PRESETS.map(([k, n]) => `<option value="${k}" ${k === per.preset ? "selected" : ""}>${n}</option>`).join("")}</select></label>
        <label>From<input type="date" id="wxFrom" min="${Wd.isoDay(DAY0)}" max="${Wd.isoDay(L)}" value="${Wd.isoDay(per.d0)}"></label>
        <label>To<input type="date" id="wxTo" min="${Wd.isoDay(DAY0)}" max="${Wd.isoDay(L)}" value="${Wd.isoDay(per.d1)}"></label>
        <label>Steps<select id="wxStep">${steps.map(([k, n]) => `<option value="${k}" ${k === per.step ? "selected" : ""}>${n}</option>`).join("")}</select></label>
        <label>Average over<select id="wxAvg">${[["5", "5 years"], ["10", "10 years"], ["15", "15 years"], ["20", "20 years"], ["custom", "Chosen years"], ["0", "No average"]].map(([k, n]) => `<option value="${k}" ${k === per.avg ? "selected" : ""}>${n}</option>`).join("")}</select></label>
        ${per.avg === "custom" ? `<label>Average from<select id="wxAy0">${yearOpts(per.ay0)}</select></label><label>Average to<select id="wxAy1">${yearOpts(per.ay1)}</select></label>` : ""}
        <label class="check"><input type="checkbox" id="wxNorm" ${per.normal ? "checked" : ""}>${NORM[0]}–${NORM[1]} normal${per.src === "gridmet" ? " (PRISM's)" : ""}</label>
      </div>
      <p class="fine" id="wxErr" role="alert" hidden></p>
      <p class="fine">${len} days, ${spanText(per.d0, per.d1)}. ${A.length ? `Average: ${avgSpan(A)}.` : per.avg === "0" ? "No average chosen." : "No whole years before this period in the record here (from 1981): choose the average's years."}</p>`;
    return WG.util.foldCard({ id: "wx-period", title: "Period, data and average", answer: `${len} days, ${STEP_WORD[s][0].toLowerCase()} steps · ${SRC_SHORT[per.src]} · ${A.length ? `average ${avgSpan(A)}` : "no average"}`, body });
  }
  const avgSpan = A => (A.length > 1 ? `${A[0]}–${A[A.length - 1]}` : `${A[0]}`);
  function cmpCard(kind) {
    const plan = cmpPlan(), L = Wd.prismLast();
    let opts = "";
    for (let y = ymd(L)[0]; y >= 1981; y--) if (!per.years.includes(y)) opts += `<option>${y}</option>`;
    return `<div class="card"><div class="card-h"><h3>Year against year</h3><span class="tag">${plan.months ? "months of each year" : esc(plan.win)}</span></div>
      <div class="form-grid"><label>Add a year<select id="wxAddYear" ${per.years.length >= YEAR_COLORS.length ? "disabled" : ""}><option value="">Choose…</option>${opts}</select></label>
        ${kind === "temp" ? `<label>Compare<select id="wxCmpVar"><option value="tmax" ${per.cmp === "tmax" ? "selected" : ""}>Highs</option><option value="tmin" ${per.cmp === "tmin" ? "selected" : ""}>Lows</option></select></label>` : ""}</div>
      <div class="chips" id="wxYears"></div></div>`;
  }
  // the chosen years as chips, each with its colour, its value over the window, and a cross to take it off
  function yearChips(box, stat) {
    const el = box.querySelector("#wxYears");
    if (!el) return;
    el.innerHTML = per.years.map(y => `<span class="chip"><i class="yr-sw" style="background:${YEAR_COLORS[per.slot.get(y)]}"></i>${y}${stat(y) ? ` · ${stat(y)}` : ""} <button class="link" data-cmp-drop="${y}" title="Take ${y} off the charts" aria-label="Take ${y} off the charts">✕</button></span>`).join("");
  }

  // one tab, Rain or Temperature: draws its cards at once, then fills them as PRISM's years and the normals come in
  async function periodTab(kind, el, live) {
    if (per.d0 === null) setPreset(per.preset);
    if (per.years === null) { per.years = []; [ymd(per.d1)[0], ymd(per.d1)[0] - 1].filter(y => y >= 1981).forEach(addYear); }
    if (per.ay0 === null) { per.ay1 = lastFull(); per.ay0 = Math.max(1981, per.ay1 - 9); }
    if (Ytok !== WG.state.token) { Y.clear(); Ytok = WG.state.token; }
    const mine = live; // false once the location, the units or the period change
    const q = sel => el.querySelector(sel); // the Rain and Temperature tabs hold the same ids: each looks in its own
    const s = stepOf(), B = binsOf(per.d0, per.d1, s), many = ymd(per.d0)[0] !== ymd(per.d1)[0], xs = B.map(b => binLabel(b, s, many && s !== "month" && s !== "year"));
    const plan = cmpPlan(), rain = kind === "rain", u = UN.sym(rain ? "precip" : "temp"), sub = `${siteLine()} · ${per.src === "gridmet" ? "gridMET" : "PRISM through ACIS"}`;
    const P = rain ? "rain" : "temperature";
    const span = spanText(per.d0, per.d1);
    el.innerHTML = `<div class="card" id="wxAns"><div class="card-h"><h3>${rain ? "Rain in the period" : "Highs and lows"} <small>${span}</small></h3><div class="card-tools">${rain ? "" : tempUnit()}<button type="button" class="btn small" id="wxMap" title="The time slider at the map's foot then steps or plays through the period">Show on the map</button></div></div>
        <div class="seg wx-chips" role="group" aria-label="Period">${CHIPS.map(([k, n]) => `<button type="button" data-wx-preset="${k}" class="${per.preset === k ? "on" : ""}" aria-pressed="${per.preset === k}">${n}</button>`).join("")}</div>
        <div class="wx-kv" id="wxKv"><p class="fine" style="grid-column:1/-1"><span class="skeleton" style="width:60%"></span> Reading ${SRC_SHORT[per.src]}'s daily ${P}…</p></div><p class="fine" id="wxProg"></p></div>
      ${periodCard()}
      ${card(`${kind}Steps`, rain ? `${STEP_WORD[s][0]} rain, against the average and normal` : `${STEP_WORD[s][0]} highs and lows, against the average and normal`, 240, { file: `${kind}_${s}`, x: "Date", sub, foot: `Click a ${STEP_WORD[s][1]} to see it on the map.${s === "day" && avgYears().length ? " Tap the average in the key to add its line." : ""}` })}
      ${rain ? card("rainCum", "Running total over the period", 220, { file: "rain_running_total", x: "Date", sub }) : ""}
      ${cmpCard(kind)}
      ${card(`${kind}Cmp`, rain ? (plan.months ? "Monthly rain, year against year" : "Running total, year against year") : plan.months ? "Monthly means, year against year" : "Year against year", 240, { file: `${kind}_years`, x: plan.months ? "Month" : "Day", sub })}
      ${plan.months ? "" : card(`${kind}Months`, rain ? "Monthly rain in the chosen years" : "Monthly means in the chosen years", 230, { file: `${kind}_months`, x: "Month", sub, foot: "Click a month to see it on the map." })}
      <div class="wx-src"><p class="fine">${per.src === "gridmet" ? "gridMET 4 km (University of Idaho); normals are PRISM's." : "PRISM 4 km, through ACIS. The last six months are provisional."}</p>
        <details class="fp-more fp-fold"><summary>Source</summary><p class="fine">${esc(prismSource())} ${rain ? "The live map layers are NOAA's: see the legend and the Methods sheet." : ""}</p></details></div>`;
    TM.setPeriod(kind, per.d0, per.d1);

    // the controls: any change draws the tab again from the years already read, the focus kept on the control used
    const redo = () => {
      const a = document.activeElement, sel = a && el.contains(a) ? (a.id ? `#${a.id}` : a.dataset.wxPreset ? `[data-wx-preset="${a.dataset.wxPreset}"]` : "") : "";
      per.ver++; el.dataset.key = ""; show(kind, el);
      const b = sel && el.querySelector(sel);
      if (b && b.getClientRects().length) b.focus({ preventScroll: true });
    };
    const setSrc = k => { per.src = k === "gridmet" ? "gridmet" : "prism"; try { localStorage.setItem("fg.wxsrc", per.src); } catch (x) { /* storage off */ } Y.clear(); redo(); if (drRain) drRain(); }; // the Overview's 30 days follow the source
    q("#wxSrc").onchange = e => setSrc(e.target.value);
    q("#wxKv").onclick = e => { const b = e.target.closest("[data-wx-src]"); if (b) setSrc(b.dataset.wxSrc); };
    el.querySelectorAll("[data-wx-preset]").forEach(b => { b.onclick = () => { setPreset(b.dataset.wxPreset); redo(); }; });
    q("#wxPreset").onchange = e => { setPreset(e.target.value); if (e.target.value !== "custom") redo(); };
    const dates = () => {
      const a = q("#wxFrom").value, b = q("#wxTo").value;
      if (!a || !b || !q("#wxFrom").validity.valid || !q("#wxTo").validity.valid) return; // a date still being typed (0002-…) waits
      const d0 = Math.max(Wd.parseDay(a), DAY0), d1 = Math.min(Wd.parseDay(b), Wd.prismLast());
      if (d1 < d0) { q("#wxErr").textContent = "The first day must come before the last."; q("#wxErr").hidden = false; return; }
      Object.assign(per, { preset: "custom", d0, d1 });
      redo();
    };
    q("#wxFrom").onchange = dates; q("#wxTo").onchange = dates;
    q("#wxStep").onchange = e => { per.step = e.target.value; redo(); };
    q("#wxAvg").onchange = e => { per.avg = e.target.value; redo(); };
    if (q("#wxAy0")) { q("#wxAy0").onchange = e => { per.ay0 = +e.target.value; if (per.ay1 < per.ay0) per.ay1 = per.ay0; redo(); }; q("#wxAy1").onchange = e => { per.ay1 = +e.target.value; if (per.ay0 > per.ay1) per.ay0 = per.ay1; redo(); }; }
    q("#wxNorm").onchange = e => { per.normal = e.target.checked; redo(); };
    q("#wxMap").onclick = () => TM.showRange(kind, per.d0, per.d1, rain ? null : per.cmp);
    q("#wxAddYear").onchange = e => { if (e.target.value) { addYear(+e.target.value); redo(); } };
    if (q("#wxCmpVar")) q("#wxCmpVar").onchange = e => { per.cmp = e.target.value; redo(); };
    el.querySelector("#wxYears").addEventListener("click", e => { const b = e.target.closest("[data-cmp-drop]"); if (b) { per.years = per.years.filter(y => y !== +b.dataset.cmpDrop); per.slot.delete(+b.dataset.cmpDrop); redo(); } });

    let N = null, nErr = null, t = null, ended = false; // ended: every year asked for has come or failed
    const failed = [], need = yearsNeeded(), inPer = spanYears(per.d0, per.d1), down = () => failed.some(y => inPer.includes(y));
    // a year of the period that did not come: said in the tiles' place, with the other source one tap away (2026-12-22: "Reading…" stood there for good)
    const sayDown = () => { const o = per.src === "gridmet" ? "prism" : "gridmet"; q("#wxKv").innerHTML = `<p class="fine" style="grid-column:1/-1">${SRC_SHORT[per.src]} is not answering. ${RETRY} <button type="button" class="link" data-wx-src="${o}">Use ${SRC_SHORT[o]} instead</button></p>`; };
    const draw = () => { if (!mine()) return; try { (rain ? drawRain : drawTemp)(); } catch (e) { console.warn(kind, e); } };
    const later = () => { if (!t) t = setTimeout(() => { t = null; draw(); }, 120); };
    const pick = (els, f) => { if (els && els.length) f(els[0]); };
    const onStep = (e, els) => pick(els, x => { const bn = B[x.index]; TM.showRange(kind, bn.a, bn.b, rain ? null : per.cmp); });
    const plain = (title, extra = {}) => ({ maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false }, plugins: { legend: { position: "bottom" }, ...extra.plugins }, scales: { x: { ...xTime, ...(extra.x || {}) }, y: axis(title, extra.y || {}) }, ...(extra.onClick ? { onClick: extra.onClick } : {}) });
    const line = (label, data, color, o = {}) => ({ type: "line", label, data, borderColor: color, backgroundColor: color, pointRadius: o.points ? 2.5 : 0, borderWidth: o.w || 2, spanGaps: false, ...(o.dash ? { borderDash: o.dash } : {}), ...(o.avg ? { avgLine: true, hidden: !per.avgLine } : {}), order: 1 });
    // a tap on a daily chart's average in its key: the average's lines come or go together, and stay so when the chart is drawn or saved again
    const keyTap = (e, item, lg) => {
      const ch = lg.chart, d = ch.data.datasets[item.datasetIndex];
      if (!d || !d.avgLine) { Chart.defaults.plugins.legend.onClick.call(lg, e, item, lg); return; }
      per.avgLine = !per.avgLine;
      ch.data.datasets.forEach((x, i) => { if (x.avgLine) ch.setDatasetVisibility(i, per.avgLine); });
      ch.update();
    };
    const conv = rain ? pv : tv, cv = a => a.map(v => (v === undefined ? null : conv(v)));
    const progress = () => {
      const got = need.filter(y => Y.has(y)).length, p = q("#wxProg");
      if (!p) return;
      const left = need.length - got - failed.length, bad = failed.length > 3 ? `${failed.length} of ${need.length} years` : failed.slice().sort((a, b) => a - b).join(", ");
      p.innerHTML = esc(`${left > 0 ? `Reading ${SRC_SHORT[per.src]}: ${got} of ${need.length} years in. ` : ""}${failed.length ? `${SRC_SHORT[per.src]} gave no answer for ${bad}. ` : ""}${per.normal && nErr ? `The ${NORM[0]}–${NORM[1]} normal could not be read: ${why(nErr)}. ` : per.normal && !N ? "The normal is still loading (ACIS takes 10–20 s for its 30 years). " : ""}`)
        + ((failed.length || (per.normal && nErr)) && !down() ? RETRY : ""); // the tiles' own reload button asks these again too
    };
    const aLabel = A => `Average ${A[0]}–${A[A.length - 1]}`;
    const stepTitle = (it, bins) => binText(bins[it[0].dataIndex], s);
    // the months of the chosen years: the shared part of both tabs
    const monthsOf = (k, how) => y => MONTHS.map((_, m) => agg(d => val(k, d), { a: Wd.epochDay(y, m, 1), b: Math.min(Wd.epochDay(y, m + 1, 0), Wd.prismLast()) }, how));
    const refMonths = MONTHS.map((_, m) => ({ a: Wd.epochDay(2001, m, 1), b: Wd.epochDay(2001, m + 1, 0) }));
    // a click on a months chart: the year's bar under the pointer, or the year's point nearest to it (the average and normal are no year)
    const onMonth = (e, els) => {
      const at = (els || []).filter(x => x.datasetIndex < per.years.length), d = x => Math.hypot(x.element.x - e.x, x.element.y - e.y);
      const x = at.find(x => x.element.inRange && x.element.inRange(e.x, e.y)) || at.reduce((b, x) => (!b || d(x) < d(b) ? x : b), null);
      if (x) { const y = per.years[x.datasetIndex]; TM.showRange(kind, Wd.epochDay(y, x.index, 1), Wd.epochDay(y, x.index + 1, 0), rain ? null : per.cmp); }
    };

    function drawRain() {
      const A = avgYears(), aOk = A.length && A.every(y => Y.has(y)), nOk = per.normal && N;
      const act = B.map(b => agg(d => val("prcp", d), b, "sum")), avg = aOk ? B.map(b => agg(d => avgDay(A, "prcp", d), b, "sum")) : null, nor = nOk ? B.map(b => agg(d => normalRain(N, d), b, "sum")) : null;
      // the numbers
      const days = []; for (let d = per.d0; d <= per.d1; d++) days.push(d);
      const v = days.map(d => val("prcp", d)), have = v.every(x => x !== undefined), tot = sum(v.filter(ok));
      const aT = aOk ? sum(days.map(d => avgDay(A, "prcp", d)).filter(ok)) : null, nT = nOk ? sum(days.map(d => normalRain(N, d))) : null;
      if (have) {
        const wetDays = v.filter(x => ok(x) && x >= 2.5).length, wi = v.reduce((m, x, i) => (ok(x) && (m < 0 || x > v[m]) ? i : m), -1);
        const bi = s === "day" ? -1 : act.reduce((m, x, i) => (ok(x) && (m < 0 || x > act[m]) ? i : m), -1), miss = v.filter(x => !ok(x)).length;
        const pct = (x, w) => (ok(x) && x > 0 ? ` <span>${fmt((100 * tot) / x, 0)}% of ${w}</span>` : "");
        q("#wxKv").innerHTML = `<div><span>Total</span><b>${UN.fmt("precip", tot, UN.dp("precip"))}</b>${miss ? `<span>${miss} day${miss > 1 ? "s" : ""} missing</span>` : ""}</div>
          <div><span>${A.length ? aLabel(A) : "Average"}</span><b>${aOk ? UN.fmt("precip", aT, UN.dp("precip")) : A.length ? "…" : "—"}</b>${pct(aT, "average")}</div>
          ${per.normal ? `<div><span>Normal ${NORM[0]}–${NORM[1]}</span><b>${nOk ? UN.fmt("precip", nT, UN.dp("precip")) : nErr ? "—" : "…"}</b>${pct(nT, "normal")}</div>` : ""}
          <div><span>Days with ${UN.sym("precip") === "in" ? "0.1 in" : "2.5 mm"} or more</span><b>${wetDays}</b><span>of ${days.length}</span></div>
          <div><span>Wettest day</span><b>${wi < 0 ? "—" : UN.fmt("precip", v[wi], UN.dp("precip"))}</b><span>${wi < 0 ? "" : Wd.dayLabel(days[wi])}</span></div>
          ${bi >= 0 ? `<div><span>Wettest ${STEP_WORD[s][1]}</span><b>${UN.fmt("precip", act[bi], UN.dp("precip"))}</b><span>${esc(binText(B[bi], s))}</span></div>` : ""}`;
      } else if (down()) sayDown();
      const res = have ? `${UN.fmt("precip", tot, UN.dp("precip"))}${ok(nT) && nT > 0 ? `, ${fmt((100 * tot) / nT, 0)}% of normal` : ok(aT) && aT > 0 ? `, ${fmt((100 * tot) / aT, 0)}% of average` : ""}` : "";
      Ch.draw("rainSteps", () => ({ data: { labels: xs, datasets: [
        { type: "bar", label: `Rain (${u})`, data: cv(act), backgroundColor: C.blue, borderRadius: 2, order: 2 },
        ...(avg ? [line(aLabel(A), cv(avg), C.orange, { dash: [5, 4], points: s !== "day", avg: s === "day" })] : []),
        ...(nor ? [line(`Normal ${NORM[0]}–${NORM[1]}`, cv(nor), C.muted, { dash: [2, 3], points: s !== "day", w: 1.75 })] : [])] },
        options: plain(`${u} a ${STEP_WORD[s][1]}`, { y: { beginAtZero: true }, onClick: onStep, plugins: { legend: { position: "bottom", onClick: keyTap }, tooltip: { callbacks: { title: it => stepTitle(it, B) } } } }) }));
      chartSay("rainSteps", { n: 1, ended, label: res && `${STEP_WORD[s][0]} rain, ${span}: ${res}.` });
      Ch.draw("rainCum", () => ({ data: { labels: xs, datasets: [
        line(`Rain, running total (${u})`, cv(cumul(act)), C.blue, { w: 2.25 }),
        ...(avg ? [line(aLabel(A), cv(cumul(avg)), C.orange, { dash: [5, 4] })] : []),
        ...(nor ? [line(`Normal ${NORM[0]}–${NORM[1]}`, cv(cumul(nor)), C.muted, { dash: [2, 3], w: 1.75 })] : [])] },
        options: plain(`${u}, total`, { y: { beginAtZero: true }, plugins: { tooltip: { callbacks: { title: it => `To ${Wd.dayLabel(B[it[0].dataIndex].b)}` } } } }) }));
      chartSay("rainCum", { n: 1, ended, label: res && `Rain, ${span}: ${res}.` });
      // year against year: running totals over the window (or monthly totals), the average and the normal the same way
      const ofYear = y => { const bs = plan.bins(y), L = Wd.prismLast(), r = bs.map(b => (b.a > L ? null : agg(d => val("prcp", d), { a: b.a, b: Math.min(b.b, L) }, "sum"))); return plan.months ? r : cumul(r).map((c, i) => (bs[i].a > L ? null : c)); };
      const base = f => (plan.months ? plan.base.map(b => agg(f, b, "sum")) : cumul(plan.base.map(b => agg(f, b, "sum"))));
      const aC = aOk ? base(d => avgDay(A, "prcp", d)) : null, nC = nOk ? base(d => normalRain(N, d)) : null;
      Ch.draw("rainCmp", () => ({ data: { labels: plan.x, datasets: [
        ...per.years.map(y => line(`${y}`, cv(ofYear(y)), YEAR_COLORS[per.slot.get(y)], { points: plan.months, w: y === ymd(per.d1)[0] ? 2.5 : 2 })),
        ...(aC ? [line(aLabel(A), cv(aC), C.ink, { dash: [5, 4], points: plan.months })] : []),
        ...(nC ? [line(`Normal ${NORM[0]}–${NORM[1]}`, cv(nC), C.muted, { dash: [2, 3], points: plan.months, w: 1.75 })] : [])] },
        options: plain(plan.months ? `${u} a month` : `${u}, total`, { y: { beginAtZero: true }, ...(plan.months ? { onClick: onMonth } : {}) }) }));
      const stat = y => { const r = plan.bins(y), a = r[0].a, b = Math.min(r[r.length - 1].b, Wd.prismLast()); if (b < a) return ""; const t = agg(d => val("prcp", d), { a, b }, "sum"); return ok(t) ? UN.fmt("precip", t, UN.dp("precip")) + (b < r[r.length - 1].b ? " so far" : "") : ""; };
      yearChips(el, stat);
      chartSay("rainCmp", { n: per.years.length, ended, label: `Rain year against year${plan.months ? ", by month" : `, ${plan.win}`}: ${per.years.map(y => `${y} ${stat(y) || "not read"}`).join(", ")}.` });
      if (!plan.months) {
        const aM = aOk ? refMonths.map(b => agg(d => avgDay(A, "prcp", d), b, "sum")) : null, nM = nOk ? N.map(x => x.p) : null;
        Ch.draw("rainMonths", () => ({ data: { labels: MONTHS, datasets: [
          ...per.years.map(y => ({ type: "bar", label: `${y}`, data: cv(monthsOf("prcp", "sum")(y)), backgroundColor: YEAR_COLORS[per.slot.get(y)], borderRadius: 2, order: 2 })),
          ...(aM ? [line(aLabel(A), cv(aM), C.ink, { dash: [5, 4], points: true })] : []),
          ...(nM ? [line(`Normal ${NORM[0]}–${NORM[1]}`, cv(nM), C.muted, { dash: [2, 3], points: true, w: 1.75 })] : [])] },
          options: plain(`${u} a month`, { y: { beginAtZero: true }, onClick: onMonth, x: { ticks: { maxRotation: 0 } } }) }));
        chartSay("rainMonths", { n: per.years.length, ended, label: `Rain by month in ${per.years.join(", ")}.` });
      }
      progress();
    }

    function drawTemp() {
      const A = avgYears(), aOk = A.length && A.every(y => Y.has(y)), nOk = per.normal && N;
      const ser = k => B.map(b => agg(d => val(k, d), b, "mean")), hi = ser("tmax"), lo = ser("tmin");
      const aS = k => (aOk ? B.map(b => agg(d => avgDay(A, k, d), b, "mean")) : null), nS = k => (nOk ? B.map(b => agg(d => normalTemp(N, d, k === "tmax" ? "tx" : "tn"), b, "mean")) : null);
      const days = []; for (let d = per.d0; d <= per.d1; d++) days.push(d);
      const tx = days.map(d => val("tmax", d)), tn = days.map(d => val("tmin", d));
      let res = ""; // the result in words, for the charts' labels
      if (tx.every(x => x !== undefined)) {
        const I = days.map((_, i) => i).filter(i => ok(tx[i]) && ok(tn[i])), mh = mean(I.map(i => tx[i])), ml = mean(I.map(i => tn[i]));
        const dep = (x, ref, w) => (ok(x) && ok(ref) ? ` <span>${x - ref >= 0 ? "+" : "−"}${fmt(Math.abs(dT(x - ref)), 1)} ${u} vs ${w}</span>` : "");
        const aH = aOk ? mean(I.map(i => avgDay(A, "tmax", days[i])).filter(ok)) : null, aL = aOk ? mean(I.map(i => avgDay(A, "tmin", days[i])).filter(ok)) : null;
        const nH = nOk ? mean(I.map(i => normalTemp(N, days[i], "tx"))) : null, nL = nOk ? mean(I.map(i => normalTemp(N, days[i], "tn"))) : null;
        const hot = I.reduce((m, i) => (m < 0 || tx[i] > tx[m] ? i : m), -1), cold = I.reduce((m, i) => (m < 0 || tn[i] < tn[m] ? i : m), -1);
        q("#wxKv").innerHTML = `<div><span>Mean high</span><b>${UN.fmt("temp", mh, 1)}</b>${dep(mh, aH, A.length ? `avg ${A[0]}–${A[A.length - 1]}` : "average")}${dep(mh, nH, "normal")}</div>
          <div><span>Mean low</span><b>${UN.fmt("temp", ml, 1)}</b>${dep(ml, aL, A.length ? `avg ${A[0]}–${A[A.length - 1]}` : "average")}${dep(ml, nL, "normal")}</div>
          <div><span>Hottest day</span><b>${hot < 0 ? "—" : UN.fmt("temp", tx[hot], 1)}</b><span>${hot < 0 ? "" : Wd.dayLabel(days[hot])}</span></div>
          <div><span>Coldest night</span><b>${cold < 0 ? "—" : UN.fmt("temp", tn[cold], 1)}</b><span>${cold < 0 ? "" : Wd.dayLabel(days[cold])}</span></div>
          <div><span>Days ≥ ${UN.fmt("temp", HOT, UN.sym("temp") === "°F" ? 0 : 1)} / nights ≤ ${UN.fmt("temp", FROST, 0)}</span><b>${tx.filter(v => ok(v) && v >= HOT).length} / ${tn.filter(v => ok(v) && v <= FROST).length}</b><span>of ${days.length} days</span></div>
          ${!aOk && A.length && !ended ? `<div><span>${aLabel(A)}</span><b>…</b><span>loading</span></div>` : ""}`;
        res = `mean high ${UN.fmt("temp", mh, 1)}, mean low ${UN.fmt("temp", ml, 1)}${hot < 0 ? "" : `, hottest day ${UN.fmt("temp", tx[hot], 1)}`}${cold < 0 ? "" : `, coldest night ${UN.fmt("temp", tn[cold], 1)}`}`;
      } else if (down()) sayDown();
      const ah = aS("tmax"), al = aS("tmin"), nh = nS("tmax"), nl = nS("tmin");
      Ch.draw("tempSteps", () => ({ data: { labels: xs, datasets: [
        line(`High (${u})`, cv(hi), C.red, { points: s !== "day" }), line(`Low (${u})`, cv(lo), C.blue, { points: s !== "day" }),
        ...(ah ? [line(`High, ${aLabel(A).toLowerCase()}`, cv(ah), "#e8a39d", { dash: [5, 4], avg: s === "day" }), line(`Low, ${aLabel(A).toLowerCase()}`, cv(al), "#9cc0dc", { dash: [5, 4], avg: s === "day" })] : []),
        ...(nh ? [line(`Normal high ${NORM[0]}–${NORM[1]}`, cv(nh), C.ink, { dash: [2, 3], w: 1.5 }), line(`Normal low ${NORM[0]}–${NORM[1]}`, cv(nl), C.muted, { dash: [2, 3], w: 1.5 })] : [])] },
        options: plain(u, { onClick: onStep, plugins: { legend: { position: "bottom", onClick: keyTap }, tooltip: { callbacks: { title: it => stepTitle(it, B) } } } }) }));
      chartSay("tempSteps", { n: 2, ended, label: res && `${STEP_WORD[s][0]} highs and lows, ${span}: ${res}.` });
      const k = per.cmp, word = k === "tmax" ? "high" : "low";
      const ofYear = y => plan.bins(y).map(b => (b.a > Wd.prismLast() ? null : agg(d => val(k, d), { a: b.a, b: Math.min(b.b, Wd.prismLast()) }, "mean")));
      const aC = aOk ? plan.base.map(b => agg(d => avgDay(A, k, d), b, "mean")) : null, nC = nOk ? plan.base.map(b => agg(d => normalTemp(N, d, k === "tmax" ? "tx" : "tn"), b, "mean")) : null;
      Ch.draw("tempCmp", () => ({ data: { labels: plan.x, datasets: [
        ...per.years.map(y => line(`${y} ${word}`, cv(ofYear(y)), YEAR_COLORS[per.slot.get(y)], { points: plan.months || plan.step === "week", w: y === ymd(per.d1)[0] ? 2.5 : 2 })),
        ...(aC ? [line(`${aLabel(A)} ${word}`, cv(aC), C.ink, { dash: [5, 4] })] : []),
        ...(nC ? [line(`Normal ${word} ${NORM[0]}–${NORM[1]}`, cv(nC), C.muted, { dash: [2, 3], w: 1.75 })] : [])] },
        options: plain(`mean ${word} (${u})`, plan.months ? { onClick: onMonth } : {}) }));
      const stat = y => { const r = plan.bins(y), a = r[0].a, b = Math.min(r[r.length - 1].b, Wd.prismLast()); if (b < a) return ""; const t = agg(d => val(k, d), { a, b }, "mean"); return ok(t) ? `${UN.fmt("temp", t, 1)} mean ${word}${b < r[r.length - 1].b ? " so far" : ""}` : ""; };
      yearChips(el, stat);
      chartSay("tempCmp", { n: per.years.length, ended, label: `Year against year${plan.months ? ", by month" : `, ${plan.win}`}: ${per.years.map(y => `${y} ${stat(y) || "not read"}`).join(", ")}.` });
      if (!plan.months) {
        const aM = aOk ? refMonths.map(b => agg(d => avgDay(A, k, d), b, "mean")) : null, nM = nOk ? N.map(x => (k === "tmax" ? x.tx : x.tn)) : null;
        Ch.draw("tempMonths", () => ({ data: { labels: MONTHS, datasets: [
          ...per.years.map(y => line(`${y} ${word}`, cv(monthsOf(k, "mean")(y)), YEAR_COLORS[per.slot.get(y)], { points: true })),
          ...(aM ? [line(`${aLabel(A)} ${word}`, cv(aM), C.ink, { dash: [5, 4], points: true })] : []),
          ...(nM ? [line(`Normal ${word} ${NORM[0]}–${NORM[1]}`, cv(nM), C.muted, { dash: [2, 3], points: true, w: 1.75 })] : [])] },
          options: plain(`mean ${word} (${u})`, { onClick: onMonth, x: { ticks: { maxRotation: 0 } } }) }));
        chartSay("tempMonths", { n: per.years.length, ended, label: `Mean ${word} by month in ${per.years.join(", ")}.` });
      }
      progress();
    }

    // the years this view needs, the period's first: each draws what it can as soon as it is in
    draw();
    if (per.normal) normals(WG.state.site.lat, WG.state.site.lon).then(x => { N = x; later(); }, e => { console.warn("normals", e); nErr = e; later(); });
    const tok = WG.state.token;
    const src = per.src; // a year read for one source is not kept once the other is chosen
    await WG.util.pool(need, 4, y => (!mine() ? null : yearData(y, src).then(r => { if (WG.state.token === tok && per.src === src) Y.set(y, r); later(); }, e => { console.warn(src, y, e); failed.push(y); later(); })));
    ended = true;
    if (mine()) draw();
  }
  RENDER.rain = (el, live) => periodTab("rain", el, live);
  RENDER.temp = (el, live) => periodTab("temp", el, live);

  /* ---------- the forecast: National Weather Service, and CPC's outlooks ----------
     api.weather.gov: points/{lat},{lon} (4 decimals; more gives a redirect) names the 2.5 km forecast cell; its
     forecast holds the 12-hour periods in words, and forecastGridData the numbers (mm, degC, %) as ISO 8601
     intervals ("start/PT6H"). An interval's amount is spread evenly over its hours and each hour put on the local day it
     starts in (the cell's own time zone). CPC's 6-10 and 8-14 day outlooks give the most likely tercile and its chance. */
  const NWS = "https://api.weather.gov", CPC = "https://mapservices.weather.noaa.gov/vector/rest/services/outlooks/";
  const NWS_H = { headers: { Accept: "application/geo+json" } };
  const nwsPoint = (lat, lon) => once("nwsPoint", () => WG.util.fetchJSON(`${NWS}/points/${lat.toFixed(4)},${lon.toFixed(4)}`, NWS_H, 20000));
  // the cell's two answers (P: the point's properties), read once for the Forecast tab and the Overview's week ahead (2026-12-23);
  // kept under the cell's own address, so that an answer asked for late is never taken for another place's
  const nwsRead = url => once(`nws:${url}`, () => WG.util.fetchJSON(url, NWS_H, 20000)), nwsForecast = P => nwsRead(P.forecast), nwsGrid = P => nwsRead(P.forecastGridData);
  const hours = dur => { const m = /P(?:(\d+)D)?T?(?:(\d+)H)?/.exec(dur) || []; return (+m[1] || 0) * 24 + (+m[2] || 0); };
  /* an interval series (values over "start/duration") as values per local day: sum (amounts), max or min. from (ms), for
     an amount: only what is still to come counts. The grid keeps the hours since midnight, so rain that had already
     fallen was given as forecast (2026-12-23); today stays in the answer, at 0 when all its hours are over */
  function perDay(series, tz, how, from = -Infinity) {
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }), out = new Map(), today = from > 0 ? day.format(new Date(from)) : "";
    (series && series.values || []).forEach(({ validTime, value }) => {
      if (!ok(value)) return;
      const [s, dur] = validTime.split("/"), t0 = Date.parse(s), h = Math.max(1, hours(dur));
      for (let k = 0; k < h; k++) {
        const t = t0 + k * 3600e3, d = day.format(new Date(t)), over = t + 3600e3 <= from;
        if (over && d !== today) continue;
        const v = over ? 0 : how === "sum" ? value / h : value, was = out.get(d);
        out.set(d, was === undefined ? v : how === "sum" ? was + v : how === "max" ? Math.max(was, v) : Math.min(was, v));
      }
    });
    return out;
  }
  const outlook = (product, layer, lat, lon) => WG.util.fetchJSON(`${CPC}${product}/MapServer/${layer}/query?${new URLSearchParams({ geometry: `${lon},${lat}`, geometryType: "esriGeometryPoint", inSR: "4326", spatialRel: "esriSpatialRelIntersects", outFields: "*", returnGeometry: "false", f: "json" })}`, {}, 20000)
    .then(j => (j.features && j.features[0] ? j.features[0].attributes : null));
  const CAT = { Above: "above normal", Below: "below normal", Normal: "near normal", EC: "equal chances" };
  const tercile = a => (a === undefined ? "could not be read" : !a ? "no outlook here" : a.cat === "EC" || !ok(+a.prob) ? "equal chances" : `${CAT[a.cat] || a.cat}, ${fmt(+a.prob, 0)}% chance or more`);
  // the four outlooks at the point: 6-10 days' temperature and rain, 8-14 days' the same; undefined where one could not be read
  const cpcHere = (lat, lon) => once("cpcOutlooks", () => Promise.all([["cpc_6_10_day_outlk", 0], ["cpc_6_10_day_outlk", 1], ["cpc_8_14_day_outlk", 0], ["cpc_8_14_day_outlk", 1]].map(([p, l]) => outlook(p, l, lat, lon).catch(e => { console.warn("CPC outlook", p, l, e); return undefined; }))));
  const fcWords = p => String(p.shortForecast || "").toLowerCase();
  const fcTemp = p => UN.num("temp", p.temperatureUnit === "F" ? (p.temperature - 32) / 1.8 : p.temperature, 0);
  /* the forecast's 12-hour periods as days, for the Forecast tab's rows and the Overview's seven columns, so that both say
     the same (2026-12-23): d the day's period and n the night's after it (either may be null), the day's date and name, the
     chance of rain by day (pd) and by night (pn), null where the service gives none, and what the chance is of (what) */
  function fcDays(periods) {
    const rows = [], pop = p => (p && p.probabilityOfPrecipitation && ok(p.probabilityOfPrecipitation.value) ? p.probabilityOfPrecipitation.value : null);
    periods.forEach(p => { const r = rows[rows.length - 1]; if (p.isDaytime) rows.push({ d: p, n: null }); else if (r && r.d && !r.n) r.n = p; else rows.push({ d: null, n: p }); });
    return rows.map(({ d, n }) => {
      const date = String((d || n).startTime).slice(0, 10), [y, m, dd] = date.split("-").map(Number); // the local day, as the service writes it
      const wd = long => new Date(Date.UTC(y, m - 1, dd)).toLocaleDateString("en-US", { weekday: long ? "long" : "short", timeZone: "UTC" });
      const both = `${d ? fcWords(d) : ""} ${n ? fcWords(n) : ""}`, snow = /snow|flurr/.test(both), wet = /rain|shower|drizzle|t-?storm|thunder/.test(both.replace(/snow showers?/g, "snow"));
      return { d, n, date, dd, wd, tonight: !d && /^(tonight|overnight)$/i.test(n.name || ""), pd: pop(d), pn: pop(n),
        what: /sleet|freezing|wintry|\bice\b/.test(both) ? "precipitation" : !snow ? "rain" : wet ? "rain or snow" : "snow" }; // the chance is of any of them
    });
  }
  /* the amount of rain still to come over the days D of fcDays, to the last of them the grid's series q (perDay) covers:
     { to: its day or "" when the grid gives none, amt: "0.45 in", "Under 0.01 in", or "" for none, what: rain, or rain and
     melted snow, maybe: nothing forecast, yet a day with a chance of 10% or more, which is not "no rain" } */
  function fcAmount(D, q) {
    const chance = x => Math.max(x.pd, x.pn), ds = [...new Set(D.map(x => x.date))].filter(d => ok(q.get(d)));
    const all = sum(ds.map(d => q.get(d))), what = D.some(x => chance(x) > 0 && x.what !== "rain") ? "rain and melted snow" : "rain", least = UN.sym("precip") === "in" ? 0.127 : 0.5; // mm: the least that does not round to nothing
    const to = ds.length ? ds[ds.length - 1].split("-").map(Number) : null;
    return { to: to ? `${new Date(Date.UTC(to[0], to[1] - 1, to[2])).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })} ${to[2]} ${MONTHS[to[1] - 1]}` : "", what, maybe: D.some(x => chance(x) >= 10),
      amt: !all ? "" : all < least ? `Under ${UN.fmt("precip", UN.sym("precip") === "in" ? 0.254 : 1, UN.dp("precip"))}` : UN.fmt("precip", all, UN.dp("precip")) };
  }
  /* the periods as one row a day, each day with the night after it (a forecast that starts at night: a row with its low
     only), in the service's own words, with the chance of rain and the day's wind, which decides spraying and blowing dust
     (2026-12-22: 14 rows for 7 days, and no wind though it is in the same answer) */
  function dayRows(periods) {
    const words = fcWords, T = fcTemp, cap1 = s => s.charAt(0).toUpperCase() + s.slice(1);
    const wind = p => {
      const m = /^(\d+)(?: to (\d+))? mph$/.exec(String(p.windSpeed || "").trim()), x = v => UN.num("wind", UN.fromUnit("wind", +v, "mph"), 0);
      const s = m ? `${x(m[1])}${m[2] ? `–${x(m[2])}` : ""} ${UN.sym("wind")}` : String(p.windSpeed || "");
      return s ? `${p.windDirection ? `${p.windDirection} ` : ""}${s}` : "";
    };
    return fcDays(periods).map(({ d, n, dd, wd, tonight, pd, pn, what }) => {
      const p = d || n, day = tonight ? n.name : `${wd()} ${dd}`;
      const w = [pd || pn ? `<b>${Math.max(pd, pn)}% ${what}</b>${d && pn > pd ? " at night" : ""}` : "", esc(wind(p))].filter(Boolean).join(" · ");
      const text = d && n ? (words(d) === words(n) ? cap1(words(d)) : `${cap1(words(d))}; night: ${words(n)}`) : `${cap1(words(p))}`;
      return `<div class="wx-day"><b>${esc(day)}</b><span>${esc(text)}${w ? `<span class="wx-w">${w}</span>` : ""}</span><b>${d && n ? `<span class="vh">high </span>${T(d)} / <span class="vh">low </span>${T(n)}` : d ? `high ${T(d)}` : `low ${T(n)}`} ${esc(UN.sym("temp"))}</b></div>`;
    }).join("");
  }

  RENDER.forecast = async (el, live) => {
    const { lat, lon } = WG.state.site;
    // three parts, each drawn when its own answer comes: the seven days in words (NWS forecast), CPC's outlooks, which need
    // no NWS answer at all, and the daily charts (NWS grid)
    const cardOf = (id, h, body) => `<div class="card" id="${id}"><div class="card-h"><h3>${h}</h3></div>${body}</div>`;
    const reading = what => `<p class="fine"><span class="skeleton" style="width:60%"></span></p><p class="fine">Reading ${esc(what)}…</p>`; // no card in a card
    el.innerHTML = `<div id="fcDays">${cardOf("fcDaysWait", "The next seven days", reading("the National Weather Service forecast"))}</div>
      <div id="fcOutl">${cardOf("fcOutlWait", "Outlooks beyond a week", reading("NOAA CPC's outlooks"))}</div>
      <div id="fcChart">${cardOf("fcChartWait", "Forecast highs, lows and rain by day", reading("the National Weather Service's forecast grid"))}</div>`;
    const put = (id, html) => { const x = el.querySelector(`#${id}`); if (x && live()) x.innerHTML = html; return !!x && live(); };
    const no = (id, h, what, e) => put(id, cardOf(`${id}X`, h, `<p class="fine">Could not read ${esc(what)}: ${esc(why(e))}. ${RETRY}</p>`));
    const u = UN.sym("temp"), up = UN.sym("precip");
    const outl = (t, a, b) => `<div><span>${t}${a && a.start_date ? ` (${new Date(a.start_date).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })}–${new Date(a.end_date).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" })})` : ""}</span><b class="txt">Temperature: ${esc(tercile(a))}</b><b class="txt">Rain and snow: ${esc(tercile(b))}</b>${a === undefined || b === undefined ? `<span>${RETRY}</span>` : ""}</div>`;
    const outlooks = cpcHere(lat, lon)
      .then(a => { if (live() && a.includes(undefined)) forget("cpcOutlooks"); return a; }) // one that did not come is asked again by its reload button (2026-12-22: it was kept as an answer)
      .then(([o610t, o610p, o814t, o814p]) => put("fcOutl", `<div class="card"><div class="card-h"><h3>Outlooks beyond a week</h3></div><div class="wx-kv">${outl("6–10 days", o610t, o610p)}${outl("8–14 days", o814t, o814p)}</div>
        <p class="fine">NOAA Climate Prediction Center: the most likely of the three categories (below, near or above normal) and its chance, at this point. “Equal chances” means none is favoured.</p></div>`));
    let P;
    try { P = (await nwsPoint(lat, lon)).properties; } catch (e) {
      no("fcChart", "Forecast highs, lows and rain by day", "the National Weather Service's forecast point", e); no("fcDays", "The next seven days", "the National Weather Service's forecast point", e);
      await outlooks; return;
    }
    if (!live()) return;
    const tz = P.timeZone;
    const days7 = nwsForecast(P).then(fc => {
      const rows = dayRows(fc.properties.periods || []);
      put("fcDays", `<div class="card"><div class="card-h"><h3>The next seven days <small>high / low</small></h3><div class="card-tools"><span class="tag">${esc(P.relativeLocation ? `${P.relativeLocation.properties.city}, ${P.relativeLocation.properties.state}` : "")}</span>${tempUnit()}</div></div><div class="wx-days">${rows}</div>
        <p class="fine">National Weather Service forecast for its 2.5 km cell ${esc(`${P.gridId} ${P.gridX},${P.gridY}`)} (office ${esc(P.cwa)}), updated ${new Date(fc.properties.updateTime || fc.properties.updated).toLocaleString("en-US", { timeZone: tz, dateStyle: "medium", timeStyle: "short" })}.</p></div>`);
    }, e => no("fcDays", "The next seven days", "the National Weather Service forecast", e));
    // the daily chart: highs and lows on one chart, rain on its own below (two quantities, two scales, two charts)
    const chart = nwsGrid(P).then(grid => {
      const g = grid.properties, q = perDay(g.quantitativePrecipitation, tz, "sum", Date.now()), hi = perDay(g.maxTemperature, tz, "max"), lo = perDay(g.minTemperature, tz, "min"), pop = perDay(g.probabilityOfPrecipitation, tz, "max");
      const days = [...new Set([...hi.keys(), ...lo.keys(), ...q.keys()])].sort().slice(0, 8);
      const labels = days.map(d => { const [y, m, dd] = d.split("-").map(Number); return `${new Date(Date.UTC(y, m - 1, dd)).toLocaleDateString("en-US", { weekday: "short", timeZone: "UTC" })} ${dd} ${MONTHS[m - 1]}`; });
      const tick = { maxRotation: 0, callback: v => String(labels[v] ?? "").replace(/ [A-Za-z]+$/, "") }; // "Wed 23"; the CSV keeps the month
      const tip = { callbacks: { afterBody: it => { const d = days[it[0].dataIndex]; return pop.has(d) ? `Chance of rain: up to ${fmt(pop.get(d), 0)}%` : ""; } } };
      const temps = () => ({ type: "line", data: { labels, datasets: [
        { label: `High (${u})`, data: days.map(d => tv(hi.get(d) ?? null)), borderColor: C.red, backgroundColor: C.red, pointRadius: 3, borderWidth: 2 },
        { label: `Low (${u})`, data: days.map(d => tv(lo.get(d) ?? null)), borderColor: C.blue, backgroundColor: C.blue, pointRadius: 3, borderWidth: 2 }] },
        options: { maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false }, plugins: { legend: { position: "bottom" }, tooltip: tip }, scales: { x: { grid: { display: false }, ticks: tick }, y: axis(u) } } });
      const rainB = () => ({ type: "bar", data: { labels, datasets: [{ label: `Rain (${up})`, data: days.map(d => pv(q.get(d) ?? null)), backgroundColor: C.blue, borderRadius: 2 }] },
        options: { maintainAspectRatio: false, animation: false, plugins: { legend: { display: false }, tooltip: tip }, scales: { x: { grid: { display: false }, ticks: tick }, y: axis(`${up} a day`, { beginAtZero: true, suggestedMax: pv(12.7) }) } } }); // to 0.5 in at least, so that a trace does not stand as tall as a storm
      const sub = `${siteLine()} · NWS ${P.gridId} ${P.gridX},${P.gridY}`;
      if (!put("fcChart", `${card("wxFcst", "Forecast highs and lows by day", 210, { file: "forecast_temperature", x: "Day", sub })}
        ${card("wxFcstRain", "Forecast rain by day", 170, { file: "forecast_rain", x: "Day", sub,
          foot: `Rain is the forecast amount (QPF), each 6-hour amount spread over its hours and summed by local day; today's is what is still to come, and the last day may be part of a day. Issued ${new Date(g.updateTime).toLocaleString("en-US", { timeZone: tz, dateStyle: "medium", timeStyle: "short" })}.` })}`)) return;
      Ch.draw("wxFcst", temps);
      Ch.draw("wxFcstRain", rainB);
      const span = labels.length ? `${labels[0]} to ${labels[labels.length - 1]}` : "", all = days.map(d => q.get(d)).filter(ok), hs = days.map(d => hi.get(d)).filter(ok), ls = days.map(d => lo.get(d)).filter(ok);
      chartSay("wxFcst", { ended: true, label: hs.length && ls.length ? `Forecast highs and lows, ${span}: highs ${UN.fmt("temp", Math.min(...hs), 0)} to ${UN.fmt("temp", Math.max(...hs), 0)}, lows ${UN.fmt("temp", Math.min(...ls), 0)} to ${UN.fmt("temp", Math.max(...ls), 0)}.` : "" });
      chartSay("wxFcstRain", { ended: true, label: `Forecast rain, ${span}: ${UN.fmt("precip", sum(all), UN.dp("precip"))} in all.` });
    }, e => { console.warn("NWS grid", e); no("fcChart", "Forecast highs, lows and rain by day", "the National Weather Service's forecast grid", e); });
    await Promise.all([outlooks, days7, chart]);
  };

  /* ---------- drought ----------
     This week: the U.S. Drought Monitor's class at the point (its WMS GetFeatureInfo) and NOAA CPC's drought outlooks.
     Between years: gridMET Drought (University of Idaho) at the 4 km cell, every 5 days since 1980, read over OPeNDAP as
     the app reads gridMET's weather: SPI and SPEI over several windows, and the Palmer Drought Severity Index. When its
     THREDDS server does not answer (js/wind.js keeps which server answered), the same NetCDF-4 files are read on the
     University's file server by byte ranges (js/h5range.js), only the chunks that hold the cell, when a page can read
     them (since mid-November 2026 the file server sends no CORS header: THREDDS alone then). The tab says which in a
     few words; docs/METHODS.md §8 has the rest. SPI and SPEI take the U.S. Drought Monitor's classes for them
     (droughtmonitor.unl.edu, Drought Classification); PDSI has none there, so it takes Palmer's own classes (PCLASS). */
  const MET = "https://thredds.northwestknowledge.net/thredds/dodsC/agg_met_", MDATA = "https://www.northwestknowledge.net/metdata/data/", DAY1900 = Date.UTC(1900, 0, 1) / 864e5;
  const DRI = [ // dataset, label, variable on THREDDS, USDM classes apply, variable in the file on the file server
    ["spei90d", "SPEI, 90 days", "spei", true, "spei"], ["spei30d", "SPEI, 30 days", "spei", true, "spei"], ["spei180d", "SPEI, 180 days", "spei", true, "spei"], ["spei1y", "SPEI, 1 year", "spei", true, "spei"], ["spei2y", "SPEI, 2 years", "spei", true, "spei"], ["spei5y", "SPEI, 5 years", "spei", true, "spei"],
    ["spi30d", "SPI, 30 days", "spi", true, "spi"], ["spi90d", "SPI, 90 days", "spi", true, "spi"], ["spi180d", "SPI, 180 days", "spi", true, "spi"], ["spi1y", "SPI, 1 year", "spi", true, "spi"], ["spi2y", "SPI, 2 years", "spi", true, "spi"],
    ["pdsi", "Palmer Drought Severity Index", "daily_mean_palmer_drought_severity_index", false, "pdsi"],
  ];
  // the Drought Monitor's classes for SPI and SPEI, and the colours of its maps
  // [class, SPI/SPEI upper bound, name, chart colour, the RGB NDMC's map images draw it in (read back from them)]
  const DCLASS = [["D4", -2.0, "Exceptional drought", "#730000", [115, 0, 0]], ["D3", -1.6, "Extreme drought", "#e60000", [230, 0, 0]], ["D2", -1.3, "Severe drought", "#ffaa00", [255, 170, 0]],
    ["D1", -0.8, "Moderate drought", "#fcd37f", [255, 211, 127]], ["D0", -0.5, "Abnormally dry", "#ffff00", [255, 255, 0]]];
  const dclass = v => (ok(v) ? DCLASS.find(c => v <= c[1] + 1e-9) || null : null);
  // Palmer's classes for the PDSI (Palmer 1965, with NOAA's "moist" for his "wet"): [upper bound, words]
  const PCLASS = [[-4, "extreme drought"], [-3, "severe drought"], [-2, "moderate drought"], [-1, "mild drought"], [-0.5, "incipient dry spell"], [0.49, "near normal"],
    [0.99, "incipient moist spell"], [1.99, "slightly moist"], [2.99, "moderately moist"], [3.99, "very moist"], [Infinity, "extremely moist"]];
  const pclass = v => (ok(v) ? PCLASS.find(c => v <= c[0] + 1e-9)[1] : "");
  /* THREDDS: the cell's values and dates in one OPeNDAP request after the variable's .dds and .das (head, kept an hour
     for each index), which get 3 s to start answering when the file server has passed its check in this visit (it is
     read instead), else 15 s (js/wind.js: THREDDS took up to 20 s and more to start on 21 Dec 2026). latest: only the
     last 73 steps (a year), for This week. */
  const metHead = ds => fresh(`head:${ds}`, 60, () => { const url = `${MET}${ds}_1979_CurrentYear_CONUS.nc`, ms = Wd.gridmetFilesUp() ? 3000 : 15000; return Promise.all([WG.util.fetchText(`${url}.dds`, 20000, ms), WG.util.fetchText(`${url}.das`, 20000, ms)]); });
  const metThredds = async (ds, v, j, i, latest) => {
    const url = `${MET}${ds}_1979_CurrentYear_CONUS.nc`, [dds, das] = await metHead(ds);
    const N = +((dds.match(/day = (\d+)\]/) || [])[1]);
    if (!(N > 0)) throw new Error(`no time axis in ${ds}`);
    const k0 = das.indexOf(`${v} {`), block = das.slice(k0, das.indexOf("}", k0)), att = (k, d) => { const m = block.match(new RegExp(`${k} (-?[\\d.eE+-]+);`)); return m ? +m[1] : d; };
    const scale = att("scale_factor", 1), add = att("add_offset", 0), fill = att("_FillValue", 32767), a = latest ? Math.max(0, N - 73) : 0, n = N - a;
    const txt = await WG.util.fetchText(`${url}.ascii?day[${a}:1:${N - 1}],${v}[${a}:1:${N - 1}][${j}:1:${j}][${i}:1:${i}]`, 60000);
    const vals = new Array(n).fill(null);
    for (const m of txt.matchAll(/^\[(\d+)\]\[0\], (-?\d+(?:\.\d+)?)/gm)) vals[+m[1]] = +m[2] === fill ? null : +(+m[2] * scale + add).toFixed(2);
    const dayLine = txt.split("\n").filter(l => (l.match(/,/g) || []).length > n / 2 && !/^\[/.test(l)).pop() || "";
    const days = dayLine.split(",").map(x => Math.round(+x) + DAY1900);
    if (days.length !== n) throw new Error(`could not read the dates of ${ds}`);
    return { days, vals, src: "thredds" };
  };
  /* the file server: the same NetCDF-4 file (6 to 7.5 GB) read in place by byte ranges, only the chunks that hold the
     cell, each 311 five-day steps of a 49 × 116 block: about 0.6 MB for SPI and SPEI, 1.9 MB for PDSI. The whole series
     is all of them (11 or 12 since 1980); latest: only the last, and the one before when the last holds no value here yet.
     Values as from THREDDS: raw × scale_factor + add_offset, the fill value missing. The dates are read with the values,
     not after them. The tab's reads go ahead of the wind analysis's on the same server, This week's ahead of the series
     (o.pri), and the files' layout is kept for later visits (o.keep). signal: stops the chunks' download. */
  const metFiles = (ds, v, j, i, latest, signal) => WG.h5range.withFile(`${MDATA}${ds}.nc`, async F => {
    const [day, x] = await Promise.all([F.dataset("day"), F.dataset(v)]), N = x.shape[0], A = x.attrs, T = x.chunk ? x.chunk[0] : N;
    if (x.rank !== 3 || x.shape[1] !== 585 || x.shape[2] !== 1386 || day.shape[0] !== N) throw new Error(`${ds}.nc is not laid out as gridMET's grid`);
    const att = (k, d) => (Number.isFinite(A[k]) ? A[k] : d), scale = att("scale_factor", 1), add = att("add_offset", 0), fill = att("_FillValue", 32767);
    for (let a = latest ? Math.floor((N - 1) / T) * T : 0; ; a = Math.max(0, a - T)) {
      const [raw, d] = await Promise.all([F.read(x, [a, j, i], [N - a, 1, 1]), F.read(day, [a], [N - a])]);
      if (!latest || !a || raw.some(r => r !== fill)) return { days: Array.from(d, t => Math.round(t) + DAY1900), vals: Array.from(raw, r => (r === fill ? null : +(r * scale + add).toFixed(2))), src: "files" };
    }
  }, { pri: latest ? 3 : 2, keep: true, signal });
  /* THREDDS or the file server, as gridMET's weather is read (js/wind.js: the server that answered last is kept in this
     browser, THREDDS's check gets 2.5 s before the file server is read instead, a read that fails goes to the other at
     once, and the file server only when this page can read it: since mid-November 2026 it sends no CORS header).
     A cell's answer is kept in this browser for 6 hours (util.js stash): gridMET Drought adds a step every 5 days, so a
     visit within hours of another at the same cell asks no server at all for it. */
  const CELL_MS = 6 * 36e5;
  const metRead = async (key, latest, onFiles) => {
    const [ds, , v, , fv] = DRI.find(x => x[0] === key), { lat, lon } = WG.state.site;
    const j = Math.round((49.4 - lat) * 24), i = Math.round((lon + 124.7666666333) * 24); // gridMET's 1/24° grid from 49.4 N, 124.767 W
    if (j < 0 || j > 584 || i < 0 || i > 1385) throw new Error("this point is outside gridMET (contiguous US only)");
    const ck = `${MDATA}${ds}.nc?fg-cell=${j},${i}${latest ? ",latest" : ""}`, kept = await WG.util.stashGet(ck, CELL_MS);
    if (kept && Array.isArray(kept.days) && kept.days.length && Array.isArray(kept.vals) && kept.vals.length === kept.days.length) return kept;
    const r = await Wd.gridmetRead(thredds => {
      if (thredds) return metThredds(ds, v, j, i, latest);
      if (onFiles) onFiles();
      return metFiles(ds, fv, j, i, latest);
    });
    WG.util.stashPut(ck, r);
    return r;
  };
  // each series once read (token:what, the last 40), so a past date's values can come from it (metOn)
  const metGot = new Map();
  const metKeep = (what, p) => { const k = `${WG.state.token}:${what}`; p.then(r => { metGot.delete(k); metGot.set(k, r); if (metGot.size > 40) metGot.delete(metGot.keys().next().value); }, () => {}); return p; };
  const metSeries = (key, onFiles) => metKeep(`dri:${key}`, once(`dri:${key}`, () => metRead(key, false, onFiles)));
  /* This week needs only the latest values, read on their own so that a row does not wait for a whole series: from the
     file server their chunk is the series' last, fetched once for both (js/h5range.js) */
  const metLatest = key => metKeep(`driL:${key}`, once(`driL:${key}`, () => metRead(key, true)));
  /* An index on a past day d at the point (the drought map's date): the 5-day step on or before d, with its own date.
     From a series already read when it holds that step (This week's latest steps, Between years' whole series), else
     the step alone: one value from THREDDS, or from the file server the chunk that holds it (311 steps of a block of
     cells: about 0.6 MB, 1.9 MB for PDSI), which js/h5range.js keeps for the visit, so the dates near it come at once.
     A step more than two months old no longer changes: kept in this browser for 15 days, the keep box's limit (a newer one for 6 hours). */
  const gmStepOf = d => { const y = yearOf(d), doy = d - Wd.epochDay(y, 0, 1) + 1, m = Math.floor(doy / 5) - 1; return m >= 0 ? (y - 1980) * 73 + Math.min(72, m) : (y - 1981) * 73 + 72; };
  function inSeries(S, d) {
    if (!S || !Array.isArray(S.days) || !S.days.length || d < S.days[0] || d > S.days[S.days.length - 1] + 10) return null;
    let n = S.days.length - 1;
    while (n > 0 && S.days[n] > d) n--;
    return { day: S.days[n], val: ok(S.vals[n]) ? S.vals[n] : null, src: S.src };
  }
  const metAtts = (das, v) => { const k0 = das.indexOf(`${v} {`), block = das.slice(k0, das.indexOf("}", k0)); return (k, d) => { const m = block.match(new RegExp(`${k} (-?[\\d.eE+-]+);`)); return m ? +m[1] : d; }; };
  async function stepThredds(ds, v, j, i, k) {
    const url = `${MET}${ds}_1979_CurrentYear_CONUS.nc`, [dds, das] = await metHead(ds), N = +((dds.match(/day = (\d+)\]/) || [])[1]);
    if (!(N > 0)) throw new Error(`no time axis in ${ds}`);
    const kk = Math.min(k, N - 1), att = metAtts(das, v);
    const txt = await WG.util.fetchText(`${url}.ascii?day[${kk}:1:${kk}],${v}[${kk}:1:${kk}][${j}:1:${j}][${i}:1:${i}]`, 30000);
    const x = /^\[0\]\[0\], (-?\d+(?:\.\d+)?)/m.exec(txt), d = /^day\[1\]\s*\n\s*(-?[\d.eE+]+)/m.exec(txt);
    if (!x || !d) throw new Error(`could not read ${ds} on that date`);
    return { day: Math.round(+d[1]) + DAY1900, val: +x[1] === att("_FillValue", 32767) ? null : +(+x[1] * att("scale_factor", 1) + att("add_offset", 0)).toFixed(2), src: "thredds" };
  }
  const stepFiles = (ds, fv, j, i, k) => WG.h5range.withFile(`${MDATA}${ds}.nc`, async F => {
    const [day, x] = await Promise.all([F.dataset("day"), F.dataset(fv)]), N = x.shape[0], A = x.attrs;
    if (x.rank !== 3 || x.shape[1] !== 585 || x.shape[2] !== 1386 || day.shape[0] !== N) throw new Error(`${ds}.nc is not laid out as gridMET's grid`);
    const att = (n, dflt) => (Number.isFinite(A[n]) ? A[n] : dflt), kk = Math.min(k, N - 1);
    const [raw, d] = await Promise.all([F.read(x, [kk, j, i], [1, 1, 1]), F.read(day, [kk], [1])]);
    return { day: Math.round(d[0]) + DAY1900, val: raw[0] === att("_FillValue", 32767) ? null : +(raw[0] * att("scale_factor", 1) + att("add_offset", 0)).toFixed(2), src: "files" };
  }, { pri: 3, keep: true });
  async function metStep(key, k, lat, lon) {
    const [ds, , v, , fv] = DRI.find(x => x[0] === key);
    const j = Math.round((49.4 - lat) * 24), i = Math.round((lon + 124.7666666333) * 24);
    if (j < 0 || j > 584 || i < 0 || i > 1385) throw new Error("this point is outside gridMET (contiguous US only)");
    const ck = `${MDATA}${ds}.nc?fg-cell=${j},${i},step=${k}`, kept = await WG.util.stashGet(ck, Wd.today() - gmStep(k) > 60 ? 15 * 864e5 : CELL_MS);
    if (kept && Number.isFinite(kept.day)) return kept;
    const r = await Wd.gridmetRead(thredds => (thredds ? stepThredds(ds, v, j, i, k) : stepFiles(ds, fv, j, i, k)));
    WG.util.stashPut(ck, r);
    return r;
  }
  const metOn = (key, d, lat, lon) => {
    const k = gmStepOf(d), t = WG.state.token;
    if (k < 0) return Promise.resolve(null);
    const got = inSeries(metGot.get(`${t}:driL:${key}`), d) || inSeries(metGot.get(`${t}:dri:${key}`), d);
    return got ? Promise.resolve(got) : once(`driAt:${key}:${k}`, () => metStep(key, k, lat, lon));
  };

  /* ---------- gridMET's drought indices as a map: any 5-day step since 1980 ----------
     The University of Idaho's THREDDS server draws each index's grid for a date (its WMS, ncWMS 1.x, TIME=; a CORS
     header on every answer). It is asked in 15 grey bands that fall on the classes' limits (COLORSCALERANGE and
     NUMCOLORBANDS; wetter than D0 transparent, drier than the bands red), and each tile is drawn again here in the
     Drought Monitor's colours, so the map, its legend and the panel's charts share one set of classes: SPI, SPEI and EDDI
     by the Monitor's SPI ranges (DCLASS; gridMET turns EDDI's sign so that below 0 is dry, as its own categories say),
     PDSI by gridMET's own PDSI categories (-1 to -5, which it aligns with the Monitor's). Its dates: days 5, 10 ... 365
     of each year (73 a year) from 5 January 1980, the latest from the index's OPeNDAP header. When THREDDS does not
     answer the map stays empty and its legend says so (the panel's charts then read the file server when the page can
     read it; it draws no maps). The time slider (js/timeslider.js) steps it through WG.tsAdapters; the legend's % column measures each date. */
  const GM_WMS = "https://thredds.northwestknowledge.net/thredds/wms/agg_met_", GM_DAY0 = Wd.epochDay(1980, 0, 5);
  const GMI = [["spei30d", "SPEI, 30 days"], ["spei90d", "SPEI, 90 days"], ["spei180d", "SPEI, 180 days"], ["spei1y", "SPEI, 1 year"], ["spei2y", "SPEI, 2 years"], ["spei5y", "SPEI, 5 years"],
    ["spi30d", "SPI, 30 days"], ["spi90d", "SPI, 90 days"], ["spi180d", "SPI, 180 days"], ["spi1y", "SPI, 1 year"], ["spi2y", "SPI, 2 years"],
    ["eddi14d", "EDDI, 14 days"], ["eddi30d", "EDDI, 30 days"], ["eddi90d", "EDDI, 90 days"], ["eddi180d", "EDDI, 180 days"], ["eddi1y", "EDDI, 1 year"], ["pdsi", "PDSI, Palmer index"]];
  const GM_N = 15, GM_GREY = [0, 17, 34, 51, 68, 85, 102, 119, 136, 153, 170, 187, 204, 221, 255]; // ncWMS's greyscale palette in 15 bands, as its legend and test images give it
  const gmVar = ds => (ds === "pdsi" ? "daily_mean_palmer_drought_severity_index" : ds.replace(/\d.*$/, ""));
  const gmLim = ds => (ds === "pdsi" ? [-5, -4, -3, -2, -1] : DCLASS.map(c => c[1])); // the upper limits of D4 ... D0
  // bands 0.1 wide from -1.995 (SPI, SPEI, EDDI) or a third from -5.995 (PDSI): values come in hundredths, so none sits on a band's edge and each band lies in one class
  const gmRange = ds => (ds === "pdsi" ? [-5.995, -0.995] : [-1.995, -0.495]);
  // each band's class (0 D4 ... 4 D0) by its middle value, and each grey's class through the nearest band's grey
  const gmLut = ds => {
    const [a, b] = gmRange(ds), lim = gmLim(ds), cls = GM_GREY.map((_, k) => lim.findIndex(l => a + ((k + 0.5) * (b - a)) / GM_N <= l + 1e-9)), lut = new Int8Array(256);
    for (let g = 0; g < 256; g++) { let k = 0; GM_GREY.forEach((x, j) => { if (Math.abs(x - g) < Math.abs(GM_GREY[k] - g)) k = j; }); lut[g] = cls[k]; }
    return { cls, lut };
  };
  const gmParams = ds => ({ layers: gmVar(ds), styles: "boxfill/greyscale", colorscalerange: gmRange(ds).join(","), numcolorbands: GM_N, abovemaxcolor: "transparent", belowmincolor: "0xFF0000" });
  const gmUrl = ds => `${GM_WMS}${ds}_1979_CurrentYear_CONUS.nc`;
  let gmKey = "spei90d", gmDay = null, gmLast = null, gmLut0 = gmLut(gmKey), gmLeg = null; // the index on the map, its date (null: the latest), the latest known, the legend drawn last
  // a tile: the grey image read (CORS) and drawn again in the classes' colours; a pixel under half opaque stays clear
  const GmTiles = L.TileLayer.WMS.extend({
    createTile(c, done) {
      const cv = document.createElement("canvas"), s = this.getTileSize(), im = new Image(), lut = gmLut0.lut;
      cv.width = s.x; cv.height = s.y;
      im.crossOrigin = "anonymous";
      im.onload = () => {
        try {
          const x = cv.getContext("2d", { willReadFrequently: true });
          x.drawImage(im, 0, 0, s.x, s.y);
          const D = x.getImageData(0, 0, s.x, s.y), p = D.data;
          for (let i = 0; i < p.length; i += 4) {
            const k = p[i + 3] < 128 ? -1 : p[i] > 200 && p[i + 1] < 80 ? 0 : lut[p[i + 1]]; // red: drier than the bands, D4
            if (k < 0) { p[i + 3] = 0; continue; }
            const rgb = DCLASS[k][4];
            p[i] = rgb[0]; p[i + 1] = rgb[1]; p[i + 2] = rgb[2]; p[i + 3] = 255;
          }
          x.putImageData(D, 0, 0);
          done(null, cv);
        } catch (e) { done(e, cv); }
      };
      im.onerror = () => done(new Error("gridMET's map server did not answer"), cv);
      im.src = this.getTileUrl(c);
      return cv;
    },
  });
  const gmLayer = watched(new GmTiles(gmUrl(gmKey), { format: "image/png", transparent: true, version: "1.3.0", pane: "thematic", maxZoom: 19, maxNativeZoom: 10, bounds: L.latLngBounds([24.5, -125.5], [50, -66.5]), attribution: "gridMET Drought (University of Idaho)", ...gmParams(gmKey) }));
  // the k-th date (from 0): day 5(k mod 73 + 1) of 1980 + k div 73, a leap year's last on 30 December
  const gmStep = k => Wd.epochDay(1980 + Math.floor(k / 73), 0, 5 * ((k % 73) + 1));
  const gmEnd = (ds = gmKey) => metHead(ds).then(([dds]) => { const n = +((dds.match(/day = (\d+)\]/) || [])[1]); if (!(n > 0)) throw new Error(`no time axis in ${ds}`); const d = gmStep(n - 1); if (ds === gmKey) gmLast = d; return d; });
  const yearOf = d => new Date(d * 864e5).getUTCFullYear();
  const gmFrames = (a, b) => {
    const out = [], top = Math.min(b, gmLast === null ? Infinity : gmLast);
    for (let y = Math.max(1980, yearOf(a)); y <= yearOf(top); y++) for (let k = 1; k <= 73; k++) { const d = Wd.epochDay(y, 0, 5 * k); if (d >= a && d <= top) out.push(d); }
    return out;
  };
  const gmName = () => (GMI.find(x => x[0] === gmKey) || GMI[1])[1];
  const gmRows = ds => { const lim = gmLim(ds), f = v => v.toFixed(1); return DCLASS.map((c, i) => [c[3], `${c[0]} ${c[2]} (${i ? `${f(lim[i])} to ${f(lim[i - 1] + 0.1)}` : `${f(lim[0])} or less`})`]).reverse(); };
  const GM_NOTE = { spei: "SPEI: rain less the evaporative demand over the window named, against the same window in other years.", spi: "SPI: rain over the window named, against the same window in other years.",
    eddi: "EDDI: the evaporative demand (the air's thirst) over the window named, against other years; gridMET gives it the sign of the others, below 0 dry.", pdsi: "PDSI: the Palmer Drought Severity Index, a water balance of months." };
  const gmNote = () => `${GM_NOTE[gmVar(gmKey).replace(/^daily.*/, "pdsi")]} The classes are the Drought Monitor's for ${gmKey === "pdsi" ? "the PDSI as gridMET classes it" : "SPI"}; the index is not the Drought Monitor, which weighs many. gridMET Drought (University of Idaho; Abatzoglou 2013), 4 km, every 5 days since 5 January 1980; the latest values are provisional. Choose the date on the time bar.`;
  // the legend: the index's classes, the date in the title, a choice of index under it (as the soil maps' depths)
  function gmDrawLegend(el, it, min, toggle) {
    gmLeg = [el, it, min, toggle];
    it.legend.title = `${gmName()} (gridMET)`; it.legend.rows = gmRows(gmKey); it.note = gmNote();
    legend(el, it, min, toggle);
    const h = el.querySelector("h5");
    if (h) h.insertAdjacentHTML("afterend", `<div class="sm-ctl"><label>Index<select data-gm-idx>${GMI.map(([k, n]) => `<option value="${k}"${k === gmKey ? " selected" : ""}>${esc(n)}</option>`).join("")}</select></label></div>`);
  }
  const gmRedraw = () => { if (gmLeg && gmLeg[1].on && gmLeg[0].isConnected) gmDrawLegend(...gmLeg); };
  const GM_DOWN = "gridMET's map server (THREDDS, University of Idaho) is not answering now: the map stays empty until it is back. The Drought Monitor's maps do not need it.";
  const GM_ITEM = { key: "gridmet", name: "Drought index on a date (gridMET)", sub: "SPI, SPEI, EDDI or PDSI, 4 km: any 5-day step since 1980", layer: gmLayer, drawLegend: gmDrawLegend,
    legend: { title: "SPEI, 90 days (gridMET)", rows: [] }, note: "",
    dateOf: () => (gmDay !== null ? Wd.dayLabel(gmDay) : gmEnd().then(Wd.dayLabel)),
    down: GM_DOWN, whenDown: () => gmEnd().then(() => "", () => GM_DOWN), // its dates' read fails first, before the tiles have
    // the date's image of the box in the same grey bands; its classes are the bands' greys (and the red beyond them)
    // the id names the index: a legend drawn before the new index's date is read finds no other index's numbers (2026-12-22)
    shares: { get id() { return `gridmet-${gmKey}`; }, tag: () => (gmDay !== null ? `${gmKey}|${Wd.isoDay(gmDay)}` : gmEnd().then(d => `${gmKey}|${Wd.isoDay(d)}`)), none: DM_NONE,
      url: (b, W, H, t) => { const [ds0, d] = String(t).split("|"), ds = ds0 || gmKey; return `${gmUrl(ds)}?service=WMS&version=1.3.0&request=GetMap&${new URLSearchParams(gmParams(ds))}&crs=CRS:84&bbox=${b.join(",")}&width=${W}&height=${H}&format=image/png&transparent=true${d ? `&time=${d}T00:00:00.000Z` : ""}`; },
      classes: (it, t) => { const ds = String(t || "").split("|")[0] || gmKey, { cls } = gmLut(ds); return gmRows(ds).map(([, label], j) => ({ label, colors: [...(j === 4 ? ["#ff0000"] : []), ...GM_GREY.filter((_, k) => cls[k] === 4 - j).map(g => `rgb(${g},${g},${g})`)] })); } } };
  gmLayer.on("add", () => { gmEnd().catch(() => {}); });
  // a date: the tiles asked again for it; resolves when they have come (or failed), or after 8 s
  const gmShown = () => new Promise(res => {
    if (!gmLayer._map) { res(); return; }
    const fin = () => { clearTimeout(t); gmLayer.off("load", fin); res(); }, t = setTimeout(fin, 8000);
    gmLayer.on("load", fin);
  });
  function gmShow(day) {
    gmDay = day;
    const p = gmShown();
    gmLayer.setParams({ time: `${Wd.isoDay(day)}T00:00:00.000Z` });
    gmRedraw();
    document.dispatchEvent(new Event("wg-mapdate")); // the drought Overview follows the date (mapDate below)
    return p;
  }
  let gmPicked = 0;
  function gmPick(k) {
    if (k === gmKey || !GMI.some(x => x[0] === k)) return;
    const me = ++gmPicked;
    // a date chosen on the slider is first held to the new index's latest (PDSI's can be days before SPEI's), so the map
    // never asks for a date the index does not have; the time slider then reads the index's name and frames again
    (gmDay === null ? Promise.resolve(null) : gmEnd(k).then(d => (gmDay === null ? null : Math.min(gmDay, d)), () => gmDay)).then(d => {
      if (me !== gmPicked) return;
      gmKey = k; gmLut0 = gmLut(k); gmLast = null;
      if (d !== null) { gmDay = d; gmLayer.wmsParams.time = `${Wd.isoDay(d)}T00:00:00.000Z`; }
      gmLayer.setUrl(gmUrl(k), true);
      gmLayer.setParams(gmParams(k));
      gmEnd().catch(() => {});
      gmRedraw();
      document.dispatchEvent(new Event("wg-mapdate"));
      const T = WG.timeslider;
      if (T && T.adapter && T.adapter.key === "gridmet") T.refresh();
    });
  }
  /* the next frame's grey tiles asked for while this one shows, so a played index does not go blank between frames: each
     tile is a canvas drawn from its image, which the slider's own prefetch (it reads the tiles' addresses) cannot see.
     The images are asked for in the tiles' CORS mode and held here, so the browser hands them over when the layer asks */
  const gmPre = new Map();
  function gmPrefetch(day) {
    if (!gmLayer._map || !gmLayer._tiles) return;
    const P = gmLayer.wmsParams, t0 = P.time;
    P.time = `${Wd.isoDay(day)}T00:00:00.000Z`;
    try {
      Object.values(gmLayer._tiles).forEach(t => {
        const u = t.current && gmLayer.getTileUrl(t.coords);
        if (!u || gmPre.has(u)) return;
        const im = new Image();
        im.crossOrigin = "anonymous"; im.src = u;
        gmPre.set(u, im);
        if (gmPre.size > 300) gmPre.delete(gmPre.keys().next().value);
      });
    } finally { if (t0 === undefined) delete P.time; else P.time = t0; }
  }
  document.addEventListener("change", e => { const s = e.target.closest && e.target.closest("[data-gm-idx]"); if (s) gmPick(s.value); });
  layers.drought.splice(layers.drought.findIndex(x => x.key === "usdmPast") + 1, 0, GM_ITEM);
  (WG.tsAdapters = WG.tsAdapters || []).push({ key: "gridmet", item: GM_ITEM, get label() { return `${gmName()} (gridMET)`; }, start: GM_DAY0, end: () => gmEnd(), step: "5day", frames: gmFrames, show: gmShow,
    current: () => (gmDay !== null ? gmDay : gmLast), dateLabel: d => Wd.dayLabel(d), prefetch: gmPrefetch,
    reset: () => { gmDay = null; delete gmLayer.wmsParams.time; gmLayer.redraw(); gmRedraw(); } }); // back to the latest (not in the contract: for a slider that closes)
  /* The Drought Monitor's class at a point (-1 none, 0 to 4 D0 to D4) on this week's map, or on the map of week d (its
     date, a Tuesday): MapServer's GetFeatureInfo on a box of ±0.0001°, 3 × 3 pixels of about 7 m. A wider box lets the
     query's tolerance reach the class next door, and the worse of the two was then taken (±0.01° did so in about one
     week in ten at Austin). */
  const usdmInfo = (map, layer, lat, lon) => `${USDM(map)}&SERVICE=WMS&VERSION=1.3.0&REQUEST=GetFeatureInfo&LAYERS=${layer}&QUERY_LAYERS=${layer}&STYLES=&CRS=EPSG:4326&BBOX=${(lat - 1e-4).toFixed(6)},${(lon - 1e-4).toFixed(6)},${(lat + 1e-4).toFixed(6)},${(lon + 1e-4).toFixed(6)}&WIDTH=3&HEIGHT=3&I=1&J=1&FEATURE_COUNT=10&INFO_FORMAT=text/plain`;
  async function usdmAt(lat, lon, d) {
    const w = d === undefined || d === null ? null : ymdStr(d);
    const t = await WG.util.fetchText(w ? usdmInfo(`usdm_${w}_wms`, `usdm${w}`, lat, lon) : usdmInfo("usdm_current_wms", "usdm_current", lat, lon), 20000);
    if (!t.startsWith("GetFeatureInfo results")) throw new Error(`no Drought Monitor map for ${w ? Wd.isoDay(d) : "this week"}`);
    const dm = [...t.matchAll(/DM = '(\d)'/g)].map(m => +m[1]);
    return dm.length ? Math.max(...dm) : -1;
  }
  /* this week at the location, once a location, on the map of the week usdmDate names: the class and the date it is shown
     with are then of one map, even when a new map comes out while the page is open (the current map when that date
     cannot be read) */
  const usdmHere = (lat, lon) => once("usdmAt", () => usdmDate().then(d => usdmAt(lat, lon, d), () => usdmAt(lat, lon)));
  /* The Drought Monitor at the point, week by week, from 4 January 2000, a map every Tuesday. It needs no gridMET server,
     so the tab keeps a drought record when the University of Idaho's servers are down. The weeks come from Esri's Living
     Atlas copy of the weekly maps (US_Drought_Intensity_v1, layer 2: each week's classes as polygons), asked at the
     point: one answer gives up to 260 weeks, those with a class there, so a week left out has none (about 0.5 s for a
     year, 10 s since 2000). Weeks after the Living Atlas's last (it may follow NDMC's map by a day), or all of them when
     it does not answer, are asked of NDMC's own map of each week (usdm_YYYYMMDD) as This week asks the current one, four
     at a time, about half a second each. Both are asked at the point itself, as This week is. A past week's map does
     not change, so the weeks read are kept in this browser for the location (rounded to 0.0001°, about 10 m, so a week
     kept differs from the point's own only within metres of a class's edge; the last 60 locations) and a later visit
     reads only the weeks it lacks. fg.usdm2: the weeks kept under fg.usdm: were read with the wider box, so they are
     dropped and read again. When NDMC does not answer, the weeks run to the Living Atlas's last. */
  const USDM_DAY0 = Date.UTC(2000, 0, 4) / 864e5;
  const USDM_SPANS = [[2, "the last 2 years"], [5, "the last 5 years"], [10, "the last 10 years"], [0, "since 2000 (about 1,400 weeks)"]];
  let usdmSpan = 2, usdmVer = 0;
  const usdmKey = (lat, lon) => `fg.usdm2:${lat.toFixed(4)},${lon.toFixed(4)}`;
  // one character a week from 4 January 2000: "n" no drought class, "0" to "4" D0 to D4, "?" not read
  function usdmKept(key) { try { return localStorage.getItem(key) || ""; } catch (e) { return ""; } }
  function usdmKeep(key, s) {
    // merged with what is kept, so an older read finishing late never undoes a newer one's weeks
    const old = usdmKept(key), m = s.split("").map((c, k) => (c === "?" && old[k] && old[k] !== "?" ? old[k] : c)).join("") + old.slice(s.length);
    try {
      const was = localStorage.getItem("fg.usdm.keys");
      if (was) { JSON.parse(was).forEach(k => localStorage.removeItem(k)); localStorage.removeItem("fg.usdm.keys"); }
      const all = JSON.parse(localStorage.getItem("fg.usdm2.keys") || "[]").filter(k => k !== key).concat(key);
      while (all.length > 60) localStorage.removeItem(all.shift());
      localStorage.setItem(key, m);
      localStorage.setItem("fg.usdm2.keys", JSON.stringify(all));
    } catch (e) { /* storage full or off: the weeks are read again next visit */ }
  }
  const usdmWeekAt = (d, lat, lon) => usdmAt(lat, lon, d).then(v => (v < 0 ? "n" : String(v)));
  /* the class at the point on the map of week d (its Tuesday), for the Overview's past week: from the weeks kept in this
     browser for the location (the History tab's), else asked of that week's map and kept with them */
  const usdmOn = (lat, lon, d) => once(`usdmW:${d}`, async () => {
    const key = usdmKey(lat, lon), k = Math.round((d - USDM_DAY0) / 7), c = usdmKept(key)[k];
    if (c && /[n0-4]/.test(c)) return c === "n" ? -1 : +c;
    const v = await usdmAt(lat, lon, d), s = usdmKept(key).padEnd(k + 1, "?").split("");
    s[k] = v < 0 ? "n" : String(v);
    usdmKeep(key, s.join(""));
    return v;
  });
  const LA = "https://services9.arcgis.com/RHVPKKiFTONKtxq3/arcgis/rest/services/US_Drought_Intensity_v1/FeatureServer/2/query";
  const LA_CREDIT = "Esri Living Atlas, U.S. Drought Intensity (US_Drought_Intensity_v1), a copy of the weekly maps";
  // the Living Atlas's last week (a day number), once a visit; a failed read is asked again next time
  let laLast = null;
  const laLastWeek = () => (laLast = laLast || WG.util.fetchJSON(`${LA}?${new URLSearchParams({ where: "1=1", outStatistics: JSON.stringify([{ statisticType: "max", onStatisticField: "ddate", outStatisticFieldName: "last" }]), f: "json" })}`, {}, 20000).then(j => {
    const v = j && j.features && j.features[0] && j.features[0].attributes && j.features[0].attributes.last;
    if (!Number.isFinite(v)) throw new Error((j && j.error && j.error.message) || "the Living Atlas gave no last week");
    return Math.round(v / 864e5);
  }).catch(e => { laLast = null; throw e; }));
  // this week's map (a day number): NDMC's, or the Living Atlas's last week when NDMC does not answer
  const usdmLast = () => usdmDate().catch(e => laLastWeek().catch(() => { throw e; }));
  /* weeks ka to kb (counted from 4 January 2000) at the point from the Living Atlas: "n" or "0" to "4" each. page(k, out)
     as each page comes, k the last week it reached: the weeks before k are then whole in out, so they can be kept when a
     later page fails. The pages are in order of date and then of the service's own number, an order that does not
     change between pages, so a week's two classes on a line are never one asked twice and the other lost. */
  async function laWeeks(lat, lon, ka, kb, alive, page) {
    const iso = k => Wd.isoDay(USDM_DAY0 + k * 7), out = new Array(kb - ka + 1).fill("n");
    for (let off = 0; ;) {
      if (!alive()) throw new Error("stopped");
      const q = new URLSearchParams({ where: `ddate >= DATE '${iso(ka)}' AND ddate <= DATE '${iso(kb)}'`, geometry: `${lon},${lat}`, geometryType: "esriGeometryPoint", inSR: "4326", spatialRel: "esriSpatialRelIntersects",
        outFields: "dm,ddate", returnGeometry: "false", orderByFields: "ddate,OBJECTID", resultOffset: String(off), resultRecordCount: "260", maxRecordCountFactor: "5", f: "json" });
      const j = await WG.util.fetchJSON(`${LA}?${q}`, {}, 30000), f = j && j.features;
      if (!Array.isArray(f)) throw new Error((j && j.error && j.error.message) || "the Living Atlas gave no weeks");
      // a point on the line between two classes lies in both: the worse is taken, as NDMC's own query does
      f.forEach(x => { const a = x.attributes || {}, k = Math.round((a.ddate / 864e5 - USDM_DAY0) / 7) - ka, v = a.dm; if (k >= 0 && k < out.length && v >= 0 && v <= 4 && (out[k] === "n" || v > +out[k])) out[k] = String(v); });
      off += f.length;
      if (f.length && page) page(Math.round((f[f.length - 1].attributes.ddate / 864e5 - USDM_DAY0) / 7), out);
      // the next page while the service says there is more (a page holds 52 to 260, as the service allows)
      if (!f.length || !(j.exceededTransferLimit || f.length >= 260)) break;
    }
    return out;
  }
  /* the weeks whose maps hold days d0 to d1 (a map, dated a Tuesday, holds that day to the next Monday), within 4 January
     2000 to this week's map: { days (each map's date), dm (-1 none, 0 to 4 D0 to D4, null not read), missing, src (of
     "kept", "la", "ndmc") }. tick(done, total) as they come; once alive() is false no more weeks are asked. */
  async function usdmRange(lat, lon, d0, d1, alive = () => true, tick = () => {}) {
    const last = await usdmLast(), kLast = Math.round((last - USDM_DAY0) / 7), key = usdmKey(lat, lon);
    const k0 = Math.max(0, Math.floor((d0 - USDM_DAY0) / 7)), k1 = Math.min(kLast, Math.floor((d1 - USDM_DAY0) / 7));
    if (k1 < k0) return { days: [], dm: [], missing: 0, src: [] };
    const s = usdmKept(key).padEnd(kLast + 1, "?").split(""), src = new Set();
    let need = [];
    for (let k = k0; k <= k1; k++) if (!/[n0-4]/.test(s[k])) need.push(k);
    if (need.length < k1 - k0 + 1) src.add("kept");
    const total = need.length;
    tick(0, total);
    if (need.length) {
      try {
        const lk = Math.min(need[need.length - 1], Math.round((await laLastWeek() - USDM_DAY0) / 7));
        // the weeks lacking, in runs; runs less than a year apart are asked together, as a page holds up to 5 years
        const runs = [];
        need.filter(k => k <= lk).forEach(k => { const r = runs[runs.length - 1]; if (r && k - r[1] <= 52) r[1] = k; else runs.push([k, k]); });
        for (const [a, b] of runs) {
          const got = await laWeeks(lat, lon, a, b, alive, (kk, out) => {
            for (let k = a; k < kk; k++) s[k] = out[k - a];
            if (kk > a) src.add("la");
            tick(need.filter(k => k <= kk).length, total);
          });
          got.forEach((c, i) => { s[a + i] = c; });
          src.add("la");
          usdmKeep(key, s.join(""));
          tick(need.filter(k => k <= b).length, total);
        }
      } catch (e) { if (alive()) console.warn(`Drought Monitor: the Living Atlas did not answer (${e.message || e}); reading NDMC's weekly maps instead`); }
      // after the catch, so the weeks the Living Atlas gave before it failed (earlier runs, earlier pages) are not asked again
      need = need.filter(k => !/[n0-4]/.test(s[k]));
    }
    let done = total - need.length, since = 0;
    await WG.util.pool(need, 4, async k => {
      if (!alive()) return;
      const d = USDM_DAY0 + k * 7;
      try { s[k] = await usdmWeekAt(d, lat, lon); } catch (e) { try { s[k] = await usdmWeekAt(d, lat, lon); } catch (e2) { s[k] = "?"; } }
      if (s[k] !== "?") src.add("ndmc");
      done++;
      if (++since >= 26) { since = 0; usdmKeep(key, s.join("")); } // kept as it goes, so a visit cut short is not read again
      tick(done, total);
    });
    usdmKeep(key, s.join(""));
    const part = s.slice(k0, k1 + 1);
    return { days: part.map((c, i) => USDM_DAY0 + (k0 + i) * 7), dm: part.map(c => (c === "n" ? -1 : /[0-4]/.test(c) ? +c : null)), missing: part.filter(c => !/[n0-4]/.test(c)).length, src: [...src] };
  }
  // a span of whole calendar years, "2011" or "2011-2015": not on the History tab's list, only when asked for (js/ask_place.js)
  const usdmYears = span => { const m = /^(\d{4})(?:-(\d{4}))?$/.exec(String(span)); return m ? [+m[1], +(m[2] || m[1])] : null; };
  const usdmSpanName = span => usdmYears(span).filter((y, i, a) => !i || y !== a[0]).join(" to ");
  // the record's counts: the weeks read, those in drought (D1 or worse), those abnormally dry (D0), and each class's, D0 to D4
  function usdmCount(dm) {
    const v = dm.filter(x => x !== null), by = [0, 1, 2, 3, 4].map(k => v.filter(x => x === k).length);
    return { n: v.length, dry: v.filter(x => x >= 1).length, d0: by[0], by };
  }
  // the weeks from the span's start (years; 0 = since 2000) to this week's map, or the maps dated in its calendar years
  const usdmWeeks = async (lat, lon, span, alive, tick) => { const y = usdmYears(span); if (y) return usdmRange(lat, lon, Wd.epochDay(y[0], 0, 7), Wd.epochDay(y[1], 11, 31), alive, tick); const last = await usdmLast(); return usdmRange(lat, lon, span ? last - span * 364 : USDM_DAY0, last, alive, tick); };
  // where the weeks came from, for a credit line
  const usdmSrc = src => (src.includes("la") && src.includes("ndmc") ? `read from the ${LA_CREDIT}, and the weeks it lacks from NDMC's own weekly maps` : src.includes("la") ? `read from the ${LA_CREDIT}` : src.includes("ndmc") ? "read from NDMC's own weekly maps" : `read from the ${LA_CREDIT}, or from NDMC's own weekly maps`)
    + (src.includes("kept") ? " (the weeks read before at this point come from this browser)" : "");
  // the weeks as a table: each map's date and the last day it holds, and its class at the point (blank: not read)
  function usdmTable(days, dm) {
    return { header: ["Week (map date, Tuesday)", "Valid to (Monday)", "Class code (-1 none, 0-4 D0-D4)", "Class", "Class name", "In drought (D1-D4)"],
      rows: days.map((d, i) => {
        const v = dm[i], c = v === null || v === undefined || v < 0 ? null : DCLASS.find(x => x[0] === `D${v}`);
        return v === null || v === undefined ? [Wd.isoDay(d), Wd.isoDay(d + 6), "", "", "not read", ""] : [Wd.isoDay(d), Wd.isoDay(d + 6), v, c ? c[0] : "none", c ? c[2] : "No drought class", v >= 1 ? "yes" : "no"];
      }) };
  }
  // a week's map (d its date, a Tuesday) as a PNG of the box [west, south, east, north], width × height pixels in EPSG:4326
  const usdmMapUrl = (d, b, width, height) => { const w = ymdStr(d); return `${USDM(`usdm_${w}_wms`)}&SERVICE=WMS&VERSION=1.3.0&REQUEST=GetMap&LAYERS=usdm${w}&STYLES=&CRS=EPSG:4326&BBOX=${b[1]},${b[0]},${b[3]},${b[2]}&WIDTH=${width}&HEIGHT=${height}&FORMAT=image/png&TRANSPARENT=true`; };
  const droughtOutlook = (lat, lon) => Promise.all([1, 4].map(l => outlook("cpc_drought_outlk", l, lat, lon).catch(() => undefined)));
  // CPC's word for the area (No_Drought, Improvement ...) as its legend says it: "Improvement" alone read as the drought's end
  const droSay = a => { const w = String((a && a.outlook) || "").replace(/_/g, " ").toLowerCase(), t = a ? droEnd(a) || (a.target ? `to ${a.target}` : "") : "";
    return a === undefined ? "could not be read" : !a ? "none issued here" : `${DRO_NAMES[w] || w || "—"}${t ? `, ${t}` : ""}`; };
  let driKey = "spei90d", driYears = null, driFrom = null, driTo = null, driVer = 0;
  /* a series' years: the values of each, the years with 70 or more of the about 73, and the driest and the wettest of those
     by their mean */
  function dryYears(all) {
    const byYear = new Map([...new Set(all.days.map(d => ymd(d)[0]))].map(y => [y, []]));
    all.days.forEach((d, k) => { if (ok(all.vals[k])) byYear.get(ymd(d)[0]).push(all.vals[k]); });
    const meanOf = y => mean(byYear.get(y)), rank = [...byYear.keys()].filter(y => byYear.get(y).length >= 70).sort((a, b) => meanOf(a) - meanOf(b));
    return { byYear, meanOf, driest: rank[0], wettest: rank.slice().sort((a, b) => meanOf(b) - meanOf(a))[0] };
  }
  // Between years, while waiting (the file server sends some 7 MB for a series, 20 MB for PDSI's)
  const yearsWait = () => wait(`gridMET's drought index since 1980${Wd.gridmetServer() === "files" ? `, about ${driKey === "pdsi" ? "20" : "7"} MB from its file server` : ""}`);
  // the server a part was read from, in a few words
  const viaText = srcs => (srcs.has("files") && srcs.has("thredds") ? "via THREDDS and its file server" : srcs.has("files") ? "via its file server" : "via THREDDS");

  /* the tab in two parts, each drawn as its sources answer: this week (the Drought Monitor, the latest indices one by
     one, CPC's outlooks) and between years (the chosen index's whole series, from and to the chosen years) */
  // the Overview's four indices, the short term to the long term: [index, its row's name now, on a past date, the index, what it looks at]
  const DR_IX = [["spi30d", "Last 30 days", "The 30 days before", "SPI", "rain"], ["spei90d", "Last 90 days", "The 90 days before", "SPEI", "rain less evaporation"],
    ["spei1y", "Last 12 months", "The 12 months before", "SPEI", "rain less evaporation"], ["pdsi", "Long term", "Long term", "Palmer index", "soil water balance"]];
  /* ---------- the drought map's date, which the Overview's headline and its indices follow ----------
     null for this week: the Drought Monitor's map of this week, an outlook, gridMET's latest step, or no drought map on.
     Else { day, kind }: the week of the Monitor's map a year or five years ago, or of a past week (the time slider, a
     click on the History charts), kind "usdm", its Tuesday; or the 5-day step of a gridMET index chosen on the slider,
     kind "gridmet". The card follows each change once the map rests (WG.util.rested: not while the slider plays or makes
     a GIF): "wg-mapdate" comes from js/timemap.js and the gridMET map above, and the drought layers' coming and going
     from the map (watchMap). Back to this week puts the index at its latest step, or the Monitor's map of this week. */
  const AGO_W = { usdm1: 52, usdm5: 261 };
  const onMap = k => { const it = layers.drought.find(x => x.key === k); return !!(WG.map && it && WG.map.hasLayer(it.layer)); };
  function mapDate() {
    if (onMap("gridmet")) return gmDay !== null && (gmLast === null || gmDay < gmLast) ? { day: gmDay, kind: "gridmet" } : null;
    const top = TM.latest, ago = Object.keys(AGO_W).find(onMap), w = TM.week;
    if (ago) return { day: top - AGO_W[ago] * 7, kind: "usdm" };
    return onMap("usdmPast") && Number.isFinite(w) && w < top ? { day: w, kind: "usdm" } : null;
  }
  let drFill = null, drWhen = null, watching = false; // the card's filler for the location on show, and the date it shows
  let drRain = null; // draws the Overview's last 30 days again, when the Rain tab's source changes (setSrc)
  let drWeeks = null; // draws the History tab's weeks again, when a year is asked for from outside it (setWeeks)
  const sameWhen = (a, b) => (!a && !b) || (!!a && !!b && a.day === b.day && a.kind === b.kind);
  const mapDateSoon = WG.util.rested(() => { const w = mapDate(); if (drFill && !sameWhen(w, drWhen)) drFill(w); });
  document.addEventListener("wg-mapdate", mapDateSoon);
  function watchMap() {
    if (watching || !WG.map) return;
    watching = true;
    WG.map.on("layeradd layerremove", e => { if (layers.drought.some(x => x.layer === e.layer)) mapDateSoon(); });
  }
  function gmReset() { gmDay = null; delete gmLayer.wmsParams.time; gmLayer.redraw(); gmRedraw(); document.dispatchEvent(new Event("wg-mapdate")); }
  document.addEventListener("click", e => {
    if (!e.target.closest || !e.target.closest("[data-dr-now]")) return;
    const T = WG.timeslider;
    if (T && T.stop) T.stop(); // a play would put the past week back at its next frame
    if (onMap("gridmet")) {
      const F = T && T.adapter && T.adapter.key === "gridmet" ? T.frames : null;
      if (F && F.length && gmLast !== null && F[F.length - 1] >= gmLast) T.go(gmLast);
      else { gmReset(); if (F) T.refresh(); } // gridMET has a newer step than the slider read: its frames read again
    }
    else if (WG.app && WG.app.setLive) WG.app.setLive("drought", "usdm");
  });
  /* Under the Overview's headline: History, Rain, Temperature and Forecast, each a detail tab of the theme (index.html),
     opened with the tabs brought out (js/app.js showTab); the map follows a Rain or Temperature tab to a layer of that
     group. How far back each goes stands on its button (2026-12-22: in place of a paragraph) */
  const MORE = `<div class="card cta dr-more"><h3 class="vh">More for this place</h3>
      <div class="dr-btns">${[["droughthist", "History", "since 1980"], ["rain", "Rain", "since 1981"], ["temp", "Temperature", "since 1981"], ["forecast", "Forecast", "7 days"]].map(([t, n, w]) => `<button type="button" class="btn" data-goto="${t}">${n}<small>${w}</small></button>`).join("")}</div></div>`;
  // the headline's strip of classes, the one here marked: dm -1 none, 0 to 4 D0 to D4; null while it is read
  const DM6 = [["None", "", "#cfd8cf"], ...DCLASS.slice().reverse().map((c, i) => [c[0], ["dry", "moderate", "severe", "extreme", "exceptional"][i], c[3]])];
  const dmScale = dm => DM6.map(([k, w, c], i) => `<div role="listitem" class="${dm === i - 1 ? "on" : ""}"${dm === i - 1 ? ' aria-current="true"' : ""} style="--c:${c}"><b>${k}</b><span>${w || "&nbsp;"}</span></div>`).join("");
  /* Rain and the week ahead (2026-12-23, the owner's choice): the last 30 days' rain and the next seven days on the Overview,
     after the ways on, in two halves (weekAfter, rain30 and next7 below); how and from where waits in its (i) */
  const WEEK_INFO = `<p>Rain: the Rain tab's “Last 30 days”, from the source chosen there (PRISM or gridMET), with snow as melted water. A striped bar is a day with no value yet, not a dry day. The share is against PRISM's ${NORM[0]}–${NORM[1]} normal for the days read, each month's spread evenly over its days.</p>
    <p>Next seven days: the National Weather Service's forecast for its 2.5 km cell, as on the Forecast tab: the day's high over the low of the night after it, the larger of the day's and the night's chance of rain or snow (the drop), and the amount still to come over these days, with snow as melted water.</p>`;
  const WEEK = `<div class="card dr-wk" id="drWeek" hidden><div class="card-h"><h3>Rain and the week ahead</h3>${WG.util.info(WEEK_INFO, "Where these numbers come from")}</div>
      <div class="dr-wk2"><div id="drRain"></div><div id="drNext"></div></div></div>`;
  const DROP = `<svg viewBox="0 0 24 24"><path d="M12 3c4 5 6.5 8.2 6.5 11.5a6.5 6.5 0 0 1-13 0C5.5 11.2 8 8 12 3z"/></svg>`;
  RENDER.drought = async (el, live) => {
    const { lat, lon } = WG.state.site;
    watchMap();
    // the week-by-week and between-years parts: on the theme's History tab (a detail tab, index.html) when the page has one
    const hist = document.getElementById("tab-droughthist"), HIST = `<div id="drUsdm"></div><div id="drYears">${yearsWait()}</div>`;
    /* 2026-12-22: the class here as a headline (the theme was the only one without: its largest text was a bare −1.28),
       the ways on, the past year from the weekly record, then the indices behind it and CPC's outlooks */
    el.innerHTML = `<div class="risk-card loading" id="drHead"><div class="eyebrow" id="drDate">Drought Monitor</div>
        <p class="dr-past" id="drPast" data-nofold hidden></p>
        <div class="risk-level" id="drNow">Reading the Drought Monitor…</div>
        <div class="risk-legend"><div class="risk-scale six" id="drScale" role="list" aria-label="Drought Monitor classes">${dmScale(null)}</div></div>
        <p class="risk-text" id="drSum"></p></div>
      ${hist ? MORE : ""}
      ${WEEK}
      <div class="card" id="drYear" hidden></div>
      <div class="card"><div class="card-h"><h3 id="drTitle">The indices behind it</h3><span class="tag" id="drIxDate"></span></div>
        <div class="dr-ix" id="drLatest" data-nofold>${DR_IX.map(([k]) => `<div class="dr-r" id="drL_${k}"></div>`).join("")}</div>
        <div class="wx-kv" style="margin-top:8px" id="drOutl"></div>
        <p class="fine">Why they can differ: the Drought Monitor's map weighs many indicators and local reports, while each index looks at one window of time: SPI at the rain, SPEI at the rain less the evaporation and the Palmer index at a running soil water balance, so a wet month can lift the short term while the season or the year stays dry. Below 0 is drier than usual for the time of year; SPI and SPEI take the Monitor's ranges for them (D0 to D4) and the Palmer index Palmer's own classes. gridMET ranks each window against the years since 1980, so near the record's driest the values come in steps and two windows can show the same value. Sources: U.S. Drought Monitor; gridMET Drought (University of Idaho, 4 km)<span id="drLSrc"></span>; NOAA CPC outlooks. ${esc(USDM_CREDIT)}</p></div>
      ${hist ? "" : HIST}`;
    if (hist) hist.innerHTML = HIST;
    const at = id => (live() ? el.querySelector(`#${id}`) || (hist && hist.querySelector(`#${id}`)) : null);
    const srcs = new Set(), srcNote = () => { const x = at("drLSrc"); if (x) x.textContent = `, ${viaText(srcs)}`; };
    /* a row of an index: its class in words (the Drought Monitor's ranges for SPI and SPEI, Palmer's classes for the PDSI),
       its value and what it looks at, where it stands from dry to wet, and its date when that is not the card's (head);
       a failed read says so, with the reload icon */
    const signed = v => fmt(v, 2).replace("-", "−");
    const latestRow = ([k, v, d, err], head, past) => {
      const x = DR_IX.find(q => q[0] === k), classed = k !== "pdsi", cl = classed ? dclass(v) : null, w = classed ? "" : pclass(v);
      const word = !ok(v) ? "—" : cl ? `${esc(cl[2])} range, ${cl[0]}` : classed ? "Normal or wetter" : esc(w.charAt(0).toUpperCase() + w.slice(1)), at = classed ? (v + 2.5) / 5 : (v + 5) / 10;
      return `<span class="dr-n">${past ? x[2] : x[1]}</span><b>${word}</b><span class="dr-c">${err ? `could not be read ${RETRY}` : ok(v) ? `${x[3]} ${signed(v)} · ${x[4]}${d && d !== head ? ` · to ${Wd.dayLabel(d)}` : ""}` : "no value here"}</span>`
        + (ok(v) ? `<div class="dr-m" aria-hidden="true"><i style="left:${(100 * Math.min(1, Math.max(0, at))).toFixed(1)}%"></i></div>` : "");
    };
    const outl = a => esc(droSay(a));
    const KEYS = DR_IX.map(x => x[0]), andList = a => (a.length > 1 ? `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}` : a[0] || "");
    /* The headline and the indices, for the date the drought map shows (mapDate): this week, or a past week or 5-day step.
       Each part is drawn as its own answer comes; a new date starts them again and the older one's answers are dropped. A
       past date gives the Monitor's class that week (usdmOn) and each index on that date (metOn); the outlooks are issued
       for now only, so they are left out then. Under the headline, one plain line puts the Monitor's class and the indices
       together once the four indices have answered (drawn again with the Monitor's class): the windows whose rain is
       normal or wetter, those drier than usual, and the slower Palmer index. */
    let fillSeq = 0;
    function fill(when) {
      const my = ++fillSeq, cur = id => (my === fillSeq ? at(id) : null), put = (id, h) => { const x = cur(id); if (x) x.innerHTML = h; };
      const past = !!when, seen = {}, got = {}, dl = Wd.dayLabel; // got: each index's row as read
      drWhen = when;
      // the Monitor's week: the map's own, or the one that holds gridMET's date (its maps start in January 2000)
      const w = !past ? null : when.kind === "usdm" ? when.day : when.day >= USDM_DAY0 ? USDM_DAY0 + Math.floor((when.day - USDM_DAY0) / 7) * 7 : null;
      const hd = cur("drHead"), dt = cur("drDate"), pb = cur("drPast"), sm = cur("drSum"), it = cur("drIxDate"), ob = cur("drOutl");
      if (hd) hd.classList.add("loading");
      if (dt) dt.textContent = past && w !== null ? `Drought Monitor · week of ${dl(w)}` : past ? `Drought on ${dl(when.day)}` : "Drought Monitor · this week";
      if (it) it.textContent = "";
      if (ob) ob.hidden = past;
      const wk = cur("drWeek"); if (wk) wk.hidden = past; // the last 30 days and the week ahead belong to now, as the outlooks do
      if (pb) { pb.hidden = !past; pb.innerHTML = past ? `<span>${esc(`A past ${when.kind === "usdm" ? "week" : "date"}, as on the map.`)}</span><button type="button" class="link" data-dr-now>Back to this week</button>` : ""; }
      if (sm) sm.textContent = "";
      put("drNow", "Reading the Drought Monitor…"); put("drScale", dmScale(null));
      DR_IX.forEach(([k, n, n0]) => put(`drL_${k}`, `<span class="dr-n">${past ? n0 : n}</span><b>…</b><span class="dr-c">Reading…</span>`));
      put("drOutl", past ? "" : ["this month", "this season"].map(t => `<div><span>Drought outlook, ${t}</span><b class="txt">Reading…</b></div>`).join(""));
      // the windows as named in the sentence: "30 and 90 days", "30 days and 12 months", "30 days, 90 days and 12 months"
      const wins = ks => { const two = ks.includes("spi30d") && ks.includes("spei90d"), yr = ks.includes("spei1y"); return two && !yr ? "30 and 90 days" : andList([ks.includes("spi30d") && "30 days", ks.includes("spei90d") && "90 days", yr && "12 months"].filter(Boolean)); };
      const summary = () => {
        const x = cur("drSum");
        if (!x || !KEYS.every(k => k in seen)) return;
        const ks = ["spi30d", "spei90d", "spei1y"].filter(k => ok(seen[k])), pd = ok(seen.pdsi) ? seen.pdsi : null;
        const wet = ks.filter(k => !dclass(seen[k])), dry = ks.filter(k => dclass(seen[k])), pdDry = pd !== null && pd <= -0.5;
        const side = (a, w) => a.length ? `${past ? `The ${wins(a)} before` : `Last ${wins(a)}`}: ${w}.` : "", two = [side(wet, "normal or wetter"), side(dry, "drier than usual")];
        const said = [...(dry.length && ks.indexOf(dry[0]) === 0 ? two.reverse() : two), pd === null ? "" : `Palmer index: ${pclass(pd)}.`].filter(Boolean).join(" "); // the shorter window first
        if (!said) return;
        const dryAny = dry.length > 0 || pdDry, dm = seen.dm;
        const tail = !ok(dm) ? "" : dm >= 0 && !dryAny ? ` The Monitor's weekly map is slower to change, so it ${past ? "could" : "can"} still show dryness after rain.`
          : dm < 0 && dryAny ? (past ? " The Monitor's map did not show a drought here that week." : " The Monitor's map does not show a drought here yet: one to watch.") : "";
        x.textContent = `${said}${tail}`;
      };
      // the headline: the Monitor's class here, marked on the strip of classes; or why there is none, with the reload button beside it
      const AGAIN = `<span style="position:relative;display:inline-block;width:32px;height:30px;vertical-align:middle">${RETRY}</span>`;
      const headline = (dm, no) => { const h = cur("drHead"), c = dm === null || dm < 0 ? null : DCLASS.find(q => q[0] === `D${dm}`); if (h) h.classList.remove("loading"); put("drNow", no || (c ? `${esc(c[2])} (${c[0]})` : "No drought (normal or wet)")); put("drScale", dmScale(dm)); };
      // the rows, with the date most of them share once on the card's head
      const row = k => r => {
        got[k] = r; seen[k] = r[1];
        const ds = Object.values(got).filter(x => ok(x[1])).map(x => x[2]), head = ds.slice().sort((a, b) => ds.filter(x => x === b).length - ds.filter(x => x === a).length || b - a)[0], x = cur("drIxDate");
        if (x) x.textContent = head ? `to ${dl(head)}` : "";
        Object.values(got).forEach(q => put(`drL_${q[0]}`, latestRow(q, head, past)));
        summary();
      };
      const failRow = k => e => [k, null, null, e || true];
      if (!past) return weekAfter(Promise.allSettled([
        usdmDate().then(d => { const x = cur("drDate"); if (x) x.textContent = `Drought Monitor · week of ${dl(d)}`; }).catch(() => {}),
        usdmHere(lat, lon).then(dm => { headline(dm); seen.dm = dm; summary(); }, e => { console.warn("Drought Monitor here", e); headline(null, `Could not be read ${AGAIN}`); }),
        once("drOutl", () => droughtOutlook(lat, lon)).then(a => { if (live() && a.includes(undefined)) forget("drOutl"); put("drOutl", a.map((x, i) => `<div><span>Drought outlook, ${i ? "this season" : "this month"}</span><b class="txt">${outl(x)}</b>${x === undefined ? `<span>${RETRY}</span>` : ""}</div>`).join("")); }), // one that did not come is asked again by its reload button
        ...KEYS.map(k => metLatest(k).then(x => { let n = x.vals.length - 1; while (n > 0 && !ok(x.vals[n])) n--; srcs.add(x.src); srcNote(); return [k, x.vals[n], x.days[n]]; }).catch(failRow(k)).then(row(k)))]));
      return Promise.allSettled([
        w === null ? Promise.resolve(headline(null, "No Drought Monitor map: its maps start in January 2000"))
          : usdmOn(lat, lon, w).then(dm => { headline(dm); seen.dm = dm; summary(); }, e => { console.warn("Drought Monitor that week", e); headline(null, `Could not be read for that week ${AGAIN}`); }),
        ...KEYS.map(k => metOn(k, when.day, lat, lon).then(r => { if (r) { srcs.add(r.src); srcNote(); } return r ? [k, r.val, r.day] : [k, null, null]; }).catch(failRow(k)).then(row(k)))]);
    }
    /* Rain and the week ahead (2026-12-23). Its reads begin once the headline and the indices have answered, or 6 s after
       they were asked, so that they do not slow them and a drought server that is down does not hold them back; the first
       time the map shows now. They are the Rain and Forecast tabs' own reads (once()), so nothing is asked twice in a
       visit. Each half is drawn on its own: one that failed says so in a line, with its reload button. */
    let weekOn = false, weekDone = null;
    function weekAfter(headline) {
      if (!weekOn) {
        weekOn = true;
        put30(`<p class="fine dr-wait">Reading…</p>`); putNext(`<p class="fine dr-wait">Reading…</p>`);
        weekDone = Promise.race([headline, new Promise(r => setTimeout(r, 6000))]).then(() => {
          if (!live()) return null;
          if (drWhen) { weekOn = false; return null; } // the map has gone to a past date since: read when it is back to now
          return Promise.allSettled([rain30(), next7()]);
        });
      }
      return headline;
    }
    // a half that failed, in one short line: a server that does not answer, else what was wrong (a point it does not cover)
    const wkNo = (who, e) => { const w = why(e); return esc(/no answer|not answer|not be reached|busy|^\d{3}\b/i.test(w) ? `${who} is not answering.` : `${w.startsWith(who) ? "" : `${who}: `}${w}.`); };
    const wkHead = (t, small) => `<h4>${t}${small ? ` <small>${small}</small>` : ""}</h4>`, wkMore = (tab, t, x = "") => `<p class="linkrow"><button type="button" class="link" data-goto="${tab}"${x}>${t} →</button></p>`;
    function put30(h) { const x = at("drRain"); if (x) x.innerHTML = `${wkHead("Rain, last 30 days", `${SRC_SHORT[per.src]}, to ${Wd.dayLabel(Wd.prismLast())}`)}${h}${wkMore("rain", "Rain in detail", " data-dr-30")}`; }
    function putNext(h) { const x = at("drNext"); if (x) x.innerHTML = `${wkHead("Next seven days", `high over low, ${esc(UN.sym("temp"))}`)}${h}${wkMore("forecast", "Forecast in detail")}`; }
    /* the Rain tab's "Last 30 days": the same days (to PRISM's last sure day, 3 days ago), source and sum. In early January
       they are the end of one year's read and the start of the next one's; a new year whose first days are not out yet
       leaves them missing, not the whole half unread. A missing day is no zero: its bar is striped, it is counted in
       words, and the share is taken against the normal of the days read (none when over a tenth of them are missing). */
    async function rain30() {
      const src = per.src, L = Wd.prismLast(), a = L - 29, mine = () => per.src === src && !!at("drRain");
      put30(`<p class="fine dr-wait">Reading ${SRC_SHORT[src]}'s daily rain…</p>`);
      const nor = normals(lat, lon).catch(e => { console.warn("normals", e); return null; });
      const yrs = spanYears(a, L), got = await Promise.allSettled(yrs.map(y => yearData(y, src)));
      if (!mine()) return;
      const days = Array.from({ length: 30 }, (_, i) => a + i), v = days.map(d => { const g = got[yrs.indexOf(ymd(d)[0])], x = g.value && g.value.prcp[d - g.value.a]; return ok(x) ? x : null; });
      const read = days.filter((d, i) => v[i] !== null), miss = 30 - read.length, err = got.find(g => g.status === "rejected");
      if (!read.length || (err && miss > 3)) {
        if (err) console.warn("rain, last 30 days", err.reason);
        put30(`<p class="fine">${wkNo(SRC_SHORT[src], err ? err.reason : "no values on these days at this point")} ${RETRY}</p>`);
        return;
      }
      const P = x => UN.fmt("precip", x, UN.dp("precip")), tot = sum(v.filter(ok)), wi = v.reduce((m, x, i) => (x > 0 && (m < 0 || x > v[m]) ? i : m), -1), wet = v.filter(x => ok(x) && x >= 2.5).length;
      const top = Math.max(12.7, wi < 0 ? 0 : v[wi]); // to 0.5 in at least, as the forecast's chart, so that a trace does not stand as tall as a storm
      const last = read[read.length - 1], gap = !miss ? "" : `${miss} day${miss > 1 ? "s" : ""} missing${last < L ? `; read to ${short(last)}` : ""}`;
      const said = `Rain by day, ${spanText(a, L)}: ${P(tot)} in all, ${wet} day${wet === 1 ? "" : "s"} with ${UN.sym("precip") === "in" ? "0.1 in" : "2.5 mm"} or more${wi < 0 ? "" : `, the wettest ${short(days[wi])} with ${P(v[wi])}`}${gap ? `; ${gap}` : ""}.`;
      put30(`<p class="dr-tot"><b>${P(tot)}</b><span id="drRainN">Reading the normal…</span></p>
        <div class="dr-30" role="img" aria-label="${esc(said)}">${days.map((d, i) => `<i${v[i] === null ? ' class="no"' : ` style="--h:${((100 * v[i]) / top).toFixed(1)}%"`} title="${Wd.dayLabel(d)}: ${v[i] === null ? "no value yet" : P(v[i])}"></i>`).join("")}</div>
        <div class="dr-52x"><span>${short(a)}</span><span>${short(L)}</span></div>${gap ? `<p class="fine">${gap}.${err ? ` ${RETRY}` : ""}</p>` : ""}`);
      const N = await nor, x = mine() && at("drRainN"), nT = N ? sum(read.map(d => normalRain(N, d))) : null;
      if (!x) return;
      x.innerHTML = !N ? `The normal could not be read ${RETRY}` : miss > 3 ? "" : nT > 0 ? `${fmt((100 * tot) / nT, 0)}% of normal <small>(${P(nT)}, ${NORM[0]}–${NORM[1]})</small>` : `normal ${P(nT)} <small>(${NORM[0]}–${NORM[1]})</small>`;
    }
    /* the Forecast tab's rows as a column a day (fcDays), and the amount of rain still to come over the same days from the
       forecast's grid (the bars of its rain chart), to the last of them it covers; the grid's failure leaves the columns.
       An amount of 0 with a chance of 10% or more is "Little or no rain": the forecast does not say that there will be none.
       live() after each wait: the reads are kept for the place on show (once()), so a point that answers after another place
       was tapped must not ask for its forecast then. */
    async function next7() {
      putNext(`<p class="fine dr-wait">Reading the National Weather Service forecast…</p>`);
      let P, D;
      try {
        P = (await nwsPoint(lat, lon)).properties;
        if (!live()) return;
        nwsGrid(P).catch(() => {});
        D = fcDays((await nwsForecast(P)).properties.periods || []).slice(0, 7);
        if (!D.length) throw new Error("it gave no days");
      } catch (e) { if (!live()) return; console.warn("the week ahead", e); putNext(`<p class="fine">${wkNo("The National Weather Service", e)} ${RETRY}</p>`); return; }
      if (!live()) return;
      const u = UN.sym("temp"), T = p => (p ? `${fcTemp(p)}°` : "–"), chance = x => (x.pd === null && x.pn === null ? null : Math.max(x.pd, x.pn));
      const say = x => [x.d ? `high ${fcTemp(x.d)}` : "", x.n ? `low ${fcTemp(x.n)}` : ""].filter(Boolean).join(", ");
      putNext(`<div class="dr-7" role="list" aria-label="The next seven days">${D.map(x => { const c = chance(x); return `<div role="listitem"><span class="vh">${esc(x.tonight ? x.n.name : x.wd(true))}: ${say(x)} ${esc(u)}${c === null ? "" : `, ${c}% chance of ${x.what}${x.d && x.pn > x.pd ? " at night" : ""}`}.</span><span aria-hidden="true">${x.tonight ? "Tonight" : x.wd()}</span><b aria-hidden="true">${T(x.d)}</b><span class="lo" aria-hidden="true">${T(x.n)}</span><span class="po" aria-hidden="true">${c === null ? "–" : `${DROP}${c}%`}</span></div>`; }).join("")}</div>
        <p class="dr-qpf" id="drQpf">Reading the rain amount…</p>`);
      let h;
      try {
        const A = fcAmount(D, perDay((await nwsGrid(P)).properties.quantitativePrecipitation, P.timeZone, "sum", Date.now()));
        h = !A.to ? "The forecast gives no rain amount here." : !A.amt ? `<b>${A.maybe ? "Little or no" : "No"} rain</b>${A.what === "rain" ? "" : " or snow"} forecast to ${A.to}.` : `<b>${A.amt}</b> of ${A.what} forecast to ${A.to}.`;
      } catch (e) { console.warn("NWS grid", e); h = `The rain amount could not be read. ${RETRY}`; }
      const x = at("drQpf");
      if (x) x.innerHTML = h;
    }
    drRain = () => { if (live() && at("drRain") && weekOn) rain30(); };
    // the rain's link opens the Rain tab on the same 30 days, so that the total is found there; the Rain button above keeps the period chosen
    const wkBox = at("drWeek");
    if (wkBox) wkBox.addEventListener("click", e => { if (e.target.closest("[data-dr-30]") && (per.preset !== "30" || per.d1 !== Wd.prismLast())) { setPreset("30"); per.ver++; } });
    // the map's date changed (mapDateSoon): the card follows it, and says so to a screen reader while it is on show
    drFill = w => {
      if (!live() || !WG.state.site) return;
      fill(w);
      if (!el.hidden) WG.say(w ? `Drought: ${w.kind === "usdm" ? `the week of ${Wd.dayLabel(w.day)}` : Wd.dayLabel(w.day)}, as on the map` : "Drought: this week");
    };
    // the first card's values asked first (js/h5range.js also puts them first), then Between years' whole series
    const first = fill(mapDate());
    const series = metSeries(driKey, () => { const x = at("drYears"); if (x && x.querySelector(".skeleton")) x.innerHTML = yearsWait(); });
    const jobs = [first, weekDone,
      series.then(S => { if (live()) drawYears(S); }, e => { console.warn("drought index", e); const x = at("drYears"); if (x) x.innerHTML = failed("gridMET's drought index", e); }),
      usdmHistory(),
    ];

    /* the Drought Monitor here, week by week: a record of its own, drawn whatever gridMET's servers do; a new span stops
       the older read and starts again, the weeks already read coming from the browser */
    drWeeks = () => { if (live()) usdmHistory(); };
    async function usdmHistory() {
      const my = ++usdmVer, alive = () => live() && my === usdmVer, own = usdmYears(usdmSpan); // own: the calendar years asked for
      const sel = `<div class="form-grid"><label>Weeks<select id="wxUsdmSpan">${[...USDM_SPANS, ...(own ? [[usdmSpan, usdmSpanName(usdmSpan)]] : [])].map(([y, n]) => `<option value="${y}" ${y === usdmSpan ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label></div>`;
      const top = note => `<div class="card"><div class="card-h"><h3>Drought Monitor here, week by week</h3></div>${sel}<p class="fine" id="drUsdmNote">${note}</p></div>`;
      const wire = () => { const x = $("#wxUsdmSpan"); if (x) x.onchange = e => { usdmSpan = usdmYears(e.target.value) ? e.target.value : +e.target.value; usdmHistory(); }; };
      let box = at("drUsdm");
      if (!box) return;
      box.innerHTML = top("Loading the weekly history…");
      wire();
      let R;
      try {
        R = await usdmWeeks(lat, lon, usdmSpan, alive, (n, t) => { const x = alive() && at("drUsdmNote"); if (x) x.textContent = `Loading the weekly history…${n && t ? ` ${n} of ${t} weeks` : ""}`; });
      } catch (e) { console.warn("Drought Monitor, week by week", e); if (alive() && (box = at("drUsdm"))) { box.innerHTML = top(`${esc(`Weekly history unavailable: ${why(e)}.`)} ${RETRY}`); wire(); } return; }
      if (!alive() || !(box = at("drUsdm"))) return;
      if (!own) drawYear(R); else usdmWeeks(lat, lon, 1, alive, () => {}).then(r => { if (alive()) drawYear(r); }, () => {}); // the Overview's past year is the last 52 weeks, whatever years stand here
      const { days, dm } = R, { n, dry, d0, by } = usdmCount(dm);
      if (own && !n) { box.innerHTML = top(`No weekly map could be read for ${usdmSpanName(usdmSpan)}. ${RETRY}`); wire(); return; }
      const cls = v => DCLASS.find(c => c[0] === `D${v}`), col = v => (v === null || v < 0 ? "rgba(0,0,0,0)" : cls(v)[3]);
      const yrs = [...new Set(days.map(d => ymd(d)[0]))], short = days.length <= 160;
      const sub = `${siteLine()} · U.S. Drought Monitor`;
      box.innerHTML = top(`${dry} of ${n} weeks in drought (D1 to D4) and ${d0} abnormally dry (D0), ${Wd.dayLabel(days[0])} to ${Wd.dayLabel(days[days.length - 1])}.${own ? ` By class, in weeks: ${by.map((k, i) => `D${i} ${k}`).slice(1).join(", ")}.` : ""}${R.missing ? ` ${R.missing} week${R.missing > 1 ? "s" : ""} did not answer: reload to read ${R.missing > 1 ? "them" : "it"}. ${RETRY}` : ""}`)
        + card("wxUsdmHist", "Drought Monitor class, week by week", 200, { file: "drought_monitor_weekly", x: "Week", sub, table: () => usdmTable(days, dm), foot: [`${DCLASS.slice().reverse().map(c => `<span style="display:inline-block;width:10px;height:10px;background:${c[3]};border:1px solid #0002;margin-right:3px"></span>${c[0]}`).join(" &nbsp; ")} &nbsp; No bar: no drought class. Click a week to see its map.`, `The class of each week's map at this point (its record starts in January 2000), ${esc(usdmSrc(R.src))}. ${esc(USDM_CREDIT)}`] })
        + card("wxUsdmShare", "Share of each year in each class", 200, { file: "drought_monitor_by_year", x: "Year", sub, foot: `Weeks in D0 to D4 as a share of the weeks read in each year${yrs.length > 1 && days.length < 52 * yrs.length ? "; the first and last years may be partial" : ""}.` });
      wire();
      Ch.draw("wxUsdmHist", () => ({ type: "bar", data: { labels: days.map(d => Wd.isoDay(d)), datasets: [{ label: "Drought Monitor class", data: dm.map(v => (v === null || v < 0 ? null : v + 1)), backgroundColor: dm.map(col), barPercentage: 1, categoryPercentage: 1 }] },
        options: { maintainAspectRatio: false, animation: false, onClick: (e, els) => { if (els && els.length) TM.showWeek(days[els[0].index]); },
          plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => { const v = dm[c.dataIndex]; return v === null ? "not read" : v < 0 ? "No drought class" : `D${v} ${cls(v)[2]}`; } } } },
          scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: false, callback: (v, k) => { const [y, m, d] = ymd(days[k]); return d > 7 ? "" : m === 0 ? y : short && m % 3 === 0 ? MONTHS[m] : ""; } } },
            y: { min: 0, max: 5, ticks: { stepSize: 1, callback: v => (v ? `D${v - 1}` : "") } } } } }));
      Ch.draw("wxUsdmShare", () => ({ type: "bar", data: { labels: yrs, datasets: DCLASS.slice().reverse().map(c => ({ label: `${c[0]} ${c[2].toLowerCase()}`, data: yrs.map(y => { const a = dm.filter((v, k) => v !== null && ymd(days[k])[0] === y); return a.length ? +((100 * a.filter(v => `D${v}` === c[0]).length) / a.length).toFixed(1) : null; }), backgroundColor: c[3], stack: "s" })) },
        options: { maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false }, plugins: { legend: { position: "bottom" } }, scales: { x: { stacked: true, grid: { display: false }, ticks: { maxRotation: 0, autoSkipPadding: 10 } }, y: { stacked: true, beginAtZero: true, max: 100, title: { display: true, text: "% of the weeks" } } } } }));
      const rec = `${spanText(days[0], days[days.length - 1])}: ${dry} of ${n} weeks in drought (D1 to D4), ${d0} abnormally dry (D0).`;
      chartSay("wxUsdmHist", { read: true, label: `Drought Monitor class here, week by week, ${rec}` });
      chartSay("wxUsdmShare", { read: true, label: `Share of each year in each Drought Monitor class, ${rec}` });
    }
    /* the Overview's past year: the last 52 weeks of the record read above (no request of its own), a cell a week in its
       class's colour, a click its map; left out when the record cannot be read (2026-12-22) */
    function drawYear({ days, dm }) {
      const x = at("drYear"), k0 = Math.max(0, days.length - 52), D = days.slice(k0), V = dm.slice(k0), no = V.filter(v => v === null).length, dry = V.filter(v => v !== null && v >= 1).length;
      if (!x || !D.length || no === D.length) { if (x) x.hidden = true; return; }
      const said = no ? `${dry} of the ${D.length - no} weeks read in drought (D1 or worse); ${no} of the last ${D.length} not read.` : `${dry} of the last ${D.length} weeks in drought (D1 or worse).`, mon = d => `${MONTHS[ymd(d)[1]]} ${ymd(d)[0]}`;
      x.innerHTML = `<div class="card-h"><h3>Past year</h3></div>
        <div class="dr-52" role="img" aria-label="${esc(said)}">${D.map((d, i) => `<button type="button" tabindex="-1" data-dr-wk="${d}"${V[i] === null ? ' style="--c:#fff"' : V[i] < 0 ? "" : ` style="--c:${DM6[V[i] + 1][2]}"`} title="${Wd.dayLabel(d)}: ${V[i] === null ? "not read" : V[i] < 0 ? "no drought" : `D${V[i]}`}"></button>`).join("")}</div>
        <div class="dr-52x"><span>${mon(D[0])}</span><span>${mon(D[D.length - 1])}</span></div>
        <p class="fine">${esc(said)}${hist ? ` <button type="button" class="link" data-goto="droughthist">Week by week →</button>` : ""}</p>`;
      x.hidden = false;
      x.querySelector(".dr-52").onclick = e => { const b = e.target.closest("[data-dr-wk]"); if (b) TM.showWeek(+b.dataset.drWk); };
    }

    function drawYears(S) {
      const [, label, , classed] = DRI.find(x => x[0] === driKey), all = S;
      const yrs = [...new Set(all.days.map(d => ymd(d)[0]))], y1 = yrs[yrs.length - 1];
      if (driFrom === null || !yrs.includes(driFrom)) driFrom = yrs[0];
      if (driTo === null || !yrs.includes(driTo) || driTo < driFrom) driTo = y1;
      // the chosen years only: the history, the year lines to choose from, and each year's share
      const keep = all.days.map((d, k) => k).filter(k => { const y = ymd(all.days[k])[0]; return y >= driFrom && y <= driTo; });
      const days = keep.map(k => all.days[k]), vals = keep.map(k => all.vals[k]), years = yrs.filter(y => y >= driFrom && y <= driTo);
      const { byYear, meanOf, driest, wettest } = dryYears(all), full = years.filter(y => byYear.get(y).length >= 70);
      if (!driYears || !driYears.every(y => yrs.includes(y))) driYears = [...new Set([y1, y1 - 1, driest].filter(y => yrs.includes(y)))];
      const colorOf = v => (!ok(v) ? "rgba(0,0,0,0)" : classed ? (dclass(v) ? dclass(v)[3] : v >= 0 ? "#7fb0d6" : "#d8d6cc") : v < 0 ? C.orange : "#7fb0d6");
      // a click on a date shows the Drought Monitor's map of that week (its record starts in 2000)
      const toMap = (e, els) => { if (els && els.length) { const d = days[els[0].index]; if (d >= Wd.epochDay(2000, 0, 4)) TM.showWeek(d); else WG.util.toast("The Drought Monitor's maps start in January 2000."); } };
      const history = () => ({ type: "bar", data: { labels: days.map(d => Wd.isoDay(d)), datasets: [{ label, data: vals, backgroundColor: vals.map(colorOf), barPercentage: 1, categoryPercentage: 1 }] },
        options: { maintainAspectRatio: false, animation: false, onClick: toMap, plugins: { legend: { display: false }, tooltip: { callbacks: { afterLabel: c => { const cl = classed ? dclass(c.parsed.y) : null; return cl ? `${cl[0]} ${cl[2]}` : classed ? "" : pclass(c.parsed.y); } } } },
          // the year at its first step (1 to 5 January), every 1, 2, 5 or 10 years as the chart is wide: skipped ticks left 1980 alone (2026-12-22)
          scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkip: false, callback(v) {
            const [y, m, d] = days[v] === undefined ? [0, 1, 0] : ymd(days[v]), n = years.length, base = n > 30 ? 5 : n > 12 ? 2 : 1;
            return m === 0 && d <= 5 && y % ([1, 2, 5, 10].find(e => e >= base && (34 * n) / e <= this.chart.width - 50) || 10) === 0 ? y : "";
          } } }, y: axis(label) } } });
      const doyLabels = Array.from({ length: 73 }, (_, k) => { const d = Date.UTC(2001, 0, 1) / 864e5 + k * 5; return `${ymd(d)[2]} ${MONTHS[ymd(d)[1]]}`; });
      const slotOf = new Map(driYears.map((y, k) => [y, k]));
      const yearLine = y => { const pts = new Array(73).fill(null); all.days.forEach((d, i) => { if (ymd(d)[0] === y && ok(all.vals[i])) { const doy = d - Date.UTC(y, 0, 1) / 864e5; pts[Math.min(72, Math.floor(doy / 5))] = all.vals[i]; } });
        const c = YEAR_COLORS[slotOf.get(y) % YEAR_COLORS.length];
        return { label: `${y}${y === driest ? " (driest year)" : y === wettest ? " (wettest year)" : ""}`, data: pts, borderColor: c, backgroundColor: c, pointRadius: 0, borderWidth: y === y1 ? 2.5 : 1.75, spanGaps: true }; };
      const onYear = (e, els) => { if (els && els.length) { const y = driYears[els[0].datasetIndex], d = Wd.epochDay(y, 0, 1) + els[0].index * 5; if (d >= Wd.epochDay(2000, 0, 4)) TM.showWeek(d); } };
      const compare = () => ({ type: "line", data: { labels: doyLabels, datasets: driYears.map(yearLine) },
        options: { maintainAspectRatio: false, animation: false, onClick: onYear, interaction: { mode: "nearest", intersect: false }, plugins: { legend: { position: "bottom" } }, scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkipPadding: 18, maxTicksLimit: 12 } }, y: axis(label) } } });
      const share = () => classed ? { type: "bar", data: { labels: full, datasets: DCLASS.slice().reverse().filter(c => c[0] !== "D0").map(c => ({ label: `${c[0]} ${c[2].toLowerCase()}`, data: full.map(y => { const a = byYear.get(y); return +((100 * a.filter(v => dclass(v) && dclass(v)[0] === c[0]).length) / a.length).toFixed(1); }), backgroundColor: c[3], stack: "s" })) },
        options: { maintainAspectRatio: false, animation: false, interaction: { mode: "index", intersect: false }, plugins: { legend: { position: "bottom" } }, scales: { x: { stacked: true, grid: { display: false }, ticks: { maxRotation: 0, autoSkipPadding: 10 } }, y: { stacked: true, beginAtZero: true, max: 100, title: { display: true, text: "% of the year" } } } } }
        : { type: "bar", data: { labels: full, datasets: [{ label: `Mean ${label}`, data: full.map(y => +meanOf(y).toFixed(2)), backgroundColor: full.map(y => (meanOf(y) < 0 ? C.orange : "#7fb0d6")) }] },
          options: { maintainAspectRatio: false, animation: false, plugins: { legend: { display: false } }, scales: { x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkipPadding: 10 } }, y: axis(`mean ${label}`) } } };
      const sub = `${siteLine()} · gridMET Drought`, yOpt = sel => yrs.slice().reverse().map(y => `<option ${y === sel ? "selected" : ""}>${y}</option>`).join("");
      const box = at("drYears");
      if (!box) return;
      box.innerHTML = `<div class="card"><div class="card-h"><h3>Between years</h3></div>
          <div class="form-grid"><label>Index<select id="wxDri">${DRI.map(([k, n]) => `<option value="${k}" ${k === driKey ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label>
            <label>From<select id="wxDriFrom">${yOpt(driFrom)}</select></label><label>To<select id="wxDriTo">${yOpt(driTo)}</select></label>
            <label>Add a year<select id="wxDriYear" ${driYears.length >= YEAR_COLORS.length ? "disabled" : ""}><option value="">Choose…</option>${yrs.slice().reverse().filter(y => !driYears.includes(y)).map(y => `<option>${y}</option>`).join("")}</select></label></div>
          <div class="chips">${driYears.map((y, k) => `<span class="chip"><i class="yr-sw" style="background:${YEAR_COLORS[k % YEAR_COLORS.length]}"></i>${y}${byYear.get(y).length ? ` · mean ${fmt(meanOf(y), 2)}` : ""} <button class="link" data-dri-drop="${y}" title="Take ${y} off the chart" aria-label="Take ${y} off the chart">✕</button></span>`).join("")}</div></div>
        ${card("wxDriHist", `${label}, ${driFrom}–${driTo}`, 220, { file: `drought_${driKey}_history`, x: "Date", sub, foot: (classed ? DCLASS.slice().reverse().map(c => `<span style="display:inline-block;width:10px;height:10px;background:${c[3]};border:1px solid #0002;margin-right:3px"></span>${c[0]} ≤ ${c[1]}`).join(" &nbsp; ") + " &nbsp; Blue: wetter than usual." : "PDSI below 0 is drier than usual (orange), above 0 wetter (blue). Palmer's classes: -2 to -2.99 moderate drought, -3 to -3.99 severe, -4 or less extreme; 2 and over moderately moist or wetter (the tooltip names each value's class).") + " Click a date to see that week's Drought Monitor map (2000 on)." })}
        ${card("wxDriYears", `${label}, year against year`, 230, { file: `drought_${driKey}_years`, x: "Day of the year", sub, foot: "Click a line to see that week's Drought Monitor map (2000 on)." })}
        ${card("wxDriShare", classed ? `Share of each year in drought (${label})` : `Mean ${label} by year`, 220, { file: `drought_${driKey}_by_year`, x: "Year", sub, foot: classed ? `Each 5-day value in D1 to D4 by the Drought Monitor's SPI and SPEI ranges, as a share of the year; years with 70 or more values${full.length ? ` (${full[0]}–${full[full.length - 1]})` : ""}.` : "" })}
        <p class="fine">Source: gridMET Drought (University of Idaho; Abatzoglou 2013, doi:10.1002/joc.3413), 4 km, every 5 days since 1980, ${viaText(new Set([all.src]))}; the latest values are provisional. SPI: Standardized Precipitation Index; SPEI: Standardized Precipitation-Evapotranspiration Index, over the window named. Classes: U.S. Drought Monitor (droughtmonitor.unl.edu).</p>`;
      Ch.draw("wxDriHist", history);
      Ch.draw("wxDriYears", compare);
      Ch.draw("wxDriShare", share);
      const lastV = all.vals.map(ok).lastIndexOf(true);
      chartSay("wxDriHist", { ended: true, label: `${label}, ${driFrom}–${driTo}${lastV >= 0 ? `: ${signed(all.vals[lastV])} on ${Wd.dayLabel(all.days[lastV])}, the latest` : ""}${driest ? `; driest year ${driest}, wettest ${wettest}` : ""}.` });
      chartSay("wxDriYears", { ended: true, label: `${label} in ${driYears.map(y => `${y}${byYear.get(y).length ? ` (mean ${signed(meanOf(y))})` : ""}`).join(", ")}.` });
      chartSay("wxDriShare", { ended: true, label: `${classed ? `Share of each year in drought by ${label}` : `Mean ${label} by year`}, ${driFrom}–${driTo}.` });
      const redo = () => { driVer++; el.dataset.key = ""; show("drought", el); };
      $("#wxDri").onchange = e => { driKey = e.target.value; redo(); };
      $("#wxDriFrom").onchange = e => { driFrom = +e.target.value; if (driTo < driFrom) driTo = driFrom; drawYears(all); };
      $("#wxDriTo").onchange = e => { driTo = +e.target.value; if (driFrom > driTo) driFrom = driTo; drawYears(all); };
      $("#wxDriYear").onchange = e => { if (e.target.value) { driYears.push(+e.target.value); drawYears(all); } };
      box.querySelectorAll("[data-dri-drop]").forEach(b => { b.onclick = () => { driYears = driYears.filter(y => y !== +b.dataset.driDrop); drawYears(all); }; });
    }
    await Promise.allSettled(jobs);
  };

  /* Spoken status (WG.say, js/util.js) once a section has finished drawing, if it is still on show: ready, or how many
     of its parts could not be read. Drought's History is drawn with Drought, so its reload buttons count too (its section
     on show or not). A reload button in a part css hides within its section is not counted: the Field plan's parts for
     its other tab (data-fp-for, js/fieldplan.js), which the tab on show does not have (2026-12-15) */
  const SAY = { rain: "Rain", temp: "Temperature", forecast: "Forecast", drought: "Drought", soiloverview: "Soil overview", soilmaps: "Soil maps", soilbasin: "Basin", soilmoist: "Soil moisture", fieldplan: "Field plan" };
  const shownIn = (b, box) => { for (let x = b; x && x !== box; x = x.parentElement) if (getComputedStyle(x).display === "none") return false; return true; };
  function sayDone(tab, el) {
    const boxes = [el, tab === "drought" ? document.getElementById("tab-droughthist") : null].filter(Boolean);
    if (!boxes.some(b => !b.hidden)) return;
    const n = boxes.reduce((s, b) => s + [...b.querySelectorAll("button.wx-retry")].filter(r => shownIn(r, b)).length, 0), name = SAY[tab] || tab;
    WG.say(!n ? `${name} ready` : `${name}: ${n} ${n > 1 ? "parts" : "part"} could not be read; ${n > 1 ? "each has" : "it has"} a reload button`);
  }
  async function show(tab, el) {
    const tok = WG.state.token, key = `${tok}|${UN.query()}|${UN.sym("precip")}${UN.sym("temp")}|${tab === "rain" || tab === "temp" ? per.ver : tab === "drought" ? driVer : ""}`;
    if (el.dataset.key === key) { setTimeout(() => WG.charts.resizeAll(), 0); return; } // drawn for this location, units and period
    el.dataset.key = key;
    // each render its own number: one that a Reload replaced (the same key again) stays dead, its late answers dropped
    const g = (el.wgGen = (el.wgGen || 0) + 1), live = () => tok === WG.state.token && el.dataset.key === key && el.wgGen === g;
    try { await RENDER[tab](el, live); }
    catch (e) { console.warn(tab, e); if (live()) el.innerHTML = failed(`the ${tab} data`, e); }
    if (live()) sayDone(tab, el);
  }

  /* ---------- for the Ask box (js/ask_place.js) ----------
     The tabs' own reads and sums, given the tabs' way (the same words, units and rounding), so an answer and the card it
     opens say the same; and the two choices it may set for the card to show it: the Rain and Temperature tabs' period
     and the History tab's weeks. Like the reader's own, they last for the visit. */
  // the days d0 to d1 from the source chosen on the Rain tab, with the normals (null when they are not there in ms more)
  async function daysHere(d0, d1, ms) {
    const tok = WG.state.token, { lat, lon } = WG.state.site, src = per.src, got = new Map(), nor = normals(lat, lon).catch(e => { console.warn("normals", e); return null; });
    let err = null;
    await WG.util.pool(spanYears(d0, d1), 4, async y => { if (WG.state.token !== tok) return; try { got.set(y, await yearData(y, src)); } catch (e) { err = e; } });
    if (WG.state.token !== tok) throw new Error("the place changed");
    if (!got.size) throw err || new Error("no answer");
    const N = await Promise.race([nor, new Promise(r => setTimeout(() => r(null), ms))]);
    const days = Array.from({ length: d1 - d0 + 1 }, (_, i) => d0 + i), of = k => days.map(d => { const g = got.get(ymd(d)[0]), v = g ? g[k][d - g.a] : null; return ok(v) ? v : null; });
    return { N, days, of, src: SRC_SHORT[src], span: spanText(d0, d1) };
  }
  async function rainOver(d0, d1, ms = 12000) { // as drawRain's tiles: the share is of the normal over all the days
    const { N, days, of, src, span } = await daysHere(d0, d1, ms), v = of("prcp"), read = v.filter(ok), tot = sum(read), P = x => UN.fmt("precip", x, UN.dp("precip"));
    const nT = N ? sum(days.map(d => normalRain(N, d))) : null, wi = v.reduce((m, x, i) => (ok(x) && (m < 0 || x > v[m]) ? i : m), -1);
    return { src, span, n: days.length, miss: days.length - read.length, tot: P(tot), dry: !tot, normal: ok(nT) ? P(nT) : "", pct: ok(nT) && nT > 0 ? fmt((100 * tot) / nT, 0) : "", wet: wi >= 0 && v[wi] > 0 ? [P(v[wi]), Wd.dayLabel(days[wi])] : null };
  }
  async function tempOver(d0, d1, ms = 12000) { // as drawTemp's tiles
    const { N, days, of, src, span } = await daysHere(d0, d1, ms), tx = of("tmax"), tn = of("tmin"), I = days.map((_, i) => i).filter(i => ok(tx[i]) && ok(tn[i])), T = v => UN.fmt("temp", v, 1);
    if (!I.length) return { src, span, n: days.length, miss: days.length };
    const mh = mean(I.map(i => tx[i])), ml = mean(I.map(i => tn[i])), off = (x, k) => (N ? x - mean(I.map(i => normalTemp(N, days[i], k))) : null);
    const vs = x => (ok(x) ? { d: `${fmt(Math.abs(dT(x)), 1)} ${UN.sym("temp")}`, up: x >= 0 } : null), hot = I.reduce((m, i) => (m < 0 || tx[i] > tx[m] ? i : m), -1), cold = I.reduce((m, i) => (m < 0 || tn[i] < tn[m] ? i : m), -1);
    return { src, span, n: days.length, miss: days.length - I.length, high: T(mh), low: T(ml), highOff: vs(off(mh, "tx")), lowOff: vs(off(ml, "tn")),
      nHot: tx.filter(v => ok(v) && v >= HOT).length, nCold: tn.filter(v => ok(v) && v <= FROST).length, atHot: UN.fmt("temp", HOT, UN.sym("temp") === "°F" ? 0 : 1), atCold: UN.fmt("temp", FROST, 0), hot: [T(tx[hot]), Wd.dayLabel(days[hot])], cold: [T(tn[cold]), Wd.dayLabel(days[cold])] };
  }
  // the Rain and Temperature tabs put on a period: a preset's key, or first and last day; years: those compared with it
  function setPeriod({ preset, d0, d1, years }) {
    const was = JSON.stringify([per.d0, per.d1, per.normal, per.years]);
    if (preset) setPreset(preset); else Object.assign(per, { preset: "custom", d0: Math.max(d0, DAY0), d1: Math.min(d1, Wd.prismLast()) });
    per.normal = true;
    if (years) { per.years = []; per.slot.clear(); years.forEach(addYear); }
    if (JSON.stringify([per.d0, per.d1, per.normal, per.years]) === was) return;
    per.ver++;
    ["rain", "temp"].forEach(k => { const el = document.getElementById(`tab-${k}`); if (el && !el.hidden && WG.state.site) show(k, el); }); // the one on show; the other when it is opened
  }
  // the History tab's weeks: "2011", "2011-2015", or a span of its list
  function setWeeks(span) { if (span === usdmSpan) return; usdmSpan = span; if (drWeeks) drWeeks(); }
  const ask = { rainOver, tempOver, setPeriod, setWeeks, usdmWeeks, usdmCount, series: () => metSeries("spei90d"), dryYears, cpc: cpcHere, tercile, amount: fcAmount, temp: fcTemp,
    drought: (lat, lon) => once("drOutl", () => droughtOutlook(lat, lon)), droSay, day0: DAY0 };

  // normals and normalTemp: the Field plan's Crop stages part takes the same 1991-2020 normal highs and lows (PRISM) after this season's last day
  return { THEMES, layers, legend, fresh, timeLabel, show, RENDER, card, once, forget, siteLine, wait, failed, ok, usdmDate, usdmLast, usdmAt, usdmHere, usdmRange, usdmTable, usdmSrc, usdmMapUrl, DCLASS, USDM_CREDIT, USDM_DAY0, LA_CREDIT, normals, normalTemp, NORM,
    // js/ask_place.js: the forecast's own reads, kept for the place, and the above
    fcst: { point: nwsPoint, words: nwsForecast, grid: nwsGrid, days: fcDays, perDay }, ask };
})();
