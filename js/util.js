/* Shared helpers. All modules hang off window.WG. */
window.WG = window.WG || {};

WG.util = (function () {
  const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August",
    "September", "October", "November", "December"];
  const COMPASS = ["N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE", "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"];

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  function esc(s) {
    return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  function num(v) {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  function fmt(v, d = 1, dash = "—") {
    const n = num(v);
    return n === null ? dash : n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
  }

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const msToMph = v => v * 2.23694;
  const compass = deg => COMPASS[Math.round((((deg % 360) + 360) % 360) / 22.5) % 16];

  /* Answers kept in this browser for 15 days (Cache Storage), so a place looked at again loads at once instead of asking
     every server again. Only sources whose answer for a place and period stays the same for days: the soil survey,
     the Soil maps tab's point values (USFS 30 m getSamples, USGS DS-801 sites, SoilGrids total N), elevation, land
     cover, county lines, past weather and station records, gridMET's past days, the place search and the Drought
     Monitor's map images of a dated week (the area grid's; a week's map, once out, does not change). Never
     live layers, forecasts, outlooks, the Drought Monitor's current map (usdm_current) or gridMET's day count (its newest
     day). A POST (Soil Data Access, ACIS) is kept under its URL and a hash of its body. Older answers are dropped at the
     next visit. */
  const KEEP_MS = 15 * 864e5, KEEP_BOX = "fg-keep-v1";
  const KEEP = [/^https:\/\/sdmdataaccess\.(nrcs|sc\.egov)\.usda\.gov\//i, /^https:\/\/epqs\.nationalmap\.gov\//, /^https:\/\/api\.open-meteo\.com\/v1\/elevation/,
    /^https:\/\/archive-api\.open-meteo\.com\//, /^https:\/\/www\.mrlc\.gov\/geoserver\/.*request=GetFeatureInfo/i, /^https:\/\/ic\.imagery1\.arcgis\.com\/.*\/identify\?/,
    /^https:\/\/tigerweb\.geo\.census\.gov\//, /^https:\/\/power\.larc\.nasa\.gov\/api\/temporal\//, /^https:\/\/data\.rcc-acis\.org\//,
    /^https:\/\/www\.ncei\.noaa\.gov\/access\/services\/data\//, /^https:\/\/mesonet\.agron\.iastate\.edu\/cgi-bin\/request\//,
    /^https:\/\/thredds\.northwestknowledge\.net\/.*\.ascii\?/, /^https:\/\/nominatim\.openstreetmap\.org\//,
    /^https:\/\/imagery\.geoplatform\.gov\/iipp\/rest\/services\/Soil_Geology\/.*\/ImageServer\/getSamples\?/,
    /^https:\/\/mrdata\.usgs\.gov\/(services\/wfs\/ds801\?|ds-801\/json\/)/, /^https:\/\/rest\.isric\.org\/soilgrids\/v2\.0\/properties\/query\?/,
    /^https:\/\/ndmcgeodata\.unl\.edu\/cgi-bin\/mapserv\.exe\?map=\/ms4w\/apps\/usdm\/map\/usdm_\d{8}_wms\.map&.*REQUEST=GetMap&/,
    /^https:\/\/services\.arcgis\.com\/cJ9YHowT8TU7DUyn\/arcgis\/rest\/services\/(Soilloss_Existinglandcover_tonnes_|RUSLE_SoilLossSedimentLoads_CONUS)\//];
  const keepOn = (() => { try { return typeof caches !== "undefined" && window.isSecureContext; } catch (e) { return false; } })();
  let keepBox = null;
  const keepOpen = () => (keepBox = keepBox || caches.open(KEEP_BOX));
  function keepKey(url, opts) {
    if (!keepOn || !KEEP.some(re => re.test(url))) return null;
    const m = (opts.method || "GET").toUpperCase();
    if (m === "GET") return url;
    if (m !== "POST" || typeof opts.body !== "string") return null;
    let h = 0x811c9dc5, g = 7; // FNV-1a and a second hash, with the length: a collision would need all three to match
    for (let k = 0; k < opts.body.length; k++) { const c = opts.body.charCodeAt(k); h = Math.imul(h ^ c, 16777619); g = (Math.imul(g, 31) + c) | 0; }
    return `${url}${url.includes("?") ? "&" : "?"}__fgpost=${(h >>> 0).toString(36)}.${(g >>> 0).toString(36)}.${opts.body.length}`;
  }
  async function kept(key) {
    try {
      const box = await keepOpen(), r = await box.match(key);
      if (!r) return null;
      if (Date.now() - +r.headers.get("x-fg-kept") < KEEP_MS) return r;
      box.delete(key);
    } catch (e) { /* storage off */ }
    return null;
  }
  // r is cloned at once, before its body is read by the caller; good(text), if given, refuses an answer not worth
  // keeping (an error a server sends with HTTP 200, a point with no value that may be filled later)
  function keep(key, r, good) {
    const c = r.clone();
    (async () => {
      try { const b = await c.blob(); if (good && !good(await b.text())) return; await (await keepOpen()).put(key, new Response(b, { headers: { "Content-Type": c.headers.get("Content-Type") || "", "x-fg-kept": String(Date.now()) } })); }
      catch (e) { /* storage full or off: asked again next time */ }
    })();
  }
  // answers older than 15 days dropped, a little after the page has loaded
  if (keepOn) setTimeout(async () => {
    try { const box = await keepOpen(); for (const k of await box.keys()) { const r = await box.match(k); if (!r || !(Date.now() - +r.headers.get("x-fg-kept") < KEEP_MS)) await box.delete(k); } }
    catch (e) { /* storage off */ }
  }, 15000);
  /* a small JSON object the app works out itself (a file's HDF5 layout, a cell's drought series), kept in the same box
     under a key of its own (a URL with a query of the app's: it is never fetched) and read back while younger than ms;
     null when missing, older or unreadable. NaN and the infinities are kept as strings, as JSON has none. */
  const revive = (k, v) => (v === "__NaN" ? NaN : v === "__Infinity" ? Infinity : v === "__-Infinity" ? -Infinity : v);
  async function stashGet(key, ms = KEEP_MS) {
    if (!keepOn) return null;
    try { const r = await (await keepOpen()).match(key); return r && Date.now() - +r.headers.get("x-fg-kept") < ms ? JSON.parse(await r.text(), revive) : null; } catch (e) { return null; }
  }
  function stashPut(key, obj) {
    if (!keepOn) return;
    (async () => {
      try {
        const s = JSON.stringify(obj, (k, v) => (typeof v === "number" && !Number.isFinite(v) ? `__${v}` : v)); // at once, before the caller can change obj
        await (await keepOpen()).put(key, new Response(s, { headers: { "Content-Type": "application/json", "x-fg-kept": String(Date.now()) } }));
      } catch (e) { /* not JSON (a BigInt, a cycle), storage full or off: worked out again next time */ }
    })();
  }
  const keptInfo = async () => { try { const box = await keepOpen(); return (await box.keys()).length; } catch (e) { return 0; } };
  const keepClear = () => (keepOn ? caches.delete(KEEP_BOX).then(() => { keepBox = null; }) : Promise.resolve());

  /* Pacing, never a quota: at most 6 requests from this page are open to one server at the same instant; more wait in
     line, first come first served, and each is sent as soon as one before it is answered, so a visitor can ask as much
     and for as long as they like. With 50 to 75 visitors at once this keeps each page from opening dozens of
     connections to one small server (Soil Data Access, The National Map) at the same moment. A request holds its place
     from when it is sent until its answer starts (the headers), not while a long answer downloads; the time spent in
     line does not count against its time limits; a caller's stop takes a waiting request out of the line unsent. The
     app's own files (same origin) skip the line: the GitHub Pages CDN is not the bottleneck. Leaflet's map tiles and
     WMS images are <img> loads, outside this; the browser paces those itself. */
  const PER_HOST = 6, lines = new Map(); // host -> { open: sent and not yet answered, wait: in line }
  function slot(host, sig) {
    let L = lines.get(host);
    if (!L) lines.set(host, (L = { open: 0, wait: [] }));
    return new Promise((res, rej) => {
      if (sig.aborted) { rej(sig.reason); return; }
      if (L.open < PER_HOST) { L.open++; res(); return; }
      const w = {
        go: () => { sig.removeEventListener("abort", w.off); res(); },
        off: () => { const k = L.wait.indexOf(w); if (k >= 0) { L.wait.splice(k, 1); rej(sig.reason); } },
      };
      L.wait.push(w);
      sig.addEventListener("abort", w.off, { once: true });
    });
  }
  // a place let go passes straight to the first in line
  function free(host) { const L = lines.get(host), w = L.wait.shift(); if (w) w.go(); else L.open--; }

  /* A server that keeps failing is left alone for a while, in this browser: after 3 failures in a row (no connection,
     an answer without a CORS header, HTTP 5xx or 429), its requests fail at once for 2 minutes with "<host> is not
     answering; to avoid crowding the server, the app waits 2 minutes before asking again", which the cards show with
     their reload icon; then one request goes as a trial, the others
     waiting for it, and its success lets them all through again (its failure: 2 minutes more). With 100 visitors at
     once, a server that is down then gets one request every 2 minutes from each page, not dozens, and is not met by
     every page at once when it comes back. Any other answer (a 404 too) is an answer and ends the count, as does any
     success; a caller's stop and this module's own time limits count neither way. */
  const BRK_N = 3, BRK_MS = 120000, brk = new Map(); // host -> { fails, until, trial, end }
  const busy = host => Object.assign(new Error(`${host} is not answering; to avoid crowding the server, the app waits 2 minutes before asking again`), { busy: true });
  // null: let through; the host's state: let through as its trial; throws when the host is left alone
  async function pass(host) {
    for (;;) {
      const B = brk.get(host);
      if (!B || B.fails < BRK_N) return null;
      if (B.trial) { await B.trial; continue; }
      if (Date.now() < B.until) throw busy(host);
      B.trial = new Promise(res => { B.end = res; });
      return B;
    }
  }
  // bad: true a failure, false an answer, null neither; trial: what pass() gave this request
  function mark(host, bad, trial) {
    let B = brk.get(host);
    if (bad === false) { if (B) { brk.delete(host); if (B.end) B.end(); } return; }
    if (bad) {
      if (!B) brk.set(host, (B = { fails: 0, until: 0, trial: null, end: null }));
      if (++B.fails === BRK_N) console.warn(`${host} failed ${BRK_N} times in a row: left alone for 2 minutes`);
      if (B.fails >= BRK_N) B.until = Date.now() + BRK_MS;
    }
    if (trial && trial === B && B.trial) { B.trial = null; B.end(); }
  }

  /* Asked again, at most twice, when the server is busy or failing (HTTP 429, 502, 503, 504): after about 1 s, then
     3 s, each times a random 0.5 to 1.5 so that pages turned away at the same moment do not all come back at once,
     or after the server's Retry-After (seconds or a date, where the server lets pages read it), at least 0.5 s (a
     Retry-After of 0 or a past date would send the page straight back to a server that said it is busy) and at most
     20 s. The place in line is let go while it waits. A request that did not get through (fetch's TypeError) is asked
     again once only, and not at all when it was sent while its server was "cut off": 2 such failures in a row from
     that server in this visit, with no answer between (any answer from it, of any status, ends that). The browser
     gives the same TypeError, with nothing more said, for a dropped connection, which a second try mends, and for an
     answer without a CORS header, which no try mends: the University of Idaho's file server
     (www.northwestknowledge.net/metdata/data) sends none for any file since mid-November 2026, and The National Map's
     3DEP getSamples has failed that way too. With two more tries each such request was 3 requests and 3 console
     errors; now the first to a server are 2 each and the rest 1, and a dropped connection still gets its second try.
     The app's own files (same origin) cannot be refused that way and keep both tries. A 502, a 504 or a request that
     did not get through is asked again only when it failed within 8 s: one that came later is most likely a gateway
     that has already waited its own limit for the server behind it (an NHDPlus HR query failed after 10 s on 12 Nov
     2026), and two more tries would triple the wait for an error. Never on another 4xx (the same question gets the
     same answer), on the caller's stop, or on this module's own time limit (a 45 s wait should not become 135 s). POST
     is asked again too: the app's POSTs are read-only queries (Soil Data Access, ACIS, The National Map's query by
     POST), so a second ask changes nothing on the server. A caller with another server to turn to asks one time only
     (opts.once: js/basins.js, the area tool's USGS NHD, whose copies are read at once after a 502, and the check of
     gridMET's file server in js/wind.js); three tries would also count three failures, enough to leave the whole
     server alone (above). */
  const BUSY = new Set([429, 503]), GATE = new Set([502, 504]), SLOW_MS = 8000, BACK = [1000, 3000], BACK_MAX = 20000;
  const CUT_N = 2, cut = new Map(); // host -> requests to it in a row that did not get through (fetch's TypeError), no answer between
  // more: a TypeError may be asked again (this request's first, to a server not cut off when it was sent; the app's own files: always)
  const again = (r, err, ms, more) => (err ? err instanceof TypeError && more && ms < SLOW_MS : BUSY.has(r.status) || (GATE.has(r.status) && ms < SLOW_MS));
  function backoff(r, k) {
    const h = r ? (r.headers.get("Retry-After") || "").trim() : "", ms = !h ? NaN : /^\d+$/.test(h) ? h * 1000 : Date.parse(h) - Date.now();
    return Math.min(BACK_MAX, Number.isFinite(ms) ? Math.max(500, ms) : BACK[k] * (0.5 + Math.random()));
  }
  const nap = (ms, sig) => new Promise((res, rej) => {
    if (sig.aborted) { rej(sig.reason); return; }
    const off = () => { clearTimeout(t); rej(sig.reason); }, t = setTimeout(() => { sig.removeEventListener("abort", off); res(); }, ms);
    sig.addEventListener("abort", off, { once: true });
  });
  const where = url => { try { const u = new URL(url, location.href); return { host: u.host, own: u.origin === location.origin }; } catch (e) { return { host: "the server", own: false }; } };

  /* One request through its server's line, asked again as above. o.timeoutMs caps the whole answer and o.headerMs the
     wait for it to start, both counted from when it is sent (anew for each try), never while it waits. o.read(r) reads
     the answer within o.timeoutMs; without it the Response is returned, and o.timeoutMs and the caller's signal still
     cover the reading of its body. o.plain: a time limit stops the request with no message of its own (fetchText's
     way, kept). A caller's stop with no reason of its own is DOMException "Stopped", as before. */
  async function send(url, opts = {}, o = {}) {
    const { host, own } = where(url), sig = opts.signal, ctrl = new AbortController();
    const stop = () => ctrl.abort(sig.reason && sig.reason.name !== "AbortError" ? sig.reason : new DOMException("Stopped", "AbortError"));
    let timer = 0, hdr = 0, lent = false, over = false;
    const late = () => { over = true; if (o.plain) ctrl.abort(); else ctrl.abort(new Error(`${host} did not answer in time`)); };
    if (sig) { if (sig.aborted) stop(); else sig.addEventListener("abort", stop, { once: true }); }
    try {
      for (let k = 0, nt = 0; ; k++) { // nt: this request's tries that did not get through
        if (!own) await slot(host, ctrl.signal);
        let r = null, err = null, t0 = 0, B = null, open = true;
        try {
          if (!own) B = await pass(host);
          if (o.timeoutMs) timer = setTimeout(late, o.timeoutMs);
          if (o.headerMs) hdr = setTimeout(late, o.headerMs);
          open = own || (cut.get(host) || 0) < CUT_N; // the server not cut off as this try is sent
          t0 = Date.now();
          r = await fetch(url, { ...opts, signal: ctrl.signal });
        } catch (e) { err = e; } finally { clearTimeout(hdr); if (!own) free(host); }
        if (!own && !(err && err.busy)) mark(host, err ? (ctrl.signal.aborted || over ? null : true) : r.status >= 500 || r.status === 429, B);
        const blocked = err instanceof TypeError && !ctrl.signal.aborted;
        if (blocked) nt++;
        if (!own) { if (r) cut.delete(host); else if (blocked) cut.set(host, (cut.get(host) || 0) + 1); }
        if (k < BACK.length && !opts.once && !ctrl.signal.aborted && again(r, err, Date.now() - t0, own || (open && nt === 1))) {
          clearTimeout(timer);
          const ms = backoff(r, k);
          if (r && r.body) r.body.cancel().catch(() => {});
          await nap(ms, ctrl.signal);
          continue;
        }
        /* the browser's own words for a request that did not get through ("Failed to fetch", "NetworkError when
           attempting to fetch resource", "Load failed"), said plainly with the server's name; still a TypeError, which
           callers test for. The browser gives the same TypeError for an answer without a CORS header, which it hides
           from the page (gridMET's file server), so the words say that too (owner, 2026-12-21: "do all"), but not for the
           app's own files, which no CORS header can refuse (review of 2026-12-21); both keep "did not answer", which
           js/wind.js and js/soilmaps.js look for */
        if (err) throw err instanceof TypeError ? Object.assign(new TypeError(`${host} did not answer${own ? "" : ", or does not let web pages read its answer"}: the server may be down, or the connection dropped`), { cause: err }) : err;
        if (!o.read) { lent = true; return r; }
        return await o.read(r);
      }
    } finally {
      if (!lent) { clearTimeout(timer); clearTimeout(hdr); if (sig) sig.removeEventListener("abort", stop); }
    }
  }
  /* fetch(url, opts) through the server's line, asked again as above: the Response, for the modules that read it
     themselves (byte ranges, GeoTIFFs, HEAD). timeoutMs caps the whole answer, its body too (0: none), and headerMs the
     wait for it to start, both from when it is sent; opts.signal stops it in line, between tries or while its body is read. */
  const fetchQ = (url, opts = {}, timeoutMs = 0, headerMs = 0) => send(url, opts, { timeoutMs, headerMs });

  /* One request for the same GET asked again while it is on its way (two cards, or a card and a map, asking one URL at
     once): the later callers share the first one's answer, each stopped by its own signal, and the request itself stops
     only when every caller has stopped. The first caller's time limits stand. fetchJSON parses the text for each
     caller, so no caller sees another's changes. (fetchQ is not shared: its callers read the Response themselves.) */
  const flying = new Map(); // key -> { p, ctrl, users }
  const getKey = (kind, url, opts = {}) => ((opts.method || "GET").toUpperCase() === "GET" && !opts.body ? `${kind} ${url} ${JSON.stringify(opts.headers || {})}` : null);
  function shared(key, sig, run) {
    if (!key) return run(sig);
    let f = flying.get(key);
    if (!f) {
      const ctrl = new AbortController(), done = () => { if (flying.get(key) === f) flying.delete(key); };
      f = { ctrl, users: 0, p: run(ctrl.signal) };
      flying.set(key, f);
      f.p.then(done, done);
    }
    if (!sig) { f.users = Infinity; return f.p; }
    const why = () => (sig.reason && sig.reason.name !== "AbortError" ? sig.reason : new DOMException("Stopped", "AbortError"));
    if (sig.aborted) return Promise.reject(why());
    f.users++;
    return new Promise((res, rej) => {
      const off = () => { rej(why()); if (--f.users === 0) { if (flying.get(key) === f) flying.delete(key); f.ctrl.abort(why()); } };
      sig.addEventListener("abort", off, { once: true });
      f.p.then(v => { sig.removeEventListener("abort", off); res(v); }, e => { sig.removeEventListener("abort", off); rej(e); });
    });
  }

  /* headerMs caps the wait for the server to start answering; timeoutMs caps the whole download; a caller's own signal
     (opts.signal) cancels the request too. good(json), if given: whether a kept source's answer is kept (as keep). */
  async function fetchJSON(url, opts = {}, timeoutMs = 45000, headerMs = timeoutMs, good = null) {
    const key = keepKey(url, opts), hit = key && (await kept(key));
    if (hit) { try { return await hit.json(); } catch (e) { /* a broken copy: asked again */ } }
    return JSON.parse(await shared(getKey("J", url, opts), opts.signal, sig => send(url, { ...opts, signal: sig }, { timeoutMs, headerMs, read: async r => {
      if (!r.ok) {
        let msg = r.status + " " + r.statusText;
        try { const j = await r.json(); msg = j.reason || j.message || msg; } catch (e) { /* not json */ }
        throw new Error(msg);
      }
      if (key) keep(key, r, good && (t => good(JSON.parse(t))));
      return r.text();
    } })));
  }

  async function fetchText(url, timeoutMs = 45000, headerMs = timeoutMs, good = null) { // good(text): as fetchJSON's
    const key = keepKey(url, {}), hit = key && (await kept(key));
    if (hit) { try { return await hit.text(); } catch (e) { /* a broken copy: asked again */ } }
    return shared(getKey("T", url), null, () => send(url, {}, { timeoutMs, headerMs, plain: true, read: async r => {
      if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
      if (key) keep(key, r, good);
      return r.text();
    } }));
  }

  /* a file as a Blob; type: a pattern its Content-Type must match, as some servers answer an error with a page and
     HTTP 200 (MapServer's XML for a map it cannot draw): such an answer is an error, and is not kept */
  async function fetchBlob(url, timeoutMs = 45000, type = null) {
    const key = keepKey(url, {}), hit = key && (await kept(key));
    if (hit) { try { const b = await hit.blob(); if (!type || type.test(b.type)) return b; } catch (e) { /* a broken copy: asked again */ } }
    return shared(getKey(`B ${type || ""}`, url), null, () => send(url, {}, { timeoutMs, read: async r => {
      if (!r.ok) throw new Error(`${r.status} ${r.statusText}`);
      const ct = r.headers.get("Content-Type") || "";
      if (type && !type.test(ct)) { const t = await r.text().catch(() => ""); throw new Error(`the server answered ${ct || "no type"}${t ? `: ${t.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim().slice(0, 160)}` : ""}`); }
      if (key) keep(key, r);
      return r.blob();
    } }));
  }

  /* Map items through an async fn with at most n requests in flight; results keep input order. */
  async function pool(items, n, fn) {
    const out = new Array(items.length);
    let next = 0;
    await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
      while (next < items.length) { const k = next++; out[k] = await fn(items[k], k); }
    }));
    return out;
  }

  function debounce(fn, ms) {
    let t;
    return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); };
  }
  /* a handler for "wg-mapdate" (a map's date chosen on the time slider, a legend or a tab, or its layer turned on or
     off): fn runs once the date rests, ms after the last change and not while the time slider plays or makes a GIF, so
     a drag or a play reads nothing for the frames passed over */
  function rested(fn, ms = 400) {
    let t = 0;
    const go = () => { clearTimeout(t); t = setTimeout(() => { if (WG.timeslider && WG.timeslider.playing) go(); else fn(); }, ms); };
    return go;
  }

  /* Parse "32.7, -101.9", "32.7 N 101.9 W", or DMS "32°44'9\"N 101°57'18\"W". */
  function parseCoords(text) {
    if (!text) return null;
    const s = text.trim().toUpperCase().replace(/[′’']/g, "'").replace(/[″”"]/g, '"');
    const dms = /(-?\d+(?:\.\d+)?)\s*[°D\s]\s*(?:(\d+(?:\.\d+)?)\s*['M\s]\s*)?(?:(\d+(?:\.\d+)?)\s*["S]?\s*)?([NSEW])?/g;
    const parts = [];
    let m;
    while ((m = dms.exec(s)) && parts.length < 2) {
      if (m[0].trim() === "") { dms.lastIndex++; continue; }
      let v = Math.abs(parseFloat(m[1])) + (m[2] ? parseFloat(m[2]) / 60 : 0) + (m[3] ? parseFloat(m[3]) / 3600 : 0);
      if (m[1].startsWith("-")) v = -v;
      parts.push({ v, h: m[4] || null });
    }
    if (parts.length !== 2) {
      const plain = s.match(/(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)/);
      if (!plain) return null;
      parts.length = 0;
      parts.push({ v: parseFloat(plain[1]), h: null }, { v: parseFloat(plain[2]), h: null });
    }
    let [a, b] = parts;
    // hemisphere letters decide order/sign
    if (a.h === "E" || a.h === "W") [a, b] = [b, a];
    let lat = a.v, lon = b.v;
    if (a.h === "S") lat = -Math.abs(lat);
    if (b.h === "W") lon = -Math.abs(lon);
    if (b.h === "E") lon = Math.abs(lon);
    // US users often omit the minus on longitude
    if (!b.h && lon > 60 && lon < 130 && lat > 15 && lat < 50) lon = -lon;
    if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
    return { lat, lon };
  }

  /* A message at the foot of the page. Since 2026-12-22 (the design round: messages of 20 words left after 3.5 s) it stays
     as long as it takes to read, 60 ms a character and at least 3.5 s, or 8 s with a button, and while the mouse is on it or
     the focus in it; it has a × and can carry one button that does what it says ({ label, fn }). The focus does not move
     to it: its role=status reads it out. #toast keeps its id, as js/mapimage.js hides it by that. */
  const TS = { timer: 0, ms: 0, hold: false, wired: false, from: null };
  const toastGo = (ms = TS.ms) => { clearTimeout(TS.timer); if (!TS.hold) TS.timer = setTimeout(toastHide, ms); };
  function toastHide() {
    const t = $("#toast");
    clearTimeout(TS.timer);
    TS.hold = false;
    if (!t || t.hidden) return;
    const back = t.contains(document.activeElement) ? TS.from : null; // closed with the keyboard: the focus goes back to where it was
    t.hidden = true;
    if (back && back.isConnected) back.focus({ preventScroll: true });
  }
  function toast(msg, ms = 3500, act = null) {
    const t = $("#toast"), text = String(msg ?? "");
    if (!TS.wired) {
      TS.wired = true;
      t.addEventListener("pointerenter", e => { if (e.pointerType === "mouse") { TS.hold = true; clearTimeout(TS.timer); } });
      t.addEventListener("pointerleave", () => { if (!t.contains(document.activeElement)) { TS.hold = false; toastGo(Math.min(TS.ms, 3500)); } });
      t.addEventListener("focusin", e => { if (!t.contains(e.relatedTarget)) TS.from = e.relatedTarget; TS.hold = true; clearTimeout(TS.timer); });
      t.addEventListener("focusout", e => { if (!t.contains(e.relatedTarget)) { TS.hold = false; toastGo(Math.min(TS.ms, 3500)); } });
    }
    if (!t.contains(document.activeElement)) TS.from = document.activeElement;
    const say = document.createElement("span");
    say.textContent = text;
    const bt = (label, cls, fn) => { const b = document.createElement("button"); b.type = "button"; b.textContent = label; if (cls) { b.className = cls; b.setAttribute("aria-label", "Close"); } b.addEventListener("click", fn); return b; };
    t.replaceChildren(say, ...(act && act.label ? [bt(act.label, "", () => { toastHide(); act.fn(); })] : []), bt("×", "toast-x", toastHide));
    t.hidden = false;
    TS.hold = t.matches(":hover") && matchMedia("(hover: hover)").matches;
    TS.ms = Math.max(ms || 3500, text.length * 60, act && act.label ? 8000 : 0);
    toastGo();
  }

  function download(name, text, type = "text/plain") {
    const blob = new Blob([text], { type });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  /* Ordinary least squares with a two-sided t-test on the slope. */
  function linreg(xs, ys) {
    const n = xs.length;
    if (n < 3) return null;
    const mx = xs.reduce((a, b) => a + b, 0) / n;
    const my = ys.reduce((a, b) => a + b, 0) / n;
    let sxx = 0, sxy = 0, syy = 0;
    for (let i = 0; i < n; i++) {
      sxx += (xs[i] - mx) ** 2; sxy += (xs[i] - mx) * (ys[i] - my); syy += (ys[i] - my) ** 2;
    }
    const slope = sxy / sxx;
    const icpt = my - slope * mx;
    const sse = Math.max(syy - slope * sxy, 0);
    const se = Math.sqrt(sse / (n - 2) / sxx);
    const t = se > 0 ? slope / se : 0;
    const TCRIT = [0, 12.71, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179,
      2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074, 2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042];
    const tc = TCRIT[Math.min(n - 2, 30)] || 2.0;
    return { slope, icpt, t, significant: Math.abs(t) > tc, r2: syy > 0 ? (slope * sxy) / syy : 0 };
  }

  /* Small JSON cache in localStorage; failures are silently ignored. */
  const cache = {
    get(key) {
      try { const s = localStorage.getItem("wg:" + key); return s ? JSON.parse(s) : null; } catch (e) { return null; }
    },
    set(key, val) {
      try { localStorage.setItem("wg:" + key, JSON.stringify(val)); } catch (e) { /* quota/private mode */ }
    },
  };

  /* keyboard focus to the first heading on show in box (a card, a tab) after a link has opened it, so it is not left on
     the link in a tab just hidden; tabindex -1 lets the heading take focus without joining the Tab order. true if it did. */
  function focusHead(box) {
    const h = box && [...box.querySelectorAll("h2, h3, h4")].find(x => x.getClientRects().length);
    if (!h) return false;
    if (!h.hasAttribute("tabindex")) h.setAttribute("tabindex", "-1");
    h.focus({ preventScroll: true });
    return document.activeElement === h;
  }

  /* The parts the cards share (2026-12-22, the design round), so that each keeps its answer in view and its details one
     tap away. info: the Field plan's (i), its box closed on an outside click or Esc by js/fieldplan.js on every theme.
     html is HTML; label, plain words, is the button's name. */
  const info = (html, label = "More about this") => `<details class="fp-i"><summary title="${esc(label)}" aria-label="${esc(label)}">i</summary><div class="fp-i-box">${html}</div></details>`;
  /* foldCard: a card that is itself a fold, its answer beside its title (HTML the caller has escaped). Closed at first; one
     opened stays open for the visit when it is drawn again, by its id. Those of the tab on show open for a print and
     shut after it. */
  const FOLDS = new Set();
  const foldCard = ({ id, title, answer = "", tools = "", body = "" }) => `<details class="card fold-card" data-fold="${esc(id)}"${FOLDS.has(id) ? " open" : ""}><summary><h3>${title}</h3>${answer ? `<span class="fold-a">${answer}</span>` : ""}</summary><div class="fold-b">${tools ? `<div class="card-tools">${tools}</div>` : ""}${body}</div></details>`;
  let printed = []; // the folds a print opened
  document.addEventListener("toggle", e => { // it does not bubble: caught on its way down
    const d = e.target;
    if (!d.matches || !d.matches("details.fold-card[data-fold]") || printed.includes(d)) return;
    if (d.open) FOLDS.add(d.dataset.fold); else FOLDS.delete(d.dataset.fold);
  }, true);
  addEventListener("beforeprint", () => { printed = [...document.querySelectorAll(".tab:not([hidden]) details.fold-card:not([open])")]; printed.forEach(d => { d.open = true; }); });
  addEventListener("afterprint", () => { const list = printed; list.forEach(d => { d.open = false; }); setTimeout(() => { printed = []; }, 0); });
  /* why: plain words for a read that failed, for the cards; the error itself stays in the console */
  function why(e) {
    const m = String((e && e.message) || e || "");
    if (/Failed to fetch|NetworkError|Load failed|the server may be down/i.test(m)) return "the server could not be reached"; // the browser's own words, or send()'s for them
    if (/abort|timed? ?out|did not answer/i.test(m)) return "the server did not answer in time";
    return m;
  }

  return { MONTHS, MONTHS_LONG, COMPASS, $, $$, esc, num, fmt, clamp, msToMph, compass, fetchJSON, fetchText, fetchBlob, fetchQ, keptInfo, keepClear, stashGet, stashPut, pool, debounce, rested,
    parseCoords, toast, toastHide, info, foldCard, why, download, linreg, cache, focusHead };
})();

/* Spoken status for screen readers, in the hidden polite live region #srSay (index.html): a place loading, the wind
   erosion answer, a panel section ready or with parts that could not be read. Words that come within 400 ms of each
   other are read as one message ("A. B."), at most about one message a second. The region is emptied first and filled
   100 ms later, so the same words are read again. Without #srSay it does nothing. */
WG.say = (function () {
  let queue = [], timer = 0, last = 0;
  const dot = t => (/[.!?]$/.test(t) ? t : `${t}.`);
  function flush() {
    timer = 0;
    const box = document.getElementById("srSay"), text = queue.length > 1 ? queue.map(dot).join(" ") : queue[0];
    queue = [];
    if (!box || !text) return;
    last = Date.now();
    box.textContent = "";
    setTimeout(() => { box.textContent = text; }, 100);
  }
  return function say(text) {
    const t = String(text ?? "").replace(/\s+/g, " ").trim();
    if (!t || !document.getElementById("srSay")) return;
    if (!queue.includes(t)) queue.push(t);
    if (!timer) timer = setTimeout(flush, Math.max(400, last + 1000 - Date.now()));
  };
})();
