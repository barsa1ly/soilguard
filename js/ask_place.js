/* The Ask box's answers from the place and its weather (docs/PLAN_ask.md): soil, watershed, wind erosion, drought, rain,
   temperature, forecast and outlooks; the app's own help; the words it uses (define); and the sentences for what the app
   does not have (no.*) or did not understand. There is no agronomic number and no agronomic sum in this file: a value is
   what the app's own function gives, in the units on show, as its card writes it. Loaded with js/ask.js, the first time
   the box is opened.

   run(p, ctx) resolves to the answer, or to null when a newer question or another place replaced this one. No answer takes
   longer than LIMIT: a source that is slow or down is said so, without a number. Beside what every topic gives, an answer
   of this file may hold
     failed: true: a source did not answer (none is true as well);
     act: { name, run }: a button that does what the answer speaks of ("Open Units");
     card.set: puts the card on the answer's dates once more (another answer may have changed them since). run() has done it;
     used.*.txt: the choice in words; used.*.v is in the words of the parse.
   p.text (the question as typed), if given, only picks what is said: the day, the element, the months, the gusts. */
window.WG = window.WG || {};
window.WG.askTopics = Object.assign(window.WG.askTopics || {}, (function () {
  const UN = WG.units, U = WG.util, SM = WG.soilmaps, Wx = WG.weather, Wd = WG.wind, st = WG.state, $ = s => document.querySelector(s);
  const LIMIT = 28000;
  const ok = v => typeof v === "number" && isFinite(v);
  // plain spaces: the app puts a no-break space between a number and its unit, and a word joiner in a range
  const clean = s => String(s === null || s === undefined ? "" : s).replace(/\u2060/g, "").replace(/\s+/g, " ").trim();
  const F = (q, v, d) => clean(UN.fmt(q, v, d)), f = (v, d) => clean(U.fmt(v, d)), rain = v => F("precip", v, UN.dp("precip"));
  const low = s => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s), up1 = s => s.charAt(0).toUpperCase() + s.slice(1);
  const and = (L, w = "and") => (L.length < 2 ? L.join("") : `${L.slice(0, -1).join(", ")} ${w} ${L[L.length - 1]}`);
  // the words of the question without the place: "Big Spring" is no season
  const said = p => { const t = String((p && p.text) || ""), at = p && p.place && p.place.txt; return at ? t.replace(at, " ") : t; }, b = x => ({ b: clean(x) });
  const day = d => Wd.dayLabel(d), pause = ms => new Promise(r => setTimeout(r, ms));

  /* ---------- waiting, and a source that does not answer ---------- */
  const GONE = {}, SLOW = {}; // another question or place came; the time is up
  const tell = t => { const e = new Error(t); e.say = t; return e; }; // a failure with its own sentence
  const none = (...t) => ({ none: true, parts: [t.join(" ")] });
  // the soil, the wind and the land cover are read once, as the place opens: only opening it again reads one that failed
  const reopen = from => Object.assign(tell(`${up1(from)} did not answer when this place was opened. Open the place again in a few minutes.`), {
    act: { name: "Open the place again", run: () => { if (st.site) WG.app.ask.selectSite(st.site.lat, st.site.lon); } } });
  // a run's own clock: until(test, ms) gives null when ms has passed, and stops the run when it is replaced
  function clock(ctx, needsPlace) {
    const tok = st.token, t0 = Date.now(), left = () => LIMIT - 1000 - (Date.now() - t0);
    const live = () => { if (!ctx.live() || (needsPlace && st.token !== tok)) throw GONE; };
    const until = async (test, ms = LIMIT) => { for (const t = Date.now(); ;) { live(); const v = test(); if (v) return v; if (Date.now() - t > ms) return null; await pause(100); } };
    // a read that may be left out: its value, or null when it fails or is not there in ms
    const within = (p, ms) => Promise.race([Promise.resolve(p).catch(e => { console.warn("ask", e); return null; }), pause(Math.max(0, Math.min(ms, left()))).then(() => null)]);
    return { live, until, within, left, wait: t => { if (ctx.live()) ctx.wait(t); }, open: (th, tab) => ctx.open(th, tab), ctx };
  }
  /* a topic: work(p, c) gives { parts, notes, ... }. from: what it reads, for the sentence when that does not answer;
     card: [theme, tab, selector] */
  const T = {};
  const topic = (key, name, { uses = [], from = "", src = "", card = null, place = true, wait = "" }, work) => {
    T[key] = { name, needs: place ? ["place"] : [], uses, run: async (p, ctx) => {
      p = p || {};
      const c = clock(ctx, place), at = card && { theme: card[0], tab: card[1], sel: card[2] };
      const full = a => ({ src, when: null, card: at, changed: false, ...a, used: a.used || {}, notes: (a.notes || []).filter(Boolean), parts: a.parts });
      if (place && !st.site) return full(none("Which place? Name a town, a county or a ZIP code, or tap the map."));
      if (wait) c.wait(wait);
      let timer;
      try {
        const a = await Promise.race([work(p, c), new Promise((_, no) => { timer = setTimeout(() => no(SLOW), LIMIT); })]);
        c.live();
        return a && full(a);
      } catch (e) {
        if (e === GONE || !ctx.live() || (place && !st.site)) return null;
        if (e !== SLOW) console.warn("ask", key, e);
        return full({ failed: !e.act, src: "", ...(e.act ? { act: e.act } : {}), ...none(e.say || (e === SLOW ? `${up1(from)} is slow to answer. Ask again in a minute.` : `${up1(from)} is not answering now. Try again in a few minutes.`)) });
      } finally { clearTimeout(timer); }
    } };
  };
  const usedAs = (p, k) => ((p.carried || []).includes(k) ? "before" : "asked");

  /* ---------- soil ---------- */
  const SURVEY = "USDA soil survey", NOTEST = "A survey value for the top 15 cm, not a test of your field.", NOMAP = "The soil survey has no soil here: water, or an area not surveyed.";
  const top15 = () => `A survey value for the top ${F("depth", 15)}, not a test of your field.`;
  // the chemistry reading of the survey, as the Soil maps headline has it: { c: the main soil, l: its 0-15 cm values }
  async function chem(c) {
    const V = await SM.survey(st.site.lat, st.site.lon), m = V.mu ? V.comps.find(x => x.hz.length) : null;
    c.live();
    return m ? { c: m, l: SM.layerOf(m.hz, 0, 15) } : { no: none(V.mu ? "The soil survey gives no values for the ground here, such as water or built-up land." : NOMAP) };
  }
  // the survey as the wind erosion part reads it (WG.state.soil: null both while it is read and where there is no soil)
  async function soilHere(c) {
    const s = await c.until(() => st.soil || (/No soil survey map unit/.test($("#soilSummary").textContent) && "none"), c.left());
    if (!s) throw SLOW;
    if (s.error) throw reopen("the soil survey");
    if (s === "none") return { no: none(NOMAP) };
    const d = s.dominant, x = WG.currentSurface();
    // water, built-up land, pits and rock: the survey names them as it does soils, some with a layer and a wind group
    if (!d || /miscellaneous/i.test(d.compkind || "") || !x) return { no: none(`The soil survey maps ${low(d ? d.compname : s.mapunit.muname)} here, not a soil.`) };
    return { s, d, x };
  }
  const edited = () => (st.edits ? "It uses the soil values you entered." : "");
  const texOf = x => low(x.texName || WG.soil.TEX[x.texCode] || "");
  // one survey value: say(l, name) gives the parts, or null where the survey has no value
  const survey = (key, name, sel, what, say) => topic(key, name, { from: "the soil survey", src: SURVEY, card: ["soilmaps", "soiloverview", sel], wait: "the soil survey" }, async (p, c) => {
    const V = await chem(c);
    if (V.no) return V.no;
    const a = say(V.l, V.c.name, p);
    return a ? { ...a, notes: [top15(), ...(a.notes || [])] } : none(`The soil survey gives no ${what} for ${V.c.name}, the main soil here.`);
  });

  topic("soil.type", "Soil type", { from: "the soil survey", src: SURVEY, card: ["soilmaps", "soilmaps", "#profSoil"], wait: "the soil survey" }, async (p, c) => {
    const S = await soilHere(c);
    if (S.no) return S.no;
    const share = +S.d.comppct_r, tex = texOf(S.x), q0 = said(p);
    if (/\b(?:sand|silt|clay|arena|limo|arcilla|texture)\b/i.test(q0) && /percent|%|\bhow much\b|porcent|cu[aá]nt/i.test(q0) && ok(+S.x.sand) && ok(+S.x.clay)) return { parts: [`The surface of ${S.d.compname}, the main soil here, is about `, b(`${f(+S.x.sand, 0)}% sand`), ", ", b(`${f(ok(+S.x.silt) ? +S.x.silt : 100 - S.x.sand - S.x.clay, 0)}% silt`), " and ", b(`${f(+S.x.clay, 0)}% clay`), tex ? `: ${/^[aeiou]/i.test(tex) ? "an" : "a"} ${tex}.` : "."], notes: ["Survey values, not a test of your field.", edited()] };
    return { parts: ["The main soil here is ", b(S.d.compname), tex ? `, with a ${tex} surface. It makes up ` : ". It makes up ", b(`${f(share, 0)}%`), ` of the map unit, ${clean(S.s.mapunit.muname)}.`],
      notes: [share <= 60 ? "The rest is other soils, so your field may differ." : "", edited()] };
  });
  survey("soil.ph", "Soil pH", "#soHead", "pH", (l, n, p) => ok(l.ph) && {
    parts: [`${n}, the main soil here, has a pH of `, b(f(l.ph, 1)), l.cacl2 ? ", measured in calcium chloride." : `, ${low(SM.reaction(l.ph))}.`],
    notes: [st.edits && ok(+st.edits.ph) && +st.edits.ph !== +(((st.soil || {}).surface || {}).ph) ? `The pH you entered is ${f(+st.edits.ph, 1)}.` : "", /\blime|\bcal\b/i.test(said(p)) || p.crop ? "The Fertilizer tab says what the guide for your crop asks of pH and lime." : ""] });
  survey("soil.om", "Organic matter", "#soHead", "organic matter", (l, n, p) => ok(l.om) && { parts: [`${n}, the main soil here, has about `, b(`${f(l.om, 1)}%`), " organic matter.", ...(/improv|build|better|health|enrich|restore|feed/i.test(said(p)) ? [" More of it makes a better soil: keep residue or a cover crop on the ground, and till less. It builds slowly."] : [])],
    notes: [/layer|depth|carbon|profile/i.test(said(p)) ? "The Soil tab gives it for each layer, to download." : ""] });
  survey("soil.salt", "Salinity", "#soHead", "salinity", (l, n) => ok(l.ec) && { parts: [`${n}, the main soil here, is `, b(low(SM.salinity(l.ec))), ", with an electrical conductivity (EC) of ", b(`${f(l.ec, 1)} dS/m`), "."], notes: ["Salt from irrigation water is not in it: a soil and water test shows that."] });
  survey("soil.sodium", "Sodium", "#soHead", "sodium", (l, n) => { const k = SM.sodicity(l.ec, l.sar, l.esp);
    return k && { parts: [`${n}, the main soil here, is `, b(low(k)), ": SAR ", b(f(l.sar, 1)), ...(ok(l.esp) ? [", ESP ", b(`${f(l.esp, 0)}%`)] : []), "."], notes: ["Deeper layers can hold more: the Soil tab has each one."] }; });
  survey("soil.cec", "CEC", "#so-cec", "CEC", (l, n) => ok(l.cec) && { parts: [`${n}, the main soil here, ${l.cec < 5 ? "holds few nutrients" : l.cec < 10 ? "holds a fair amount of nutrients" : l.cec < 25 ? "holds nutrients well" : "holds a lot of nutrients"}: its ${l.ecec ? "effective " : ""}CEC is `, b(`${f(l.cec, 1)} cmol(+)/kg`), ...(ok(l.bs) ? [`, with a base saturation of ${f(Math.min(100, l.bs), 0)}%.`] : ["."])] });

  topic("soil.n", "Nitrogen in the soil", { from: "SoilGrids", src: "SoilGrids, a 250 m model", card: ["soilmaps", "soiloverview", "#so-n"], wait: "the soil nitrogen map" }, async (p, c) => {
    if (/nitrat/i.test(said(p))) { // what a crop can use now: no map has it
      const N = await c.within(SM.sgN(st.site.lat, st.site.lon), 9000), r = N && N.find(x => x.t === 0);
      return { ...(r ? {} : { src: "" }), parts: ["Only a soil test tells how much ", b("nitrate"), " is in this soil."], notes: [r && ok(r.mean) ? `The app's map has the total nitrogen alone: about ${f(r.mean, 2)} g/kg in the top ${F("depth", 5)}, most of it not free for a crop.` : "", "Type the test's nitrate on the Fertilizer tab: it comes off the rate."] };
    }
    const N = await SM.sgN(st.site.lat, st.site.lon), r = N.find(x => x.t === 0);
    c.live();
    if (!r || !ok(r.mean)) return none("The soil nitrogen map has no value here, as in many built-up areas. A soil test gives the nitrate a crop can use.");
    return { parts: [`The top ${F("depth", 5)} hold about `, b(`${f(r.mean, 2)} g/kg`), ` total nitrogen, ${low(SM.nClass(r.mean))}.`], notes: ["Most of it is not free for a crop. A soil test gives the nitrate to take off your rate."] };
  });

  const EL = { Ca: ["calcium", /calcium|calcio|\bca\b|\blime\b|\bcal\b/i], Mg: ["magnesium", /magnes/i], K: ["potassium", /potass|potas|potash|\bk\b/i], P: ["phosphorus", /phosph|f[oó]sforo|\bp\b/i], Fe: ["iron", /\biron|hierro|\bred\b|\brojo|chloro/i] };
  topic("soil.minerals", "Minerals in the soil", { from: "the USGS soil survey", src: "USGS soil samples", card: ["soilmaps", "soiloverview", "#so-elCa"], wait: "the USGS soil samples near here" }, async (p, c) => {
    const { lat, lon } = st.site, [S, leg] = await Promise.all([SM.usgsNear(lat, lon), c.within(SM.chemLegend(), 6000)]), ask = Object.keys(EL).filter(k => EL[k][1].test(said(p)));
    c.live();
    const L = (ask.length ? ask : Object.keys(EL)).map(k => { const h = SM.dsHere(S, "top5cm", k), q = h && leg && !h.lt ? SM.usClass(h.v, (leg.elements[k] || {}).Top5) : null;
      return h && { k, v: clean(`${h.lt ? `<${h.lt}` : SM.dsHereShow(h, k)} ${SM.dsUnit(k)}`).replace(" %", "%"), q: q ? low(q[0]) : "" }; }).filter(Boolean);
    if (!L.length) return none("No USGS soil sample near here has these minerals.");
    return { parts: [`The top ${F("depth", 5)} hold about `, ...L.flatMap((x, i) => [i ? (i === L.length - 1 ? " and " : ", ") : "", b(x.v), ` ${EL[x.k][0]}${x.q ? ` (${x.q} for US soils)` : ""}`]), "."].filter(x => x !== ""),
      notes: ["That is the total in the soil, worked out from the nearest samples, not what a crop can take up. A soil test gives that."], card: { theme: "soilmaps", tab: "soiloverview", sel: `#so-el${L[0].k}` } };
  });

  const layers = S => WG.soil.profileLayers(S.d, null), params = S => WG.soil.siteParams(S.s, S.d, S.x);
  topic("soil.depth", "Soil depth", { from: "the soil survey", src: SURVEY, card: ["soilmaps", "soilmaps", "#smHz"], wait: "the soil survey" }, async (p, c) => {
    const S = await soilHere(c);
    if (S.no) return S.no;
    const P = params(S), L = layers(S), R = P.restriction, n = S.d.compname;
    if (!L.length) return none(`The soil survey gives no layers for ${n}, the main soil here.`);
    const run = []; // neighbours of one texture as one layer
    L.forEach(x => { const t = low(WG.soil.TEX[x.texture] || (/^[A-Z][A-Z -]*$/.test(x.texture) ? "mixed" : x.texture) || ""), z = run[run.length - 1]; if (z && z.t === t) z.bot = x.bot; else run.push({ t, bot: x.bot }); });
    const kind = R ? low(R.kind) : "", lime = /petrocalcic/i.test(kind), cal = /caliche/i.test(`${said(p)} ${p.term || ""}`);
    return { parts: R ? [`${n}, the main soil here, has `, b(lime ? "hard caliche (a petrocalcic layer)" : kind), " at ", b(F("depth", R.depth)), ". Roots stop there."]
      : [`${n}, the main soil here, goes down `, b(`${F("depth", P.depth)} or more`), cal ? ", and the survey reports no hard caliche in that." : ", with no hard layer reported in that."],
    notes: [run.length ? `Layers: ${run.map(x => `${x.t || "not described"} to ${F("depth", x.bot)}`).join(", ")}.` : "", /pan|compact/i.test(said(p)) ? "The survey does not know a plow pan: a probe or a spade finds it." : "", "The survey's typical soil: it can differ across a field."] };
  });
  topic("soil.water", "Water the soil can hold", { from: "the soil survey", src: SURVEY, card: ["soilmaps", "soilmaps", '#profMore [data-row="aws"]'], wait: "the soil survey" }, async (p, c) => {
    const S = await soilHere(c);
    if (S.no) return S.no;
    const P = params(S);
    if (!ok(P.aws150)) return none("The soil survey gives no available water for this ground.");
    return { parts: ["When full, the soil here holds about ", b(F("waterDepth", P.aws150 * 10)), ` of water that plants can use in its top ${F("depth", 150)}.`],
      notes: ["An average of the map unit's soils, not today's water.", /\d\s*-?(?:ft|foot|feet|pies?|in\b|inch|cm|m\b)/i.test(said(p)) ? "The survey gives this one depth. The Soil tab's layers show how the soil changes on the way down." : "", /inch|pulgada|metric|cm\/cm/i.test(said(p)) ? "Units on the map changes it to inches or metric." : ""] };
  });
  topic("soil.moisture", "Soil moisture now", { from: "the soil moisture model", src: "", card: ["soilmaps", "soilmoist", "#smmToday"], wait: "today's soil moisture" }, async (p, c) => {
    const { lat, lon } = st.site, all = WG.soilmoisture.summary(lat, lon), m = await (all.model || all.then(x => x.model));
    c.live();
    if (m instanceof Error) throw m;
    if (!m || !ok(m.top)) return none("The soil moisture model has no value here.");
    const g = await c.within(all.station || all.then(x => x.station), 6000); // a far station can take a minute: the answer does not wait for it
    if (!SM.wetClass(m.top)) await c.within(soilHere(c), 5000); // the word needs this soil's own limits
    const k = SM.wetClass(m.top), deep = /deep|down|root|subsoil|profile|profundo|abajo/i.test(said(p)) && ok(m.root);
    return { parts: [`The top ${F("depth", 7)} of soil are `, ...(k ? [b(low(k.name)), ", at "] : ["at "]), b(`${f(m.top, 2)} m³/m³`), " of water", ...(deep ? [`, and from ${clean(UN.range("depth", 28, 100)).replace("–", " to ")} down it is `, b(`${f(m.root, 2)} m³/m³`)] : []), "."], src: `${m.src}, a weather model`, when: day(Date.parse(m.date) / 864e5),
      notes: [g && !(g instanceof Error) && !g.none && ok(g.value) ? `The nearest station, ${g.name}, ${F("distance", g.km)} ${g.dir}, reads ${f(g.value, 2)} m³/m³.` : "", "A model value: a probe in the field tells more."] };
  });
  topic("soil.drain", "Soil drainage", { from: "the soil survey", src: SURVEY, card: ["soilmaps", "soilmaps", '#profMore [data-row="hsg"]'], wait: "the soil survey" }, async (p, c) => {
    const S = await soilHere(c);
    if (S.no) return S.no;
    const P = params(S), g = clean(P.hydgrp || ""), k = low(clean(P.drainage || "")), slow = { A: "takes in water fast", B: "takes in water at a fair rate", C: "takes in water slowly", D: "takes in water very slowly, so rain can stand or run off" }[g.slice(-1)];
    if (!k && !slow) return none(`The soil survey gives no drainage for ${S.d.compname}, the main soil here.`);
    return { parts: [`${S.d.compname}, the main soil here, `, ...(k ? ["is ", b(k)] : []), ...(slow ? [k ? ", and " : "", `when wet it ${slow} (hydrologic group `, b(g), ")."] : ["."])], notes: ["A low spot can hold water on any soil.", edited()] };
  });
  // the place on show, in one or two sentences
  topic("place.about", "This place", { from: "the elevation service", src: "USGS 3DEP and USDA soil survey", card: ["fieldplan", "fertilizer", "#fpPlace"], wait: "this place" }, async (p, c) => {
    const e = await c.until(() => st.elev || (st.elevErr && "none"), 9000), s = await c.within(soilHere(c), 9000), t = said(p);
    c.live();
    const { lat, lon } = st.site, E = e && e !== "none" && ok(e.z) ? e : null, name = clean(st.place || "").replace(/^Near /, "near "), state = st.siteState ? st.siteState.name || "" : "";
    const slope = E && ok(E.slope) ? E.slope : null, flat = slope === null ? "" : slope < 1 ? "nearly level" : slope < 3 ? "gently sloping" : slope < 8 ? "sloping" : "steep";
    const code = (st.siteState || {}).c || "", nm = code && state ? name.replace(new RegExp(`, ${code}$`), `, ${state}`) : name, where = [nm || "This point", state && !nm.includes(state) ? state : ""].filter(Boolean).join(", ");
    return { parts: ["This is ", b(where), ...(E ? [", ", b(F("elev", E.z)), " above sea level"] : []), ".", ...(flat ? [` The ground is ${flat}, with a slope of `, b(`${f(slope, 1)}%`), "."] : []), ...(s && !s.no ? [` The main soil is ${s.d.compname}.`] : [])],
      notes: [/coord|latitude|longitude|lat lon|lat long|gps/i.test(t) ? `${lat.toFixed(5)}, ${lon.toFixed(5)}` : ""], src: E && s && !s.no ? "USGS 3DEP and USDA soil survey" : E ? "USGS 3DEP" : s && !s.no ? SURVEY : "" };
  });
  topic("soil.cover", "Land cover", { from: "the land cover map", src: "", card: ["erosion", "overview", "#ov-lu"], wait: "the land cover map" }, async (p, c) => {
    const n = await c.until(() => st.nlcd, c.left());
    if (!n) throw SLOW;
    if (!n.name) { if (!n.src) throw reopen("the land cover map"); return none("The land cover map has no class here."); }
    return { parts: ["The land cover map shows ", b(low(n.name)), " here."], src: n.src === "io" ? "Sentinel-2 land cover" : "NLCD 2021", notes: ["It gives the kind of land, not the crop of this year.", st.landUse ? "The card shows the land use chosen on the Practices tab." : ""] };
  });

  /* ---------- watershed: the Basin tab's part, drawn out of sight as the Soil maps headline does ---------- */
  const basin = async (c, test) => {
    Wx.show("soilbasin", $("#tab-soilbasin"));
    const bad = () => (WG.basins.now() ? null : $("#smPart-basin [data-wx-retry]")), old = bad(); // the part's own reload button: it could not be read
    if (old) old.click();
    const n = await c.until(() => { const n = WG.basins.now(), x = bad(); return n && test(n) ? n : x && x !== old ? "bad" : null; }, c.left());
    if (n === "bad") throw new Error("the watershed was not read");
    return n;
  };
  topic("basin.water", "Watershed and runoff", { from: "the USGS watershed service", src: "USGS and NOAA Atlas 14", card: ["soilmaps", "soilbasin", "#smPart-basin"], wait: "the watershed here (up to 20 s)" }, async (p, c) => {
    const yearly = /\b(?:year|yearly|annual\w*|a[nñ]o|anual)\b/i.test(said(p)); // the runoff of a year waits for the stream network
    let n = await basin(c, x => x.hu || x.err.hu);
    if (!n) throw SLOW;
    if (!n.hu) throw new Error("no watershed");
    if (yearly) n = await basin(c, x => (x.net && ok(x.net.huMm)) || x.err.net).then(x => x || WG.basins.now() || n, () => n);
    n = await basin(c, x => (ok(x.P) && ok(x.point.q)) || (x.a14 === null && !ok(x.P)) || x.point.lc instanceof Error).then(x => x || WG.basins.now(), () => n);
    c.live();
    const h = (n && n.hu) || {}, q = n && n.point, P = n && n.P, sink = /closed basin/i.test(h.tohuc || ""), yr = { 2: "2-year", 10: "10-year", 100: "100-year" }[n && n.storm];
    const yr1 = n && n.net && n.net.huMm;
    const none14 = n && n.a14 === null && !ok(P);
    return { ...(none14 ? { src: "USGS" } : {}), parts: ["This place is in the watershed ", b(`${h.name}`), ", HUC12 ", b(h.huc12), sink ? ". It drains to low ground inside it, not to a river." : ".",
      ...(yearly && ok(yr1) ? [" About ", b(rain(yr1)), " of water a year runs off it on average, by a model."] : []),
      ...(ok(P) && q && ok(q.q) ? [" Of a one-day storm of ", b(rain(P)), yr ? ` (the ${yr} storm)` : "", ", about ", b(rain(q.q)), " runs off here."] : [])].filter(Boolean),
      notes: ok(P) && q && ok(q.q) ? ["The storm is a design storm, not a forecast."] : [none14 ? "The app has no design storms for this state. Type a storm's rain on the card to see what runs off." : q && q.lc instanceof Error ? "The storm runoff could not be read now." : "The storm runoff is still being read: it comes on the card."] };
  });
  topic("basin.loss", "Soil loss by water", { from: "EPA EnviroAtlas", src: "EPA EnviroAtlas, 2011 land cover", card: ["soilmaps", "soiloverview", "#so-loss"], wait: "the soil loss of this watershed" }, async (p, c) => {
    const { lat, lon } = st.site, E = await Wx.once("bs:ea", () => WG.basins.eaAt(lat, lon));
    c.live();
    if (!E || !ok(E.a)) return none("There is no soil loss value here: open water, or outside the map.");
    const t = F("soilLoss", E.a, E.a < 10 ? 1 : 0);
    return { parts: [`Rain and running water take ${/^0(\.0+)? /.test(t) ? "next to nothing, " : ""}about `, b(t), " of soil from the land of this watershed, on average."],
      notes: ["Not a figure for one field. For yours, set the crop and the practice under Soil loss estimation on the Basin tab."] };
  });

  /* ---------- wind erosion: first the gridded wind alone, then the same set to the nearest airport's record, which can
     change the months and the direction ---------- */
  async function windHere(c) {
    const w = await c.until(() => st.wind, c.left());
    if (!w) throw SLOW;
    await c.until(() => st.wind && (st.wind.error || !st.windStationPending), Math.max(0, Math.min(14000, c.left())));
    if (st.wind.insufficient) return { no: none("There is too little wind data for the years chosen. Choose more years on the Wind tab.") };
    if (st.wind.error) throw reopen("the wind record");
    return { w: st.wind, first: !!st.windStationPending, yrs: `${st.wind.period.from.slice(0, 4)} to ${st.wind.period.to.slice(0, 4)}` };
  }
  const windSrc = W => { const m = st.windKey !== "model" && st.windStation && st.windStation.meta; return `${m ? `Wind record set to ${m.name}` : "Gridded wind record"}, ${W.yrs}`; };
  const windDp = () => (UN.sym("wind") === "km/h" ? 0 : 1), thr = w => F("wind", w.thr, /^(m\/s|kn)$/.test(UN.sym("wind")) ? 1 : 0);
  const windTopic = (key, name, sel, work) => topic(key, name, { from: "the wind record", card: ["erosion", "wind", sel], wait: "the wind record here (about 20 s)" }, async (p, c) => {
    const P = p.period || {}, gone = key === "wind.speed" && (P.wd !== undefined || P.a || (P.days > 0 && P.days < 366) || /\byesterday\b|\blast night\b|\bayer\b|\banoche\b/i.test(said(p)));
    if (gone) return { ...none(`The app has no wind for ${P.wd !== undefined || P.days === 1 || !P.txt ? "a past day" : P.txt.replace(/^(?:from|for|in) /i, "")}: its record gives averages of many years.`, "Ask for the wind in a month, such as \"wind speed in April\"."), took: P.txt ? [P.txt] : [] };
    const early = key === "wind.speed" && !P.m && await windOn(p, c);
    if (early) return early;
    const W = await windHere(c);
    if (W.no) return W.no;
    const a = work(W.w, p, W);
    return a.none ? a : { src: windSrc(W), when: null, first: W.first, ...a, };
  });

  const RATED = ["", "low", "moderate", "high", "very high", "extreme"];
  topic("wind.risk", "Wind erosion risk", { from: "the soil and climate reading", src: "USDA NRCS wind erosion equation", card: ["erosion", "overview", "#riskCard"], wait: "the soil and the climate here" }, async (p, c) => {
    const box = $("#riskCard"), lev = $("#riskLevel");
    if (!await c.until(() => !box.classList.contains("loading") && !/^Analyzing/.test(lev.textContent), c.left())) throw SLOW;
    const r = WG.riskModel(), head = clean(lev.textContent), x = WG.currentSurface();
    // on built-up land the model alone gives nothing blown, while the card says Not rated: the card decides
    if (!r || !/·.*\//.test(head)) {
      if (/unavailable/i.test(head)) throw reopen("the soil survey");
      return none(`Not rated here${/^Not rated · /.test(head) ? `: ${low(head.slice(12))}` : ""}. The soil survey gives no group for how easily this ground blows.`);
    }
    const g = /\bweg\b|erodib|\bi[- ]value/i.test(said(p)) && x && x.weg ? [`This soil is in wind erodibility group `, b(x.weg), `, with an I value of `, b(F("soilLoss", x.wei, 0)), ". "] : [];
    if (/\bc[ -]?(?:factor|value)\b|\bwind factor\b|climat\w* factor/i.test(said(p)) && ok(+r.C)) g.push("The wind factor (C) here is ", b(f(+r.C, 0)), ". ");
    if (/\bi[ -]?factor\b/i.test(said(p)) && x && ok(+x.wei) && !/\bweg\b|erodib|\bi[- ]value/i.test(said(p))) g.push("The soil erodibility (I) here is ", b(F("soilLoss", x.wei, 0)), ". ");
    return { parts: [...g, "The wind erosion risk of bare soil here is ", b(RATED[r.level]), `: ${r.cSrc.startsWith("NRCS") ? "about" : "roughly"} `, b(UN.fmtCls("soilLoss", r.E, 0)), " could blow from bare, smooth, open ground."],
      notes: ["Not the loss of your field: cover, residue, rough ground and wind barriers cut it.", edited()] };
  });
  windTopic("wind.when", "Windy months", "#monthNote", (w, p, W) => {
    if (!w.annualized) return none("The dates chosen cover less than a year, so the months are not ranked. Choose whole years on the Wind tab.");
    const m = w.riskMonths, big = w.months.reduce((a, x, i) => (x.mean > w.months[a].mean ? i : a), 0);
    if (!m.length) return { parts: ["The wind that moves soil is spread evenly over the year here: ", b("no month stands out"), "."], notes: [] };
    return { parts: ["Soil is most likely to blow in ", b(WG.monthsText(m)), ". The windiest month on average is ", b(U.MONTHS_LONG[big]), "."], notes: ["The first counts how dry the ground is, too."] };
  });
  windTopic("wind.speed", "Wind speed", "#glance", (w, p, W) => {
    const i = (p.period || {}).m ? p.period.m - 1 : MON.findIndex(m => new RegExp(`\\b${m}\\b`).test(said(p))), M = i >= 0 && w.months[i], yr = (p.period || {}).year;
    if (M && ok(M.mean)) return { parts: [`In ${MON[i]} the wind here averages `, b(F("wind", M.mean, windDp())), ". It is strong enough to move bare soil, ", `${thr(w)} or more, for about `, b(`${f(M.eroHours, 0)} hours`), " of the month."],
      notes: [yr ? `An average of ${W.yrs}: the app does not give ${MON[i]} ${yr} alone.` : "An average of the years, 10 m above the ground.", /gust|r[aá]faga/i.test(said(p)) ? "The card has the gusts by month." : ""], card: { theme: "erosion", tab: "wind", sel: "#chSpeed" } };
    return {
    parts: ["The wind here averages ", b(F("wind", w.meanSpeed, windDp())), `. It is strong enough to move bare soil, ${thr(w)} or more, for about `, b(`${f(w.eroHours, 0)} hours`), w.annualized ? " a year." : " in the months chosen."],
    notes: [/gust|r[aá]faga/i.test(said(p)) ? "The app has averages of many years, not the top gust of one day or month." : "An average of the years, 10 m above the ground."] };
  });
  windTopic("wind.dir", "Wind direction", "#roseNote", (w, p, W) => {
    if (!ok(w.prevailing)) return none(`No wind reached the ${thr(w)} that moves soil in the years chosen.`);
    const run = /(\S+–\S+) rows/.exec(clean(WG.orientation(w))), mon = U.MONTHS_LONG.concat("spring", "summer", "fall", "winter").find(m => new RegExp(`\\b${m}\\b`, "i").test(said(p)));
    return { parts: ["The wind that moves soil comes mostly from the ", b(U.compass(w.prevailing)), "."], notes: [run ? `Rows, strips and barriers work best running ${run[1]}, across it.` : "", mon ? `This is for the whole year: the app has no direction for ${/^[a-z]/.test(mon) ? `the ${mon}` : mon} alone.` : "", `Winds of ${thr(w)} or more: light winds can come from elsewhere.`] };
  });

  /* the practices: the land use, crop and water of the question, else the tab's own first choices; set on the tab by its
     own buttons, so that its plan is the one spoken of */
  const LAND = [["crp", /\bcrp\b|go-?back|conservation reserve/i], ["barren", /\bdunes?\b|blow-?out/i], ["shrubland", /mesquite|shinnery|creosote|\bbrush/i], ["rangeland", /\brange(land)?\b|native grass/i], ["pasture", /pasture|\bhay\b|pastura|potrero/i],
    ["disturbed", /\bpad\b|pipeline|construction|dirt road|unpaved/i], ["cropland", /crop|plow|till|stubble|residue|harvest|\bfield\b|cover on|cosecha|levantar|labor/i]];
  // the parse's crops as the state guides name them, the best name first
  let byHand = null, till0 = null; // the place whose questions on the tab the reader answered by hand; the tillage there before a question named no-till
  document.addEventListener("click", e => { if (e.isTrusted && e.target.closest && e.target.closest("#luGrid, #qBox")) byHand = st.token; }, true);
  const CROP = { corn: [/^corn(?!.*silage)/i, /corn/i], cotton: [/cotton/i], sorghum: [/sorghum/i], wheat: [/winter wheat/i, /^wheat/i, /small grain/i], wheat_spring: [/spring wheat/i, /wheat/i, /small grain/i], peanut: [/peanut/i], soybean: [/soy/i], rice: [/^rice/i], sunflower: [/sunflower/i], potato: [/potato/i] };
  topic("wind.practice", "How to stop blowing", { uses: ["crop", "water"], from: "the practice guide", src: "USDA NRCS and state guides", card: ["erosion", "practices", "#planBox|#luGrid"], wait: "the practices for this soil" }, async (p, c) => {
    const S = await soilHere(c), PR = WG.practices, t = said(p);
    if (S.no) return S.no;
    const w = await windHere(c).catch(e => { if (e === GONE) throw e; return null; }); // it only sets the months and the barriers' direction: without it the plan uses the usual season
    if (!await c.until(() => st.siteState, c.left())) throw SLOW;
    const code = st.siteState.code, tx = code === "TX", pf = tx ? null : await c.until(() => PR.profile(code) !== undefined && (PR.profile(code) || "none"), c.left());
    if (!tx && !pf) throw SLOW;
    if (pf === "none") return none(`The practice guide of ${st.siteState.name} could not be read. Your NRCS office has it.`);
    // no crop named: the Field plan's for this place, with its water; the reader's own answers on the tab come first
    const named = (LAND.find(([, re]) => re.test(t)) || [])[0], hand = byHand === st.token, plan0 = hand || (named && named !== "cropland") ? null : WG.fieldplan.plan();
    p = { ...p, was: p, crop: p.crop || (plan0 ? plan0.crop : null) };
    if (!p.water && !hand) p.water = plan0 && plan0.crop === p.crop && plan0.water !== "dryland" ? "irrigated" : "dryland";
    const hay = /^(alfalfa|bermuda)$/.test(p.crop || ""), crop = p.crop && !hay;
    const use = crop ? "cropland" : hay ? "pasture" : named && (!st.landUse || named !== "cropland") ? named : st.landUse || "cropland";
    const list = $("#luGrid").querySelector(`[data-lu="${use}"]`);
    if (!list) return none("The practices for this place are not on the tab yet. Ask again in a moment.");
    const press = b => { if (b && !b.matches(".active, .on")) b.click(); }, foc = document.activeElement;
    c.live();
    press(list);
    const pick = (q, v) => press($("#qBox").querySelector(`[data-q="${q}"] [data-v="${v}"]`));
    let other = false; // the crop has no plan of its own here
    if (crop) {
      const o = [...document.querySelectorAll('#qBox [data-q="crop"] [data-v]')], re = CROP[p.crop] || [], hit = re.map(r => o.find(x => r.test(clean(x.textContent)))).find(Boolean);
      other = !hit;
      press(hit || o.find(x => x.dataset.v === "other"));
    }
    if (p.water && use === "cropland") pick("water", p.water === "irrigated" ? "irr" : "dry");
    if (use === "pasture" && p.water) pick("ptype", p.water === "irrigated" ? "irr" : "dry");
    if (use === "cropland") {
      const on = $('#qBox [data-q="till"] .on'), bare = /no-?till|strip-?till|siembra directa/i.test(t);
      if (bare) { if (!till0 || till0.tok !== st.token) till0 = { tok: st.token, v: on && on.dataset.v }; pick("till", "notill"); }
      else if (till0 && till0.tok === st.token && till0.v && !hand) { pick("till", till0.v); till0 = null; } // named for the question before
    }
    if (foc && foc.isConnected && foc !== document.body && document.activeElement !== foc) foc.focus({ preventScroll: true });
    const A = Object.fromEntries([...document.querySelectorAll("#qBox [data-q]")].map(x => [x.dataset.q, (x.querySelector(".on") || { dataset: {} }).dataset.v])), ctx = PR.context(st, WG.currentSurface(), WG.riskModel(), pf), plan = (pf ? PR.planState : PR.plan)(use, A, ctx);
    const word = { bare: "bare after harvest", low: "some residue", good: "good residue", cover: "a cover crop" }[A.residue], till = { conv: "conventional tillage", reduced: "reduced tillage", notill: "no-till" }[A.till], wall = { none: "no wind barriers", some: "some wind barriers", yes: "windbreaks" }[A.barrier];
    const L = plan.practices.slice(0, 3).map(x => clean(x.title).replace(/;/g, ",")), title = clean(plan.title).split(" — "), first = use === "cropland" ? low((title[1] || "").split(", ").reverse().join(" ")) : low(title[0]);
    return { parts: [`For ${(first || "cropland").replace(/ crop$/, " crops")} here: `, ...L.flatMap((x, i) => [`${i ? "; " : ""}${i + 1}) `, b(low(x))]), "."], first: !!(w && w.first),
      notes: [other ? "The guide here has no plan for that crop alone: this is its plan for other row crops." : "", use === "cropland" ? `Assumed: ${[word, till, wall].filter(Boolean).join(", ")}. Change it on the Practices tab.` : "Answer the questions on the Practices tab for your own ground.", `The windy season to be ready for: ${clean(ctx.riskText)}${ctx.seasonNote ? " (the usual one)" : ""}.`, /how (much|tall)|stubble|cu[aá]nto rastrojo/i.test(t) && plan.residueTable ? "The card \"How much residue is enough here?\" shows the loss left with each amount." : ""],
      used: use !== "cropland" ? {} : { crop: { v: p.crop || A.crop, ...(p.crop ? {} : { txt: up1(first.replace(/^(dryland|irrigated)( \([^)]*\))? /, "")) }), from: p.was.crop ? usedAs(p, "crop") : "plan" }, water: { v: A.water === "irr" ? "irrigated" : "dryland", txt: A.water === "irr" ? "Irrigated" : "Dryland", from: p.was.water ? usedAs(p, "water") : "plan" } } };
  });

  /* ---------- the dates of a question ---------- */
  const MON = U.MONTHS_LONG, ymd = d => { const x = new Date(d * 864e5); return [x.getUTCFullYear(), x.getUTCMonth(), x.getUTCDate()]; };
  const ES = "enero febrero marzo abril mayo junio julio agosto septiembre octubre noviembre diciembre".split(" ");
  const monthIn = t => { const i = MON.findIndex((m, k) => new RegExp(`\\b(${m}|${m.slice(0, 3)}${m === "September" ? "t?" : ""}|${ES[k]})\\b`, "i").test(t) && !(m === "May" && !/\bMay\b|\bmayo\b|(in|last|since|this) may\b/.test(t))); return i; };
  const NUM = "one two three four five six seven eight nine ten eleven twelve".split(" "), NUMS = new RegExp(`\\b(${NUM.join("|")})\\b`, "g");
  // "has fallen" and "did fall here" are no season
  const SEASON = [[/\bwinters?\b|invierno/i, 11, 1, "winter"], [/\bspring\b|primavera/i, 2, 4, "spring"], [/\bsummers?\b|verano/i, 5, 7, "summer"], [/\b(?:in|this|last|the|of|next|past|each|every|a|normal|since|for|during|average|usual) (?:fall|autumn)\b|\bautumn\b|\bfall (?:rain|temperature|weather|season|19|20)|oto[nñ]o/i, 8, 10, "fall"]];
  const lastOf = (y, m) => Wd.epochDay(y, m + 1, 1) - 1;
  /* the span of days a question names, among those the daily record has: { d0, d1, preset?, years?, txt, note } or { no: a
     sentence }. Its newest day is about three days old, so a question on yesterday gets the last 30 days and is told so.
     norm, act: a month or a season by its name alone, and with its year. whole: one still running is taken from the year
     before, as for a normal; cut: its days are not all in yet */
  function spanOf(p, whole) {
    const P = p.period || {}, L = Wd.prismLast(), [Y, M] = ymd(L), d1st = Wx.ask.day0;
    const t = clean(P.txt || (P.days || P.year || P.from ? "" : said(p))).toLowerCase().replace(/[_-]/g, " ").replace(/\ba?\s*couple(?: of)?\b/, "2").replace(/\bfew\b/, "3").replace(NUMS, x => NUM.indexOf(x) + 1);
    const days = n => ({ d0: Math.max(d1st, L - n + 1), d1: L, preset: n === 30 || n === 90 || n === 365 ? String(n) : null, txt: n === 365 ? "last 12 months" : `last ${n} days`, note: n <= 10 ? `The newest day read is ${day(L)}.` : "" });
    const of = (d0, d1, txt, x) => (d0 > L ? { no: `${txt} is still to come, or its days are not read yet: the newest is ${day(L)}.` } : d1 < d1st ? { no: `The daily record here starts in ${ymd(d1st)[0]}. There is nothing for ${txt} in the app.` } : { d0: Math.max(d0, d1st), d1: Math.min(d1, L), txt, cut: d1 > L, ...x });
    if (P.years && P.years.length > 1) return { two: [...new Set(P.years)].filter(y => y >= ymd(d1st)[0] && y <= Y).slice(0, 4), m: P.m };
    // the latest year with these days in it: the first of them, or all; ends: y => [the first, the last]
    const latest = (ends, all) => { let y = Y; while (ends(y)[all || whole ? 1 : 0] > L) y--; return y; };
    // the parse's own days, months and seasons, each with its year where the question gives one (js/askparse.js)
    if (P.wd !== undefined) { const t0 = Wd.today(), d = t0 - ((new Date(t0 * 864e5).getUTCDay() - P.wd + 7) % 7 || 7); return d > L ? { no: `The day record does not have ${day(d)} yet: its newest day is ${day(L)}.` } : of(d, d, day(d)); }
    if (P.a) {
      const over = P.b && P.b.m * 40 + P.b.d < P.a.m * 40 + P.a.d ? 1 : 0, ends = y => { const d0 = Wd.epochDay(P.a.y || y, P.a.m, P.a.d); return [d0, P.week ? d0 + 6 : P.b ? Wd.epochDay(P.b.y || (P.a.y || y) + over, P.b.m, P.b.d) : L]; }, [d0, d1] = ends(P.a.y || P.year || latest(ends));
      if (d1 < d0) return { no: `${day(d0)} is after ${day(d1)}: give the first day first.` };
      const now = !P.b && !P.week, jan = now && P.a.m === 0 && P.a.d === 1 && ymd(d0)[0] === Y;
      return { ...of(d0, d1, jan ? "this year so far" : now ? `since ${day(d0)}` : d0 === d1 ? day(d0) : `${day(d0)} to ${day(d1)}`), ...(jan ? { preset: "ytd" } : {}) };
    }
    if (P.m && (P.year || P.m2)) {
      const m = P.m - 1, z = (P.m2 || P.m) - 1, ends = y => [Wd.epochDay(y, m, 1), lastOf(P.year2 || (z >= m ? y : y + 1), z)], y = P.year || latest(ends), norm = P.m2 ? `${MON[m]} to ${MON[z]}` : MON[m], act = `${norm} ${ymd(ends(y)[1])[0]}`;
      return of(...ends(y), P.year2 ? `${MON[m]} ${y} to ${MON[z]} ${P.year2}` : act, P.year2 ? {} : { norm, act, many: !!P.m2 });
    }
    if ((P.from || P.year) && !P.season) {
      const a = +(P.from || P.year), z = +(P.to || (P.from ? Y : a));
      if (z < ymd(d1st)[0]) return { no: `The daily record here starts in ${ymd(d1st)[0]}. There is nothing for ${a === z ? a : `${a} to ${z}`} in the app.` };
      if (a > Y) return { no: `${a} is still to come.` };
      return a === z && a === Y ? { ...of(Wd.epochDay(Y, 0, 1), L, "this year so far"), preset: "ytd" } : of(Wd.epochDay(a, 0, 1), Wd.epochDay(z, 11, 31), a === z ? String(a) : `${a} to ${Math.min(z, Y)}`, a === z && a === Y - 1 ? { preset: "lastyear" } : {});
    }
    if (/yesterday|last night|overnight|\btoday\b|tonight|this morning|right now|last 24|\bayer\b|anoche|\bhoy\b/.test(t)) return { ...days(30), late: true };
    if (/month before last|mes antepasado/.test(t)) { const [y, m] = ymd(Wd.epochDay(...ymd(Wd.epochDay(Y, M, 1) - 1).slice(0, 2), 1) - 1); return of(Wd.epochDay(y, m, 1), lastOf(y, m), `${MON[m]} ${y}`); }
    if (/week before last|semana antepasada/.test(t)) return of(L - 13, L - 7, "the week before last");
    if (/last month|mes pasado/.test(t)) { const [y, m] = ymd(Wd.epochDay(Y, M, 1) - 1); return of(Wd.epochDay(y, m, 1), lastOf(y, m), `${MON[m]} ${y}`); }
    if (P.days > 0) return days(Math.round(P.days));
    if (p.date && !P.txt) { const { m, d, y } = p.date; let a = Wd.epochDay(y || Y, m, d); if (a > L && !y) a = Wd.epochDay(Y - 1, m, d); return of(a, a, day(a)); }
    const n = /(?:last|past|[uú]ltim[oa]s?)\s+(\d+)\s*(day|d[ií]a|week|wk|semana|month|mes|year|yr|a[nñ]o|$)/.exec(t) || /\b(\d+)\s*(day|d[ií]a|week|wk|semana|month|mes|year|yr|a[nñ]o)s?\s+(?:ago|back)/.exec(t), of1 = { d: 1, w: 7, s: 7, m: 30, y: 365, a: 365 };
    if (n) { const k = +n[1] * (of1[n[2][0]] || 1); return n[2][0] === "m" && +n[1] === 12 ? days(365) : days(Math.min(k, L - d1st + 1)); }
    if (/last year|calendar year|a[nñ]o pasado/.test(t)) return { ...of(Wd.epochDay(Y - 1, 0, 1), Wd.epochDay(Y - 1, 11, 31), String(Y - 1)), preset: "lastyear" };
    if (/past year|12 months|twelve months/.test(t)) return days(365);
    if (/this year|for the year|year to date|\bytd\b|so far|since (?:january|jan|the first of the year|new year)|a[nñ]o|1 de enero/.test(t)) return { ...of(Wd.epochDay(Y, 0, 1), L, "this year so far"), preset: "ytd" };
    if (/week|semana/.test(t)) return days(7);
    if (/this month|este mes/.test(t)) return of(Wd.epochDay(Y, M, 1), L, `${MON[M]} so far`);
    if (/past month|[uú]ltimo mes/.test(t)) return days(30);
    const s = SEASON.find(x => (P.season ? x[3] === P.season : x[0].test(t)));
    if (s) { const ends = y => [Wd.epochDay(s[1] === 11 ? y - 1 : y, s[1], 1), lastOf(y, s[2])], y = P.year || latest(ends, /last/.test(t)), act = `${s[3]} ${y}`; return of(...ends(y), act, { norm: s[3], act }); }
    const m = P.m ? P.m - 1 : monthIn(P.txt || said(p));
    if (m >= 0) { let y = +((/\b(19[89]\d|20\d\d)\b/.exec(t) || [])[1] || latest(y => [Wd.epochDay(y, m, 1), lastOf(y, m)], /last|past|pasado/.test(t))); if (/since|desde/.test(t)) { const d = +((/\b(\d{1,2})(?!\d)/.exec(t) || [])[1] || 1); return of(Wd.epochDay(y, m, d), L, `since ${day(Wd.epochDay(y, m, d))}`); } return of(Wd.epochDay(y, m, 1), lastOf(y, m), `${MON[m]} ${y}`, { norm: MON[m], act: `${MON[m]} ${y}` }); }
    return P.txt ? { ...days(30), odd: clean(P.txt) } : { ...days(30), own: true };
  }
  // the span as a choice for its chip: a named one asked, else the usual 30 days
  const spanUsed = (p, s) => ({ period: { v: p.period || { days: 30 }, txt: up1(s.txt), from: p.period || !s.own ? usedAs(p, "period") : "plan" } });
  const spanNotes = (s, what) => [s.late ? `The newest day read is ${day(Wd.prismLast())}, so the days since are not in yet. ${what}` : "", s.odd ? `I read "${s.odd}" as the last 30 days.` : "", s.note || ""];
  // the Rain and Temperature tabs on the answer's dates: they share one period, kept for the visit
  const onTab = (tab, s, more = {}) => { const set = () => Wx.ask.setPeriod({ preset: s.preset, d0: s.d0, d1: s.d1, ...more }); set(); return { theme: "drought", tab, sel: "#wxAns", set }; };
  const inTab = (tab, sel) => `#tab-${tab} ${sel}`;

  /* ---------- rain and temperature: PRISM's daily grid ---------- */
  const RADAR = "Layers has a map of the rain of the last 24 hours.", GRID = "A value for the 4 km square around the point: your own gauge can differ.";
  topic("rain.recent", "Recent rain", { uses: ["period"], from: "the daily rain record", card: ["drought", "drought", "#drRain"], wait: "the daily rain here" }, async (p, c) => {
    const s = spanOf(p);
    if (s.no) return { ...none(s.no), card: null };
    if (s.two) return yearsSide(s.two, c, s.m);
    if (s.own && EVER.test(said(p))) return everNo("wettest");
    const R = await Wx.ask.rainOver(s.d0, s.d1, 15000);
    c.live();
    if (R.miss === R.n) throw new Error("no days");
    const usual = s.preset === "30" ? null : onTab("rain", s);
    if (usual) usual.sel = inTab("rain", "#wxAns");
    return { parts: [...(R.dry ? [b("No rain"), " fell here "] : [b(R.tot), " of rain fell here "]), R.n === 1 ? `on ${day(s.d0)}` : `from ${R.span}`, ...(R.pct && !R.dry ? [", ", b(`${R.pct}% of normal`), ` (${R.normal})`] : R.normal ? [`. Normal is ${R.normal}`] : []), "."],
      src: R.src, when: day(s.d1), notes: [...spanNotes(s, RADAR), R.miss ? `${R.miss} day${R.miss > 1 ? "s are" : " is"} missing.` : "", !R.normal ? "The normal is still being read: it comes on the card." : "", usual && R.wet && !R.dry && R.n > 1 ? `Wettest day: ${R.wet[1]}, ${R.wet[0]}.` : "", /gauge|pluvi[oó]metro/i.test(said(p)) ? GRID : ""],
      used: spanUsed(p, s), ...(usual ? { card: usual } : {}) };
  });
  // "ever", "on record": all the years are not read for one question
  const EVER = /\bever\b|\b(?:on|of|in) record\b|\ball[- ]time\b|\brecord (?:high|low|rain|heat|cold)|\bde la historia\b/i, everNo = w => ({ ...none(`The app does not look through all the years at once. Name one: "${w} day in 2011".`), took: ["ever"] });
  // two calendar years, or one month of them (m, from 1), side by side, as the Rain tab's own chips and its bars by month have them
  const inYear = (y, m) => { const L = Wd.prismLast(); return [Wd.epochDay(y, m ? m - 1 : 0, 1), Math.min(L, m ? lastOf(y, m - 1) : Wd.epochDay(y, 11, 31))]; };
  async function yearsSide(Y, c, m) {
    const L = Wd.prismLast(), R = [];
    Y = Y.filter(y => inYear(y, m)[0] <= L);
    if (!Y.length) return none(`The daily record here starts in ${ymd(Wx.ask.day0)[0]}.`);
    for (const y of Y) R.push([y, await Wx.ask.rainOver(...inYear(y, m))]);
    c.live();
    const card = onTab("rain", { preset: "lastyear" }, { years: Y });
    card.sel = inTab("rain", "#wxYears");
    return { parts: R.flatMap(([y, r], i) => [`${i ? "; " : "Rain here: "}${m ? `${MON[m - 1]} ` : ""}${y}${inYear(y, m)[1] === L ? " so far" : ""}, `, b(r.dry ? "none" : r.tot)]).concat("."), src: R[0][1].src, notes: ["The Rain tab shows them side by side, month by month."], used: { period: { v: { years: Y, ...(m ? { m, year: Y[0] } : {}), txt: `${m ? `${MON[m - 1]} ` : ""}${and(Y.map(String))}` }, txt: `${m ? `${MON[m - 1]} ` : ""}${and(Y.map(String))}`, from: "asked" } }, card };
  }
  topic("rain.normal", "Normal rain", { uses: ["period"], from: "the daily rain record", card: ["drought", "rain", "#tab-rain #wxAns"], wait: "30 years of rain here" }, async (p, c) => {
    let s = spanOf(p, true);
    if (s.no) return { ...none(s.no), card: null };
    if (s.two) return yearsSide(s.two, c, s.m);
    if (s.own && /\b(?:driest|wettest|rainiest) months?\b|\b(?:which|what) months?\b[^?]*\b(?:most|least|more|less|wettest|driest)\b|\bmes(?:es)? m[aá]s (?:seco|lluvioso|h[uú]medo)/i.test(said(p))) {
      const N = await Wx.normals(st.site.lat, st.site.lon), at = f => N.reduce((a, x, i) => (f(x.p, N[a].p) ? i : a), 0), lo = at((x, y) => x < y), hi = at((x, y) => x > y), card = onTab("rain", spanOf({ period: { days: 365 } }));
      c.live();
      card.sel = inTab("rain", "#wxAns");
      return { parts: ["In a normal year the driest month here is ", b(MON[lo]), ", with ", b(rain(N[lo].p)), " of rain, and the wettest ", b(MON[hi]), ", with ", b(rain(N[hi].p)), "."], src: "PRISM", notes: [`Normal is the average of ${Wx.NORM[0]} to ${Wx.NORM[1]}.`], card };
    }
    if (s.own || s.late) s = { ...spanOf({ period: { days: 365 } }), own: true }; // no dates given: a normal year, and the last one against it
    const R = await Wx.ask.rainOver(s.d0, s.d1, 20000); // the normal is 30 years of days, read once a place
    c.live();
    if (!R.normal) throw tell("The normal rain here is still being read. Ask again in a minute.");
    const card = onTab("rain", s);
    card.sel = inTab("rain", "#wxAns");
    return { parts: s.own ? ["Normal rain here is ", b(R.normal), " for a year. The last 12 months brought ", b(R.tot), ...(R.pct ? [", ", b(`${R.pct}%`), " of that."] : ["."])]
      : s.norm && !s.cut ? [`${up1(s.norm)} normally ${s.many ? "bring" : "brings"} `, b(R.normal), s.many ? ` here; in ${s.act.slice(-4)} they brought ` : ` here; ${s.act} brought `, b(R.dry ? "no rain" : R.tot), ...(R.pct && !R.dry ? [", ", b(`${R.pct}%`), " of that."] : ["."])]
      : ["Normal rain here from ", `${R.span} is `, b(R.normal), ". In those days ", b(R.dry ? "no rain" : R.tot), " fell", ...(R.pct && !R.dry ? [", ", b(`${R.pct}%`), " of normal."] : ["."])],
      src: R.src, when: day(s.d1), notes: [`Normal is the average of ${Wx.NORM[0]} to ${Wx.NORM[1]}.`, ...spanNotes(s, ""), R.miss ? `${R.miss} days are missing.` : ""], used: { period: { v: p.period || { days: 365 }, txt: up1(s.txt), from: p.period ? usedAs(p, "period") : "plan" } }, card };
  });
  topic("temp.recent", "Recent temperatures", { uses: ["period"], from: "the daily temperature record", card: ["drought", "temp", "#tab-temp #wxAns"], wait: "the daily highs and lows here" }, async (p, c) => {
    const s = spanOf(p);
    if (s.no) return { ...none(s.no), card: null };
    if (s.two) { // the same days of two years
      const A = [], Y = s.two.filter(y => inYear(y, s.m)[0] <= Wd.prismLast()), txt = `${s.m ? `${MON[s.m - 1]} ` : ""}${and(Y.map(String))}`;
      for (const y of Y) A.push([y, await Wx.ask.tempOver(...inYear(y, s.m), 15000)]);
      c.live();
      if (!A.length || A.some(x => !x[1].high)) throw new Error("no days");
      const card = onTab("temp", { preset: "lastyear" }, { years: Y });
      card.sel = inTab("temp", "#wxYears");
      return { parts: A.flatMap(([y, R], i) => [`${i ? "; " : "Average high and low here: "}${s.m ? `${MON[s.m - 1]} ` : ""}${y}, `, b(R.high), " and ", b(R.low)]).concat("."), src: A[0][1].src, notes: ["The Temperature tab shows the years side by side, month by month."], used: { period: { v: { ...p.period, txt }, txt, from: usedAs(p, "period") } }, card };
    }
    if (s.own && EVER.test(said(p))) return everNo("hottest");
    if (s.own && /\b(?:hottest|warmest|coldest|coolest) (?:month|time|part)|\b(?:which|what) months?\b[^?]*\b(?:hot\w*|warm\w*|cold\w*|cool\w*)\b|\bmes(?:es)? m[aá]s (?:c[aá]li\w*|calient\w*|calor\w*|fr[ií]\w*)/i.test(said(p))) {
      const N = await Wx.normals(st.site.lat, st.site.lon), md = x => (x.tx + x.tn) / 2, at = f => N.reduce((a, x, i) => (f(md(x), md(N[a])) ? i : a), 0);
      if (N.length === 12 && N.every(x => ok(x.tx) && ok(x.tn))) {
        const hi = at((x, y) => x > y), lo = at((x, y) => x < y), card = onTab("temp", spanOf({ period: { days: 365 } })), T1 = x => F("temp", x);
        c.live();
        card.sel = inTab("temp", "#wxAns");
        return { parts: ["In a normal year the hottest month here is ", b(MON[hi]), ", with highs near ", b(T1(N[hi].tx)), ", and the coldest ", b(MON[lo]), ", with lows near ", b(T1(N[lo].tn)), "."], src: "PRISM", notes: [`Normal is the average of ${Wx.NORM[0]} to ${Wx.NORM[1]}.`], card };
      }
    }
    const R = await Wx.ask.tempOver(s.d0, s.d1, 15000);
    c.live();
    if (!R.high) throw new Error("no days");
    const card = onTab("temp", s), off = x => (!x ? "" : /^0(?:\.0)? /.test(x.d) ? ", the same as normal" : `, ${x.d} ${x.up ? "above" : "below"} normal`);
    card.sel = inTab("temp", "#wxAns");
    /* "how many days over 100": the card counts the days at 100 °F and the nights at freezing, and no other temperature */
    const tx = said(p), many = R.n > 1 && /\b(?:how many|how often|number of|count|cu[aá]nt[oa]s)\b[^?]*\b(?:days?|nights?|times|freez\w*|frosts?|d[ií]as?|noches?|heladas?)\b|\b(?:days?|nights?) (?:over|above|below|under|at|with)\b/i.test(tx);
    if (many) {
      const num = (p.unused || []).find(x => /^\d{2,3}\b(?!\s*(?:days?|weeks?|months?|years?|%))/i.test(x)), v = num ? parseFloat(num) : /hard freez|killing freez|helada fuerte/i.test(tx) ? 28 : null, cel = new RegExp(`\\b${v}\\s*(?:°|degrees?|grados?)?\\s*(?:c|celsius|cent[ií]grados)\\b`, "i").test(tx) || (v !== null && UN.sym("temp") === "°C" && v < 50);
      const cold = /\b(?:nights?|lows?|below|under|freez\w*|frosts?|colder|noches?|heladas?|bajo|menos)\b/i.test(tx), one = v === null || (cold ? (cel ? v === 0 : v === 32) : cel ? v === 38 || v === 37 : v === 100);
      const D = (n, w) => b(`${n} ${w}${n === 1 ? "" : "s"}`), avg = `Highs averaged ${R.high}, lows ${R.low}.`;
      return { parts: one ? [`From ${R.span}, `, cold ? D(R.nCold, "night") : D(R.nHot, "day"), ` of ${R.n} ${cold ? `fell to ${R.atCold} or less` : `reached ${R.atHot} or more`}.`]
        : [`The card counts days of ${R.atHot} or more and nights of ${R.atCold} or less only. From ${R.span}: `, D(R.nHot, "day"), " and ", D(R.nCold, "night"), ` of ${R.n}.`],
        src: R.src, when: day(s.d1), took: one && num ? [num] : [], notes: [...spanNotes(s, ""), avg, cold ? `Coldest night: ${R.cold[0]} on ${R.cold[1]}.` : `Hottest day: ${R.hot[0]} on ${R.hot[1]}.`, R.miss ? `${R.miss} days are missing.` : ""], used: spanUsed(p, s), card };
    }
    return { parts: [...(R.n === 1 ? [`On ${day(s.d0)} the high was `] : [`From ${R.span}, highs averaged `]), b(R.high), `${off(R.highOff)}, and ${R.n === 1 ? "the low" : "lows"} `, b(R.low), `${off(R.lowOff)}.`], src: R.src, when: day(s.d1),
      notes: [...spanNotes(s, "The Forecast tab has the days ahead."), R.n > 1 ? `Hottest day: ${R.hot[0]} on ${R.hot[1]}. Coldest night: ${R.cold[0]} on ${R.cold[1]}.` : "", R.miss ? `${R.miss} days are missing.` : "", !R.highOff ? "The normal is still being read: it comes on the card." : ""], used: spanUsed(p, s), card };
  });

  /* ---------- drought ---------- */
  const CLASS = k => { const r = Wx.DCLASS.find(x => x[0] === `D${k}`); return `${low(r[2])} (D${k})`; };
  topic("drought.now", "Drought now", { from: "the U.S. Drought Monitor", src: "U.S. Drought Monitor", card: ["drought", "drought", "#drHead"], wait: "this week's drought map" }, async (p, c) => {
    const { lat, lon } = st.site, [k, d] = await Promise.all([Wx.usdmHere(lat, lon), Wx.usdmDate().catch(() => null)]);
    c.live();
    if (!ok(k)) throw new Error("no class");
    const past = $("#drPast"), was = ok(d) ? await c.within(Wx.usdmRange(lat, lon, d - 7, d - 1), 5000) : null, v = was && was.dm.filter(ok).pop(); // the week before, when it comes at once
    c.live();
    if (past && !past.hidden && $("[data-dr-now]")) $("[data-dr-now]").click(); // the headline follows the map's date: back to this week's
    return { parts: k < 0 ? [b("No drought"), " here on this week's map."] : k === 0 ? ["It is ", b(CLASS(0)), " here, not yet in drought."] : [...(/^\W*(?:is|are|am|do|does|did|has|have|est[aá]|hay|hubo)\b/i.test(said(p)) ? ["Yes, ", b(CLASS(k))] : [b(up1(CLASS(k)))]), " here."], when: ok(d) ? day(d) : null,
      notes: [ok(v) ? (v === k ? "The same as the week before." : k < v ? "Better than the week before." : "Worse than the week before.") : "", "A weekly map of the region, not of one field."] };
  });
  // the longest span of years read for a sentence; a longer one is counted on the card, a few minutes at most
  const YEARS = 4;
  topic("drought.history", "Past droughts", { uses: ["period"], from: "the U.S. Drought Monitor", src: "U.S. Drought Monitor", card: ["drought", "drought", "#drYear"], wait: "the weekly drought maps" }, async (p, c) => {
    const { lat, lon } = st.site, P = p.period || {}, t = said(p), Y = ymd(Wd.prismLast())[0];
    const YS = (P.years || []).filter(y => y <= Y);
    let a = +(P.from || P.year || YS[0] || 0), z = +(P.to || (P.from || /since|desde/i.test(`${P.txt || ""} ${t}`) ? Y : a));
    if (!a && P.a && P.a.y) { a = P.a.y; z = P.b ? P.b.y || a : Y; }
    const part = P.m ? `${MON[P.m - 1]}${P.m2 ? ` to ${MON[P.m2 - 1]}` : ""}` : P.season || (P.a ? "those days" : ""); // the weeks are counted by the year
    if (!a) { const y = /\b(19\d\d|20\d\d)\b/.exec(`${P.txt || ""} ${t}`); if (y) { a = +y[1]; z = /since|desde/i.test(`${P.txt || ""} ${t}`) ? Y : a; } else if (/last year|a[nñ]o pasado/i.test(`${P.txt || ""} ${t}`)) a = z = Y - 1; }
    z = Math.min(z, Y);
    // the driest and the wettest year of an index that goes back to 1980 (a large file: once a visit)
    const long = async ms => { const S = await c.within(Wx.ask.series(), ms); c.live(); if (!S) return null; const D = Wx.ask.dryYears(S); return D.driest ? { y0: ymd(S.days[0])[0], ...D } : null; };
    const idx = { theme: "drought", tab: "droughthist", sel: "#drYears" }, wet = /\bwet|\brainiest|h[uú]med|lluvios/i.test(t), index = x => `Since ${x.y0} the driest year was ${x.driest}${wet ? ` and the wettest ${x.wettest}` : ""}, by rain less what the air can take up (SPEI).`;
    const ends = x => [b(String(x.driest)), ...(wet ? [" and the wettest ", b(String(x.wettest))] : []), "."]; // the card names the driest years only
    if (a > Y) return { ...none(`${a} is still to come. The drought outlook goes only a season ahead.`), card: { theme: "drought", tab: "drought", sel: "#drOutl" } };
    if (a && z < 2000) {
      if (z < 1980) { const x = await long(22000); return x ? { parts: [`The app's drought record starts in ${x.y0}, so there is nothing for ${a === z ? a : `${a} to ${z}`}. Since then the driest year was `, ...ends(x)], src: "gridMET, SPEI of 90 days", notes: ["Your state climatologist has the older droughts."], card: idx } : none(`The app's drought record starts in 1980, so there is nothing for ${a === z ? a : `${a} to ${z}`}. Your state climatologist has the older droughts.`); }
      const x = await long(22000);
      if (!x) return { ...none("The weekly drought maps start in 2000. The History tab has an index back to 1980: it is still being read."), card: idx };
      const m = x.meanOf(a);
      return { parts: ["The weekly drought maps start in 2000. By an index of rain and dry air, ", b(String(a)), ` was ${ok(m) ? (m < 0 ? "drier than usual" : "wetter than usual") : "not read"} here.`], src: "gridMET, SPEI of 90 days", notes: [index(x)], card: idx };
    }
    if (a) {
      a = Math.max(a, 2000);
      const span = a === z ? String(a) : `${a}-${z}`, set = () => Wx.ask.setWeeks(span), card = { theme: "drought", tab: "droughthist", sel: "#drUsdm", set }, yrs = a === z ? `In ${a}` : `From ${a} to ${z}`;
      const used = { period: { v: a === z ? { year: a } : { from: a, to: z }, txt: a === z ? String(a) : `${a} to ${z}`, from: p.period ? usedAs(p, "period") : "asked" } };
      set();
      if (z - a >= YEARS) return { parts: ["The card counts the weeks of each drought class here ", b(a === z ? `in ${a}` : `from ${a} to ${z}`), ". So many years take a few minutes to read."], notes: ["D1 to D4 are drought; D4 is the worst."], used, card };
      const R = await Wx.ask.usdmWeeks(lat, lon, span, () => c.ctx.live(), () => {}), N = Wx.ask.usdmCount(R.dm);
      c.live();
      if (!N.n || R.missing > R.dm.length / 10) throw new Error("weeks missing");
      const worst = N.by.reduce((m, n, k) => (n ? k : m), -1), cmp = /compar|worst|driest|\bever\b|record|stack|peor/i.test(t) ? await long(Math.min(12000, c.left() - 1500)) : null;
      return { parts: N.dry ? [`${yrs} this place was in drought in `, b(`${N.dry} of ${N.n} weeks`), worst > 0 ? `, ${N.by[worst] === N.dry ? "all" : N.by[worst]} of them ` : "", worst > 0 ? b(CLASS(worst)) : "", "."].filter(Boolean) : [`${yrs} this place was `, b("not in drought"), ` in any of ${N.n} weekly maps${N.d0 ? `, and abnormally dry in ${N.d0}` : ""}.`],
        when: null, notes: [part ? `Counted for the whole of ${a === z ? a : `${a} to ${z}`}, not for ${part} alone.` : "", worst > 0 && /\bd[0-4]\b|severe|extreme|exceptional|by class/i.test(t) ? `By class, in weeks: ${N.by.map((n, k) => (k && n ? `D${k} ${n}` : "")).filter(Boolean).join(", ")}.` : "", worst > 0 && worst < 4 ? "D4 is the worst class." : "", cmp ? index(cmp) : "", YS.length > 1 ? `Ask again for ${and(YS.slice(1).map(String))}.` : /\bthis\b|\bnow\b|compar|against|stack|versus|\bvs\b/i.test(t) ? "The Overview counts the weeks of the past year." : ""], used, card };
    }
    // no year named: the driest years since 1980; while that file is slow, the last 52 weeks
    const x = await long(15000);
    if (x) return { parts: [`Since ${x.y0} the driest year here was `, ...ends(x)], src: "gridMET, SPEI of 90 days", notes: [part ? `The app does not count ${part} by itself: name a year.` : "", "By rain less what the air can take up.", "Ask for a year to count its weeks in drought. The Overview counts those of the past year."], card: idx };
    const R = await Wx.ask.usdmWeeks(lat, lon, 1, () => c.ctx.live(), () => {}), N = Wx.ask.usdmCount(R.dm.slice(-52)); // as the Overview's Past year counts them
    c.live();
    if (!N.n || R.missing > R.dm.length / 10) throw new Error("weeks missing");
    return { parts: ["This place was in drought in ", b(`${N.dry} of the last ${N.n} weeks`), "."], notes: ["The History tab has the years since 1980."] };
  });

  /* ---------- the forecast: the National Weather Service's own periods, a day with the night after it ---------- */
  const NWS = { from: "the National Weather Service", src: "National Weather Service", wait: "the National Weather Service" };
  async function fcst() {
    const { lat, lon } = st.site, P = (await Wx.fcst.point(lat, lon)).properties, W = (await Wx.fcst.words(P)).properties, at = Date.parse(W.updateTime || W.generatedAt || "");
    const D = Wx.fcst.days(W.periods).slice(0, 7);
    if (!D.length) throw new Error("no periods");
    return { P, D, when: at ? new Date(at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: P.timeZone }) : null };
  }
  const WDAY = [["sun", "domingo"], ["mon", "lunes"], ["tue", "martes"], ["wed", "mi[eé]rcoles"], ["thu", "jueves"], ["fri", "viernes"], ["sat", "s[aá]bado"]];
  const DAYRE = i => new RegExp(`\\b(?:${WDAY[i][0]}(?:s|nes|rs|urs|ur|day|sday|nesday|rsday|ursday|urday)?|${WDAY[i][1]})\\b`, "i");
  /* the days asked for among D: { at: [its indexes], txt, past, far }; at null: the whole week. "before Sunday" is the days up
     to it; "tonight" the first night */
  function daysOf(p, D) {
    const P = p.period || {}, t = `${P.txt || ""} ${said(p)}`.toLowerCase().replace(/\bfew\b|\bcouple(?: of)?\b/g, "3").replace(NUMS, x => NUM.indexOf(x) + 1), at = new Set(), wd = D.map(x => { const [y, m, d] = x.date.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); });
    if (p.date) { const i = D.findIndex(x => { const [, m, d] = x.date.split("-").map(Number); return m - 1 === p.date.m && d === p.date.d; }); return i < 0 ? { far: true } : { at: [i] }; }
    if (/tonight|esta noche/.test(t)) return { at: [0], night: true };
    if (/\btoday\b|\bnow\b|this (morning|afternoon)|\bhoy\b/.test(t)) at.add(0);
    if (/tomorrow|\btmrw?\b|\btmw\b|tomorow|\bma[nñ]ana\b/.test(t)) at.add(1);
    if (/weekend|fin de semana/.test(t)) wd.forEach((w, i) => { if (w === 6 || w === 0) at.add(i); });
    if (/next (month|year|season|spring|summer|fall|winter)|two weeks|2 weeks|months/.test(t)) return { far: true };
    if (/yesterday|last (night|week|month|year)|ayer|anoche/.test(t)) return { past: true };
    if (/next week|pr[oó]xima semana|semana que viene/.test(t)) { const k = wd.findIndex((w, i) => i && w === 1); return { at: D.map((_, i) => i).filter(i => i >= k), more: true }; }
    const named = WDAY.map((_, i) => i).filter(i => DAYRE(i).test(t));
    named.forEach(i => { const k = wd.indexOf(i); if (k < 0) return; if (new RegExp(`(before|by|till?|until|through|antes del?|hasta)\\s+(the\\s+)?(el\\s+)?${WDAY[i][0]}`).test(t)) for (let j = 0; j < k + (/before|antes/.test(t) ? 0 : 1); j++) at.add(j); else at.add(k); });
    if (at.size) return { at: [...at].sort((x, y) => x - y).filter(i => i < D.length) };
    const n = P.days || +((/(?:next|coming|pr[oó]ximos)\s+(\d+)\s*(?:day|d[ií]a)|\b(\d+)[- ]day\b/.exec(t) || []).slice(1).find(Boolean) || 0);
    return n && n < D.length ? { at: D.map((_, i) => i).slice(0, n) } : { at: null, more: n > D.length };
  }
  const dayName = x => { const [, m, d] = x.date.split("-").map(Number); return `${x.wd(true)} ${d} ${U.MONTHS[m - 1]}`; };
  const deg = q => `${Wx.ask.temp(q)} ${UN.sym("temp")}`;
  const FAR = { ...none("The day-by-day forecast ends a week from now. NOAA's outlooks go two weeks ahead."), card: { theme: "drought", tab: "forecast", sel: "#fcOutl" } };
  const PAST = what => ({ ...none(`The forecast has only the days ahead. Ask for recent ${what} instead.`), card: null });
  topic("forecast.week", "Forecast", { ...NWS, card: ["drought", "forecast", "#fcDays"] }, async (p, c) => {
    if (/\bwi?nds?\b|\bwindy|gust|viento|r[aá]faga/i.test(said(p))) return windOn(p, c, true);
    const { D, when } = await fcst(), G = daysOf(p, D);
    c.live();
    if (G.far) return FAR;
    if (G.past) return PAST("rain or temperatures");
    const L = (G.at || D.map((_, i) => i)).map(i => D[i]), chance = x => Math.max(x.pd ?? 0, x.pn ?? 0), wet = L.reduce((a, x) => (chance(x) > chance(a) ? x : a), L[0]);
    if (L.length === 1) {
      const x = L[0], n = G.night || !x.d ? x.n : x.d;
      if (!n) return none("The forecast has no more periods for that day.");
      return { parts: [`${G.night ? "Tonight" : dayName(x)}: ${clean(n.shortForecast).toLowerCase()}, `, ...(G.night || !x.d ? ["low ", b(deg(x.n || n))] : ["high ", b(deg(x.d)), ...(x.n ? [", low ", b(deg(x.n))] : [])]), +(G.night ? x.pn ?? 0 : chance(x)) > 0 ? `, ${f(G.night ? x.pn : chance(x), 0)}% chance of ${x.what}.` : `. No ${x.what} is forecast.`], when };
    }
    const hi = L.filter(x => x.d), lo = L.filter(x => x.n), by = (A, k, s) => A.reduce((a, x) => ((x[k].temperature - a[k].temperature) * s > 0 ? x : a), A[0]);
    if (!hi.length || !lo.length) return none("The forecast has no full day to give yet.");
    const hot = by(hi, "d", 1), cool = by(hi, "d", -1), cold = by(lo, "n", -1), mild = by(lo, "n", 1);
    const range = (a, z, k) => (a[k].temperature === z[k].temperature ? deg(a[k]) : `${Wx.ask.temp(a[k])} to ${deg(z[k])}`);
    return { parts: [`${L.length === D.length ? "The next seven days" : `${dayName(L[0])} to ${dayName(L[L.length - 1])}`}: highs of `, b(range(cool, hot, "d")), " and lows of ", b(range(cold, mild, "n")), "."], when,
      notes: [`Warmest ${hot.wd(true)}, coldest night ${cold.wd(true)}.`, chance(wet) ? `Highest chance of ${wet.what}: ${f(chance(wet), 0)}%, ${wet.wd(true)}${(wet.pn ?? 0) > (wet.pd ?? 0) ? " night" : ""}.` : "No chance of rain in it.", G.more ? "It ends after seven days. The outlook has the two weeks ahead." : ""] };
  });
  topic("forecast.rain", "Rain ahead", { ...NWS, card: ["drought", "drought", "#drNext"] }, async (p, c) => {
    const { P, D, when } = await fcst(), G = daysOf(p, D);
    c.live();
    if (G.far) return FAR;
    if (G.past) return PAST("rain");
    const grid = await c.within(Wx.fcst.grid(P), 9000), A = grid && Wx.ask.amount(D, Wx.fcst.perDay(grid.properties.quantitativePrecipitation, P.timeZone, "sum", Date.now()));
    c.live();
    const L = (G.at || D.map((_, i) => i)).map(i => D[i]), chance = x => (G.night ? x.pn ?? 0 : Math.max(x.pd ?? 0, x.pn ?? 0)), wet = L.reduce((a, x) => (chance(x) > chance(a) ? x : a), L[0]);
    const all = !A ? "The rain amount could not be read now." : !A.to ? "The forecast gives no rain amount here." : A.amt ? `${up1(A.amt)} of ${A.what} is forecast to ${A.to}.` : `${A.maybe ? "Little or no" : "No"} rain${A.what === "rain" ? "" : " or snow"} is forecast to ${A.to}.`;
    const part = (x, i) => [i ? "; " : "", b(`${f(chance(x), 0)}%`), ` ${G.night ? "tonight" : `on ${dayName(x)}`}`];
    return { parts: G.at && L.length < 4 ? ["Chance of rain: ", ...L.flatMap(part), "."].filter(x => x !== "") : chance(wet) ? [`${G.at ? `To ${dayName(L[L.length - 1])}, the` : "The"} highest chance of ${wet.what} is `, b(`${f(chance(wet), 0)}%`), `, ${wet.wd(true)}${(wet.pn ?? 0) > (wet.pd ?? 0) ? " night" : ""}.`] : [b("No chance of rain"), ` in the forecast to ${dayName(L[L.length - 1])}.`],
      when, notes: [all, G.more ? "It ends after seven days. The outlook has the two weeks ahead." : "", p.crop || p.water ? "The app gives no advice on when to cut, spray or skip a watering." : ""] };
  });
  // the wind of a day ahead is the forecast's; of today or of a past month the app has none
  async function windOn(p, c, sure) {
    const t = `${(p.period || {}).txt || ""} ${said(p)}`;
    if (!sure && !p.date && !/\bspray|today|tonight|tomorrow|tmr|tmw|\bnow\b|weekend|this week\b|next \d|hoy\b|ma[nñ]ana/i.test(t) && !WDAY.some((_, i) => DAYRE(i).test(t))) return null;
    c.wait(NWS.wait);
    const X = await fcst().catch(() => null);
    c.live();
    if (!X) return { failed: true, ...none("The National Weather Service is not answering now. Try again in a few minutes.") };
    const G = daysOf(p, X.D);
    if (G.far) return FAR;
    const w = q => { const m = /^(\d+)(?: to (\d+))? mph$/.exec(clean(q.windSpeed)), x = v => UN.num("wind", UN.fromUnit("wind", +v, "mph"), 0); return `${q.windDirection ? `${q.windDirection} ` : ""}${m ? `${x(m[1])}${m[2] ? ` to ${x(m[2])}` : ""} ${UN.sym("wind")}` : clean(q.windSpeed)}`; };
    const L = (G.at && G.at.length ? G.at : X.D.map((_, i) => i)).map(i => X.D[i]).slice(0, 3);
    return { parts: L.flatMap((x, i) => [i ? "; " : "Wind ahead: ", `${G.night ? "tonight" : dayName(x)} `, b(w(G.night ? x.n || x.d : x.d || x.n))]).concat("."), src: NWS.src, when: X.when, notes: [/gust|r[aá]faga/i.test(t) ? "The app shows no gusts for the days ahead." : ""], card: { theme: "drought", tab: "forecast", sel: "#fcDays" } };
  }
  topic("outlook", "Outlook", { from: "NOAA's Climate Prediction Center", src: "NOAA Climate Prediction Center", card: ["drought", "forecast", "#fcOutl"], wait: "NOAA's outlooks" }, async (p, c) => {
    const { lat, lon } = st.site, [O, R] = await Promise.all([Wx.ask.cpc(lat, lon), c.within(Wx.ask.drought(lat, lon), 12000)]);
    c.live();
    if (O.every(x => x === undefined)) throw new Error("no outlook");
    const dt = v => { const x = new Date(v); return `${x.getUTCDate()} ${U.MONTHS[x.getUTCMonth()]}`; }, span = a => { const x = a.find(Boolean); return x && x.start_date && x.end_date ? `${dt(x.start_date)} to ${dt(x.end_date)}` : ""; };
    const say = (a, i) => { const s = span(a), T2 = clean(Wx.ask.tercile(a[0])), R2 = clean(Wx.ask.tercile(a[1])); const m1 = /^(above|below|near) normal, (\d+)% chance/.exec(T2), m2 = /^(above|below|near) normal, (\d+)% chance/.exec(R2), even = x => /equal chances/.test(x), when = `${i ? "8 to 14 days" : "6 to 10 days"} ahead${s ? ` (${s})` : ""}`;
      const weak = m => (m && +m[2] < 40 && m[1] !== "near" ? "perhaps a little " : ""); // a third is what luck alone gives
      const w1 = m1 ? [weak(m1), b({ above: "warmer than normal", below: "colder than normal", near: "near normal in temperature" }[m1[1]]), ` (${m1[2]}% chance or more)`] : null, w2 = m2 ? [weak(m2), b({ above: "wetter than normal", below: "drier than normal", near: "near normal in rain" }[m2[1]]), ` (${m2[2]}% or more)`] : null;
      if (w1 && w2) return [i ? " " : "", `${when} looks `, ...w1, " and ", ...w2, "."];
      if (w1 && even(R2)) return [i ? " " : "", `${when} looks `, ...w1, "; rain could go either way."];
      if (w2 && even(T2)) return [i ? " " : "", `${when} looks `, ...w2, "; the temperature could go either way."];
      if (even(T2) && even(R2)) return [i ? " " : "", `${when}: no sign either way, for rain or for temperature.`];
      return [i ? " " : "", `${when}: temperature `, b(T2), ", rain and snow ", b(R2), "."]; };
    const long = /spring|summer|fall|winter|season|month|january|february|march|april|may\b|june|july|august|sept|octo|nove|dece|ni[nñ][oa]|primavera|verano|oto[nñ]o|invierno|mes/i.test(`${(p.period || {}).txt || ""} ${said(p)}`);
    const far = say(O.slice(2), 0).map(x => (x && x.b !== undefined ? x.b : x)).join("");
    return { parts: (O[0] === undefined && O[1] === undefined ? say(O.slice(2), 1) : say(O.slice(0, 2), 0)).filter(x => x !== ""), notes: [long ? "The app has no rain or temperature outlook past two weeks." : "", far.replace("6 to 10 days", "8 to 14 days"), "A third is the chance of each by luck alone, so a figure near that is a weak sign.", R && R[1] !== undefined ? `Drought this season: ${low(clean(Wx.ask.droSay(R[1])).split(",")[0])}.` : ""] };
  });

  /* ---------- the app's own help ---------- */
  const NAME = () => WG.config.name, WHERE = () => (WG.config.live ? and(WG.config.live.map(k => (window.WG_STATES.list.find(s => s.c === k) || { n: k }).n)) : "the 48 states of the lower US");
  const help = (key, name, work) => topic(key, name, { place: false }, async p => work(said(p), p));
  const AGENT = "your county Extension office";
  const press = s => () => { const b = $(s); if (b) { b.focus({ preventScroll: true }); b.click(); } };
  const inMethods = (word, part) => () => { // the Methods sheet, with a word in its search or at one of its parts
    WG.methods.open(part || "m-sources");
    const i = $("#methodsFind");
    if (word && i) { i.value = word; i.dispatchEvent(new Event("input", { bubbles: true })); }
  };
  help("help.download", "Downloads", t => {
    const M = WG.datasheet.MODELS.map(m => clean(m[1])).filter(m => !/csv/i.test(m)), one = M.find(m => new RegExp(`\\b${m.split(/[ +]/)[0]}`, "i").test(t));
    const area = /area|watershed|county|whole|field boundary|shapefile/i.test(t);
    if (/\bprint|\bpaper\b|imprimir/i.test(t) && !one) return { parts: ["Use your browser's ", b("Print"), " (Ctrl+P, or Cmd+P on a Mac). It prints the tab on show, without the map and the buttons."], notes: ["For the map, press Save on it and print the picture.", "To keep a file, choose Save as PDF there."], src: "", ...(st.site ? { act: { name: "Print this tab", run: () => window.print() } } : {}) };
    return { parts: ["The ", b("DOWNLOAD tab"), one ? ` writes the ${one} soil and weather files for ${st.site ? "this" : "a"} place.` : ` gives ${st.site ? "this" : "a"} place's daily weather and soil as a spreadsheet (CSV), and as files for ${and(M)}.`],
      notes: [area ? "For a whole field or area, open Area on the map, draw or load its outline, and take the files from there." : "", "Each chart and table has its own download button.", one ? "The app writes the files; it does not run the model." : ""], src: "", ...(area ? { act: { name: "Open Area", run: press("#areaBtn") } } : st.site ? { card: { theme: st.theme, tab: "download", sel: "#dataBody" } } : {}) };
  });
  help("help.units", "Units", t => ({ parts: ["Open ", b("Units"), " on the map to change any number: Fahrenheit or Celsius, inches or millimeters, acres or hectares."], notes: ["Your choice is kept on this device."], act: { name: "Open Units", run: press("#unitsBtn") } }));
  const FROM = [["m-fieldplan", /nitrogen|phosph|potas|fertil|planting|\bcrop|yield|guide/i, "Rates, dates and water come from each state's Extension guides, USDA NASS and RMA."],
    ["m-live", /rain|temperature|forecast|drought|weather|lluvia|gauge|precip/i, "Rain and temperature come from PRISM at Oregon State, the forecast from the National Weather Service, and drought from the U.S. Drought Monitor."],
    ["m-soilmaps", /moisture|humedad/i, "Soil moisture comes from weather models (ECMWF IFS and ERA5-Land), NASA's SMAP satellite and the nearest stations; the card names the one it shows."],
    ["m-soilmaps", /soil(?! moisture)|suelo|water holding/i, "Soil values come from the USDA soil survey (SSURGO), with SoilGrids and USGS samples for a few."],
    ["m-wind", /wind|viento/i, "The wind is NASA's MERRA-2 record, set to the nearest airport's measured wind."]];
  help("help.sources", "Sources", (t, p) => {
    const F0 = FROM.filter(x => x[1].test(t)), before = p.before && String((p.before.topics || p.before)[0] || ""), k = F0.length ? F0 : FROM.filter(x => before && { "m-fieldplan": /^(fert|plant|water|stage|freeze|crops)/, "m-live": /^(rain|temp|drought|forecast|outlook)/, "m-soilmaps": /^(soil|basin)/, "m-wind": /^wind/ }[x[0]].test(before)), L = k.length ? k : FROM;
    return { parts: [k.length ? L.map(x => x[2]).join(" ") : "The numbers come from public sources: Extension guides, the USDA soil survey, PRISM, the National Weather Service, the U.S. Drought Monitor and NASA's wind record."], notes: [/gauge/i.test(t) ? GRID : "", /cite|citation|paper|thesis/i.test(t) ? "Cite the source of each number, not the app alone: the Methods sheet names them with their links." : "Each card names its source at its foot."], act: { name: "Open Methods", run: inMethods("", L.length === 1 ? L[0][0] : "m-sources") } };
  });
  help("help.map", "The map", t => {
    const k = /draw|area|field|boundary|shape|acre|north|parcel|dibuj/i.test(t) ? "area" : /save|image|picture|png|powerpoint|slide|print|screenshot|guardar/i.test(t) ? "save" : /share|link|send|compart/i.test(t) ? "share" : /layer|satellite|base|road|label|capa/i.test(t) ? "layers" : /where am i|my location|locate|gps/i.test(t) ? "locate" : "";
    const A = { area: [["Open ", b("Area"), " on the map to draw your field, or load its outline (shapefile, KML or GeoJSON)."], "Open Area", "#areaBtn"], save: [["Press ", b("Save"), " on the map: it makes a picture (PNG) of the map with its legend."], "Save the map", "#saveMapBtn"],
      share: [["Press ", b("Share"), " beside the place's name for a link to this place and page."], "", ""], layers: [["Open ", b("Layers"), " on the map for the satellite or plain map, roads, names and the data layers."], "Open Layers", "#layersBtn"], locate: [["Press ", b("Locate"), " on the map to go to where you are."], "Locate me", "#locateBtn"] }[k];
    if (!A) return { parts: ["Tap the map to open a place. ", b("Layers"), " changes what it shows, ", b("Area"), " draws a field, and ", b("Save"), " makes a picture of it."] };
    return { parts: A[0], ...(A[1] ? { act: { name: A[1], run: press(A[2]) } } : {}) };
  });
  help("help.what", "What the app does", t => ({ parts: [`${NAME()} covers `, b(WHERE()), ". Open a place to see its field plan (fertilizer, planting dates, water), its soil, its wind erosion, and its drought and weather."],
    notes: [/class|teach|student|lesson|school/i.test(t) ? "A class can compare two places: the same crop on two soils, or a wet and a dry year of rain." : "", "It is free, and each number names its source."] }));

  help("help.hello", "Hello", t => (/thank|thx|gracias|obliged|appreciate|bye|adios|see y|job|work/i.test(t) ? { parts: ["You are welcome. Ask again any time."] }
    : /robot|human|person|\bbot\b|\bai\b|computer|gpt|who are you|what are you|your name|real/i.test(t) ? { parts: [`I am ${NAME()}'s question box, a program. I read your question and answer with the app's own numbers.`] }
      : { parts: ["Hello. Ask me about this place: fertilizer, planting dates, water, soil, wind, drought or the weather."] }));
  help("help.crops", "Crops in the app", () => ({ parts: ["The field plan covers ", b("cotton, corn, sorghum, wheat, soybeans, peanuts, rice, sunflowers, potatoes, alfalfa"), " and ", b("bermudagrass hay"), "."], notes: ["Each place lists the ones its state guide has."] }));
  help("help.soiltest", "Soil tests", t => (/read|mean|enter|put in|type in|add|use|interpret|understand|results?|report|make sense/i.test(t) && !/where|who|need|take|collect|pull/i.test(t)
    ? { parts: ["Open the ", b("Fertilizer"), " tab and put your test's numbers in the Soil test card. The rates then fit your field."], notes: [`${up1(AGENT)} can explain a lab's report.`] }
    : { parts: ["A soil test tells what your own field holds. Without one, the app can only give the guide's general rates."], notes: [`${up1(AGENT)} can tell you how to take the samples and which lab to send them to.`] }));

  /* ---------- words: the app's own texts (its (i) boxes, the Methods sheet, docs/METHODS.md). here: the topic that gives
     the place's own value ---------- */
  const D = [
    ["CEC", /^cec$|cation exchange|capacidad de intercambio/, "CEC (cation exchange capacity) is how much calcium, magnesium, potassium and other nutrients of that kind a soil can hold. A higher CEC holds more, and keeps the pH steadier.", "soil.cec"],
    ["Base saturation", /base saturation|saturaci[oó]n de bases/, "Base saturation is the share of the CEC filled by calcium, magnesium, potassium and sodium. A low share means an acid, washed-out soil.", "soil.cec"],
    ["pH", /^(soil )?ph$|acidity|acidez/, "pH says how acid or alkaline the soil is: low is acid, high is alkaline. It changes how well a crop can take up nutrients.", "soil.ph"],
    ["Organic matter", /organic (matter|carbon)|^s?om$|humus|materia org/, "Organic matter is what is left in the soil of plants and other living things. It holds water and nutrients, and keeps the soil in crumbs.", "soil.om"],
    ["EC and salinity", /^ec$|^ece$|conductiv|salinity|salinidad|saline/, "Electrical conductivity (EC) shows how much salt is in the soil: salty water carries current better. Salt makes it hard for roots to take up water.", "soil.salt"],
    ["SAR, ESP and sodic soil", /^sar$|^esp$|sodic|sodium|sodio/, "SAR and ESP show how much sodium the soil holds beside its other minerals. A sodic soil has so much that it crusts, seals and takes water slowly.", "soil.sodium"],
    ["Sandy loam", /^(fine |very fine |loamy )?sandy loam|^loamy sand/, "Sandy loam is mostly sand, with enough silt and clay to hold together. Water soaks in fast, and it holds less for the crop than a heavier soil."],
    ["Clay loam", /^(silty |sandy )?clay loam/, "Clay loam is loam with more clay. It holds much water and nutrients, takes water slowly and is sticky when wet."],
    ["Silt loam", /^silt(y)? loam/, "Silt loam is mostly silt, with some sand and clay. It holds much water for the crop, but crusts and washes easily."],
    ["Loam", /^(a )?loam|^franco$/, "Loam is a soil with a balance of sand, silt and clay. It holds water well and still drains, so most crops like it."],
    ["Clay", /^clay$|^arcilla$/, "Clay is the finest of the soil's grains. It holds much water and many nutrients, takes water slowly, and cracks when it dries."],
    ["Silt", /^silt$|^limo$/, "Silt is finer than sand and coarser than clay. Dry, it feels like flour. It holds water well, but washes and crusts easily."],
    ["Sand", /^sand$|^arena$/, "Sand is the coarsest of the soil's grains. Water runs through it fast, so it holds little water and few nutrients."],
    ["Soil texture", /texture|textura|structure|estructura|loam|franco/, "Texture is the mix of sand, silt and clay in the soil, as in sandy loam. Structure is how those grains hold together in crumbs and clods. Tillage changes the structure, not the texture.", "soil.type"],
    ["Field capacity and wilting point", /field capacity|capacidad de campo|wilting|marchitez/, "Field capacity is the water a soil still holds once the extra has drained away. The wilting point is what is left when plants can pull no more out. A crop lives on the water between the two.", "soil.water"],
    ["Available water", /available water|^aws$|^awc$|water holding|plant available|agua (disponible|util)/, "Available water is what a crop can use: the water the soil holds between field capacity and the wilting point.", "soil.water"],
    ["ET, ET₀ and Kc", /^et[co0₀]?$|evapotrans|reference et|^kc$|crop (factor|coefficient)/, "ET (evapotranspiration) is the water that leaves the ground and the plants for the air. ET₀, with the little o, is the ET of a reference grass, set by the weather alone. ETc is your crop's: ET₀ times a crop factor, Kc.", null, "m-fieldplan"],
    ["Growing degree days", /growing degree|^gdd$|heat unit|degree day|grados d[ií]a|unidades de calor/, "Growing degree days, or heat units, add up each day's warmth above the temperature a crop grows from. A crop reaches each stage after a set sum, so a warm year brings it sooner.", null, "m-fieldplan"],
    ["Black layer", /black layer|physiological maturity|capa negra/, "The black layer is a dark line at the foot of a corn or sorghum kernel. It shows that the kernel is full: the grain gains no more weight, and only has to dry.", null, "m-fieldplan"],
    ["WEG and the I value", /^weg\b|wind erodib|^i[- ]?(value|factor)$|^wei$/, "WEG, the wind erodibility group, sorts surface soils by how easily they blow: group 1 the most, group 8 not at all. The I value is the soil a wide, bare, smooth field would lose in a year in the climate of Garden City, Kansas.", "weg"],
    ["T value", /^t$|^t[- ]?(value|factor)$|tolerable|soil loss tolerance/, "T, the tolerable soil loss, is the most a soil can lose each year and stay productive.", "t"],
    ["Highly erodible land", /^hel$|highly erod|erodibility index|^ei$/, "Highly erodible land (HEL) is land that could lose soil many times faster than it can bear. The erodibility index (EI) measures it: 8 or more is highly erodible.", "ei"],
    ["K factor", /^k$|^k[- ]?(value|factor)$|soil erodibility factor/, "K, the soil erodibility factor, says how easily rain and running water carry a soil off. The higher it is, the more soil goes.", "k"],
    ["RUSLE", /rusle|usle|^(ls|c|p|r)[- ]?factor$/, "RUSLE works out the soil that rain and running water wash off a field in a year: A = R × K × LS × C × P. R is the force of the rain, K the soil, LS the slope, C the cover and P the practices.", "basin.loss"],
    ["Curve number", /curve number|^cn$|n[uú]mero de curva/, "The curve number says how readily land sheds rain, from its cover and its soil. Higher means more runoff.", "cn"],
    ["Hydrologic soil group", /hydrologic (soil )?group|^hsg$|grupo hidrol/, "The hydrologic soil group says how fast wet soil takes in water. A is deep sand or gravel, with the least runoff; D is clay, shallow or wet soil, with the most.", "hsg"],
    ["HUC12 and watershed", /^huc|watershed|cuenca|drainage basin/, "A watershed is all the land that drains to one point. A HUC12 is a small one on the national map, named and numbered with 12 digits.", "basin.water"],
    ["Drought classes", /^d[0-4]\b|^drought$|^sequ[ií]a$|drought (class|categor|monitor|level)|abnormally dry/, "The U.S. Drought Monitor has five classes: D0 abnormally dry, D1 moderate, D2 severe, D3 extreme and D4 exceptional drought. D0 is not yet drought.", "drought.now"],
    ["SPI, SPEI and Palmer", /^sp(e)?i$|palmer|^pdsi$|drought index/, "SPI sets the rain of a period against the same period in other years. SPEI also takes off what the air can draw out of the ground. The Palmer index (PDSI) keeps a water balance over months. Below zero is drier than usual.", null, "m-live"],
    ["Normal", /^normals?$|normal (rain|temp|precip)|30[- ]year|climate normal|promedio normal/, () => `Normal is the average of the 30 years ${Wx.NORM[0]} to ${Wx.NORM[1]} at this place.`, "rain.normal"],
    ["Caliche and hard layers", /caliche|petrocalcic|restrictive layer|hard ?pan/, "Caliche is a layer where lime has gathered in the soil. Where it has set hard, roots and water stop at it, as they do at any other hard layer or pan.", "soil.depth"],
    ["P₂O₅ and K₂O", /p2o5|p₂o₅|k2o|k₂o|phosphate|potash|^n-?p-?k$|fosfato|potasa/, "P₂O₅ is the way fertilizer labels count phosphorus, and K₂O the way they count potassium. They weigh more than the phosphorus or potassium in them, so the two are not the same number. This app's rates are in P₂O₅ and K₂O.", null, "m-fieldplan"],
    ["Soil series and map unit", /soil series|^series$|map unit|mapunit|unidad de mapa|serie de suelo/, "A soil series is a soil with a name of its own and the same layers wherever it is found. A map unit is an area on the soil map; it can hold more than one series.", "soil.type"],
  ];
  // farm words, for a reader new to them: after the app's own words above, and only where the word asked for is the whole of it
  const PLAIN = [
    ["Nitrogen", /^nitrogen$/, "Nitrogen (N) is the nutrient most crops need most of. It builds leaves and protein. Too little leaves plants pale and small; what the crop does not use can leach away."],
    ["Phosphorus", /^phosphorus$/, "Phosphorus (P) helps roots, early growth and seed. Fertilizer labels count it as P₂O₅ (phosphate)."],
    ["Potassium", /^(potassium|potash)$/, "Potassium (K) helps a plant manage its water and stand up to stress. Fertilizer labels count it as K₂O (potash)."],
    ["Micronutrients", /^micronutrients?$/, "Micronutrients are the ones a crop needs only a little of, such as zinc, iron, boron, manganese and copper."],
    ["Lime", /^lime$/, "Lime is ground limestone. It is spread to make an acid soil less acid."],
    ["Leaching", /^leaching$/, "Leaching is water carrying nutrients, above all nitrate, down below the roots."],
    ["Wind erosion", /^wind erosion$/, "Wind erosion is soil carried off by the wind. It starts when a strong wind meets loose, dry, bare ground. Cover, clods, ridges and barriers hold the soil.", "wind.risk"],
    ["Erosion", /^(water erosion|soil erosion|erosion)$/, "Erosion is soil carried off by wind or by running water. Bare, loose ground loses the most."],
    ["Soil health", /^(soil health|healthy soil)$/, "Soil health is how well a soil takes in water, holds nutrients and feeds roots. Organic matter, cover on the ground and less tillage help it."],
    ["Fallow", /^(summer |bare |chemical )?fallow( land| ground| field)?$/, "Fallow is a field left without a crop for a season, often to store rain for the next one. Bare fallow is open to the wind; residue left on it cuts the loss."],
    ["Crop rotation", /^(crop )?rotation$/, "Crop rotation is growing different crops in turn on the same field. It breaks up pests and diseases."],
    ["Strip cropping", /^strip ?-?crop/, "Strip cropping is growing crops in strips across the wind or the slope, so that each strip catches soil from the one beside it."],
    ["Topsoil", /^top ?soil$/, "Topsoil is the upper layer of the soil. It has the most organic matter, nutrients and roots, and it is the first to blow or wash away."],
    ["Subsoil", /^sub ?soil$/, "Subsoil is the soil below the topsoil. It has less organic matter, but can hold water and nitrate that roots reach later."],
    ["Aquifer", /^(aquifers?|ogallala)/, "An aquifer is sand, gravel or rock underground that holds water a well can pump. The Ogallala is the large one under the High Plains. The app has no well or aquifer levels."],
    ["Humidity", /humidity$/, "Humidity is the water vapor in the air. Relative humidity is its share of the most the air could hold at that temperature. Dry air makes crops use more water."],
    ["Preplant", /^pre ?-?plant/, "Preplant means before planting: preplant fertilizer goes on the field ahead of the seed."],
    ["Topdressing", /^top ?-?dress/, "Topdressing is spreading fertilizer over a crop that is already growing."],
    ["Sidedressing", /^side ?-?dress/, "Sidedressing is putting fertilizer beside the rows of a crop that is already growing."],
    ["Starter fertilizer", /^starter/, "Starter fertilizer is a small amount put near the seed at planting, to help early growth."],
    ["No-till", /^no ?-?till/, "No-till is planting into the last crop's residue without plowing. The residue shelters the soil from wind and rain and saves water."],
    ["Residue", /residue$|^stubble$/, "Residue is what a harvested crop leaves on the ground, such as stalks and stubble. It shelters the soil from wind and rain."],
    ["Cover crop", /^cover ?-?crop/, "A cover crop is grown to shelter and feed the soil, not to sell: rye between two cotton crops, for example. It uses some soil water too."],
    ["Dryland", /^dry ?-?(land|farming)/, "Dryland farming grows a crop on rain and the water stored in the soil, with no irrigation."],
    ["LEPA", /^lepa$/, "LEPA (low energy precision application) is a pivot that lets its water out close to the ground, so that little is lost to wind and air."],
    ["Center pivot", /pivot/, "A center pivot is a long pipe on wheels that turns around a fixed point and waters a circle."],
    ["Drip irrigation", /drip|^sdi$/, "Drip irrigation gives water slowly through small openings in a hose or tape. Subsurface drip (SDI) has the tape buried under the rows."],
    ["Furrow irrigation", /^furrow/, "Furrow irrigation runs water down the rows, between the beds."],
    ["Deficit irrigation", /^deficit irrigation$/, "Deficit irrigation gives a crop less than its full need on purpose, and saves the water for the stages that need it most."],
    ["Irrigation", /^irrigation$/, "Irrigation is water put on a crop to add to the rain, by pivot, drip or furrow."],
    ["Fertigation", /^fertigation$/, "Fertigation is putting fertilizer on through the irrigation water, a little at a time."],
    ["Yield goal", /^yield goals?$/, "A yield goal is the yield you expect from a field. The state guides set much of the fertilizer by it."],
    ["Bale", /bale/, "A bale of cotton is about 480 lb of lint, the fiber left after ginning."],
    ["Bushel", /^bushel/, "A bushel is a measure of volume that is counted by weight: 56 lb for corn and sorghum, 60 lb for wheat and soybeans."],
    ["Playa", /^playa/, "A playa is a shallow, round clay basin on the High Plains that holds rain water for a time."],
    ["Loess", /^loess$/, "Loess is silt laid down by the wind long ago. It makes deep, fertile soils that wash away easily."],
    ["Runoff", /^run ?off$/, "Runoff is rain or irrigation water that flows off the land instead of soaking in."],
    ["Infiltration", /^infiltration$/, "Infiltration is water soaking into the soil. Sand and well crumbed soil take it in fast; crusted or packed soil takes it in slowly."],
    ["Extension", /^extension|^county agent$/, "Extension is the part of a state's land-grant university that brings its research to farmers and the public, with offices across the state."],
    ["Windbreak", /^wind ?break|^shelter ?belt/, "A windbreak is one or more rows of trees or shrubs that slow the wind over the ground behind them."],
    ["Dust Bowl", /^dust bowl$/, "The Dust Bowl was the drought and dust storms of the 1930s on the southern Plains, when dry, plowed ground blew away."],
    ["El Niño and La Niña", /^(el nin|la nin|el niñ|la niñ)/, "El Niño and La Niña are warm and cool spells of the tropical Pacific. In winter, El Niño often brings the southern US more rain and La Niña less."],
    ["Growing season", /^growing season$/, "The growing season is the time between the last freeze of spring and the first freeze of fall.", "freeze.dates"],
    ["Hybrid", /^hybrid/, "A hybrid is seed bred from two different parent lines. Most corn and sorghum is planted as hybrids."],
    ["Acre-foot", /^acre ?-?f(ee|oo)?t/, "An acre-foot is the water that covers one acre one foot deep: about 326,000 gallons, or 12 acre-inches."],
    ["Acre-inch", /^acre ?-?inch/, "An acre-inch is the water that covers one acre one inch deep: about 27,000 gallons."],
    ["Hail", /^hail/, "Hail is ice from a tall thunderstorm. Strong rising air carries drops of water up to where they freeze; they gather more ice until they are too heavy to stay up."],
    ["Compaction", /compaction$|^compacted/, "Compaction is soil pressed tight, by heavy equipment on wet ground above all. Water and roots have a hard time getting through it."],
    ["Photosynthesis", /^photos[iy]nthesis$/, "Photosynthesis is how a green plant makes its food: it takes light, water and carbon dioxide from the air, and gives off oxygen."],
    ["Germination", /^germination$/, "Germination is a seed coming to life: it takes up water and, once the soil is warm enough, puts out a root and a shoot."],
    ["Legume", /^legume/, "Legumes are plants such as soybeans, peanuts, alfalfa and clover. With bacteria on their roots they take nitrogen from the air, so they need little or no nitrogen fertilizer."],
    ["Compost", /^compost$/, "Compost is plant waste or manure that has rotted down. It adds organic matter and some nutrients."],
    ["Tillage", /^tillage$/, "Tillage is working the soil with a plow, disk or other tool. It kills weeds and makes a seedbed, but leaves the soil barer and easier to blow or wash away."],
    ["Contour farming", /^contour/, "Contour farming is working across the slope, not up and down it, so that each row slows the water."],
    ["Terrace", /^terrac/, "A terrace is a ridge of soil built across a slope. It slows rain water, so that more soaks in and less soil washes away."],
    ["Soil crust", /crust/, "A crust is a hard skin on bare soil, made by rain that beats the surface and then dries. Seedlings can fail to break through it."],
    ["Nitrate", /^nitrate/, "Nitrate is the form of nitrogen that crops take up most. It moves with water, so heavy rain or irrigation can carry it below the roots."],
    ["Soil moisture", /^soil moisture$/, "Soil moisture is the water held in the soil now.", "soil.moisture"],
    ["Soil", /^(soil|dirt)$/, "Soil is the loose upper layer of the land where plants root: sand, silt, clay, organic matter, water and air.", "soil.type"],
  ];
  D.push(...PLAIN);
  // a value the app has here for a word whose topic is not a question of its own
  const HERE = {
    weg: async c => { const S = await soilHere(c), w = !S.no && S.x.weg && WG.soil.wegInfo(S.x.weg); return w && { parts: ["Here: group ", b(S.x.weg), ` (${w.name}), I `, b(F("soilLoss", S.x.wei, 0)), "."], src: SURVEY, card: { theme: "erosion", tab: "soil", sel: "#wegTable" } }; },
    t: async c => { const S = await soilHere(c), P = !S.no && params(S); return P && ok(P.tfact) && { parts: [`Here, for ${S.d.compname}: `, b(F("soilLoss", P.tfact, UN.sym("soilLoss") === "t/ha/yr" ? 1 : 0)), "."], src: SURVEY, card: { theme: "soilmaps", tab: "soilmaps", sel: '#profMore [data-row="t"]' } }; },
    k: async c => { const S = await soilHere(c), P = !S.no && params(S); return P && ok(P.kw) && { parts: [`Here, for ${S.d.compname}: `, b(f(P.kw, 2)), "."], src: SURVEY, card: { theme: "soilmaps", tab: "soilmaps", sel: '#profMore [data-row="kw"]' } }; },
    hsg: async c => { const S = await soilHere(c), P = !S.no && params(S); return P && P.hydgrp && { parts: [`Here, for ${S.d.compname}: group `, b(P.hydgrp), "."], src: SURVEY, card: { theme: "soilmaps", tab: "soilmaps", sel: '#profMore [data-row="hsg"]' } }; },
    cn: async c => { const n = await basin(c, x => ok(x.point.cn)); return n && { parts: ["Here: ", b(String(n.point.cn)), "."], src: "USDA TR-55", card: { theme: "soilmaps", tab: "soilbasin", sel: "#bsCnOut" } }; },
    ei: async c => { const box = $("#riskCard"); await c.until(() => !box.classList.contains("loading"), 9000); const r = WG.riskModel(); return r && /·.*\//.test(clean($("#riskLevel").textContent)) && ok(r.EI) && { parts: ["For wind here: ", b(f(r.EI, 1)), "."], src: "USDA NRCS wind erosion equation", card: { theme: "erosion", tab: "overview", sel: "#riskCard" } }; },
  };
    topic("define", "What a word means", { uses: ["term"], place: false, from: "the place's own value" }, async (p, c) => {
    const w = clean(p.term || "").replace(/[?.!"“”]+$/g, ""), t = w.toLowerCase().replace(/^(an?|the|el|la|los|las)\s+/, ""), whole = said(p).toLowerCase();
    // the word as the parse gives it; else the question's own words, one by one, longest names first
    const hit = t ? PLAIN.find(x => x[1].test(t) && !D.slice(0, D.length - PLAIN.length).some(y => y[1].test(t) && y[0].length <= x[0].length + 4)) || D.find(x => x[1].test(t)) || D.find(x => x[0].toLowerCase().includes(t) && t.length > 3) : D.find(x => whole.split(/[^\p{L}\p{N}₀₂₅]+/u).some((_, i, W) => [W.slice(i, i + 3).join(" "), W.slice(i, i + 2).join(" "), W[i]].some(s => s.length > 1 && new RegExp(`^(?:${x[1].source})`).test(s))));
    if (!hit) {
      if (!w) return none("Which word? Ask, for example, \"what is CEC\".");
      inMethods(w)();
      const flat = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
      if (!flat($("#methodsBody").textContent).includes(flat(t))) { // closed again before it is seen: nothing is in it
        WG.methods.close(true);
        return none(`The app does not explain "${w}".`, "Your county Extension office can.");
      }
      return { ...none(`The Ask box has no short text for "${w}".`, "The Methods sheet is open with it in the search."), act: { name: "Open Methods", run: inMethods(w) } };
    }
    const [name, , text, at, part] = hit, here = (p.also || []).includes(at) ? null : at, // the place's own value has an answer of its own below
       used = { term: { v: p.term || name, txt: name, from: usedAs(p, "term") } }, parts = [typeof text === "function" ? text() : text];
    const g = name === "WEG and the I value" && /\b(?:weg|group|grupo)\s*([1-8]l?)\b/i.exec(`${w} ${whole}`), W = g && WG.soil.wegInfo(g[1].toUpperCase()); // "what does WEG 2 mean"
    if (W) parts.push(` Group ${W.g} is ${W.name}, with an I of ${String(W.I).replace(/\d+/g, n => UN.num("soilLoss", +n, 0))} ${UN.sym("soilLoss")}.`);
    const more = { act: { name: "Open Methods", run: inMethods("", part || "m-scales") }, used };
    if (!here || !st.site) return { parts, ...more };
    c.wait("the value here");
    let a = null;
    try {
      const go = HERE[here] ? HERE[here](c) : T[here].run({ text: here === "soil.depth" ? "caliche" : "" }, c.ctx);
      a = await Promise.race([go, pause(9000).then(() => null)]);
    } catch (e) { if (e === GONE) throw e; }
    c.live();
    if (!a || a.none) return { parts, ...more, ...(W ? { card: { theme: "erosion", tab: "soil", sel: "#wegTable" } } : {}) };
    return { ...a, parts: [...parts, " ", ...a.parts], notes: (a.notes || []).slice(0, 1).filter(n => !/^Normal is/.test(n)), used, changed: false };
  });

  /* ---------- what the app does not have: one sentence that says so and one that says who does; never a number ---------- */
  const nope = (key, name, say) => topic(key, name, { place: false }, async (p, c) => { const x = say(p, said(p)); return { ...none(...x.t), ...(x.a || {}) }; });
  nope("no.pesticide", "Pesticides", () => ({ t: ["The app has no pesticide products, rates or timings.", "Follow the product's label, and ask your county Extension agent."] }));
  nope("no.price", "Prices", (p, t) => ({ t: ["The app has no prices, rents, land values or profits.", /\b(?:rents?|renting|lease|land|ground|acreage|acre is worth)\b/i.test(t) ? "USDA NASS publishes cash rents and land values by county." : "Your state's Extension economists publish crop budgets."] }));
  nope("no.livestock", "Livestock", (p, t) => ({ t: ["The app has nothing on livestock, stocking rates or drinking water.", /\b(?:sick|limp\w*|lame|scours|bloat\w*|cough\w*|dying|died|dead|die|down|worms?|fever|swoll?en|vet|enferm\w*|muri\w*|not eating|wont eat|quit (?:eating|laying))\b/i.test(t) ? "For a sick animal, call a veterinarian." : `Your NRCS office or ${AGENT} can help.`] }));
  nope("no.diagnosis", "Sick plants", () => ({ t: ["The app cannot tell what is wrong with a plant.", `Take a sample or a photo to ${AGENT} or its plant clinic.`] }));
  nope("no.crop", "That crop", p => ({ t: [`The app has no field plan for ${p.noCrop ? clean(p.noCrop) : "that crop"}.`, `${up1(AGENT)} has guides for it.`] }));
  nope("no.place", "That place", p => { const x = clean(p.noPlace || ((p.place || {}).txt) || ""); return { t: [`This app covers ${WHERE()} only${x ? `, not ${up1(x)}` : ""}.`, "The farm advisers there can help."] }; });
  nope("no.legal", "Rules and claims", (p, t) => ({ t: ["The app has no rules, deadlines or forms of farm programs, insurance or law.", /insur|claim|prevent|seguro/i.test(t) ? "Your crop insurance agent has them." : /neighbou?r|\bsue\b|lawsuit|lawyer|trespass|liab|fence|easement|vecino/i.test(t) ? "For a dispute, ask a lawyer." : "Your USDA Service Center (FSA) has them."] }));
  nope("no.other", "Something else", (p, t) => (p.harm ? { t: ["Call 911 or Poison Control, 1-800-222-1222, now.", "The app has nothing on accidents."] } : /tornado|twister|\bwarnings?\b|\bwatch\b|hail|hurricane|flash flood|lightning|tormenta|granizo/i.test(t) ? { t: ["The app has no storm warnings.", "See weather.gov, or listen to a weather radio."] }
    : /\b(?:seeds?|seeding|variet\w*|hybrids?|cultivars?|population|row spacing|planting depth|how deep|how far apart|semillas?)\b/i.test(t) && !/well|water|drill for/i.test(t) ? { t: ["The app has no seed rates, depths, row widths or varieties.", `Ask ${AGENT} or your seed dealer.`] }
    : { t: ["The app does not have that.", `It answers on field plans, soil, wind erosion, drought and weather. For the rest, ask ${AGENT}.`] }));
  nope("unclear", "Not understood", p => { const w = p.crop ? clean(String(p.crop).replace("_", " ")) : "cotton"; return { t: ["I did not understand the question.", `Try a topic and a crop or a place, such as "nitrogen for dryland ${w}" or "rain last 30 days".`] }; });
  return T;
})());
