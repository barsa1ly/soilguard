/* The names on the map: cities, towns and counties, drawn by the app itself (since v=149) in white with a wide dark
   edge, so they read on the Satellite base, on a data layer and on bare fields alike. Esri's names layers were tried
   first: World_Reference_Overlay (drawn for light maps: dark grey text that disappears on imagery) and
   World_Boundaries_and_Places (drawn for imagery, but small and thin: still hard to read on busy fields).
   The names come from data/names (tools/build_names.py), the Census place list of data/places.txt, one file a state,
   read for the chosen states (a state's file at zoom 7 or more when more than four states are chosen; before that the
   places of 50,000 people or more, data/names/US.txt). Which names: at each zoom the places of at least so many
   people (MIN), the counties from zoom 9, the biggest first; a name that would overlap one already placed is left out,
   and a town's dot with it. The names are SVG text, its look in attributes, so the map image (js/mapimage.js) draws
   them where they are on the screen, sharp at any size; in the image a system font stands in for Inter (an SVG drawn
   as a picture can't use the page's web fonts). On the Topographic or Plain base (light), dark text with a white edge. */
(function () {
  "use strict";
  const WG = (window.WG = window.WG || {});
  const NS = "http://www.w3.org/2000/svg";
  const FONT = 'Inter, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
  // the fewest people a place needs to be named, by zoom (index); from zoom 11 every place, then thinned by overlap
  const MIN = [Infinity, Infinity, Infinity, 1e6, 5e5, 1.5e5, 5e4, 1.2e4, 4000, 1500, 400];
  const COUNTY_Z = 9, DOT_Z = 10, FEW = 4, RETRY_MS = 30000;
  const LOOK = {
    dark: { fill: "#ffffff", county: "#f7e8c3", edge: "#0b0f0d", edgeOp: 0.9, dot: "#ffffff", dotEdge: "#0b0f0d" },
    light: { fill: "#1d2621", county: "#6b5226", edge: "#ffffff", edgeOp: 0.95, dot: "#1d2621", dotEdge: "#ffffff" },
  };
  const EDGE = 3.6; // the text's dark edge, drawn under the letters (paint-order): half of it shows

  const parse = (text, st) => text.split(/\r?\n/).filter(Boolean).map(l => {
    const f = l.split("|"), o = st ? 0 : 1; // US.txt has the state after the name
    return { n: f[0], st: st || f[1], lat: +f[1 + o], lon: +f[2 + o], k: f[3 + o], p: +f[4 + o] || 0 };
  });

  // the look of a name: counties in italics, a place's size and weight by its people
  const styleOf = r => (r.k === "k" ? { size: 11.5, weight: 600, italic: true }
    : { size: r.p >= 1e6 ? 15.5 : r.p >= 2e5 ? 14.5 : r.p >= 5e4 ? 13.5 : r.p >= 1e4 ? 13 : 12.5, weight: r.p >= 5e4 ? 700 : 600, italic: false });
  const ctx = document.createElement("canvas").getContext("2d"), widths = new Map();
  const widthOf = (t, s) => {
    const font = `${s.italic ? "italic " : ""}${s.weight} ${s.size}px ${FONT}`, key = `${font}|${t}`;
    if (!widths.has(key)) { ctx.font = font; widths.set(key, ctx.measureText(t).width); }
    return widths.get(key);
  };

  // boxes placed so far, in a grid of 64-pixel cells, to test a new name against its neighbours only
  function grid() {
    const cells = new Map(), C = 64, keys = (b, f) => {
      for (let i = Math.floor(b[0] / C); i <= Math.floor(b[2] / C); i++) for (let j = Math.floor(b[1] / C); j <= Math.floor(b[3] / C); j++) f(`${i},${j}`);
    };
    return {
      free: b => { let ok = true; keys(b, k => { if (ok) for (const o of cells.get(k) || []) if (b[0] < o[2] && b[2] > o[0] && b[1] < o[3] && b[3] > o[1]) { ok = false; break; } }); return ok; },
      add: b => keys(b, k => { if (!cells.has(k)) cells.set(k, []); cells.get(k).push(b); }),
    };
  }

  const NameLayer = L.SVG.extend({
    options: { pane: "labels", padding: 0.5, version: "1", attribution: "Names: U.S. Census Bureau" },
    initialize(opts) {
      L.SVG.prototype.initialize.call(this, opts);
      this._states = []; this._rows = {}; this._wait = {}; this._failed = {}; this._us = null; this._look = LOOK.dark;
    },
    onAdd(map) {
      L.SVG.prototype.onAdd.call(this, map);
      this.on("update", this._draw, this);
      this._draw();
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { widths.clear(); this._draw(); });
    },
    onRemove(map) {
      this.off("update", this._draw, this);
      L.SVG.prototype.onRemove.call(this, map);
    },
    // light: the base is Topographic or Plain, the names dark with a white edge
    setLight(on) { const L2 = on ? LOOK.light : LOOK.dark; if (L2 !== this._look) { this._look = L2; this._draw(); } },
    // the chosen states: [[code, [west, south, east, north]], ...] (js/app.js setRegion)
    setStates(list) { this._states = list || []; this._draw(); },

    _get(url) {
      return WG.util.fetchQ(`${url}?v=${this.options.version}`).then(r => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.text(); });
    },
    _load(st) {
      if (this._rows[st] || this._wait[st] || Date.now() - (this._failed[st] || 0) < RETRY_MS) return;
      this._wait[st] = this._get(`data/names/${st}.txt`)
        .then(t => { this._rows[st] = parse(t, st); this._draw(); })
        .catch(() => { this._failed[st] = Date.now(); })
        .finally(() => { delete this._wait[st]; });
    },
    _loadUS() {
      if (this._us || this._wait.US || Date.now() - (this._failed.US || 0) < RETRY_MS) return;
      this._wait.US = this._get("data/names/US.txt")
        .then(t => { this._us = {}; parse(t).forEach(r => (this._us[r.st] = this._us[r.st] || []).push(r)); this._draw(); })
        .catch(() => { this._failed.US = Date.now(); })
        .finally(() => { delete this._wait.US; });
    },

    _draw() {
      const map = this._map, g = this._rootGroup, b = this._bounds;
      // during a zoom's animation the map is already at the new zoom but the SVG still at the old one: drawn at its end
      if (!map || !g || !b || map._animatingZoom) return;
      const z = Math.round(map.getZoom()), min = z >= MIN.length ? 0 : MIN[Math.max(0, z)];
      const sw = map.layerPointToLatLng([b.min.x, b.max.y]), ne = map.layerPointToLatLng([b.max.x, b.min.y]);
      const few = this._states.length <= FEW, v = map.getBounds(); // a state's file is read only where the map shows it
      const seen = box => !(box[0] > v.getEast() || box[2] < v.getWest() || box[1] > v.getNorth() || box[3] < v.getSouth());
      const rows = [];
      for (const [st, box] of this._states) {
        if (box && (box[0] > ne.lng || box[2] < sw.lng || box[1] > ne.lat || box[3] < sw.lat)) continue;
        if (few || (z >= 7 && (!box || seen(box)))) this._load(st);
        let rs = this._rows[st];
        if (!rs) { if (!few) this._loadUS(); rs = (this._us && this._us[st]) || []; }
        for (const r of rs) if (r.lat >= sw.lat && r.lat <= ne.lat && r.lon >= sw.lng && r.lon <= ne.lng) rows.push(r);
      }
      // the order names are placed in: big places, then the counties, then the other places; most people first in each
      const big = min ? min * 5 : 2000, tier = r => (r.k === "k" ? 1 : r.p >= big ? 0 : 2);
      const cand = rows.filter(r => (r.k === "k" ? z >= COUNTY_Z : r.p >= min)).sort((a, c) => tier(a) - tier(c) || c.p - a.p);

      const G = grid(), look = this._look, dotR = z <= 8 ? 2.6 : 3, PAD = 2.5, out = [];
      for (const r of cand) {
        const s = styleOf(r), w = widthOf(r.n, s), asc = s.size * 0.74, desc = s.size * 0.22, e = EDGE / 2 + PAD;
        const p = map.latLngToLayerPoint([r.lat, r.lon]), dot = r.k !== "k" && z <= DOT_Z;
        // where the text may go: right of the dot, then left, above, below; a county or a place without a dot centred
        const spots = dot ? [["start", p.x + dotR + 4, p.y + asc / 2 - 1], ["end", p.x - dotR - 4, p.y + asc / 2 - 1],
          ["middle", p.x, p.y - dotR - 4 - desc], ["middle", p.x, p.y + dotR + 4 + asc]] : [["middle", p.x, p.y + asc / 2]];
        const dotBox = dot ? [p.x - dotR - 1, p.y - dotR - 1, p.x + dotR + 1, p.y + dotR + 1] : null;
        if (dotBox && !G.free(dotBox)) continue;
        let at = null;
        for (const [anchor, x, y] of spots) {
          const x0 = anchor === "start" ? x : anchor === "end" ? x - w : x - w / 2;
          const box = [x0 - e, y - asc - e, x0 + w + e, y + desc + e];
          if (G.free(box)) { at = { anchor, x, y, box }; break; }
        }
        if (!at) continue;
        G.add(at.box); if (dotBox) G.add(dotBox);
        out.push({ r, s, at, p, dot });
      }

      const f = document.createDocumentFragment(), el = (tag, a) => { const n = document.createElementNS(NS, tag); for (const k in a) n.setAttribute(k, a[k]); return n; };
      const r1 = v => Math.round(v * 10) / 10;
      for (const { r, s, at, p, dot } of out) {
        if (dot) f.appendChild(el("circle", { cx: r1(p.x), cy: r1(p.y), r: dotR, fill: look.dot, stroke: look.dotEdge, "stroke-width": 1.4 }));
        const t = el("text", {
          x: r1(at.x), y: r1(at.y), "text-anchor": at.anchor, "font-family": FONT, "font-size": s.size, "font-weight": s.weight,
          fill: r.k === "k" ? look.county : look.fill, stroke: look.edge, "stroke-opacity": look.edgeOp, "stroke-width": EDGE,
          "stroke-linejoin": "round", "paint-order": "stroke",
        });
        if (s.italic) t.setAttribute("font-style", "italic");
        t.textContent = r.n;
        f.appendChild(t);
      }
      g.textContent = "";
      g.appendChild(f);
    },
  });

  WG.mapNames = opts => new NameLayer(opts);
})();
