/* The Ask box's answers from the Field plan (docs/PLAN_ask.md): fertilizer, planting and insurance dates, water, crop
   stages, N through the water, freezes, the crops grown here and their yields. A topic sets what the question named, and
   only that, by the plan's own controls; waits until the plan has worked it out; and answers in the plan's own numbers
   (WG.fieldplan.plan() and the words on its cards), in the units on show. There is no agronomic number and no agronomic
   sum in this file. Loaded with js/ask.js, the first time the box is opened.

   run(p, ctx) resolves to the answer, or to null when ctx.live() turned false (a newer question or another place).
   ctx.keep gets WG.fieldplan.keepPlan() as it was before the first change, for "Put it back". The goal, the system, the
   date and the products a question set go back to the plan's own at the next question that does not name them (undo). Beside v and from, a choice
   in used has txt, its words on the card ("1.3 bales/ac"); its v can be asked again as it is (p.sys may be one of the plan's
   own systems too, "lesa"). A date is { m: 0 to 11, d }, as the plan and the window count months. p.text, the question as
   typed, only picks what is shown: the stages, the products. */
window.WG = window.WG || {};
window.WG.askTopics = Object.assign(window.WG.askTopics || {}, (function () {
  const UN = WG.units, FP = WG.fieldplan;
  const root = () => document.getElementById("tab-fieldplan"), q = s => root().querySelector(s), qa = s => [...root().querySelectorAll(s)];
  const plan = () => FP.plan();
  const clean = s => String(s === null || s === undefined ? "" : s).replace(/\s+/g, " ").trim(); // the app's narrow no-break spaces too
  // a card's words without the source numbers, the (i) boxes, the buttons and the words for screen readers
  const words = el => {
    if (!el) return "";
    const c = el.cloneNode(true);
    c.querySelectorAll("sup.fp-cn, details.fp-i, button:not(.link), .vh").forEach(x => x.remove());
    c.querySelectorAll("small, br, td, p, h3, .fp-gtag").forEach(x => x.before(" "));
    return clean(c.textContent);
  };
  // the same less the small remarks and tags in it: a date alone, a number alone
  const bare = el => { if (!el) return ""; const c = el.cloneNode(true); c.querySelectorAll("small, .fp-gtag").forEach(x => x.remove()); return words(c); };
  const NAMES = new RegExp(`^(?:Bray|Mehlich|Olsen|Morgan|\\S+ [A-Z]|(?:${window.WG_STATES.list.map(s => s.n).join("|")})\\b)`); // names keep their capital
  const low = s => (/^[A-Z][a-z]/.test(s) && !NAMES.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
  const up1 = s => s.charAt(0).toUpperCase() + s.slice(1);
  const and = L => (L.length < 2 ? L.join("") : `${L.slice(0, -1).join(", ")} and ${L[L.length - 1]}`);
  const cut = s => clean(String(s).replace(/\s*\([^()]*\)/g, "")); // a label without its remarks in brackets
  const said = p => { const t = String((p && p.text) || ""), at = p && p.place && p.place.txt; return at ? t.replace(at, " ") : t; }; // without the place: "Big Spring" is no season

  /* ---------- waiting ---------- */
  const GONE = {}; // thrown when a newer question or another place replaced this one: no more changes, no answer
  const live = ctx => { if (!ctx.live()) throw GONE; };
  async function until(ctx, f, ms) {
    for (const t = Date.now(); ;) { live(ctx); const x = f(); if (x) return x; if (Date.now() - t > ms) return null; await new Promise(r => setTimeout(r, 90)); }
  }
  const no = t => ({ none: true, parts: [t] }); // the app has no answer: a plain sentence, no number
  const LATE = "is still being read. Ask again in a moment.", DOWN = "could not be read just now. Ask again in a few minutes.";

  // the plan of the place on show, with its choices; or the sentence that says why there is none
  async function opened(ctx, tab) {
    live(ctx); ctx.wait("this place's crops and guides");
    await ctx.open("fieldplan", tab);
    await until(ctx, () => plan() || q("#fpPlace .wx-retry"), 30000);
    return plan() || no(`The Field plan here ${q("#fpPlace .wx-retry") ? DOWN : LATE}`);
  }
  // the soil sets the yield goal, and the guides' choices by place: the rates are drawn again when it comes
  async function soilIn(ctx) {
    if (!plan().ready.soil) ctx.wait("the soil here");
    return await until(ctx, () => plan() && plan().ready.soil, 45000) ? null : no(`The soil here ${LATE}`);
  }
  const wxDone = () => { const x = plan(); return x && (x.ready.weather || x.ready.weatherError); };
  async function weatherIn(ctx) {
    if (!wxDone()) ctx.wait("30 years of daily weather here (about 10 s, once)");
    if (!await until(ctx, wxDone, 60000)) return no(`The daily weather here ${LATE}`);
    return plan().ready.weather ? null : no(`The daily weather here ${DOWN}`);
  }

  /* ---------- the choices ---------- */
  // a parse's system and the systems of the plan it can mean, the first where none of them is chosen yet
  const SYS = { pivot: ["lepa", "lesa", "mesa", "impact"], drip: ["drip"], furrow: ["furrow", "surge"] };
  // "Center pivot, LEPA (drag hoses or bubblers)" -> "center pivot, LEPA"
  const sysName = s => low(cut(s.name).replace(/,? (subsurface|on the surface).*$/i, ""));
  /* the units a yield of each crop is given in: another one is never set (bales of corn; tons of corn are silage) */
  const YIELD = { corn: ["bu", "lb"], sorghum: ["bu", "lb", "cwt"], wheat: ["bu", "lb"], wheat_spring: ["bu", "lb"], soybean: ["bu", "lb"], cotton: ["bale", "lb"], peanut: ["lb", "ton"],
    rice: ["lb", "cwt", "bu"], sunflower: ["lb", "cwt"], potato: ["cwt", "lb", "ton"], alfalfa: ["ton", "lb"], bermuda: ["ton", "lb"] };
  const BOX = { bale: "bales/A", bu: "bu/A", lb: "lb/A", cwt: "cwt/A" }, ASK = { bale: "bales/ac", bu: "bu/ac", lb: "lb/ac", cwt: "cwt/ac", ton: "tons/ac" };
  const unitWord = u => Object.keys(BOX).find(k => BOX[k] === u) || "ton", uTxt = u => String(u || "").replace(/\/A\b/g, "/ac");
  const ofCut = g => g.per === "cutting" || /cut|corte/i.test(g.txt || "");
  // the question's goal in the goal box's unit, by the app's own conversions; null: not a yield of this crop, or no way to it
  function goalFor(pl, g) {
    const want = pl.goal.unit, per = /\/ha$/.test(g.unit), cut = /cutting/.test(want) && ofCut(g); // a cutting's own goal, not the year's
    if (ofCut(g) && !cut) return null; // the card asks for the year: how many cuttings is the reader's to say
    if (!(g.v > 0) || (!per && !(YIELD[pl.crop] || []).includes(g.unit))) return null;
    const x = BOX[g.unit] === want || (g.unit === "ton" && (want === "t/A a year" || cut)) ? g.v
      : g.unit === "t/ha" && cut ? UN.fromUnit("massAreaHeavy", g.v, "t/ha")
      : g.unit === "kg/ha" ? FP.goalIn(UN.fromUnit("massArea", g.v, "kg/ha"), "lb/ac") : g.unit === "t/ha" ? FP.goalIn(UN.fromUnit("massAreaHeavy", g.v, "t/ha"), "tons/ac") : FP.goalIn(g.v, ASK[g.unit]);
    return Number.isFinite(x) && x > 0 ? +x.toFixed(x < 10 ? 2 : 0) : null;
  }
  const goalBox = () => q('#fpTest input[data-fp-f^="goal:"]');
  const cutBox = () => q('#fpTest input[data-fp-f="cuts"]') || q('#fpTest select[data-fp-f="c:cuts"]'); // the hay cuttings of a season: Texas's box, or the guide's own choice of them
  let sets = 0; // how often a control was set here: the plan also changes by itself (another state's crops, a freeze date read)
  const fire = (el, type) => { sets++; el.dispatchEvent(new Event(type, { bubbles: true })); }, press = b => { sets++; b.click(); };
  const pickOpt = (s, v) => { if (!s || ![...s.options].some(o => o.value === String(v))) return false; if (s.value !== String(v)) { s.value = v; fire(s, "change"); } return true; };
  // the choices on show, to see whether the answer changed them
  const state = () => { const x = plan(), g = goalBox(); return JSON.stringify([x.crop, x.water, x.sys && x.sys.key, x.plant.m, x.plant.d, x.season, g && g.value, (cutBox() || {}).value, qa("#fpBuy input[data-fp-sel]:checked").map(i => i.dataset.fpSel)]); };
  /* what a question set beside the crop and the water is for that question: the next one that does not name it finds the
     plan as the reader left it. lent: by "sys", "sel" (the products), "date", "cuts" and "goal:corn", what it was and what was set.
     A choice the reader makes by hand is theirs, and is never put back. by: the question that set it, whose other topics
     leave it ("nitrogen for 3 bales, and when to plant": the plan still shows the 3 bales) */
  const lent = {}, TYPED = /^(?:goal:|cuts$|c:cuts$)/;
  let asking = "";
  const valueOf = key => { const k = FP.keepPlan(), x = k && k.S.plant; return !k ? undefined : key === "date" ? (x.why === "you" ? { m: x.m, d: x.d, at: `${k.tok}|${k.S.crop}` } : undefined) : TYPED.test(key) ? k.F.v[key] : JSON.parse(k.mem)[key]; };
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function lend(key, change) {
    const was = valueOf(key);
    if (key === "sys" || key === "sel") FP.hold(key);
    change();
    lent[key] = { was: lent[key] ? lent[key].was : was, set: valueOf(key), by: asking };
  }
  function undo(p, T) {
    const named = { goal: p.goal && (p.crop || plan().crop), cuts: p.cuts, sys: p.sys, date: p.date, sel: T.products && T.products(p).length }, back = {};
    asking = p.text || "";
    for (const key of Object.keys(lent)) {
      const kind = key.replace(/^c:/, "").split(":")[0], bears = kind === "sel" ? !!T.products : T.uses.includes(kind === "cuts" ? "goal" : kind);
      const stays = bears ? named[kind] && (kind !== "goal" || key === `goal:${named.goal}`) : !!asking && lent[key].by === asking;
      if (stays) lent[key].by = asking; // named again: this question's now
      else if (!same(lent[key].was, lent[key].set) && same(valueOf(key), lent[key].set)) back[key] = kind === "date" && lent[key].was ? { m: lent[key].was.m, d: lent[key].was.d } : lent[key].was;
    }
    if (Object.keys(back).length) FP.unset(back);
  }
  ["input", "change", "click"].forEach(ev => document.addEventListener(ev, e => {
    const t = e.isTrusted && e.target.closest && e.target.closest("#tab-fieldplan :is(input, select, button)");
    if (!t) return;
    const btn = t.matches("button"), key = btn ? (t.matches("[data-fp-goal]") ? `goal:${(plan() || {}).crop}` : t.closest("#fpBuy") ? "sel" : "") : ev === "click" ? "" : TYPED.test(t.dataset.fpF || "") ? t.dataset.fpF : t.matches("[data-fp-sel]") ? "sel" : { sys: "sys", pm: "date", pd: "date" }[t.dataset.fp] || "";
    if (key) { delete lent[key]; FP.yours(key); }
    if (btn && t.matches("[data-fp-irr]") && plan()) delete waters[plan().crop];
  }, true));
  /* the water a question set stays with its crop: another crop, or one of several in a question, starts with the water the
     reader gave it (dryland at first). waters: by crop, { at: the place, was, set } */
  const waters = {}, wetBtn = on => q(`#fpChoose button[data-fp-irr="${on ? 1 : 0}"]`), many = p => !!p.text && WG.askParse.parse(p.text).crops.length > 1;
  function setWater(water) {
    const b = wetBtn(water === "irrigated"), x = plan(), w = waters[x.crop];
    if (!b || b.getAttribute("aria-pressed") === "true") return;
    press(b);
    waters[x.crop] = { at: x.tok, was: w && w.at === x.tok ? w.was : x.water, set: water };
  }
  const DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31], MON = WG.util.MONTHS;
  const dayTxt = d => `${d.d} ${MON[d.m]}`;
  const crowd = pl => low(pl.name === "Other hay" ? "Grass hay" : pl.name);
  const who = pl => (pl.water === "flooded" ? crowd(pl) : `${pl.water} ${crowd(pl)}`);

  /* the question's choices, by the plan's own controls and in its order: a new crop starts dryland and at its own date, so
     the crop goes first, then the water, the system, the date and the goal. What the question did not give stays as it is.
     W: { pl, notes, from, was, foc } for the topic (done() makes the answer of it); or a sentence (none) */
  async function choose(p, ctx, T) {
    const from = k => ((p.carried || []).includes(k) ? "before" : "asked"), uses = k => T.uses.includes(k);
    let pl = await opened(ctx, T.tab === "fertigation" ? "fertilizer" : T.tab);
    if (pl.none) return pl;
    const foc = document.activeElement;
    undo(p, T);
    const W = { pl: plan(), p, T, notes: [], from: {}, was: state(), sets, foc };
    if (ctx.keep) ctx.keep(FP.keepPlan());
    const list = [p.crop].concat(p.crops || []).filter(Boolean), crop = list[0], crop0 = plan().crop;
    if (uses("crop") && !crop && p.noCrop) return no(`This app does not have ${p.noCrop}.`);
    if (uses("crop") && crop) {
      live(ctx);
      if (!pickOpt(q('#fpChoose select[data-fp="crop"]'), crop)) return no(`${crop === "wheat_spring" ? "Spring wheat" : "That crop"} is not on this app's list for ${pl.county || pl.stName || "this place"}.`);
      W.from.crop = from("crop");
      const more = [...new Set(list)].slice(1);
      if (more.length) W.notes.push(`This answer is for ${crowd(plan())}. Ask again for ${and(more.map(k => cropName(k)))}.`);
    }
    if (p.water === "dryland" && T.wet) return no("Nitrogen through the water is for irrigated fields only.");
    const rice = plan().water === "flooded", water = p.water || (p.sys || T.wet ? "irrigated" : null);
    if (uses("water") && water && !rice) {
      setWater(water);
      W.from.water = from(p.water ? "water" : "sys");
    } else if (uses("water") && !water && !rice) {
      const w = waters[plan().crop];
      if (w && w.at === plan().tok && w.set === plan().water && w.was !== w.set && (plan().crop !== crop0 || many(p))) setWater(w.was);
    } else if (uses("water") && rice && p.water === "dryland") W.notes.push("Rice is always flooded in this app.");
    if (uses("sys") && p.sys && plan().water === "irrigated") {
      const can = SYS[p.sys] || [p.sys];
      if (!can.includes(plan().sys.key)) lend("sys", () => pickOpt(q('#fpChoose select[data-fp="sys"]'), can[0]));
      if (can.includes(plan().sys.key)) {
        W.from.sys = from("sys");
        if (can.length > 1) W.notes.push(`The card is set to ${sysName(plan().sys)}: choose your own there.`);
      }
    }
    // a date or a goal that does not bear on the answer is named, unless it only came along from the question before
    if (p.date && (uses("date") || from("date") === "asked")) {
      if (!uses("date")) { if (!T.day) W.notes.push(`I did not use ${dayTxt(p.date)}: it does not change this answer.`); }
      else if (plan().hay) W.notes.push(`I did not use ${dayTxt(p.date)}: hay is counted from spring green-up.`);
      else if (!(p.date.d <= DAYS[p.date.m])) W.notes.push("That is not a day of the calendar: the plan's own date is used.");
      else { if (!same(valueOf("date") && { m: plan().plant.m, d: plan().plant.d }, { m: p.date.m, d: p.date.d })) lend("date", () => setDate(p.date)); W.from.date = from("date"); } // the plan's own day too: its own can still move
    }
    if (p.cuts && (uses("goal") || from("cuts") === "asked")) { // before the goal: tons a year are shared by the cuttings
      const i = uses("goal") ? cutBox() : null, to = !i ? "" : i.matches("select") ? ([...i.options].find(o => parseInt(o.textContent, 10) === p.cuts.v) || {}).value : String(p.cuts.v);
      if (!to) { if (from("cuts") === "asked") W.notes.push(`I did not use ${p.cuts.txt}: ${i ? `the card has no such choice` : "it does not change this answer"}.`); }
      else { if (i.value !== to) lend(i.dataset.fpF, () => { i.value = to; fire(i, i.matches("select") ? "change" : "input"); }); W.cuts = p.cuts.v; }
    }
    if (p.goal && !uses("goal")) { if (from("goal") === "asked") W.notes.push(`I did not use ${p.goal.txt}: a yield goal does not change this answer.`); }
    else if (p.goal && plan().rule !== "none") {
      if (!plan().goal) W.notes.push(`I did not use ${p.goal.txt}: the guide here asks for no yield goal.`);
      else {
        // a hay yield of a year is a cutting's by the plan's own number of cuttings, which waits for the weather
        if (/cutting/.test(plan().goal.unit)) { refocus(W); await weatherIn(ctx); }
        live(ctx);
        const x = goalFor(plan(), p.goal), i = goalBox();
        if (x === null || !i) W.notes.push(ofCut(p.goal) && !/cutting/.test(plan().goal.unit) ? `I did not use ${p.goal.txt}: the card's yield goal is for the whole year. Ask with the tons of a year.` : `I did not use ${p.goal.txt}: the yield goal of ${crowd(plan())} here is in ${uTxt(plan().goal.unit)}.`);
        else {
          // typed also where the plan's first goal is the same: that one can still change, as the soil and the guide come in
          if (+i.value !== x) lend(i.dataset.fpF, () => { i.value = x; fire(i, "input"); });
          W.from.goal = from("goal"); W.goalSet = x;
        }
      }
    }
    refocus(W);
    W.pl = plan();
    return W;
  }
  const cropName = k => { const o = q(`#fpChoose select[data-fp="crop"] option[value="${k}"]`); return o ? low(cut(o.textContent)) : k; };
  function setDate(t) { // the day first, without its event, so the plan is drawn once; a month without that day in its list takes it after
    const x = plan().plant, M = q('#fpDate select[data-fp="pm"]'), D = q('#fpDate select[data-fp="pd"]');
    if (!M) return;
    if ([...D.options].some(o => +o.value === t.d)) { D.value = t.d; M.value = t.m; fire(M, "change"); }
    else { M.value = t.m; fire(M, "change"); pickOpt(q('#fpDate select[data-fp="pd"]'), t.d); }
  }
  // the controls take the focus as they are drawn again: back to where it was (the box's own field)
  const refocus = W => { const f = W.foc; if (f && f !== document.body && f.isConnected && !root().contains(f) && document.activeElement !== f) f.focus({ preventScroll: true }); };

  /* the answer: the parts and notes, the choices it stands on with where each is from, and whether the plan was changed */
  function done(W, a) {
    const pl = plan(), T = W.T, used = {}, has = k => T.uses.includes(k), g = goalTxt();
    // the goal and the date on the card now are what the answer stands on: another one than the question's is said, and is not marked as asked
    if (W.goalSet && pl.goal && +pl.goal.value !== W.goalSet) { W.from.goal = "plan"; W.notes.unshift(`I did not use ${W.p.goal.txt}: the card stands at ${g || `${goalNum(pl)} ${uTxt(pl.goal.unit)}`}.`); }
    if (W.from.date && !(pl.plant.m === W.p.date.m && pl.plant.d === W.p.date.d)) { W.from.date = "plan"; W.notes.unshift(`I did not use ${dayTxt(W.p.date)}: the card stands at ${pl.plant.text}.`); }
    const f = k => W.from[k] || "plan";
    if (has("crop")) used.crop = { v: pl.crop, txt: pl.name, from: f("crop") };
    if (has("water")) used.water = { v: pl.water, txt: up1(pl.water), from: f("water") };
    if (has("sys") && pl.sys) used.sys = { v: pl.sys.key, txt: up1(sysName(pl.sys)), from: f("sys") };
    if (has("goal") && pl.goal && pl.goal.value !== null) used.goal = { v: +goalNum(pl) * (/cutting/.test(pl.goal.unit) ? +cuts() || 1 : 1), unit: unitWord(pl.goal.unit), txt: g || `${goalNum(pl)} ${uTxt(pl.goal.unit)}`, from: f("goal") };
    if (has("date") && !pl.hay) used.date = { v: { m: pl.plant.m, d: pl.plant.d }, txt: pl.plant.text, from: f("date") };
    const changed = sets !== W.sets && state() !== W.was, sel = a.sel || T.sel;
    refocus(W);
    return { src: "", when: null, ...a, parts: a.parts, notes: W.notes.concat(a.notes || []).filter(Boolean), took: (a.took || []).concat(W.took || []), card: { theme: "fieldplan", tab: T.tab, sel: document.querySelector(sel) ? sel : sel.split(" ")[0] }, used, changed };
  }
  // the yield goal as the fertilizer card's own sentence has it ("1.3 bales/ac"); "" where the rates do not turn on it
  const goalTxt = () => { const m = /^(?:At a yield goal of|With the .+? at) ([\d.,]+ [^.(]+?)(?=\.(?:\s|$)| \()/.exec(words(q("#fpFert .risk-text"))); return m ? m[1] : ""; };
  const cuts = () => { const i = cutBox(); return i ? (i.matches("select") ? String(parseInt(i.selectedOptions[0].textContent, 10) || "") : i.value || i.placeholder) : ""; }; // a goal in tons is asked, and given back, for the year
  const goalNum = pl => String(+(+pl.goal.value).toFixed(2));

  // a topic of the Field plan: its choices set, then work(W, ctx) gives the parts
  const topic = (name, tab, sel, uses, work, more) => {
    const T = { name, needs: ["place"], uses, tab, sel, ...more };
    return { name, needs: T.needs, uses, run: async (p, ctx) => {
      try {
        const W = await choose(p || {}, ctx, T);
        if (W.none) return { src: "", when: null, notes: [], used: {}, changed: false, card: { theme: "fieldplan", tab, sel }, ...W };
        const a = await work(W, ctx);
        live(ctx);
        return done(W, a);
      } catch (e) { if (e === GONE) return null; throw e; }
    } };
  };

  /* ---------- fertilizer ---------- */
  const massU = n => { const [w, a] = UN.sym("massArea").split("/"); return `${w}${n ? ` ${n}` : ""}/${a}`; }; // "lb N/ac"
  const mass = lb => UN.num("massArea", lb, 0);
  const NUT = { N: ["nitrogen", "N"], "P₂O₅": ["phosphate", "P₂O₅"], "K₂O": ["potash", "K₂O"] };
  // the card's tiles: { k: the label, v: the number as shown, s: its remark }
  const tiles = () => qa("#fpFert .fp-nut .stat").map(x => ({ k: words(x.querySelector(".k")), v: words(x.querySelector(".v")), s: words(x.querySelector(".s")) }));
  const tileOf = t => tiles().filter(x => (t === "N" ? /nitrogen|\bN by\b/i : t === "P₂O₅" ? /P₂O₅/ : /K₂O/).test(x.k));
  const rateOf = (pl, t) => (pl.rates || []).find(x => x.t === t) || null;

  // the rates of the crop on show, or the sentence that says why there are none; Texas's hay cuttings and water nitrate wait for the weather
  async function fertIn(W, ctx) {
    const late = await soilIn(ctx);
    if (late) return late;
    let pl = plan();
    if (pl.rule === "tx" && (pl.crop === "bermuda" || (q('#fpTest input[data-fp-f="wno3"]') || {}).value)) { await weatherIn(ctx); pl = plan(); }
    W.pl = pl;
    if (pl.rates) return null;
    if (pl.failed) return no(`Some of the guides for ${pl.stName || "this state"} ${DOWN}`);
    return pl.rule === "none" ? no(`This app has no fertilizer rule for ${crowd(pl)} in ${pl.stName || "this state"}. Ask your state's soil lab.`) : no(`The guide here has no rates for ${crowd(pl)}.`);
  }
  const forGoal = t => { const g = goalTxt(); return !g ? "" : /a cutting/.test(g) ? `${t === "N" ? " for the season," : ""} at ${g}` : ` for ${g}`; }; // hay: the rate is not a cutting's
  // one nutrient's clause: the need, or, without its soil test, that a test is needed and the most it could be
  function clause(pl, t) {
    const r = rateOf(pl, t), [nm, sy] = NUT[t], T = tileOf(t);
    if (!r || r.lb === null) {
      const why = (T.find(x => x.s) || { s: "" }).s;
      if (t === "N" && pl.rule === "tx") return { none: true, parts: ["The soil lab gives no nitrogen number for rice: the card says which guide to follow."] };
      if (/use your lab's recommendation/.test(why)) return { none: true, parts: [`The card is set to another lab's soil test: use that lab's own ${nm} rate.`] };
      if (/needs the soil test/.test(why)) return { none: true, parts: [`The guide gives no ${nm} rate for ${who(pl)} without a soil test.`] };
      const m = /needs the ([^;()]+)/.exec(why);
      return { none: true, parts: [m ? `The guide's ${nm} rate for ${who(pl)} needs the ${clean(m[1])} on the card.` : `The guide here gives no ${nm} rate for ${who(pl)}.`] };
    }
    const need = r.lb > 0 ? { b: `${r.up ? "up to " : ""}${mass(r.lb)} ${massU(sy)}` } : { b: `no ${nm}` };
    if (t === "N") return { parts: r.lb > 0 ? [`${up1(who(pl))} here ${r.up ? "could need" : "needs"} `, need, `${forGoal(t)}.`] : [`The guide says ${who(pl)} here needs `, need, "."] };
    if (r.up && r.lb > 0) return { up: true, parts: [`Only a soil test tells how much ${nm} ${who(pl)} needs here: `, need, ` could be needed${forGoal()}.`] };
    if (r.up || !pl.tested) return { parts: ["Without a soil test, the guide asks for ", need, ` on ${who(pl)} here.`] };
    return { parts: [`By the soil test on the card, ${who(pl)} here needs `, need, `${r.lb > 0 ? forGoal() : ""}.`] };
  }
  /* what goes with a rate: the soil test (one in the question goes on the card, by the reader), where the goal is from, the
     card's own caution on it, the guide's choices the rates read, a rate from another state's guide */
  function fertNotes(W, ks, other) { // other: the answer is not the rate itself (products, the split)
    const pl = W.pl, p = W.p, L = [], tests = p.tests || [], hero = words(q("#fpFert .risk-text")), g = pl.goal, set = W.goalSet;
    const tk = ks.flatMap(tileOf), rows = ks.map(k => rateOf(pl, k)).filter(r => r && r.lb !== null);
    if (tests.length) L.push(`Not used yet: ${and(tests.map(t => `${t.what} ${t.v}${t.unit ? ` ${t.unit}` : ""}`))} from your soil test. Type ${tests.length > 1 ? "them" : "it"} on the card, under "I have a soil test".`);
    if (!rows.length) return L;
    if (ks.includes("N")) {
      if (!pl.tested) L.push(pl.rule === "tx" ? "No soil test: nitrate already in the soil is not counted." : "No soil test on the card: the guide's rate without one.");
      else L.push("From the soil test on the card.");
    }
    // nitrogen in parts (at planting and in spring; a hay season's cuttings), as the tiles have them
    if (ks.includes("N") && !other) {
      const n = tileOf("N").filter(t => /\d/.test(t.v)), u = massU("");
      if (n.length > 1) L.push(`On the card: ${n.map(t => `${low(cut(t.k))} ${t.v}`).join("; ")} ${u}.`);
      else if (n.length && cut(n[0].k) !== "Nitrogen" && !/, up to$/.test(cut(n[0].k))) L.push(`On the card: ${low(cut(n[0].k))}.`);
      const cu = n.map(t => (/^(\S+ \S+ for the first cutting, \S+ \S+ after each later one)/.exec(t.s) || [])[1]).find(Boolean);
      if (cu) L.push(`For the season: ${cu}.`);
    }
    if (set && /cutting/.test(g.unit) && +W.p.goal.v !== set && !/cut|corte/i.test(W.p.goal.txt || "")) L.push(`${W.p.goal.txt} a year is ${goalTxt() || `${goalNum(pl)} ${uTxt(g.unit)}`} with the card's ${cuts()} cuttings.`);
    else if (W.cuts && ks.includes("N")) L.push(`For ${W.cuts} ${W.cuts > 1 ? "cuttings" : "cutting"} a season.`);
    if (set && (!/cutting/.test(g.unit) || /cut|corte/i.test(W.p.goal.txt || "")) && unitWord(g.unit) !== W.p.goal.unit) L.push(`${W.p.goal.txt} is ${goalTxt() || `${goalNum(pl)} ${uTxt(g.unit)}`} on the card.`);
    if (set && !goalTxt()) L.push("The rates here do not change with the yield goal.");
    if (g && !set && !g.typed && goalTxt() && g.allFields && pl.water === "dryland") L.unshift(`That goal is ${goalFrom(g.from)} of all fields, irrigated ones too. Set your own dryland goal on the card.`);
    else if (g && !set && !g.typed && goalTxt()) L.push(`The yield goal is ${goalFrom(g.from)}${g.allFields && pl.water !== "flooded" ? ", irrigated and dryland fields together" : ""}. Set your own on the card.`);
    const lab = /\(((?:above|below) the lab's [^;]+; that row is used)/.exec(hero);
    if (lab && !other) L.push(`The goal is ${lab[1]}.`);
    const gw = words(q("#fpFert .fp-goalw")).replace(/^Yield goal: /, "");
    if (gw && !other) L.push(gw);
    // the guide's choices these rates read, as set on the card: a previous crop or a soil can move a rate a good deal
    const key = { N: /^N/, "P₂O₅": /^P2O5/, "K₂O": /^K2O/ }, reads = (c, L) => (c.reads || []).some(o => L.some(k => key[k].test(o)));
    const side = t => (/\b(north|south|east|west)(?:ern|east|west)?\w* [A-Z]/i.exec(t || "") || ["", ""])[1].toLowerCase(), here = (pl.choices || []).map(c => side(c.onLabel)).filter(Boolean); // not a guide's choices for another part of the state, or for the other water
    const ch = (pl.choices || []).filter(c => reads(c, ks) && (pl.tested || !/\b(?:test|sampled?)\b/i.test(c.label)) && !/^(?:no manure|none$)/i.test(c.onLabel) && !(pl.water === "dryland" ? /^irrigated\b/i : /^(?:\S+ \S+ )?dryland\b/i).test(c.label) && !(side(c.label) && here.length && !here.includes(side(c.label)))).sort((a, b) => reads(b, ["N"]) - reads(a, ["N"]));
    if (ch.length) {
      // "Potato: previous crop (N credit)" -> "previous crop"
      const say = c => {
        const t = low(cut(c.label).replace(/;.*$/, "").replace(/^[^:]*\b(?:corn|wheat|cotton|sorghum|soybeans?|hay|pasture|alfalfa|potato(?:es)?|silage|sunflower)\b[^:]*: /i, "")).replace(/P2O5/g, "P₂O₅").replace(/K2O/g, "K₂O"), v = low(cut(c.onLabel).split(/[:;]/)[0]);
        return /^[\d.,$]+$/.test(v) ? t : `${t} (${v})`; // a price ratio by its name alone: its number is on another card
      };
      L.push(`The card counts on ${say(ch[0])}${ch.length > 1 ? `, and ${ch.length - 1} more choice${ch.length > 2 ? "s" : ""}` : ""}. Change what differs there.`);
      // the crop before, as the question names it: the card's own choice of it, or the reader's to make there
      const prev = (p.unused || []).find(x => /^(?:after|behind|following|despu[eé]s)\b/i.test(x)), pc = prev && ch.find(c => /previous crop/i.test(c.label)), kind = pc && /soy|corn|wheat|cotton|sorghum|milo|alfalfa|potato|sunflower|peanut|rice/i.exec(prev);
      if (kind && new RegExp(kind[0].replace(/milo/i, "sorghum"), "i").test(pc.onLabel)) W.took = [prev]; else if (pc) L.push("Choose the crop before on the card: it changes the rate.");
    }
    if (tk.some(t => /another state's guide/.test(t.s))) L.push("The rate is from another state's guide: this state's gives none.");
    if (q("#fpFert .fp-nut .fp-rvd, #fpFert .fp-revd")) L.push("A revised value is used: it is marked on the card.");
    return L;
  }
  const goalFrom = t => (/^This soil/.test(t || "") ? "this soil's, from the soil survey" : /^This field/.test(t || "") ? "your value for this field" : /^the lab's middle row/.test(t || "") ? "the lab's middle row" : `the ${String(t || "app's own").replace(/^the /i, "")}`);
  const org = pl => String(pl.org || "").replace(/\s*\([^()]*\)/g, "").split(";")[0].trim() || pl.guide || "";

  const nutrient = (name, t) => topic(name, "fertilizer", "#fpFert", ["crop", "water", "goal"], async (W, ctx) => {
    const none = await fertIn(W, ctx);
    if (none) return none;
    return { ...clause(W.pl, t), src: org(W.pl), notes: fertNotes(W, [t]) };
  });

  async function fertAll(W, ctx) {
    const none = await fertIn(W, ctx);
    if (none) return none;
    const pl = W.pl, ks = Object.keys(NUT).filter(t => rateOf(pl, t)), parts = ks.includes("N") ? [...clause(pl, "N").parts] : [`The guide here has no nitrogen rate for ${who(pl)}.`];
    const val = t => { const r = rateOf(pl, t); return r.lb > 0 ? { b: `${r.up ? "up to " : ""}${mass(r.lb)} ${massU(NUT[t][1])}` } : { b: `no ${NUT[t][0]}` }; };
    const pk = ks.filter(t => t !== "N"), ups = pk.filter(t => rateOf(pl, t).lb > 0 && rateOf(pl, t).up), got = pk.filter(t => rateOf(pl, t).lb !== null && !ups.includes(t)), out = pk.filter(t => rateOf(pl, t).lb === null);
    const list = L => L.flatMap((t, i) => (i ? [" and ", val(t)] : [val(t)]));
    if (got.length) parts.push(`${parts.length ? " " : ""}The guide asks for `, ...list(got), ".");
    if (ups.length) parts.push(`${parts.length ? " " : ""}${up1(and(ups.map(t => NUT[t][0])))} need${ups.length > 1 ? "" : "s"} a soil test: `, ...list(ups), " could be needed.");
    if (out.length) parts.push(`${parts.length ? " " : ""}No ${and(out.map(t => NUT[t][0])).replace(" and ", " or ")} rate without a soil test.`);
    return { parts, none: ks.every(t => rateOf(pl, t).lb === null), src: org(pl), notes: fertNotes(W, ks) };
  }

  /* sulfur, zinc, lime and the like: other states' own tiles; Texas's card has none, only cautions, by the pH or zinc */
  async function fertOther(W, ctx) {
    const none = await fertIn(W, ctx);
    if (none) return none;
    const pl = W.pl, T = tiles().filter(x => !/nitrogen|\bN by\b|P₂O₅|K₂O/i.test(x.k)), src = org(pl), notes = fertNotes(W, []);
    const name = x => { const b = /^Lime/.test(x.k) ? x.k : x.k.replace(/\s*\([A-Z][a-z]?\)/, "").replace(/, up to$/, "").replace(/, lb of \w+ applied as (\w+)$/, " (as $1)"); return low(clean(b)); };
    const MIN = /lime|zinc|sulfur|boron|iron|calcium|magnesium|manganese|gypsum/i, first = t => t.split(/\.\s+(?=[A-Z])/)[0].replace(/\.?$/, "."), sel = '#fpFert details[data-fp-keep="how"]';
    const warn = qa(`${sel} ul.fp-warn li`).map(words).filter(t => MIN.test(t));
    const ASKED = [["lime", /\b(?:ag ?)?lim(?:e|ing|estone)\b|\bcal\b/i], ["sulfur", /sul(?:f|ph)ur|azufre/i], ["zinc", /\bzinc|\bcinc\b/i], ["boron", /\bboron|\bboro\b/i], ["gypsum", /\bgypsum|\byeso\b/i], ["iron", /\biron\b|\bhierro\b/i], ["magnesium", /magnes(?:ium|io)/i], ["manganese", /mangan/i]].filter(x => x[1].test(said(W.p))).map(x => x[0]);
    if (T.length) {
      // the ones asked for lead; the card's others with a number come as a note
      const on = (x, k) => new RegExp(k, "i").test(x.k), mine = ASKED.length ? T.filter(x => ASKED.some(k => on(x, k))) : T, gone = ASKED.filter(k => !T.some(x => on(x, k)));
      const u = massU(""), num = mine.filter(x => /\d/.test(x.v)), zero = mine.filter(x => x.v === "none"), test = mine.filter(x => x.v === "—" && /soil test/.test(x.s)), rest = mine.filter(x => ![...num, ...zero, ...test].includes(x)), also = T.filter(x => !mine.includes(x) && /\d/.test(x.v));
      const parts = [], add = (...x) => parts.push(...(parts.length ? [" ", ...x] : x));
      gone.forEach(k => { const w = warn.find(t => new RegExp(`^${k}\\b[^:]*:`, "i").test(t)); add(w ? first(w) : `The card has no ${k} rate for ${who(pl)} here.`); });
      if (num.length) add(`For ${who(pl)} here the guide gives `, ...num.flatMap((x, i) => [i ? "; " : "", `${name(x)}: `, { b: `${/up to/.test(x.k) && !/^up to/.test(x.v) ? "up to " : ""}${x.v} ${u}` }]).filter(Boolean), ".");
      const brief = x => name(x).split(/ \(|, /)[0];
      if (zero.length) add(`${num.length ? "It" : "The guide"} gives no ${and(zero.map(brief)).replace(" and ", " or ")}${num.length ? "" : ` for ${who(pl)} here`}.`);
      if (test.length) add(`${up1(and(test.map(brief)))} need${test.length > 1 ? "" : "s"} a soil test on the card.`);
      if (rest.length) add(`The guide has no rate for ${and(rest.map(brief)).replace(" and ", " or ")} with the card's choices.`);
      if (num.length && !pl.tested) notes.push("No soil test on the card: the guide's rates without one.");
      if (also.length) notes.push(`Also on the card: ${also.map(x => `${name(x)} ${x.v} ${u}`).join("; ")}.`);
      return { parts, none: !num.length && !zero.length, src, notes, sel: "#fpFert .fp-nut" };
    }
    if (pl.rule === "tx" && warn.length) {
      const it = warn.find(t => ASKED.some(k => new RegExp(k, "i").test(t))) || warn[0];
      return { parts: [`The card has no rate for sulfur, zinc, boron or lime on ${who(pl)} here. It says: `, first(it)], src, notes: warn.filter(t => t !== it).map(first).concat(notes), sel };
    }
    /* the guide's own notes there, named ("Lime: target pH 6.0 for ..."): the one the question names, else the first, in its
       first sentence; the others by name */
    const L = warn.map(t => /^([A-Z][a-z]+(?: and [a-z]+)?): (.+)$/.exec(t)).filter(m => m && MIN.test(m[1])).map(m => ({ k: low(m[1]), t: up1(first(m[2])) }));
    const it = L.find(x => x.k.split(" ").some(w => w.length > 3 && new RegExp(`\\b${w}`, "i").test(said(W.p)))) || L[0], more = L.filter(x => x !== it).map(x => x.k);
    if (!it) return { ...no(`The card has no rate for sulfur, zinc, boron or lime on ${who(pl)} here. ${pl.rule === "tx" ? "Type the pH and zinc of a soil test there: it says if either is out of range." : ""}`.trim()), src, notes };
    return { parts: [`The guide sets no rate for ${it.k} on the card. Its note: `, it.t], src, notes: [more.length ? `The card has notes on ${and(more)} too.` : ""].concat(notes), sel };
  }

  /* fertilizer to buy: the amounts show on the card for the products ticked there. The question's own products, else those
     the reader ticked before, else one common product for each nutrient the plan asks for, said so. The app has no prices */
  const PROD = [["urea", /\burea\b|\b46-0-0\b/i], ["nh3", /\banhydrous\b|\bnh3\b|\b82-0-0\b/i], ["uan32", /\b32-0-0\b|\b32 ?%|\buan ?-?32\b|\bfeeding it 32\b/i], ["uan28", /\b28-0-0\b|\b28 ?%|\buan ?-?28\b/i], ["an", /\bammonium nitrate\b|\b34-0-0\b/i], ["as", /\bammonium sulfate\b|\bams\b|\b21-0-0/i],
    ["dap", /\bdap\b|\b18-46/i], ["map", /\bMAP\b|\bmonoammonium\b|\b11-52/], ["tsp", /\btriple super|\btsp\b|\b0-4[56]-0\b/i], ["app", /\b10-34-0\b|\bpolyphosphate\b/i], ["mop", /\bmuriate\b|\bpotassium chloride\b|\b0-0-6[0-2]\b/i], ["sop", /\bpotassium sulfate\b|\bsulfate of potash\b|\b0-0-50/i]];
  const ofNut = id => (/^(urea|nh3|uan32|uan28|an|as)$/.test(id) ? "N" : /^(dap|map|tsp|app)$/.test(id) ? "P₂O₅" : /^(mop|sop)$/.test(id) ? "K₂O" : "");
  const prods = p => { const t = `${said(p)} ${(p.unused || []).join(" ")}`; return PROD.filter(x => x[1].test(t)).map(x => x[0]).concat(/\buan\b/i.test(t) && !/28|32/.test(t) ? ["uan32"] : []); };
  async function fertBuy(W, ctx) {
    const none = await fertIn(W, ctx);
    if (none) return none;
    const pl = W.pl, box = () => qa("#fpBuy input[data-fp-sel]"), on = () => box().filter(i => i.checked).map(i => i.dataset.fpSel);
    if (!box().length) return { ...no(`The plan for ${who(pl)} here asks for no fertilizer to buy.`), src: org(pl), notes: fertNotes(W, []) };
    const asked = prods(W.p), had = on(), HEAP = /\b(?:litter|manure|compost|biosolids|esti[eé]rcol|gallinaza)\b/i, heapQ = HEAP.exec(said(W.p));
    // litter or manure is what is asked for, and the reader has none of their own on the card: no rate, and what to do
    if (heapQ && !asked.length && !qa("#fpBuy .fp-own-pick").some(x => HEAP.test(words(x)))) return { ...no(`The app has no rate for ${/^(?:esti|gall)/i.test(heapQ[0]) ? "manure" : heapQ[0].toLowerCase()}: what is in it changes from load to load. Have it tested, then add it on this card as your own product, with its test.`), src: "", notes: [] }; need = k => (rateOf(pl, k) || {}).lb > 0;
    const want = asked.length ? asked : had.length ? had : [need("N") && "urea", need("P₂O₅") && "map", need("K₂O") && "mop"].filter(Boolean);
    live(ctx);
    // each tick draws the card again, so each box is looked up anew; not by a click, whose change would pass for the reader's own
    if ([...on()].sort().join() !== [...new Set(want)].sort().join()) lend("sel", () => { for (const id of new Set([...on(), ...want])) { const i = q(`#fpBuy input[data-fp-sel="${id}"]`); if (i && i.checked !== want.includes(id)) { i.checked = !i.checked; fire(i, "change"); } } });
    refocus(W);
    const norate = on().filter(id => ofNut(id) && !(rateOf(pl, ofNut(id)) || {}).lb && (rateOf(pl, ofNut(id)) || {}).lb !== 0); // "not needed" on the card is no answer where the guide has no rate
    const rows = qa("#fpBuy table.fp-rec tbody tr:not(.fp-tot)").map(r => { const c = r.cells, vol = words(c[1].querySelector("small")); return { name: bare(c[0]), v: words(c[1].querySelector("b")), vol: /\d/.test(vol) ? vol : "" }; }), u = massU("");
    const buy = rows.filter(r => /\d/.test(r.v)), zero = rows.filter(r => !/\d/.test(r.v)), kind = r => (/^[A-Z][a-z]/.test(r.name) ? low(r.name) : r.name), amt = r => (/[a-z]/i.test(r.v) ? r.v : `${r.v} ${u}`);
    if (!buy.length) return { ...no(norate.length ? `The guide here has no ${and([...new Set(norate.map(id => NUT[ofNut(id)][0]))])} rate for ${crowd(pl)}, so the card gives no amount.` : `The plan for ${who(pl)} here needs none of ${and(rows.map(kind))}.`), src: org(pl), notes: fertNotes(W, []) };
    const took = (W.p.products || []).filter(x => PROD.some(([id, re]) => want.includes(id) && (re.test(x) || (/^uan/.test(id) && x.includes(id.slice(3)))))); // named in the question and used here
    const parts = [`For ${who(pl)} here: `, ...buy.flatMap((r, i) => [i ? ", " : "", { b: amt(r) }, ` of ${kind(r)}${r.vol ? ` (${r.vol})` : ""}`]).filter(Boolean), "."];
    const ups = ["P₂O₅", "K₂O"].filter(k => need(k) && rateOf(pl, k).up).map(k => NUT[k][0]), left = /Not yet covered: ([^:]+): tick/.exec(words(q("#fpBuy .card > p.fine[data-nofold]")));
    // litter or manure asked for: no product of the list, but the card takes one as the reader's own
    const heap = heapQ, noHeap = heap && !buy.some(r => /litter|manure|compost|biosolid/i.test(r.name)) ? `No ${/^(?:esti|gall)/i.test(heap[0]) ? "manure" : heap[0].toLowerCase()} in these: add yours on the card as your own product, with its test.` : "";
    const notes = [noHeap, asked.length || had.length ? "" : "These are common products, as an example: tick your own on the card.", zero.length && !norate.length ? `Not needed: ${and(zero.map(kind))}.` : "", norate.length ? `The guide here has no ${and([...new Set(norate.map(id => NUT[ofNut(id)][0]))])} rate for ${crowd(pl)}, so no amount for it.` : "", left ? `Not covered by these: ${left[1]}.` : "",
      ups.length ? `No soil test on the card for ${and(ups)}: the amounts are the most the crop could need.` : "", ...fertNotes(W, ["N"], true).filter(x => !/^The card counts on/.test(x))];
    return { parts, src: org(pl), notes, took };
  }

  /* ---------- the planting and insurance dates (the date card's windows show on the Fertilizer tab) ---------- */
  // the windows, the insurance dates and the crops go by county: a file or the county itself that could not be read is no "none"
  const unread = (pl, what) => (!pl.county ? no(`The county here ${DOWN}`) : pl.failed ? no(`${what} ${DOWN}`) : null);
  const dateTiles = () => qa("#fpDate .fp-dtiles .stat").map(x => ({ k: words(x.querySelector(".k")), v: words(x.querySelector(".v")), s: words(x.querySelector(".s")) }));
  const dateTables = () => qa("#fpDate table.fp-dates").map(t => ({ title: words(t.previousElementSibling), rows: [...t.querySelectorAll("tbody tr")].map(r => [...r.cells].map(words)) }));
  async function plantDate(W) {
    const pl = W.pl, T = dateTiles(), of = re => (T.find(x => re.test(x.k)) || {}).v || "", from = of(/plant from/i), best = of(/^Best/), last = of(/^Latest/), wd = pl.window, ins = T.find(x => /^Insurance/.test(x.k));
    const insNote = ins ? `Crop insurance has its own last date: ${ins.v}.` : "";
    if (!wd || !(from || best || last)) {
      const u = unread(pl, `Some of the planting dates for ${pl.stName || "this state"}`);
      return u || { ...no(pl.windowOtherWater ? `This app's planting dates for ${crowd(pl)} here are for ${pl.water === "dryland" ? "irrigated" : "dryland"} fields only.` : `This app has no planting dates for ${crowd(pl)} here. Your county Extension agent can guide the date.`), notes: [insNote] };
    }
    const D = x => /^\d/.test(x), parts = [`${pl.hay ? `Plant a new stand of ${crowd(pl)}` : `Plant ${who(pl)}`} here `];
    if (D(from) && last) parts.push("from ", { b: from }, " to ", { b: last }, "."); else if (D(from)) parts.push("from ", { b: from }, " on."); else if (last) parts.push("by ", { b: last }, ".");
    if (/\d/.test(best)) parts.push(D(from) || last ? " Best yields: " : "for the best yields: ", { b: best }, ".");
    const wins = (dateTables().find(t => !/^Crop insurance/.test(t.title)) || { rows: [] }).rows.filter(r => !/^After a failed crop/.test(r[0]));
    const st = clean(words(qa("#fpDate p.fine").find(x => /^Soil temperature to plant/.test(clean(x.textContent))))).replace(/^Soil temperature to plant \(the guide's\): /, "").replace(/ \(another state's guide\)$/, "");
    // a day of the question ("too late to plant on June 15"), or today, set against these dates
    const MD = t => { const m = /(\d+) ([A-Z][a-z]{2})/.exec(t), i = m ? MON.findIndex(x => m[2] === x.slice(0, 3)) : -1; return i < 0 ? null : { m: i, d: +m[1] }; }, doy = x => DAYS.slice(0, x.m).reduce((a, n) => a + n, 0) + x.d;
    const now = new Date(), today = !W.p.date && !W.p.period && /\b(?:too (?:late|early)|still (?:plant|time|ok(?:ay)?|good)|late to (?:plant|put)|demasiado tarde|muy tarde|todav[ií]a)\b/i.test(said(W.p)), ask = today ? { m: now.getMonth(), d: now.getDate() } : W.p.date && !(W.p.carried || []).includes("date") && W.p.date.d <= DAYS[W.p.date.m] ? W.p.date : null;
    const a = MD(from), z = MD(last), took = [];
    let lead = "";
    if (ask && (a || z)) {
      const len = a && z ? (doy(z) - doy(a) + 365) % 365 : 0, at = (doy(ask) - doy(a || z) + 365) % 365, name = today ? `Today, ${dayTxt(ask)},` : dayTxt(ask); // counted from the first date: a wheat window can run past New Year
      const after = a && z ? at > len && at - len <= 365 - at : at > 0 && at < 183, before = a && z ? at > len && !after : at >= 183;
      lead = z && after ? "after the last date" : a && before ? "before the first date" : a && z ? "within these dates" : "";
      if (lead) parts.unshift(`${name} is `, { b: lead }, ". ");
    }
    const lateTo = lead === "after the last date" && ins ? (/late planting to (\d+ \w+)/.exec(ins.s) || [])[1] : "";
    if (W.p.date && ask && !lead) W.notes.push(`I did not use ${dayTxt(ask)}: the guide gives no dates to set it against.`);
    return { parts, took, src: wd.org, notes: [lateTo ? `Late planting for crop insurance runs to ${lateTo}.` : "", wd.otherState ? "The dates are from another state's guide." : "", st && st.length < 150 ? `Soil temperature to plant: ${low(cut(st))}.`.replace(/\.\.$/, ".") : "", wins.length > 1 ? "The card has more windows here, by area or type." : "", insNote] };
  }
  async function plantInsurance(W) {
    const pl = W.pl, t = dateTiles().find(x => /^Insurance/.test(x.k)), tab = dateTables().find(x => /^Crop insurance/.test(x.title)), where = pl.county || "this county";
    if (!t || !pl.insurance) return unread(pl, `Some of the dates for ${pl.stName || "this state"}`) || no(`This app has no crop insurance dates for ${crowd(pl)} in ${where}. Ask a crop insurance agent.`);
    const rows = tab ? tab.rows : [], dry = r => /non-?irrig/i.test(r[0]), wet = r => /irrig/i.test(r[0]) && !dry(r), mine = pl.water === "dryland" ? r => !wet(r) : r => !dry(r);
    const at = rows.filter(r => r[2].replace(/ revised$/, "") === t.v), other = at.length && !at.some(mine); // the county lists the other practice only
    const kind = other ? `${pl.water === "dryland" ? "irrigated" : "dryland"} ${crowd(pl)}` : who(pl), late = /late planting to (\d+ \w+)/.exec(t.s), early = /^\d/.test((at.find(mine) || at[0] || ["", "", ""])[1]) ? (at.find(mine) || at[0])[1] : "";
    return { parts: [`The final planting date for crop insurance on ${kind} in ${where} is `, { b: t.v }, late ? "; late planting runs to " : "", late ? { b: late[1] } : "", "."].filter(Boolean), src: "USDA RMA", when: pl.insurance.year ? String(pl.insurance.year) : null,
      notes: [other ? `The county lists no date for ${pl.water} ${crowd(pl)}.` : "", early ? `The earliest date is ${early}.` : "", rows.filter(mine).length > 1 ? "The card lists more dates, by type." : "", pl.insurance.part ? "This date is for a part of the county." : "", "Check it with your crop insurance agent."] };
  }

  /* ---------- the water ---------- */
  const inch = () => UN.sym("precip") === "in", dep = mm => clean(UN.fmt("precip", mm, inch() ? 1 : 0)), pct = x => `${Math.round(x)}%`;
  async function waterIn(W, ctx) {
    const bad = await weatherIn(ctx) || await soilIn(ctx); // the soil's water sets it: it is worked out again with the soil
    if (bad) return bad;
    W.pl = plan();
    return W.pl.waterPlan ? null : no("The weather record here has too few whole seasons for that planting date.");
  }
  const wxSrc = () => (/gridMET \(/.test(words(q("#fpOut .fp-vals"))) ? "gridMET weather, FAO-56 crop water use" : "NASA POWER weather, FAO-56 crop water use").replace("FAO-56", /TexasET's crop coefficient/.test(words(q("#fpOut .fp-vals"))) ? "TexasET" : "FAO-56");
  const planted = pl => (pl.hay ? `Counted from green-up on ${pl.plant.text}.` : `For planting on ${pl.plant.text}.`);
  const loam = pl => (pl.ready.soilError ? "The soil here could not be read: a loam is assumed." : "");
  async function waterNeed(W, ctx) {
    const none = await waterIn(W, ctx);
    if (none) return none;
    const pl = W.pl, w = pl.waterPlan, t = words(q("#fpOut .risk-text")), parts = [], notes = [], took = [], uses = /uses ([\d.,]+ \w+),? and rain gives ([\d.,]+ \w+)/.exec(t);
    if (pl.water === "dryland") {
      parts.push(`In a typical year ${who(pl)} here could use `, { b: dep(w.etc) }, " of water. Rain and soil water meet about ", { b: pct(w.share) }, " of it.");
      notes.push(`In a dry year they meet about ${pct(w.share20)}.`, planted(pl), "For the water to pump, ask for irrigated.");
    } else {
      if (pl.water === "flooded") parts.push("Add about ", { b: dep(w.net) }, ` of water to ${who(pl)} in a typical year, or `, { b: dep(w.net80) }, " when it is dry.");
      else if (w.net > 0) parts.push("Pump about ", { b: dep(w.pump) }, ` on ${who(pl)} here in a typical year, or `, { b: dep(w.pump80) }, " when it is dry.");
      else if (w.net80 > 0) parts.push(`${up1(who(pl))} here needs `, { b: "no irrigation" }, " in a typical year, and about ", { b: dep(w.pump80) }, " when it is dry.");
      else parts.push(`${up1(who(pl))} here needs `, { b: "no irrigation" }, ", even in a dry year.");
      if (uses) notes.push(`The crop uses ${uses[1]}; rain gives ${uses[2]}.`);
      if (pl.sys) notes.push(`${planted(pl).replace(/\.$/, "")}, with ${sysName(pl.sys)} (${pct(pl.sys.ea * 100)} of the water reaches the roots).`, words(q("#fpOut .fp-peak")).replace(/^Peak use (\S+) in a day:/, "Peak use: $1 inches per day;").replace(/^Peak use (\S+ \S+) a day:/, "Peak use: $1 per day;")); else notes.push(planted(pl), "Filling the field and keeping the flood take more.");
    }
    // "this week", "in July", "per day": the card has the season's sum alone
    const un = W.p.unused || [], each = /\b(?:a|per|each|every|al|por) (day|week|month|d[ií]a|semana|mes)\b/i.exec(said(W.p)), span = (W.p.period || {}).txt || un.find(x => /\b(?:week|month|day|today|semana|mes)\b/i.test(x) && !/\d/.test(x)) || (each && `a ${{ d: "day", w: "week", s: "week", m: "month" }[each[1][0].toLowerCase()]}`);
    if (/\b(?:(?:how )?much (?:more|longer)|more water|(?:is |water )left|remaining|rest of|un ?till?|the finish|finish (?:it|out|the)|so far|cu[aá]nta m[aá]s|hasta)\b/i.test(said(W.p)) && !/pound|\blbs?\b/i.test(said(W.p))) notes.unshift("This is for the whole season, not for what is left of it.");
    else if (span && !/season|year|temporada|a[nñ]o/i.test(span)) { took.push(...un.filter(x => x === span)); notes.unshift(`This is for the whole season, not for ${span.replace(/^(?:in|for|en|de) /i, "").replace(/^(?:esta|la) semana.*/i, "this week").replace(/^hoy.*/i, "today").replace(/^(?:este|el) mes.*/i, "this month").replace(/^ma[nñ]ana.*/i, "tomorrow")}.`); }
    return { parts, src: wxSrc(), when: `${w.y0}–${w.y1}`, took, notes: notes.concat(loam(pl)) };
  }
  // the critical stages: the card's rows after the whole season's; the most sensitive have the full mark
  async function waterCritical(W, ctx) {
    const none = await waterIn(W, ctx);
    if (none) return none;
    const pl = W.pl, rows = qa("#fpOut table.fp-crit tbody tr").slice(1).map(r => ({ main: !r.querySelector(".fp-cr.r2"), name: words(r.cells[0]), at: words(r.cells[1]), w: words(r.cells[2]) }));
    if (!rows.length) return no(`This app lists no critical stage for ${crowd(pl)}.`);
    const main = rows.filter(r => r.main), also = rows.filter(r => !r.main), cuts = main.filter(r => /\(cutting \d+\)/.test(r.name)), src = "FAO-56 and the crop guides on the card";
    if (cuts.length > 1) return { parts: [`${up1(crowd(pl))} needs water most at ${low(cut(cuts[0].name))}: `, ...cuts.flatMap((r, i) => [i ? "; " : "", { b: r.at }]).filter(Boolean), "."], src, notes: [planted(pl), "Your own cutting dates move these."] };
    return { parts: [`${up1(who(pl))} here needs water most at `, ...main.flatMap((r, i) => [i ? "; and at " : "", `${low(cut(r.name))}, `, { b: r.at }]).filter(Boolean), "."], src,
      notes: [main.length === 1 ? `In a typical year then: ${main[0].w.replace("; ", ", ")}.` : "", also.length ? `Also sensitive: ${also.map(r => `${low(cut(r.name))}, ${r.at}`).join("; ")}.` : "", planted(pl), "Go by the crop in the field: the dates move with the year."] };
  }

  /* ---------- the crop stages by heat units ---------- */
  const seasonBox = () => q('#fpStages select[data-fp-g="season"]') || q('#fpFertig select[data-fp-g="season"]');
  const stagesDone = () => { const x = plan(); return x && x.ready.stages && x.ready.fertig; };
  async function datesIn(ctx) {
    if (!stagesDone()) ctx.wait("this season's weather and the normals");
    return await until(ctx, stagesDone, 45000) ? null : no(`This season's weather here ${LATE}`);
  }
  /* a season whose stages are all past answers nothing about the coming crop: the next one then, by the normals; not when
     the question names this year. The next question starts from the season on hand again */
  let nextMine = false;
  const SOFAR = /\b(?:so far|up to (?:now|today)|to date|until now|already|hasta (?:ahora|hoy))\b/i, NEXT = () => (nextMine ? "This season's crop is past these stages: the dates are for the next one." : "");
  async function nextIfOver(W, ctx, over) {
    if (nextMine && seasonBox() && seasonBox().value === "next") { live(ctx); pickOpt(seasonBox(), "now"); const late = await datesIn(ctx); if (late) return late; }
    nextMine = false;
    const s = seasonBox(), yr = String((W.p.period || {}).year || ""), w = plan().waterPlan, t = s && /(\d+ \w+ \d{4})/.exec(s.selectedOptions[0].textContent);
    // wheat's dated stages end before winter, the crop itself in summer: over is past the water card's season too
    if (w && t && Date.now() < Date.parse(`${t[1]} UTC`) + (w.to - w.from) * 864e5) return datesIn(ctx);
    if (!s || s.value === "next" || !over() || SOFAR.test(said(W.p)) || (yr && s.selectedOptions[0].textContent.includes(yr))) return datesIn(ctx);
    live(ctx); pickOpt(s, "next"); nextMine = true; refocus(W);
    return datesIn(ctx);
  }
  const stageRows = () => qa("#fpStages table.fp-gdd tbody tr").map(r => ({ name: words(r.cells[0]), at: bare(r.cells[1]), gdd: bare(r.cells[2]), past: !!r.querySelector(".fp-gtag.past"), exp: !!r.querySelector(".fp-gtag.exp") }));
  // "Black layer: physiological maturity (R6)" -> "maturity (black layer)"; else the name before its remark
  const stageName = t => { const [a, b] = cut(t).split(/, with |: /); return /physiological maturity/i.test(b || a) ? (/^black layer/i.test(a) ? "maturity (black layer)" : "maturity") : low(a); };
  async function stageDates(W, ctx) {
    const bad = await weatherIn(ctx); // the typical first freeze marks what comes after it
    const late = await datesIn(ctx) || await nextIfOver(W, ctx, () => { const R = stageRows(); return R.length > 0 && R.every(r => r.past); });
    if (late) return late;
    const pl = W.pl = plan(), R = stageRows(), says = qa("#fpStagesCard .fp-say").map(words), src = "Extension heat-unit guides, PRISM normals";
    if (!q("#fpStagesCard") || /no stage can be dated just now/.test(says.join(" "))) return no(`The weather for the crop stages here ${DOWN}`);
    if (!R.length) return { ...no(`This app gives no stage dates for ${crowd(pl)}${pl.crop === "soybean" ? ": day length sets its flowering, not heat units" : ""}.`), notes: [pl.waterPlan && pl.waterPlan.crit.length ? "The water card dates its stages by days: ask when it needs water most." : ""] };
    /* the stages the question names, else the ones a grower asks about: squares, flower, silk, heads, maturity */
    const key = /\b(squar\w*|flower\w*|bloom\w*|boll\w*|silk\w*|tassel\w*|dent|dough|milk|blister|boot\w*|head\w*|leaf|leaves|emerg\w*|black ?layer|matur\w*|harvest\w*|cut-?out|tiller\w*|panicle|internode|bud|[vr]\d{1,2})\b/gi;
    const stem = x => x.toLowerCase().replace(/^(?:bloom|flower).*/, pl.crop === "corn" ? "silk" : "flower").replace(/^matur.*/, "matur").replace(/^black.*/, "black layer").replace(/(ing|ed|es|s)$/, ""), is = (r, x) => new RegExp(`\\b${stem(x)}`, "i").test(r.name);
    const ask = said(W.p).match(key) || [], named = R.filter(r => ask.some(a => is(r, a))), undated = [...new Set(ask.filter(a => !R.some(r => is(r, a))).map(a => (/^[vr]\d/i.test(a) ? a.toUpperCase() : a.toLowerCase())))];
    const main = R.filter(r => /square|flower|open boll|silk|heading|black layer|matur|harvest|dig\b/i.test(r.name)), L = (named.length ? named : main.length ? main : R).slice(0, 5);
    const heat = /\bgdds?\b|heat ?units?|degree.?days?|dd60|unidades de calor/i.test(said(W.p)), sel = seasonBox(), when = /(\d+ \w+ \d{4})/.exec(sel ? sel.selectedOptions[0].textContent : ""), g0 = x => (x.gdd && /^\d/.test(x.gdd) ? x.gdd : "");
    const parts = [`For ${crowd(pl)} ${pl.hay ? "from green-up on" : "planted"} ${when ? when[1] : pl.plant.text} here: `, ...L.flatMap((r, i) => [i ? "; " : "", `${stageName(r.name)} ${/^\d/.test(r.at) && !r.past ? "about " : ""}`, { b: r.at }, heat && g0(r) ? ` (${g0(r)} GDD ${UN.gddF ? "°F" : "°C"})` : ""]).filter(Boolean), "."];
    const run = SOFAR.test(said(W.p)) || /\bnow\b|\btoday\b/i.test(said(W.p)) ? /^([\d,.]+ GDD) \([^()]*\) from (.+? to \d+ \w+(?: \d{4})?)(?:, this season's days|\.|,)/.exec(says.find(t => /^[\d,.]+ GDD/.test(t)) || "") : null;
    if (heat && run) parts.unshift({ b: `${run[1]} ${UN.gddF ? "°F" : "°C"}` }, ` so far, from ${run[2]}. `);
    // one stage, and the heat of the season does not reach it: a sentence of its own
    if (L.length === 1 && !heat && /^not (?:before winter|within a year)/.test(L[0].at)) { const n = stageName(L[0].name), who1 = crowd(pl); parts.splice(0, parts.length, `${who1.charAt(0).toUpperCase()}${who1.slice(1)} planted ${when ? when[1] : pl.plant.text} here ${/^(?:ready|mature)/.test(n) ? "is" : "does"} `, { b: `not ${/^(?:ready|mature)/.test(n) ? "" : "reach "}${n} ${/within/.test(L[0].at) ? "within a year" : "before winter"}` }, " in a normal year: the heat units run out first."); }
    const M = q('#fpStages select[data-fp-g="opt"]'), mat = says.find(t => /^(Expected crop maturity|Crop maturity)/.test(t)) || "", nbw = L.some(r => /not before winter/.test(r.at));
    // the hybrid's days of the question, when the card stands on just those
    const crm = M && /about (\d+) CRM/.exec(M.selectedOptions[0].textContent), took = crm ? (W.p.unused || []).filter(x => new RegExp(`^${crm[1]}[ -]?days?`, "i").test(x)) : [];
    return { parts, src, took, sel: "#fpStages table.fp-gdd", notes: [NEXT(), heat && !run && SOFAR.test(said(W.p)) ? "The card has no heat units counted so far for this season." : "", undated.length ? `The guide here has no date for ${and(undated).replace(" and ", " or ")}.` : "", M ? `For the card's ${low(cut(clean(M.closest("label").firstChild.textContent)))}: ${clean(M.selectedOptions[0].textContent)}. Choose yours.` : "",
      nbw ? "Heat units there run out before winter in a normal year." : "", /^Crop maturity: not dated/.test(mat) ? "The guides give no heat units after winter, so later stages are not dated." : "",
      L.some(r => !r.past) ? "Expected dates, from normal temperatures: a warm or a cool year moves them." : "", bad ? "The freeze dates here could not be read, so they are not weighed." : ""] };
  }

  /* ---------- N through the water ---------- */
  // the card's line where it has no pounds to put through the water, in short
  function noSplit(pl, t) {
    const c = crowd(pl);
    return /could not be read/.test(t) ? `The guide on nitrogen through the water ${DOWN}`
      : /gives no N figure/.test(t) ? `The card has no nitrogen rate for ${c} here, so no amount to put through the water.`
      : /needs no N/.test(t) ? `The guide asks for no nitrogen on ${c} here, so none goes through the water.`
      : /none the guide gives at this N/.test(t) ? "The guide gives no split at this nitrogen rate."
      : /a portion of|an amount the guide does not give/.test(t) ? `The guide lets a part of the nitrogen for ${c} go through the water, but does not say how much. The card has its steps.`
      : /none the guide names|none of the season's N/.test(t) ? `The guide names no part of the nitrogen for ${c} that goes through the water.`
      : /^The season's N/.test(t) ? "The guide's split does not fit this field: the card says why."
      : t && t.length < 230 ? t.replace(/ \((?:another|partly another) state's guide\)| under \d\. Water\b/g, "") : `This app has no split through the water for ${c} here.`;
  }
  async function fertigSplit(W, ctx) {
    const none = await fertIn(W, ctx);
    if (none) return none;
    live(ctx); await ctx.open("fieldplan", "fertigation"); // the tab is there only once the plan is irrigated
    const soon = words(q("#fpFertigCard > p"));
    if (/no fertigation split/.test(soon)) return { ...no(noSplit(plan(), soon)), src: org(plan()), sel: "#fpFertigCard" }; // no need to wait for the weather
    if (plan().rule === "tx") await weatherIn(ctx);
    const rowsOf = () => qa("#fpFertig table.fp-fg tbody tr"), over = () => { const t = rowsOf().filter(r => r.querySelector(".fp-gtag")); return t.length > 0 && t.every(r => r.querySelector(".fp-gtag.past")); };
    const late = await datesIn(ctx) || await nextIfOver(W, ctx, over);
    if (late) return late;
    const pl = W.pl = plan(), hero = words(q("#fpFertig .risk-level")), P = qa("#fpFertigCard > p").map(words).filter(Boolean), src = org(pl);
    if (!/\d/.test(hero)) return { ...no(noSplit(pl, P[0] || "")), src, sel: "#fpFertigCard" };
    const u = UN.sym("massArea"), rows = rowsOf().map(r => ({ name: bare(r.cells[0]), at: bare(r.cells[1]), n: bare(r.cells[2]) })), step = r => `${low(r.name.split(/: (?=a |the N|not )/)[0].replace(/: /g, ", "))}${/\d/.test(r.at) && !r.name.includes(r.at) ? ` (${r.at.replace(/^planting, /, "")})` : ""}: `;
    const all = /^([\d.,]+) of \1 /.exec(hero), some = rows.filter(r => !/^(?:none|0)$/.test(r.n)); // all of it: "none before planting" is said once
    const parts = [all ? "Put all " : "Put ", { b: hero.replace(/^([\d.,]+) of \1 /, "$1 ").replace(u, massU("N")) }, ` through the water on ${who(pl)} here${all ? ", none before planting" : ""}. By step: `, ...some.slice(0, 7).flatMap((r, i) => [i ? "; " : "", step(r), { b: /\d/.test(r.n) ? `${r.n} ${/\d$/.test(r.n) ? u : ""}`.trim() : r.n || "—" }]).filter(Boolean), "."];
    return { parts, src, notes: [NEXT(), some.length > 7 ? "The card has every step." : "", W.notes.some(t => /^The card is set to/.test(t)) ? "" : `With ${sysName(pl.sys)}.`, ...fertNotes(W, ["N"], true), "Go by the crop's stage: the dates are expected ones."], sel: "#fpFertig" };
  }

  /* ---------- the place: freezes, crops, yields ---------- */
  async function freezeDates(W, ctx) {
    const bad = await weatherIn(ctx);
    if (bad) return bad;
    const kv = Object.fromEntries(qa("#fpPlace table.fp-kv tr").map(r => [words(r.cells[0]), bare(r.cells[1])])), s = kv["Last spring freeze"], f = kv["First fall freeze"], fine = qa("#fpPlace p.fine").map(words).find(t => /^Freezes/.test(t)) || "";
    if (!s && !f) return no("The weather record here gives no freeze dates.");
    const main = t => String(t || "").split(";")[0], tail = t => (/1 year in 10 (after|before) (\d+ \w+)/.exec(t || "") || [])[2], day = t => /^\d/.test(main(t)), yrs = /(\d{4}–\d{4})/.exec(fine), deg = /(-?\d+ °F)/.exec(fine);
    if (!day(s) && !day(f)) return { parts: ["There is ", { b: "no freeze" }, " here in a typical year."], src: wxSrc().split(" weather")[0], when: yrs && yrs[1] };
    const ask = said(W.p), fall = /\b(?:fall|autumn|first|oto[nñ]o|primera)\b/i.test(ask) && !/\b(?:spring|last|primavera|[uú]ltima)\b/i.test(ask), P = W.p.period || {}, yr = (P.year || P.from) && P.txt; // the one asked for leads
    const parts = fall ? (day(f) ? ["The first fall freeze here is about ", { b: main(f) }, " in a typical year"] : ["There is no fall freeze here in a typical year"]) : day(s) ? ["The last spring freeze here is about ", { b: main(s) }, " in a typical year"] : ["There is no spring freeze here in a typical year"];
    if (fall) parts.push(day(s) ? ", and the last spring freeze about " : ", and no spring freeze", day(s) ? { b: main(s) } : "", "."); else parts.push(day(f) ? ", and the first fall freeze about " : ", and no fall freeze", day(f) ? { b: main(f) } : "", ".");
    return { parts: parts.filter(Boolean), src: wxSrc().split(" weather")[0], when: yrs && yrs[1], took: yr ? [yr] : [], notes: [yr ? `The usual dates of ${yrs ? yrs[1] : "many years"}: the app does not give ${yr} alone.` : "",tail(s) ? `1 year in 10 it still freezes after ${tail(s)}.` : "", tail(f) ? `1 year in 10 it freezes before ${tail(f)}.` : "", deg ? `A freeze is ${deg[1]} in the air; low ground can be colder.` : ""] };
  }
  async function cropsGrown(W) {
    const pl = W.pl, g = qa('#fpChoose select[data-fp="crop"] optgroup').find(x => /^Grown in/.test(x.label)), L = g ? [...g.children].map(o => ({ k: o.value, name: low(cut(o.textContent)) })) : [], where = g ? g.label.replace(/^Grown in /, "") : "";
    if (!L.length) return unread(pl, "The crop list of this county") || no("USDA NASS counts none of this app's crops in this county.");
    const ask = (W.p.carried || []).includes("crop") ? null : W.p.crop, here = ask && L.some(x => x.k === ask), W0 = words(q("#fpChoose .fp-water .fp-hint")).replace(/ \(.*\)$/, "");
    const parts = !ask || ask === L[0].k ? [ask ? "Yes. " : W.p.noCrop ? `This app does not have ${W.p.noCrop}. ` : "", { b: up1(L[0].name) }, ` has the most acres in ${where}`] : [`${up1(cropName(ask))} `, { b: here ? "is grown" : "is not counted" }, ` in ${where}. ${up1(L[0].name)} has the most acres`];
    return { parts: [...parts, `${L.length > 1 ? `, then ${and(L.slice(1).map(x => x.name))}` : ""}.`].filter(Boolean), src: "USDA NASS",
      notes: ["Only this app's crops are counted.", W0 && L[0].k === pl.crop ? `${W0}.` : ""] };
  }
  /* a usual yield: the one figure the plan shows, beside its yield goal box (this soil's by the soil survey, or USDA NASS's
     average for the county, the district or the state) */
  async function cropsYield(W, ctx) {
    const late = await soilIn(ctx);
    if (late) return late;
    const pl = W.pl = plan(), i = goalBox(), h = i ? words(i.closest("label").querySelector(".fp-hint")) : "", notes = [W.p.period ? "The app has no yields year by year." : ""];
    const nass = /\. ([^.]+? average): ([\d.,]+ [^(]+?) \(USDA NASS\)/.exec(h), own = /^Left empty: ([\d.,]+ [^(]+?) (?:\([\d.,]+ t\/ha\) )?\((.+?)\)/.exec(h);
    if (!own) return { ...(pl.goal ? null : unread(pl, "Some of the yields here")) || no(`The Field plan shows no usual yield for ${crowd(pl)} here.`), notes };
    const all = /all fields/.test(own[2]), yr = org => { const y = pl.yields.find(x => x.who.startsWith(org)); return y ? y.yrs : ""; };
    const years = t => { const m = new RegExp(all ? "all fields ([^;]+)" : "dryland and irrigated ([^;]+)").exec(t); return m ? m[1] : null; };
    const the = w => (/ (district|counties|state)$/.test(w) ? `The ${w}` : up1(w));
    if (nass) return { parts: [`${the(nass[1].replace(/ average$/, ""))} averages `, { b: nass[2] }, ` of ${who(pl)}.`], src: "USDA NASS", when: years(yr(nass[1])), notes: notes.concat(`The soil survey gives this soil ${own[1]}; its yields can be old.`), sel: "#fpTest" };
    if (/^this soil/.test(own[2])) return { parts: ["The soil survey gives this soil ", { b: own[1] }, ` of ${who(pl)}.`], src: "USDA soil survey", notes: notes.concat("It is this soil's figure, not the county's average."), sel: "#fpTest" };
    const w = own[2].split(", ")[0].replace(/ average$/, "");
    if (!/ average/.test(own[2])) return { parts: ["The plan here starts from ", { b: own[1] }, ` of ${who(pl)}.`], src: org(pl), notes: notes.concat(`It is ${goalFrom(own[2])}, not a yield measured here.`), sel: "#fpTest" };
    return { parts: [`${the(w)} averages `, { b: own[1] }, ` of ${/all fields/.test(own[2]) ? crowd(pl) : who(pl)}.`], src: "USDA NASS", when: years(yr(w)), notes: notes.concat(/all fields/.test(own[2]) && pl.water !== "flooded" ? "All fields, irrigated and dryland together." : ""), sel: "#fpTest" };
  }

  const FERT = ["crop", "water", "goal"];
  return {
    "fert.n": nutrient("Nitrogen rate", "N"),
    "fert.p": nutrient("Phosphate rate", "P₂O₅"),
    "fert.k": nutrient("Potash rate", "K₂O"),
    "fert.other": topic("Sulfur, zinc and lime", "fertilizer", "#fpFert", FERT, fertOther),
    "fert.all": topic("Fertilizer plan", "fertilizer", "#fpFert", FERT, fertAll),
    "fert.buy": topic("Fertilizer to buy", "fertilizer", "#fpBuy", FERT, fertBuy, { products: prods }),
    "plant.date": topic("When to plant", "fertilizer", "#fpDate", ["crop", "water"], plantDate, { day: true }),
    "plant.insurance": topic("Insurance planting dates", "fertilizer", "#fpDate", ["crop", "water"], plantInsurance),
    "water.need": topic("Water need", "irrigation", "#fpOut", ["crop", "water", "sys", "date"], waterNeed),
    "water.critical": topic("When water matters most", "irrigation", "#fpOut table.fp-crit", ["crop", "water", "date"], waterCritical),
    "stage.dates": topic("Crop stage dates", "irrigation", "#fpStagesCard", ["crop", "water", "date"], stageDates),
    "fertig.split": topic("Nitrogen through the water", "fertigation", "#fpFertig", ["crop", "water", "goal", "sys", "date"], fertigSplit, { wet: true }),
    "freeze.dates": topic("Freeze dates", "fertilizer", "#fpPlace", [], freezeDates),
    "crops.grown": topic("Crops grown here", "fertilizer", "#fpCrop", [], cropsGrown),
    "crops.yield": topic("Usual yield", "fertilizer", "#fpTest", ["crop", "water"], cropsYield),
  };
})());
