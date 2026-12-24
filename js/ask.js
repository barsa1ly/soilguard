/* The Ask box (docs/PLAN_ask.md): its window, the conversation, the choices as chips, Put it back and Not right?.
   js/askparse.js works out what a question is about; the topics of js/ask_plan.js and js/ask_place.js (WG.askTopics) set
   the app's own controls, wait for its own card and give the sentence. This file shows it: it holds no agronomic number
   and works none out. A question the script does not understand can go to the AI helper (docs/METHODS.md, section 18), once the
   reader has said yes: its words only, never the place on show. The helper names a topic and choices, never a number. js/app.js loads the four files the first time the box is used, makes
   its frame and gives the ways to work the app by (WG.app.ask). */
window.WG = window.WG || {};
WG.ask = (function () {
  "use strict";
  const U = WG.util, { $, esc } = U, A = WG.app.ask, st = WG.state;
  const T = () => WG.askTopics || {}, FP = () => WG.fieldplan || {};
  const nameOf = k => (T()[k] || {}).name || "Another question";
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const has = (a, x) => Array.isArray(a) && a.includes(x);
  const own = (o, k) => typeof k === "string" && Object.prototype.hasOwnProperty.call(o, k);
  const KEPT = "fg.askKept"; // the questions the reader keeps on this device (Not right?)
  const HELP = "fg.askHelper.2", HELPER = (WG.config || {}).askApi || ""; // the reader's word on the AI helper, "yes" or "no" (none yet: asked first); its address
  const SVG = d => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const PIN = SVG('<path d="M12 21s-6.5-5.7-6.5-10.5a6.5 6.5 0 0 1 13 0C18.5 15.3 12 21 12 21Z"/><circle cx="12" cy="10.5" r="2.2"/>'), DOWN = SVG('<path d="m7 10 5 5 5-5"/>');

  let turns = [], nextId = 1, seq = 0, before = null, saidEs = false, listOn = false;
  let last = null; // the crop and the water of the last answer, and its place: what a follow-up at another place goes on with
  let halt = ""; // why a reading was stopped, when it was not for a newer question
  let running = 0, touched = 0; // a topic is at work on the controls; the reader's last own touch outside the box
  const READ = 800; // the letters of a question that are read, as js/askparse.js reads them
  let kept = null; // the plan before the box changed it: { k: keepPlan(), tok, item: the answer that offers the way back }
  const box = A.box(), body = $("#askBody", box);
  box.insertAdjacentHTML("beforeend", `<form class="ask-f" id="askForm" autocomplete="off"><input id="askInput" type="text" enterkeyhint="send" placeholder="Type a question" aria-label="Your question"><button type="submit" class="btn primary">Ask</button></form><div class="vh" id="askSay" role="status" aria-live="polite" aria-atomic="true"></div>`);
  $(".ask-hx", box).innerHTML = '<button type="button" class="link" data-ask="clear" hidden>Clear</button>';
  body.tabIndex = -1;
  const input = $("#askInput"), phone = A.phone, isOpen = () => !box.hidden;

  /* ---------- what the app has on show ---------- */
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  const plan = () => { try { return FP().plan ? FP().plan() : null; } catch (e) { return null; } };
  // the place's own list of crops, as its Field plan gives it; else the app's twelve by their plain names
  const CROPS = { cotton: "Cotton", corn: "Corn", sorghum: "Sorghum", wheat: "Wheat", wheat_spring: "Spring wheat", soybean: "Soybean", peanut: "Peanut", rice: "Rice", sunflower: "Sunflower", potato: "Potato", alfalfa: "Alfalfa", bermuda: "Bermudagrass hay" };
  function cropGroups() {
    const sel = document.querySelector('#fpChoose select[data-fp="crop"]');
    const g = sel ? [...sel.querySelectorAll("optgroup")].map(o => ({ title: o.label, crops: [...o.children].map(x => ({ k: x.value, name: x.textContent.trim() })) })).filter(x => x.crops.length) : [];
    return g.length ? g : [{ title: "Crops", crops: Object.entries(CROPS).map(([k, n]) => ({ k, name: n })) }];
  }
  const cropName = k => { const c = cropGroups().flatMap(g => g.crops).find(x => x.k === k); return c ? c.name.replace(/\s*\(.*\)$/, "") : CROPS[k] || String(k); };
  const placeNow = () => (!st.site ? "" : (st.place || `${st.site.lat.toFixed(3)}, ${st.site.lon.toFixed(3)}`).replace(/, [^,]+ County$/, ""));
  const covers = () => (A.live.length < 48 ? A.live.map(c => A.stateNames[c]).join(", ") : "the 48 contiguous states");
  const beyond = x => (A.live.length < 48 ? `This app covers ${covers()} only, not ${x}.` : `${x} is outside ${covers()}.`);

  /* ---------- the choices, in words ---------- */
  const MON = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const WATER = { dryland: "Dryland", irrigated: "Irrigated", flooded: "Flooded" };
  const SYS = { pivot: "Pivot", drip: "Drip", furrow: "Furrow" };
  const GOAL = { bale: "bales/ac", bu: "bu/ac", lb: "lb/ac", cwt: "cwt/ac", ton: "tons/ac", "kg/ha": "kg/ha", "t/ha": "t/ha" };
  // the units a goal can be typed in, by crop: words only, the topic turns them into the plan's own unit
  const UNITS = { cotton: ["bale", "lb"], sorghum: ["bu", "lb", "cwt"], rice: ["lb", "cwt", "bu"], potato: ["cwt"], alfalfa: ["ton"], bermuda: ["ton"], peanut: ["lb"], sunflower: ["lb"] };
  const unitWord = (u, v) => { const w = GOAL[u] || String(u || ""); return +v === 1 ? w.replace(/^bales/, "bale").replace(/^tons/, "ton") : w; };
  const KIND = { place: "Place", crop: "Crop", water: "Water", sys: "System", goal: "Yield goal", date: "Planting date", period: "Period", term: "Word" };
  function words(kind, x) {
    const v = x && x.v;
    if (v === null || v === undefined || v === "") return "";
    if (x.txt) return kind === "goal" ? `Goal ${x.txt}` : kind === "date" ? `Planted ${x.txt}` : cap(String(x.txt)); // the words of its card
    if (kind === "crop") return cropName(v);
    if (kind === "water") return WATER[v] || cap(String(v));
    if (kind === "sys") return SYS[v] || sysName(v);
    if (kind === "goal") { if (typeof v === "object") return `Goal ${v.v} ${unitWord(v.unit, v.v)}`; return x.unit ? `Goal ${v} ${unitWord(x.unit, v)}` : `Goal ${v}`; }
    if (kind === "date") return typeof v === "object" ? `Planted ${v.d ? `${v.d} ` : ""}${MON[v.m] || ""}` : `Planted ${v}`;
    if (kind === "period") return typeof v !== "object" ? String(v) : v.txt && (!(v.days || v.year || v.from) || v.m !== undefined || v.a || v.season) ? cap(v.txt) : v.days ? `Last ${v.days} days` : v.year ? String(v.year) : v.from ? `${v.from} to ${v.to}` : "";
    return typeof v === "object" ? v.txt || "" : String(v);
  }
  const sysOpts = () => { const s = document.querySelector('#fpChoose select[data-fp="sys"]'); return s ? [...s.options].map(o => [o.value, o.textContent.trim()]) : []; };
  const sysName = k => (sysOpts().find(o => o[0] === k) || [0, cap(String(k))])[1];

  /* ---------- drawing ---------- */
  const link = (act, text, more = "") => `<button type="button" class="link" data-ask="${act}"${more}>${text}</button>`;
  const opt = (act, text, more = "") => `<button type="button" class="ask-o" data-ask="${act}"${more}>${esc(text)}</button>`;
  function chip(kind, text, from, on) {
    const own = from === "plan", why = own ? (kind === "place" ? "the place on show" : "the plan's own") : from === "before" ? "from the question before" : "from your question";
    return `<button type="button" class="ask-c${own ? "" : " on"}" data-ask="pick" data-k="${kind}" aria-expanded="${on}" title="${esc(cap(why))}. Change it" aria-label="${esc(`${KIND[kind]}: ${text}, ${why}. Change it`)}">${kind === "place" ? PIN : ""}<span>${esc(text)}</span>${DOWN}</button>`;
  }
  const ORDER = ["crop", "water", "sys", "goal", "date", "period", "term"];
  function chips(turn, it) {
    const used = (it.a && it.a.used) || {}, t = T()[it.key] || {}, out = [];
    if (st.site && (has(t.needs, "place") || used.place)) out.push(chip("place", placeName(turn), turn.named ? (has(turn.p.carried, "place") ? "before" : "asked") : "plan", it.pick === "place"));
    ORDER.forEach(k => { const x = used[k], w = words(k, x); if (w) out.push(chip(k, w, x.from, it.pick === k)); });
    return out.length ? `<div class="ask-cs" role="group" aria-label="What I read">${out.join("")}</div>` : "";
  }
  const placeName = turn => (turn.spot && turn.spot.tok !== st.token ? turn.spot.name : placeNow()) || "This place";
  const options = (list, on) => list.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(on) ? " selected" : ""}>${esc(t)}</option>`).join("");
  const where = lead => `<div class="ask-w">${lead ? `<p class="ask-lead">${lead}</p>` : ""}<input type="text" class="ask-i" data-ask-place placeholder="Town, county or ZIP code" aria-label="Town, county or ZIP code" autocomplete="off" enterkeyhint="go"><div class="ask-hits" aria-label="Places found"></div><button type="button" class="ask-o" data-ask="locate">Use my location</button></div>`;
  // the short list a chip opens, under the chips
  function picker(it) {
    const k = it.pick, used = (it.a && it.a.used) || {}, now = used[k] && used[k].v;
    if (!k) return "";
    const val = (v, t, on) => `<button type="button" class="ask-o${on ? " on" : ""}" data-ask="set" data-v="${esc(v)}"${on ? ' aria-pressed="true"' : ""}>${esc(t)}</button>`;
    const use = '<button type="button" class="btn small" data-ask="use">Use</button>';
    let h = "";
    if (k === "place") h = where("");
    else if (k === "crop") h = cropGroups().map((g, i, all) => `${all.length > 1 ? `<p class="ask-ct">${esc(g.title)}</p>` : ""}<div class="ask-os">${g.crops.map(c => val(c.k, c.name.replace(/\s*\(.*\)$/, ""), c.k === now)).join("")}</div>`).join("");
    else if (k === "water") h = `<div class="ask-os">${val("dryland", "Dryland", now === "dryland")}${val("irrigated", "Irrigated", now === "irrigated")}</div>`;
    else if (k === "sys") { const o = sysOpts(), l = o.length ? o : Object.entries(SYS); h = `<div class="ask-os">${l.map(([v, t]) => val(v, t, v === now)).join("")}</div>`; }
    else if (k === "goal") {
      const g = now && typeof now === "object" ? now : { v: now, unit: used.goal && used.goal.unit }, c = (used.crop && used.crop.v) || (plan() || {}).crop, us = UNITS[c] || ["bu"];
      const on = us.find(u => u === g.unit || GOAL[u] === g.unit) || us[0];
      h = `<div class="ask-r"><input type="text" class="ask-i" inputmode="decimal" data-ask-v aria-label="Yield goal" placeholder="Yield goal" value="${esc(g.v ?? "")}">${us.length > 1 ? `<select class="ask-i" data-ask-u aria-label="Unit">${options(us.map(u => [u, GOAL[u]]), on)}</select>` : `<span data-ask-u="${us[0]}">${GOAL[us[0]]}</span>`}${use}</div>${used.goal && used.goal.from !== "plan" ? `<div class="ask-os">${val("", "The plan's own goal")}</div>` : ""}`;
    } else if (k === "date") {
      const d = now && typeof now === "object" ? now : { m: 4, d: 1 };
      h = `<div class="ask-r"><select class="ask-i" data-ask-m aria-label="Month">${options(MON.map((m, i) => [i, m]), d.m)}</select><select class="ask-i" data-ask-d aria-label="Day">${options(Array.from({ length: 31 }, (_, i) => [i + 1, i + 1]), d.d)}</select>${use}</div>`;
    } else if (k === "period") h = `<div class="ask-os">${[30, 90, 365].map(n => val(`d${n}`, `Last ${n} days`, !!now && now.days === n)).join("")}</div><div class="ask-r"><input type="text" class="ask-i" inputmode="numeric" maxlength="4" data-ask-v aria-label="A year" placeholder="A year">${use}</div>`;
    else h = `<div class="ask-r"><input type="text" class="ask-i" data-ask-v aria-label="Word" placeholder="Another word">${use}</div>`;
    return `<div class="ask-p" role="group" aria-label="${esc(KIND[k])}">${h}</div>`;
  }
  const partsHTML = parts => (Array.isArray(parts) ? parts : [parts]).map(x => (x && typeof x === "object" ? `<b>${esc(x.b ?? "")}</b>` : esc(x ?? ""))).join("");
  const partsText = parts => (Array.isArray(parts) ? parts : [parts]).map(x => (x && typeof x === "object" ? x.b ?? "" : x ?? "")).join("").replace(/\s+/g, " ").trim();
  // other things the question could have been about: those the parser thought of, then those of the same kind
  function others(turn, it, n) {
    const all = Object.keys(T()).filter(k => !/^(no\.|unclear)/.test(k)), kin = String(it.key).split(".")[0], out = [];
    const add = k => { if (T()[k] && !/^(no\.|unclear)/.test(k) && k !== it.key && !out.includes(k) && !turn.items.some(x => x.key === k)) out.push(k); };
    (turn.p.near || []).forEach(add); (turn.p.topics || []).forEach(add);
    const i = all.indexOf(it.key), near = all.filter(k => k.split(".")[0] === kin).sort((a, b) => Math.abs(all.indexOf(a) - i) - Math.abs(all.indexOf(b) - i));
    near.forEach(add);
    return out.slice(0, n);
  }
  /* the AI helper: offered under a question the script does not understand, and under Not right?. at: the card it stands in,
     "mean" or the answer's number. turn.helped: the answers are from its reading; turn.noHelp: it has been asked, or there is
     no more to ask it today */
  const LETTERS = /\p{L}.*\p{L}.*\p{L}/u, tooLong = turn => turn.cut || turn.q.length > 500; // the letters it takes
  const helpFits = turn => !!HELPER && !turn.helped && !turn.noHelp && !tooLong(turn) && LETTERS.test(turn.q);
  function helpHTML(turn, at) {
    const said = turn.helpSaid && turn.helpAt === at ? `<p class="ask-n ask-hs">${esc(turn.helpSaid)}</p>` : "";
    if (HELPER && tooLong(turn) && !turn.helped) return turn.cut ? "" : '<p class="ask-n">Too long for the AI helper: 500 letters at most.</p>';
    if (!helpFits(turn)) return said;
    if (turn.offer !== at && (at !== "mean" || helpWord())) return `${said}<p class="ask-n">${link("help", said ? "Ask it again" : "Ask the AI helper")}</p>`;
    if (!turn.offerAt) turn.offerAt = Date.now();
    return `<div class="ask-help" role="group" aria-labelledby="askHelp${turn.id}" tabindex="-1"><p class="ask-n" id="askHelp${turn.id}">An AI at Cloudflare can read your question. Only the words you typed are sent. Later questions the app has no answer for go there too, until you stop it. The app still works out every number.</p><div class="ask-os">${opt("send", "Yes, send it")}${opt("nosend", "No")}</div></div>`;
  }
  // words no list of the app knows, as they were typed: said first, before what the question could have meant
  const strangeOf = turn => ((turn.p && turn.p.unknown) || []).map(w => { const i = turn.q.toLowerCase().indexOf(w); return i < 0 ? w : turn.q.slice(i, i + w.length); });
  const PUTS = /\b(?:spray\w*|appl\w+|put(?! (?:in|up)\b)|rate|use|mix|treat\w*|oz|ounces?|pints?|quarts?|gallons?|aplic\w+|ech\w+|pong\w+|dosis)\b/i;
  function unknownOf(turn) {
    const L = strangeOf(turn).slice(0, 2).map(w => `"${w}"`);
    return !L.length ? "" : `I do not know ${L.join(" or ")}.${PUTS.test(turn.q) && !/nitr|phosph|potas|sul(?:f|ph)|zinc|\blime\b|fertili|manure|abono|water|irrig/i.test(turn.q) ? " The app has no pesticide products." : ""}`;
  }
  const NOKEEP = "Could not be kept: this browser blocks storage.";
  const keepLine = turn => (turn.keptNow === false ? `<div class="ask-k"><p class="ask-n">${NOKEEP}</p></div>` : turn.keptNow ? `<div class="ask-k">${link("list", `See the list (${kepts().length})`)}<p class="ask-n">Kept on this device.</p></div>` : `<div class="ask-k">${link("keep", "Keep this question")}<p class="ask-n">On this device, to copy and send on.</p></div>`);
  /* an answer is a line of talk: the sentence, one short remark, where it is from, and one button that opens its card. What was
     read of the question, the other remarks and the ways to put it right open with Not right? */
  function said2(a) {
    const N = (a.notes || []).filter(Boolean), show = [];
    let n = 0;
    for (const x of N) { if (show.length && (show.length > 1 || n + x.length > 150)) break; show.push(x); n += x.length; }
    return { show, rest: N.slice(show.length) };
  }
  function wrongHTML(turn, it, i) {
    if (!it.wrong) return "";
    const t = T()[it.key] || {}, used = (it.a && it.a.used) || {}, more = (t.uses || []).filter(k => KIND[k] && !words(k, used[k]) && !(k === "sys" && used.water && used.water.v === "dryland")), o = others(turn, it, 4), c = it.state === "fail" ? "" : chips(turn, it), rest = it.a ? said2(it.a).rest : [];
    return `<div class="ask-x">${c ? `<p class="ask-n">I read it as ${esc(low1(nameOf(it.key)))}, with these. Tap one to change it.</p>${c}${picker(it)}` : ""}${more.length && !(it.a && it.a.none) ? `<div class="ask-os">${more.map(k => opt("pick", `+ ${KIND[k]}`, ` data-k="${k}"`)).join("")}</div>${c ? "" : picker(it)}` : ""}${o.length ? `<p class="ask-n">Or did you mean:</p><div class="ask-os">${o.map(k => opt("topic", nameOf(k), ` data-k="${esc(k)}"`)).join("")}</div>` : ""}${rest.length ? `<p class="ask-n">${rest.map(esc).join(" ")}</p>` : ""}${helpHTML(turn, i)}${keepLine(turn)}</div>`;
  }
  const low1 = s => (/^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
  function itemHTML(turn, it, i) {
    if (it.state === "none") return ""; // not begun: the place is still asked for
    const back = kept && kept.item === it ? `<p class="ask-n ask-back">Your plan now shows ${esc(planWords((it.a && it.a.used) || {}))}. ${link("back", "Put it back")}</p>` : it.said ? `<p class="ask-n ask-back">${esc(it.said)}</p>` : "";
    const wrong = it.key === "help.hello" ? "" : link("wrong", "Not right?", ` aria-expanded="${!!it.wrong}"`);
    let h;
    if (it.state === "wait") h = `<p class="ask-wait"><i aria-hidden="true"></i><span>${esc(it.wait || "Reading the app's numbers…")}</span></p>`;
    else if (it.state === "stop") h = `<p class="ask-n">${esc(it.why || "Stopped.")} ${link("again", "Ask it again")}</p>${back}`;
    else if (it.state === "fail") h = `<p class="ask-a">This could not be read just now. Try again in a few minutes.</p>${back}<div class="ask-act">${link("again", "Try again")}${wrong}</div>${wrongHTML(turn, it, i)}`;
    else {
      const a = it.a || {}, S2 = said2(a), at = st.site && has((T()[it.key] || {}).needs, "place") && !a.none ? placeName(turn) : "", src = [at, a.src, a.when].filter(Boolean).map(esc).join(" · ");
      const go = a.failed ? link("again", "Try again") : a.act ? `<button type="button" class="ask-go" data-ask="act">${esc(a.act.name)} →</button>` : a.card ? `<button type="button" class="ask-go" data-ask="card" aria-label="${esc(`Open the card: ${nameOf(it.key)}`)}">${esc(nameOf(it.key))} →</button>` : "";
      h = `<p class="ask-a">${partsHTML(a.parts || [])}</p>`
        + (S2.show.length ? `<p class="ask-n">${S2.show.map(esc).join(" ")}</p>` : "")
        + (a.first ? `<p class="ask-n">${/first estimate/i.test((a.notes || []).join(" ")) ? "" : "A first estimate: a better one is still being read. "}${link("again", "Read it again")}</p>` : "")
        + (src ? `<p class="ask-src">${src}</p>` : "")
        + back
        + `${go || wrong ? `<div class="ask-act">${go}${wrong}</div>` : ""}${it.key === "no.other" && !it.wrong && !(it.p && it.p.harm) ? helpHTML(turn, i) : ""}${wrongHTML(turn, it, i)}`;
    }
    return `<div class="ask-card" data-i="${i}">${h}</div>`;
  }
  // "cotton, irrigated, 2 bales/ac, planted 5 May": the crop and the water, and what the question changed besides
  const planWords = u => [u.crop && words("crop", u.crop), u.water && words("water", u.water), ...["sys", "goal", "date"].map(k => u[k] && u[k].from !== "plan" && words(k, u[k]).replace(/^Goal /, ""))].filter(Boolean).map((w, i) => (i || !/^[A-Z]/.test(w) ? w.replace(/^./, c => c.toLowerCase()) : w.toLowerCase())).join(", ") || plan() && planWords({ crop: { v: plan().crop, txt: plan().name }, water: { v: plan().water } }) || "other choices";
  // the numbers of the question that no answer used; an answer names those it did (took: "32-0-0")
  const unusedOf = turn => { const took = turn.items.flatMap(it => (it.a && it.a.took) || []); return ((turn.p && turn.p.unused) || []).filter(x => !took.includes(x)); };
  // what the question asked besides, each a button: the topics or crops over three, a second question in its own words (q), and a second place
  const restName = (turn, x) => { if (x.q) return cap(x.q); const c = x.set && x.set.crop ? `${x.set.water ? `${x.set.water} ` : ""}${x.set.water ? cropName(x.set.crop).toLowerCase() : cropName(x.set.crop)}` : x.set && x.set.water ? x.set.water : ""; return cap(!c ? nameOf(x.key) : turn.items.every(it => it.key === x.key) && turn.rest.every(r => r.q || r.key === x.key) ? c : `${nameOf(x.key)}, ${c.toLowerCase()}`); };
  const restNames = turn => (turn.rest || []).map(x => restName(turn, x)).concat(turn.two ? [turn.two.title] : []);
  function turnHTML(turn) {
    const notes = [];
    if (turn.others && turn.others.length && turn.named) notes.push(`<div class="ask-alt"><p class="ask-n">${esc(turn.named)}. Another one?</p><div class="ask-os">${turn.others.map((r, i) => opt("alt", r.title, ` data-n="${i}"`)).join("")}</div></div>`);
    const left = turn.items.length ? unusedOf(turn) : [];
    if (left.length) notes.push(`<p class="ask-n">I did not use: ${esc(left.join(", "))}.</p>`);
    if (turn.items.length && turn.ask !== "read" && restNames(turn).length) notes.push(`<div class="ask-alt"><p class="ask-n">Also in your question:</p><div class="ask-os">${(turn.rest || []).map((x, i) => opt("rest", restName(turn, x), ` data-n="${i}"`)).join("")}${turn.two ? opt("two", turn.two.title) : ""}</div></div>`);
    let mid = "";
    if (turn.ask === "read") mid = `<div class="ask-card"><p class="ask-wait"><i aria-hidden="true"></i><span>${esc(turn.wait || "Reading your question…")}</span></p></div>`;
    else if (turn.ask === "where") mid = `<div class="ask-card">${where(`${turn.lead ? `${esc(turn.lead)} ` : ""}Tap the map, or type a place.`)}</div>`;
    else if (turn.ask === "say") mid = `<div class="ask-card"><p class="ask-a">${esc(turn.lead)}</p>${where("")}</div>`;
    else if (turn.ask === "old") mid = `<div class="ask-card"><p class="ask-n">${turn.lead ? `${esc(turn.lead)} ` : ""}${link("reask", "Ask it again")}</p></div>`;
    else if (turn.ask === "mean") {
      const n = nearOf(turn), un = turn.cut ? "" : unknownOf(turn);
      mid = `<div class="ask-card"><p class="ask-a">${esc(turn.cut ? `${CUT} ` : un ? `${un} ` : "")}${n.length ? "Did you mean:" : turn.cut ? "Try a shorter question." : `${un ? "" : "I did not understand that. "}Try other words, or one of these:`}</p><div class="ask-os">${n.length ? n.map(k => opt("mean", nameOf(k), ` data-k="${esc(k)}"`)).join("") : examples().slice(0, 3).map(q => opt("ex", q)).join("")}</div>${turn.cut && n.length ? '<p class="ask-n">Or ask a shorter question.</p>' : n.length === 1 ? '<p class="ask-n">Or try other words.</p>' : ""}${helpHTML(turn, "mean")}${keepLine(turn)}</div>`;
    } else if (turn.ask === "either") mid = `<div class="ask-card"><p class="ask-a">${esc(EITHER[turn.either.kind])}</p><div class="ask-os">${turn.either.list.map((v, i) => opt("either", eitherName(turn.either.kind, v), ` data-n="${i}"`)).join("")}</div></div>`;
    return `<h3 class="ask-q"><span>${esc(turn.q)}${turn.cut ? "…" : ""}</span></h3>${turn.es ? '<p class="ask-n" lang="es">Entiendo preguntas en español, pero las respuestas están en inglés.</p>' : ""}${mid}${turn.items.map((it, i) => itemHTML(turn, it, i)).join("")}${notes.join("")}${turn.helped && turn.items.length && !mid ? `<p class="ask-n">The AI helper read this question. ${helpWord() === "yes" ? link("nohelp", "Stop using it") : "It is off now."}</p>` : ""}`;
  }
  const CUT = "Only the first part of your question was read.", nearOf = turn => (turn.p.near || []).filter(k => own(T(), k) && k !== "unclear").slice(0, 4);
  /* two values where one is needed ("40 to 50 bushels", "hay"): the reader picks, before anything is set */
  const EITHER = { goal: "Which yield goal?", water: "Dryland or irrigated?", crop: "Which crop?" };
  const eitherName = (kind, v) => (kind === "goal" ? `${v.v} ${unitWord(v.unit, v.v)}` : kind === "crop" ? cropName(v) : WATER[v] || String(v));
  const elOf = turn => body.querySelector(`[data-turn="${turn.id}"]`);
  /* a turn drawn again; the focus stays where it was in it, or goes to focus, a selector in the turn */
  function draw(turn, focus) {
    const el = elOf(turn);
    if (!el) return;
    const f = document.activeElement, inEl = el.contains(f), mark = inEl && f.dataset ? [f.dataset.ask, f.dataset.k, f.dataset.v, (f.closest("[data-i]") || { dataset: {} }).dataset.i] : null;
    const typed = inEl && f.matches && f.matches("input") ? { v: f.value, place: f.hasAttribute("data-ask-place") } : null;
    el.innerHTML = turnHTML(turn);
    let to = focus && el.querySelector(focus);
    if (!to && mark && !focus) {
      if (typed) { to = el.querySelector(typed.place ? "[data-ask-place]" : "[data-ask-v]"); if (to) to.value = typed.v; }
      else to = [...el.querySelectorAll("[data-ask]")].find(x => x.dataset.ask === mark[0] && x.dataset.k === mark[1] && x.dataset.v === mark[2] && (x.closest("[data-i]") || { dataset: {} }).dataset.i === mark[3]);
    }
    if (to) to.focus({ preventScroll: true }); else if (inEl || focus) refocus();
  }
  // the newest question at the top of what is seen when its answer is long, else the end of it
  function toTurn(turn) {
    const el = elOf(turn);
    if (el) body.scrollTop = Math.min(el.offsetTop - 6, body.scrollHeight - body.clientHeight);
  }
  // the part of a turn just drawn (a list opened, an answer changed), brought into view with the least movement
  function inView(el) {
    if (!el) return;
    const b = body.getBoundingClientRect(), r = el.getBoundingClientRect();
    if (r.bottom > b.bottom - 6) body.scrollTop += Math.min(r.bottom - b.bottom + 8, r.top - b.top - 6);
    else if (r.top < b.top) body.scrollTop -= b.top - r.top + 6;
  }
  let sayTimer = 0;
  // read out once by a screen reader; emptied first, so that the same words are read again
  function say(text) { const s = $("#askSay"); clearTimeout(sayTimer); s.textContent = ""; sayTimer = setTimeout(() => { s.textContent = text; }, 150); }

  /* ---------- the start: what it is, and questions that fit the place, the theme and the crop on show ---------- */
  function examples() {
    const p = plan(), sel = document.querySelector('#fpChoose select[data-fp="crop"]'), c = (p && p.crop ? cropName(p.crop) : sel && sel.value ? cropName(sel.value) : "corn").toLowerCase();
    const w = p && p.water === "irrigated" ? "irrigated " : p && p.water === "dryland" ? "dryland " : "";
    const by = {
      fieldplan: [`How much nitrogen for ${w}${c}?`, `When can I plant ${c}?`, `How much water does ${c} need?`, "When is the last spring freeze?"],
      soilmaps: ["What soil is this?", "What is the soil pH?", "Is this soil salty?", "How much water can the soil hold?"],
      erosion: ["How easily does this soil blow?", "Which months are the windiest?", "Which way does the wind blow?", "How do I stop wind erosion?"],
      drought: ["Is it in drought here?", "How much rain in the last 30 days?", "Will it rain this week?", "Was there drought in 2011?"],
    };
    const keys = Object.keys(by), on = keys.includes(st.theme) ? st.theme : keys[0], rest = keys.filter(k => k !== on);
    return [...by[on], by[rest[0]][0], by[rest[1]][0]];
  }
  const kepts = () => { try { const a = JSON.parse(localStorage.getItem(KEPT) || "[]"); return Array.isArray(a) ? a.filter(x => x && typeof x.q === "string") : []; } catch (e) { return []; } };
  const keepList = a => { try { if (a.length) localStorage.setItem(KEPT, JSON.stringify(a.slice(-100))); else localStorage.removeItem(KEPT); return true; } catch (e) { return false; } };
  function listHTML() {
    const a = kepts();
    return `<div class="ask-card"><h3 class="ask-lt" tabindex="-1">Questions you kept</h3>${a.length ? `<ul class="ask-l">${a.map(x => `<li>${esc(x.q)}</li>`).join("")}</ul>` : '<p class="ask-n">None.</p>'}<p class="ask-n">On this device only.</p><div class="ask-act">${a.length ? link("copy", "Copy all") + link("wipe", "Clear the list") : ""}${link("unlist", "Close the list")}</div></div>`;
  }
  function drawAll() {
    $('[data-ask="clear"]', box).hidden = !turns.length || listOn;
    if (listOn) { body.innerHTML = listHTML(); body.scrollTop = 0; return; }
    if (turns.length) { body.innerHTML = turns.map(t => `<section class="ask-t" data-turn="${t.id}">${turnHTML(t)}</section>`).join(""); return; }
    const n = kepts().length;
    body.innerHTML = `<p class="ask-lead">Ask about ${st.site ? "this place" : "a place"}. Answers come from this app's own numbers, not from an AI.</p><div class="ask-ex" role="group" aria-label="Questions to try">${examples().map(q => `<button type="button" data-ask="ex">${esc(q)}</button>`).join("")}</div>${n ? `<p class="ask-n">${link("list", `Questions you kept (${n})`)}</p>` : ""}`;
    body.scrollTop = 0;
  }
  // the examples follow the theme chosen while they are on show
  new MutationObserver(() => { if (isOpen() && !turns.length && !listOn) drawAll(); }).observe($("#themeBar"), { childList: true });

  /* ---------- going to a place ---------- */
  const km = (a, b) => Math.hypot((a.lat - b.lat) * 111.2, (a.lon - b.lon) * 111.2 * Math.cos((a.lat * Math.PI) / 180));
  const plainName = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  /* the open point is already there: in the county named, or within 8 km of the town named, so that a field near Lubbock is
     not left for the middle of the town */
  function isHere(r) {
    if (!st.site) return false;
    if (r.coords) return km(st.site, r) < 0.05; // a point typed is that point
    if (/ County,| Parish,/.test(r.title || "")) return !!r.st && !!st.siteState && st.siteState.code === r.st && plainName(st.place).includes(plainName(r.title.replace(/,.*$/, "")));
    return km(st.site, r) < 8;
  }
  // a row of the finder, or a point typed, opened as the app's own search does; false when it could not be (a message says why)
  async function goTo(r) {
    const tok = st.token;
    if (r.coords) { if (await A.ensureState(r.lat, r.lon)) A.selectSite(r.lat, r.lon, { zoom: 14 }); } else await A.goToResult(r);
    return st.token !== tok;
  }
  const row = h => (h.title ? h : { ...A.placeItem(h), st: h.st });
  // the places typed in a place box: the app's own lists, no server asked
  async function lookup(text) {
    const t = text.trim();
    if (t.length < 2) return [];
    const c = U.parseCoords(t);
    if (c) return [{ title: `${c.lat.toFixed(4)}, ${c.lon.toFixed(4)}`, sub: "Coordinates", lat: c.lat, lon: c.lon, coords: true }];
    const z = WG.places.zipOf(t);
    if (z) return z.length < 3 ? [] : (await WG.places.zips(z, A.v, 5)).map(x => ({ ...A.zipItem(x), st: x.st }));
    await WG.places.load(A.v);
    return A.findPlaces(t, 6);
  }
  /* The place of a turn: "ok" once it is open, "ask" when the box has to ask (turn.ask and its words are set), "stop" when a
     newer question came. turn.at: the row the reader picked; else the one the question names; else the place on show. */
  async function toPlace(turn, my) {
    // lost: a place that was not found, or not opened yet, stays with the questions after it, until another one is named or tapped
    const p = turn.p, pl = has(p.carried, "place") && st.site && !(p.place && p.place.lost) ? null : p.place, old = () => my !== seq;
    const asks = (kind, lead) => { turn.ask = kind; turn.lead = lead; return "ask"; };
    let r = turn.at;
    if (!r && turn.spot) { // asked again from an older answer: back to its place
      if (st.site && km(st.site, turn.spot) < 0.01) return "ok";
      r = { coords: true, ...turn.spot };
      const tok = st.token;
      if (await A.ensureState(r.lat, r.lon)) A.selectSite(r.lat, r.lon, { zoom: 13, place: r.name });
      return old() ? "stop" : st.token !== tok ? "ok" : asks("where", "That place could not be opened.");
    }
    const out = x => { turn.out = x; return asks("say", beyond(x)); }; // outside the states of the app
    if (!r && p.noPlace) return out(p.noPlace);
    if (!r && pl) {
      let hits = [];
      if (pl.kind === "coords") hits = [{ title: `${pl.lat}, ${pl.lon}`, lat: pl.lat, lon: pl.lon, coords: true }];
      else if (pl.kind === "zip") hits = (await WG.places.zips(String(pl.txt).match(/\d{5}/)[0], A.v, 1).catch(() => [])).filter(x => x.exact).map(x => ({ ...A.zipItem(x), st: x.st }));
      else hits = (pl.hits || []).map(row);
      if (old()) return "stop";
      const can = hits.filter(h => !h.later);
      if (!can.length) {
        if (hits.length) return out(hits[0].title);
        const s = pl.st && A.stateNames[pl.st];
        if (pl.state && st.site && st.siteState && st.siteState.code === pl.st) return "ok"; // "in Texas", asked at a place in Texas
        if (pl.state && s && !A.live.includes(pl.st)) return out(s);
        pl.lost = true;
        return asks("where", pl.state && s ? `Where in ${s}?` : pl.region ? `"${pl.txt}" is more than one place.` : pl.kind === "zip" ? `ZIP code ${pl.txt} is not in the list.` : `I could not find "${pl.txt}".`);
      }
      pl.lost = false;
      r = turn.first = await A.onLand(can[0]);
      if (old()) return "stop";
      const same = h => plainName(h.title.replace(/,.*$/, "").replace(/ (county|parish)$/i, ""));
      turn.others = can.slice(1).filter(h => same(h) === same(r) && (h.st !== r.st || / (County|Parish),/.test(h.title) === / (County|Parish),/.test(r.title))).slice(0, 4); // a town and the county of its name are no two places
      if (isHere(r)) { turn.others = []; r = null; turn.named = placeNow(); }
    }
    if (r) {
      turn.wait = `Opening ${r.title}…`; draw(turn);
      const ok = await goTo(r).catch(() => false);
      if (old()) return "stop";
      if (!ok && !(st.site && km(st.site, r) < 0.05)) return asks("where", r.coords ? `${r.title} is outside ${covers()}, or could not be opened.` : `${r.title} could not be opened.`);
      turn.named = r.coords ? placeNow() : r.title;
      return "ok";
    }
    if (st.site) return "ok";
    if (!turn.items.some(it => has((T()[it.key] || {}).needs, "place"))) return "ok"; // help and meanings need no place
    return asks("where", "Where is it?");
  }
  // a place tapped on the map while the box asks where: the question goes on there
  let lastTok = st.token, lastName = st.place;
  setInterval(() => {
    if (st.place !== lastName) { // a point's own name comes a moment after it is opened
      lastName = st.place;
      if (lastName) turns.forEach(t => { if (t.spot && t.spot.tok === st.token) { t.spot.name = lastName; draw(t); } });
    }
    if (lastTok === st.token) return;
    lastTok = st.token;
    if (kept && kept.tok !== st.token) dropBack(); // another place has its own plan
    if (running || !isOpen()) return;
    const t = turns[turns.length - 1];
    if (t && (t.ask === "where" || t.ask === "say") && st.site) { t.at = null; t.spot = null; t.p = { ...t.p, place: null, noPlace: null }; run(t); }
  }, 500);

  /* ---------- the plan: as it was before the box changed it ---------- */
  const sig = () => { try { const k = FP().keepPlan && FP().keepPlan(); return k ? JSON.stringify(k) : null; } catch (e) { return null; } };
  function keep(k) { // k: as the topic took it, right before its first change
    if (kept && kept.tok === st.token) return;
    try { k = k || (FP().keepPlan ? FP().keepPlan() : null); } catch (e) { k = null; } // no plan yet
    kept = k ? { k, tok: st.token, item: null } : null;
  }
  // the answer that offers the way back: the last one that changed the plan
  function backAt(it, turn) {
    const was = kept.item && turns.find(x => x.items.includes(kept.item));
    kept.item = it;
    if (was && was !== turn) draw(was);
  }
  // the reader changed the plan by hand: the way back would undo that too, so it goes
  let byBox = null; // a box ticked by a script: the change it fires is marked as trusted all the same
  ["click", "change", "input"].forEach(ev => window.addEventListener(ev, e => {
    if (ev === "click" && !e.isTrusted) { byBox = e.target; setTimeout(() => { byBox = null; }, 0); }
    if (!kept || running || !e.isTrusted || e.target === byBox || !e.target.closest || !e.target.closest("#tab-fieldplan")) return;
    const was = sig(), k = kept;
    setTimeout(() => { if (kept === k && !running && sig() !== was) dropBack(); }, 120);
  }, true));
  function dropBack() { const t = kept && kept.item && turns.find(x => x.items.includes(kept.item)); kept = null; if (t) draw(t); }

  /* ---------- running a question ---------- */
  // the theme and tab of a card opened, and its panel drawn for the place on show
  async function openCard(theme, tab) {
    const on = document.querySelector(".tabs button.active");
    if (st.theme !== theme) A.setTheme(theme, tab); else if (tab && !(on && on.dataset.tab === tab)) A.showTab(tab);
    if (!phone() && A.bar()) A.raisePanel(); // beside the window; a phone's results come up with See the card
    const now = (document.querySelector(".tabs button.active") || { dataset: {} }).dataset.tab, id = A.pane(tab || now), el = document.getElementById(`tab-${id}`), t0 = Date.now(), tok = st.token;
    if (!el || !(WG.weather && WG.weather.RENDER[id])) return;
    while (Date.now() - t0 < 8000 && st.token === tok && String(el.dataset.key || "").split("|")[0] !== String(tok)) await sleep(60);
    if (theme !== "fieldplan") return;
    while (Date.now() - t0 < 25000 && st.token === tok && !el.querySelector('#fpChoose select[data-fp="crop"], .wx-retry')) await sleep(80); // the county's crops and the state's rules read first
    if (st.token === tok) keep();
  }
  const limit = (p, ms) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error("no answer in time")), ms); })]).finally(() => clearTimeout(t)); };
  async function runItem(turn, it, my) {
    const t = T()[it.key], tok = st.token;
    const live = () => my === seq && st.token === tok;
    it.state = "wait"; it.wait = ""; it.a = null; it.pick = null; it.wrong = false; it.said = "";
    draw(turn); if (turn === turns[turns.length - 1]) toTurn(turn);
    const slow = setTimeout(() => { if (live() && it.state === "wait") say(it.wait || "Reading the app's numbers"); }, 2500);
    const inBox = box.contains(document.activeElement);
    running++;
    let a = null, bad = null, own = null; // own: the plan right before this answer's first change
    if (st.theme === "fieldplan" && st.site) keep();
    try {
      if (!t || typeof t.run !== "function") throw new Error(`no topic ${it.key}`);
      const ctx = { live, keep: k => { own = own || k; keep(k); }, wait: x => { if (!live()) return; const s = String(x || "").trim(); it.wait = s && `${/^[A-Z]\w+ing /.test(s) ? s : `Reading ${s}`}${/[….]$/.test(s) ? "" : "…"}`; const w = elOf(turn) && elOf(turn).querySelector(`[data-i="${turn.items.indexOf(it)}"] .ask-wait span`); if (w) w.textContent = it.wait; }, open: openCard };
      a = await limit(Promise.resolve(t.run(it.p, ctx)), 120000);
    } catch (e) { bad = e; console.warn("ask", it.key, e); } finally { running--; clearTimeout(slow); }
    if (inBox && isOpen() && !box.contains(document.activeElement)) refocus();
    if (!live()) {
      it.state = "stop"; it.why = my !== seq ? halt || "Another question came first." : "Another place was opened.";
      if (halt && own && own.tok === st.token && sig() !== JSON.stringify(own)) { try { FP().putBack(own); } catch (e) { console.warn("ask", e); } if (kept && !kept.item) kept = null; } // closed half way: the plan as it was
      else if (kept && kept.tok === st.token && !kept.item && sig() !== JSON.stringify(kept.k)) backAt(it, turn); // left half way, with a choice already set
      draw(turn);
      return false;
    }
    if (bad || !a) { it.state = "fail"; if (kept && !kept.item) { if (kept.tok === st.token && sig() !== JSON.stringify(kept.k)) backAt(it, turn); else kept = null; } draw(turn); return true; }
    it.a = a; it.state = "done"; it.sig = sig();
    if (a.changed && kept) backAt(it, turn); else if (kept && !kept.item) kept = null;
    draw(turn);
    return true;
  }
  async function run(turn, only) {
    const my = ++seq;
    halt = "";
    turns.forEach(t => { if (t !== turn && t.ask === "read") { t.ask = null; t.items = t.items.length ? t.items : []; } });
    turn.ask = "read"; turn.wait = "";
    const items = only ? [only] : turn.items;
    if (only) turn.ask = null; else { items.forEach(it => { it.state = "none"; }); draw(turn); }
    const at = await toPlace(turn, my);
    if (at === "stop" || my !== seq) { turn.items.filter(it => items.includes(it)).forEach(it => { it.state = "stop"; it.why = halt || "Another question came first."; }); if (turn.ask === "read") turn.ask = null; draw(turn); return; }
    if (at === "ask") {
      turn.items.forEach(it => { it.state = "none"; });
      draw(turn, phone() ? "" : "[data-ask-place]");
      if (turn === turns[turns.length - 1]) toTurn(turn); else inView(elOf(turn));
      say(turn.ask === "say" ? turn.lead : `${turn.lead || "Where is it?"} Type a town, a county or a ZIP code.`);
      // "in Lubbock" typed as the next question goes on with this one; "and phosphorus" stays with its place, outside or not found
      const keys = turn.items.map(it => it.key), away = turn.ask === "say" && turn.out;
      if (!only) before = away ? { ...turn.p, topics: ["no.place"], was: keys, place: null, noPlace: away } : { ...turn.p, topics: keys, place: turn.p.place && turn.p.place.lost ? turn.p.place : null, noPlace: null };
      return;
    }
    turn.ask = null; turn.at = null;
    if (st.site) turn.spot = { lat: st.site.lat, lon: st.site.lon, name: st.place || placeNow(), tok: st.token };
    if (turn.unsure) { // the place is there now, but what was asked of it is not clear yet
      turn.unsure = false; turn.p = { ...turn.p, sure: false, near: turn.p.topics.concat(turn.p.near || []).filter(k => !/^(?:no\.|unclear)/.test(k)), topics: ["unclear"] }; turn.items = []; turn.ask = "mean";
      before = stillOn(null, turn.p); draw(turn); toTurn(turn); say(nearOf(turn).length ? `Did you mean: ${nearOf(turn).map(nameOf).join(", or ")}?` : "What about it? Ask again.");
      return;
    }
    if (turn.follow && last && last.tok !== st.token) items.forEach(it => { it.p = goesOn(it, last, turn.follow.crop); }); // another place has its own plan, which starts dryland
    items.forEach(it => { it.state = "wait"; it.a = null; it.wait = ""; });
    draw(turn);
    const heard = [];
    for (const it of items) {
      if (!(await runItem(turn, it, my))) { items.filter(x => x.state === "wait").forEach(x => { x.state = "stop"; x.why = it.why; }); draw(turn); return; }
      const a = it.a;
      heard.push(it.state === "fail" ? "This could not be read just now." : [partsText(a.parts || []), ...(a.notes || [])].join(" "));
      if (turn === turns[turns.length - 1]) toTurn(turn); else inView(elOf(turn).querySelector(`[data-i="${turn.items.indexOf(it)}"]`));
    }
    before = { ...turn.p, topics: turn.items.map(it => it.key), ...(only ? only.p : {}) };
    const u = items.map(usedOf).filter(Boolean).pop();
    if (u) last = { ...u, tok: st.token };
    const left = unusedOf(turn), more = restNames(turn);
    if (left.length) heard.push(`I did not use: ${left.join(", ")}.`);
    if (kept && items.includes(kept.item)) heard.push(`Your plan now shows ${planWords((kept.item.a && kept.item.a.used) || {})}. Put it back is after the answer.`);
    if (more.length) heard.push(`Also in your question: ${more.join(", ")}.`);
    say(heard.join(" "));
  }
  // the parser's finder: the app's own list of towns and counties; of the towns of one name, the one in the state on show first
  const find = (name, state) => {
    const codes = WG.region.codes(), home = st.site && st.siteState ? st.siteState.code : codes.length === 1 ? codes[0] : "";
    const L = WG.places.find(state ? `${name}, ${state}` : name, { here: new Set(codes), states: usNames, limit: 60 }).map(h => ({ ...h, on: codes.includes(h.st) })), near = h => h.tier === 0 && h.st === home;
    return L.filter(near).concat(L.filter(h => !near(h)));
  };
  const usNames = Object.fromEntries(window.WG_STATES.list.filter(x => x.l48).map(x => [x.c, x.n]));
  function parse(q, was) {
    const crops = cropGroups().flatMap(g => g.crops);
    return WG.askParse.parse(q, { before: was, crops, states: window.WG_STATES.list, find, theme: st.theme });
  }
  // at another place an answer goes on with the crop and the water of the one before (was), wherever those came from
  function goesOn(it, was, crop) {
    const t = T()[it.key] || {}, p = { ...it.p, carried: (it.p.carried || []).slice() }, take = k => { p[k] = was[k]; p.carried.push(k); };
    if (crop && !p.crop && !p.noCrop && has(t.uses, "crop") && CROPS[was.crop]) take("crop");
    if (!p.water && !p.sys && has(t.uses, "water") && /^(dryland|irrigated)$/.test(was.water)) take("water");
    return p;
  }
  const usedOf = it => { const u = (it.a && it.a.used) || {}; return u.crop || u.water ? { crop: u.crop && u.crop.v, water: u.water && u.water.v } : null; };
  /* "and in Amarillo?": a question that is one only after the one before. The parser is asked again without that one:
     what it then does not understand stands on it. crop: no other crop is named */
  function followOf(turn, was) {
    const p = turn.p;
    if (!was || !p.place || has(p.carried, "place") || !has(was.topics, (p.topics || [])[0])) return null;
    const alone = parse(turn.q, null);
    return alone.sure && has(alone.topics, p.topics[0]) ? null : { crop: !alone.crop };
  }
  // the topics past the third ("nitrogen, phosphorus, potash and pH"): each part of the question read by itself
  function moreOf(q, p) {
    if (!p.sure || (p.topics || []).length < 3) return [];
    const out = [];
    q.split(/\s*[,;?]\s*|\s+(?:and|y|plus|also)\s+/i).slice(0, 12).filter(Boolean).forEach(s => { const x = parse(s, null); if (x.sure) x.topics.forEach(k => { if (!/^(?:no\.|help\.|define|unclear)/.test(k) && !has(p.topics, k) && !has(out, k)) out.push(k); }); });
    return out.slice(0, 4);
  }
  // a second place in the question ("in Lubbock and Amarillo"), read with the first one taken out; not one a few miles off
  function secondOf(turn) {
    const a = turn.p.place, f = a && (a.hits || [])[0], at = f && a.txt && !has(turn.p.carried, "place") ? turn.q.indexOf(a.txt) : -1;
    if (at < 0) return null;
    const b = parse(`${turn.q.slice(0, at)}, ${turn.q.slice(at + a.txt.length)}`, null).place, h = b && (b.hits || [])[0];
    return h && !row(h).later && km(f, h) > 40 ? row(h) : null;
  }
  // "40 to 50 bushels": the two ends of a yield goal, where a topic asked for uses one
  const UNIT_AS = { bu: "bu", bushel: "bu", bale: "bale", cwt: "cwt", hundredweight: "cwt", ton: "ton" };
  function eitherOf(p, keys) {
    const uses = k => keys.some(x => has((T()[x] || {}).uses, k)), e = p.either;
    if (e && EITHER[e.kind] && uses(e.kind) && (e.list || []).length > 1) return { kind: e.kind, list: e.list, txt: e.txt };
    if (p.goal || !uses("goal")) return null;
    for (const x of p.unused || []) {
      const m = /^(\d+(?:\.\d+)?)\s*(?:to|-|or|a|o)\s*(\d+(?:\.\d+)?)[\s-]*(bu|bushel|bale|cwt|hundredweight|ton)s?\b/i.exec(x), unit = m && UNIT_AS[m[3].toLowerCase()];
      if (m && +m[1] < +m[2] && (UNITS[p.crop || (plan() || {}).crop] || ["bu"]).includes(unit)) return { kind: "goal", txt: x, list: [m[1], m[2]].map(v => ({ v: +v, unit, txt: `${v} ${unitWord(unit, v)}` })) };
    }
    return null;
  }
  /* the AI helper. What it gives back is a topic of the app's own list and words of the question; the script reads those
     words again, so a number or a place comes from the question or not at all */
  let helpHere = ""; // the reader's word of this visit: it goes before the one kept, which a browser may not let change
  const helpWord = () => { if (helpHere) return helpHere; try { return localStorage.getItem(HELP) || ""; } catch (e) { return ""; } };
  function setHelp(w) {
    helpHere = w;
    try { localStorage.setItem(HELP, w); } catch (e) { try { localStorage.removeItem(HELP); } catch (x) { /* storage off: for this visit */ } }
  }
  async function askHelper(q) {
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), 9000);
    try {
      const r = await fetch(HELPER, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ q }), signal: stop.signal, credentials: "omit", referrerPolicy: "no-referrer" });
      const j = await r.json();
      return r.ok ? { read: j && typeof j.read === "object" ? j.read : null } : { error: r.status === 429 ? "limit" : "down" };
    } catch (e) { return { error: "down" }; } finally { clearTimeout(t); }
  }
  const wordsOf = s => ` ${String(s).toLowerCase().split(/[^\p{L}\p{N}.]+/u).map(w => w.replace(/^\.+(?!\d)|\.+$/g, "")).filter(Boolean).join(" ")} `;
  // the helper's topics with what the script found; what it did not find is read from the words the helper points at
  function helperRead(p, given) {
    const alone = t => { try { return parse(t, null) || {}; } catch (e) { return {}; } }, took = [], left = [];
    // its words count only where they stand in the question, as whole words
    const r = { ...given }, text = String(p.text || ""), asked = wordsOf(text);
    ["goal", "place", "date", "period", "term"].forEach(k => { const w = typeof r[k] === "string" ? wordsOf(r[k]) : ""; if (!w.trim() || !asked.includes(w)) r[k] = null; });
    const q = { ...p, topics: r.topics, sure: true, more: [], near: (p.near || []).filter(k => !has(r.topics, k)) };
    if (/^no\./.test(r.topics[0])) return q;
    // a town the script only guessed ("post" with no "in" before it), which the helper does not read as a place: not gone to
    const pl = q.place, at = pl && pl.txt ? text.toLowerCase().indexOf(String(pl.txt).toLowerCase()) : -1;
    const firm = x => { const i = text.toLowerCase().indexOf(String(x).toLowerCase()); return i > 0 && /\b(?:in|near|at|around|by|outside|from|for|of|en|cerca de)\s+(?:the\s+)?$/i.test(text.slice(0, i)); };
    if (pl && at >= 0 && !has(p.carried, "place") && !/^(?:coords|zip)$/.test(pl.kind) && !/,/.test(pl.txt) && !((pl.hits || [])[0] && String(pl.txt).length > String(pl.hits[0].name).length) && !(r.place && wordsOf(pl.txt).includes(wordsOf(r.place).trim())) && !(firm(pl.txt) && ((pl.hits || []).length || pl.state))) { q.place = null; left.push(pl.txt); }
    if (!q.crop && !q.noCrop && own(CROPS, r.crop)) q.crop = r.crop;
    if (!q.sys && own(SYS, r.sys) && q.water !== "dryland") { q.sys = r.sys; q.water = "irrigated"; }
    if (!q.water && own(WATER, r.water)) q.water = r.water;
    const c = q.crop ? cropName(q.crop) : "", goal = !q.goal && !q.either && r.goal && alone(`nitrogen for ${r.goal} ${c}`).goal, date = !q.date && r.date && alone(`${c || "corn"} planted ${r.date}`).date, period = !q.period && r.period && alone(`how much rain ${r.period}`).period;
    if (goal) { q.goal = goal; took.push(r.goal); }
    if (date) { q.date = date; took.push(r.date); }
    if (period) { q.period = period; took.push(r.period); }
    if (!q.place && !q.noPlace && r.place) { const w = alone(`normal rain in ${r.place}`); if (w.place && ((w.place.hits || []).length || w.place.kind !== "name" || w.place.state || firm(r.place))) q.place = w.place; else if (w.noPlace) q.noPlace = w.noPlace; else left.push(r.place); }
    if (!q.term && r.term) q.term = r.term;
    // named by the helper, and not understood here: said with what was not used
    if (r.goal && !q.goal && !q.either) left.push(r.goal);
    if (r.date && !q.date) left.push(r.date);
    if (r.period && !q.period && !q.date) left.push(r.period);
    q.unused = (p.unused || []).filter(x => !took.concat(left).some(t => String(t).toLowerCase().includes(String(x).toLowerCase()))).concat(left.filter((x, i) => left.indexOf(x) === i && !(q.place && String(q.place.txt).toLowerCase().includes(x.toLowerCase()))));
    return q;
  }
  const NO_RATE = /^(?:fert|fertig|plant|water|stage|crops)\./; // what a question the script has no answer for never becomes
  // the question sent, and what comes back put in the script's place; an answer already there stays, if nothing better comes
  async function byHelper(turn, at, own1) { // at: the card it was asked from; own1: the script's own answer to go back to ("the app does not have that")
    const my = ++seq, was = turn.items, tok = st.token;
    // back to what stood there, with the reason in the card it was asked from
    const stay = (why, ask) => { turn.items = was; turn.ask = was.length ? null : ask; turn.lead = why; turn.helpSaid = why; turn.helpAt = at; draw(turn); };
    halt = "";
    turn.back = !!kept && has(was, kept.item);
    turn.offer = null; turn.offerAt = 0; turn.helpSaid = ""; turn.items = []; turn.ask = "read"; turn.wait = "Asking the AI helper…";
    refocus(); draw(turn); toTurn(turn); say("Asking the AI helper");
    const r = await askHelper(turn.q);
    turn.wait = "";
    if (my !== seq) { stay(halt || "Another question came first.", "old"); return; }
    if (tok !== st.token) { stay("Another place was opened.", "old"); say(turn.lead); return; } // the reader's own move: the map stays there
    if (own1 && !(r.read && Array.isArray(r.read.topics) && r.read.topics.some(k => own(T(), k) && !NO_RATE.test(k) && !/^(?:no\.|unclear)/.test(k)))) { turn.noHelp = !r.error || r.error === "limit"; await answer(turn, own1, null); return; }
    let topics = r.read && Array.isArray(r.read.topics) ? r.read.topics.filter((k, i, L) => own(T(), k) && k !== "unclear" && L.indexOf(k) === i && !(own1 && (NO_RATE.test(k) || /^no\./.test(k)))).slice(0, 3) : [], p = null;
    /* a word the app does not know, which may be a product: no rate, whatever the helper made of it, and for a name put on a
       crop ("Zorvex") no date and no water either: the reader picks */
    const W = strangeOf(turn), nameLike = PUTS.test(turn.q) || W.some(w => /\d/.test(w) || /^\p{Lu}/u.test(w) && turn.q.indexOf(w) > 0);
    const strange = W.length > 0 && topics.some(k => (nameLike ? /^(?:fert|fertig|plant|water|stage)\./ : /^(?:fert|fertig)\./).test(k));
    if (strange) turn.p = { ...turn.p, near: topics.concat(turn.p.near || []).filter((k, i, L) => L.indexOf(k) === i) };
    else if (topics.length) { try { p = helperRead(turn.p, { ...r.read, topics }); } catch (e) { console.warn("ask helper", e); topics = []; } }
    if (!p) {
      turn.noHelp = !r.error || r.error === "limit";
      stay(strange ? (was.length ? unknownOf(turn) : "") : r.error === "limit" ? "The AI helper has no more questions left today." : r.error ? "The AI helper did not answer." : "The AI helper could not tell either.", "mean");
      if (strange && !was.length) { toTurn(turn); say(`${unknownOf(turn)} Did you mean: ${nearOf(turn).map(nameOf).join(", or ")}?`); return; }
      if (!was.length) toTurn(turn);
      inView(elOf(turn) && elOf(turn).querySelector(".ask-hs")); say(turn.helpSaid);
      return;
    }
    turn.helped = true; turn.others = turn.named = turn.two = null;
    turn.p = p;
    await answer(turn, topics, null);
  }
  async function ask(text) {
    const all = String(text || "").replace(/\s+/g, " ").trim(), q = all.slice(0, READ).trim();
    if (!q) return null;
    if (!isOpen()) A.show(true);
    if (body.contains(document.activeElement)) refocus(); // the example tapped goes: the keyboard's place is kept
    listOn = false; halt = "";
    const my = ++seq, turn = { id: nextId++, q, cut: all.length > READ, p: null, items: [], ask: "read" }, was = before;
    if (!turns.length) body.innerHTML = "";
    if (body.querySelector(".ask-card") && !body.querySelector("[data-turn]")) drawAll();
    turns.forEach(t => { if (t.ask === "where" || t.ask === "say") { t.ask = "old"; draw(t); } }); // one place box at a time
    turns.push(turn);
    body.insertAdjacentHTML("beforeend", `<section class="ask-t" data-turn="${turn.id}"></section>`);
    $('[data-ask="clear"]', box).hidden = false;
    draw(turn); toTurn(turn);
    if (phone() && (document.activeElement === input || !box.contains(document.activeElement))) body.focus({ preventScroll: true }); // the keyboard goes down, the answer is seen
    await sleep(0); // the question is on the screen before it is worked on
    await WG.places.load(A.v).catch(() => {}); // the towns; without them a question about the place on show still works
    if (my !== seq) { turn.ask = "old"; turn.lead = halt || "Another question came first."; turn.p = { near: [] }; draw(turn); return turn; }
    let p = null;
    try { p = parse(q, was); } catch (e) { console.warn("ask parse", e); }
    turn.p = { near: [], ...(p || { topics: [] }), text: q };
    if (turn.p.lang === "es" && !saidEs) { saidEs = true; turn.es = true; }
    const asked = has(turn.p.topics, "no.place") && turn.p.noPlace ? ((turn.p.was || []).length ? turn.p.was : (turn.p.near || []).slice(0, 1)) : [];
    if (has(turn.p.topics, "no.place") && turn.p.noPlace && !asked.length) { // "corn in Ontario": what it could be about, for the place picked next
      turn.unsure = true;
      try { turn.p.near = (parse(q.replace(turn.p.noPlace, " "), null).near || []).slice(); } catch (e) { console.warn("ask parse", e); }
    }
    if (asked.length) { turn.unsure = !(turn.p.was || []).length; turn.p = { ...turn.p, topics: asked, near: (turn.p.near || []).filter(k => !has(asked, k)) }; } // what was asked, for the place picked next; unsure: only near it
    let known = (turn.p.topics || []).filter(k => own(T(), k));
    if (turn.cut) { turn.p.near = known.filter(k => !/^(?:no\.|unclear)/.test(k)).concat(turn.p.near || []); known = []; } // the end, unread, may be where the question is
    const strange = !turn.p.sure && (turn.p.unknown || []).length > 0;
    if ((!turn.p.sure || !known.length) && !turn.cut) before = stillOn(was, turn.p);
    if ((!turn.p.sure || !known.length) && helpWord() === "yes" && helpFits(turn)) { await byHelper(turn, "mean"); return turn; }
    if (!turn.p.sure || !known.length) {
      turn.ask = "mean"; draw(turn); toTurn(turn);
      say(`${turn.cut ? `${CUT} ` : strange ? `${unknownOf(turn)} ` : ""}${nearOf(turn).length ? `Did you mean: ${nearOf(turn).map(nameOf).join(", or ")}?` : `${strange ? "" : "I did not understand that. "}Try other words.`}${helpFits(turn) ? " Or let an AI helper read it." : ""}`);
      return turn;
    }
    if (known.length === 1 && known[0] === "no.other" && !turn.p.harm && !(turn.p.unknown || []).length && helpWord() === "yes" && helpFits(turn)) { await byHelper(turn, "mean", known); return turn; }
    await answer(turn, known, was);
    return turn;
  }
  /* what the next question goes on with after one not understood: the crop, the water and the place it named, on top of the
     question before it; a word nobody knows stays what it is about ("what rate of Zorvex", "how much") */
  function stillOn(was, p) {
    const w = was || {}, new1 = !!p.crop && p.crop !== w.crop, keep1 = k => p[k] || (new1 ? null : w[k]) || null, anew = !was || (p.unknown || []).length > 0 || (new1 && w.noCrop);
    const pl = p.place && !has(p.carried, "place") ? { ...p.place, lost: true } : w.place || null; // lost: not opened yet
    return { ...w, ...(anew ? { topics: ["unclear"], sure: false, near: p.near, unknown: p.unknown, was: [], noCrop: null } : {}), crop: p.crop || w.crop || null, crops: p.crops && p.crops.length ? p.crops : new1 ? [] : w.crops || [],
      water: keep1("water"), sys: keep1("sys"), goal: keep1("goal"), date: keep1("date"), place: pl, noPlace: p.noPlace || (p.place ? null : w.noPlace) || null, carried: [] };
  }
  // a question understood, by the script or by the helper (was: the question before, null for the helper's)
  async function answer(turn, known, was) {
    try { turn.follow = followOf(turn, was); turn.two = (turn.p.also || []).length ? null : secondOf(turn); } catch (e) { console.warn("ask", e); }
    turn.either = eitherOf(turn.p, known); turn.known = known;
    if (turn.either) { turn.ask = "either"; draw(turn); toTurn(turn); say(`${EITHER[turn.either.kind]} ${turn.either.list.map(v => eitherName(turn.either.kind, v)).join(" or ")}.`); return; }
    setItems(turn, known);
    await run(turn);
  }
  /* one answer a topic, and one a crop (or a crop with its water, or a water) when the question names several; three at a
     time, the rest offered as buttons, with the topics the parser names as asked for but not taken (p.more) */
  function setItems(turn, keys) {
    const p = turn.p, uses = (k, c) => has((T()[k] || {}).uses, c), out = [], n = L => L && L.length > 1;
    const sets = n(p.pairs) ? p.pairs : n(p.crops) ? p.crops.map(crop => ({ crop })) : n(p.waters) ? p.waters.map(water => ({ water })) : null;
    // a goal or a date that only another of the topics uses is not this one's: it would say that it left it out
    const mine = k => { const q = { ...p, topics: [k], also: keys.filter(x => x !== k) }; ["goal", "date"].forEach(c => { if (q[c] && !uses(k, c) && keys.some(x => uses(x, c))) q[c] = null; }); return q; };
    keys.forEach(k => { if (sets && uses(k, sets[0].crop ? "crop" : "water")) sets.forEach(set => out.push({ key: k, set, p: { ...mine(k), ...set, crops: [] } })); else out.push({ key: k, p: mine(k) }); });
    turn.items = out.slice(0, 3).map(x => ({ ...x, state: "none", a: null }));
    if (turn.back) { turn.back = false; if (kept) kept.item = turn.items[0]; } // the way back to the reader's own plan goes with the helper's answer
    const also = (p.also || []).map(q => ({ q })), said = also.flatMap(x => { try { return parse(x.q, null).topics || []; } catch (e) { return []; } }); // a second question, asked in its own words
    turn.rest = out.slice(3).concat((p.more || moreOf(turn.q, p)).filter(k => own(T(), k) && !keys.includes(k) && !said.includes(k)).map(k => ({ key: k, p: mine(k) })), also);
  }

  /* ---------- the choices changed on a chip ---------- */
  function change(turn, it, kind, v) {
    const p = { ...it.p, carried: (it.p.carried || []).filter(x => x !== kind) };
    if (kind === "crop") { p.crop = v; p.crops = []; p.noCrop = null; if (p.goal) p.goal = null; } // a goal in bales is no goal for corn
    else if (kind === "water") { p.water = v; if (v === "dryland") p.sys = null; }
    else if (kind === "sys") { p.sys = v; p.water = "irrigated"; }
    else if (kind === "goal") p.goal = v; else if (kind === "date") p.date = v; else if (kind === "period") p.period = v; else if (kind === "term") p.term = v;
    it.p = p; it.pick = null;
    if (kind === "goal" || kind === "date" || kind === "period") turn.p = { ...turn.p, unused: [] };
    run(turn, it);
  }
  function useTyped(turn, it, holder) {
    const box1 = holder.closest(".ask-p"), i = box1.querySelector("[data-ask-v]"), t = i ? i.value.trim() : "", n = parseFloat(t.replace(/,/g, "")), k = it.pick;
    if (k === "date") return change(turn, it, k, { m: +box1.querySelector("[data-ask-m]").value, d: +box1.querySelector("[data-ask-d]").value });
    if (k === "goal" && n > 0) { const u = box1.querySelector("[data-ask-u]"), unit = u.value || u.dataset.askU; return change(turn, it, k, { v: n, unit, txt: `${n} ${unitWord(unit, n)}` }); }
    if (k === "period" && n >= 1895 && n <= new Date().getFullYear()) return change(turn, it, k, { year: Math.round(n) });
    if (k === "term" && t) return change(turn, it, k, t);
    if (i) { i.setAttribute("aria-invalid", "true"); i.focus(); }
  }
  async function placed(turn, r) { // a place picked in a place box
    turn.at = await A.onLand(r); turn.spot = null; turn.others = null; turn.named = null;
    turn.p = { ...turn.p, place: null, noPlace: null };
    if (!turn.items.length) return;
    turn.items.forEach(it => { const u = usedOf(it); it.pick = null; it.p = { ...it.p, place: null, noPlace: null }; if (u) it.p = goesOn(it, u, true); });
    await run(turn);
  }
  async function myPlace(turn, b) {
    b.disabled = true; b.textContent = "Looking for your location…";
    running++; // the place opened here is this turn's own
    const ok = await A.locate().catch(() => false);
    running--; lastTok = st.token;
    if (ok) { turn.at = null; turn.spot = null; turn.others = null; turn.named = null; turn.p = { ...turn.p, place: null, noPlace: null }; turn.items.forEach(it => { it.p = { ...it.p, place: null, noPlace: null }; }); run(turn); }
    else if (b.isConnected) { b.disabled = false; b.textContent = "Use my location"; }
  }

  /* ---------- the card an answer is from ---------- */
  // the drought headline follows the map's date, a moment after the map is drawn: an answer on this week brings the map back to it
  async function thisWeek(tok) {
    for (const t0 = Date.now(); Date.now() - t0 < 5000 && st.token === tok && touched < t0; await sleep(100)) {
      const b = document.querySelector("#drPast:not([hidden]) [data-dr-now]");
      if (b) { b.click(); return; }
    }
  }
  async function seeCard(turn, it) {
    const c = it.a && it.a.card;
    if (!c) return;
    // the card must show the answer's own numbers: another place, or a plan changed since, is put right first
    if ((turn.spot && turn.spot.tok !== st.token) || (c.theme === "fieldplan" && it.sig !== sig())) {
      const u = it.a.used || {}, from = {}, p = { ...it.p }, crops = cropGroups().flatMap(g => g.crops).map(x => x.k);
      if (u.crop && !p.crop && crops.includes(u.crop.v)) { p.crop = u.crop.v; from.crop = u.crop.from; }
      if (u.water && !p.water && /^(dryland|irrigated)$/.test(u.water.v)) { p.water = u.water.v; from.water = u.water.from; }
      it.p = p;
      await run(turn, it);
      if (it.state !== "done" || !it.a.card) return;
      Object.keys(from).forEach(k => { if (it.a.used && it.a.used[k]) it.a.used[k].from = from[k]; });
      draw(turn);
    }
    const d = it.a.card, tok = st.token;
    if (phone()) A.show(false, true); // the sheet goes down: the card is under it
    if (A.bar()) A.raisePanel();
    await openCard(d.theme, d.tab);
    if (d.set && st.token === tok) d.set(); // its dates may be another answer's by now
    if (/#drHead/.test(d.sel)) thisWeek(tok);
    const tab = document.getElementById(`tab-${A.pane(d.tab || (document.querySelector(".tabs button.active") || { dataset: {} }).dataset.tab)}`), pb = $("#panelBody");
    // in view: drawn, and in no closed fold (a browser gives a closed fold's inside a place of its own all the same)
    const folded = x => { for (let f = x.closest("details"); f; f = f.parentElement && f.parentElement.closest("details")) if (!f.open && !(x.closest("summary") && x.closest("summary").parentElement === f)) return true; return false; };
    const at = () => String(d.sel || "").split("|").map(s => { try { return s && tab.querySelector(s); } catch (e) { return null; } }).find(x => x && x.getClientRects().length && !folded(x));
    for (let i = 0; i < 25 && st.token === tok && tab && d.sel && !at(); i++) {
      const x = String(d.sel).split("|").map(s => tab.querySelector(s)).find(Boolean);
      for (let f = x && x.closest("details"); f; f = f.parentElement && f.parentElement.closest("details")) f.open = true; // folded away: opened
      if (!at()) await sleep(80);
    }
    if (st.token !== tok || !tab) return;
    let seen = false;
    const mark = () => {
      const x = at() || tab, card = x.closest(".card, .risk-card") || x.querySelector(".card, .risk-card") || x;
      seen = x !== tab;
      const top = y => y.getBoundingClientRect().top - pb.getBoundingClientRect().top + pb.scrollTop, bar = tab.querySelector("#fpAns"), cover = 8 + (bar && !bar.classList.contains("seen") ? bar.offsetHeight : 0); // the plan's answer line stays over the cards
      // the card's own top; the part with the numbers, when it is too far down the card to be seen with it
      pb.scrollTo({ top: Math.max(0, (seen && top(x) - top(card) > pb.clientHeight * 0.55 ? top(x) : top(card)) - cover), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      const lit = seen && x.matches("[data-row]") ? x : card; // one row of a long list is marked itself
      lit.classList.remove("so-flash"); void lit.offsetWidth; lit.classList.add("so-flash");
      if (!U.focusHead(card)) { if (!card.hasAttribute("tabindex")) card.setAttribute("tabindex", "-1"); card.focus({ preventScroll: true }); }
      return lit;
    };
    // a card may come late, or be drawn again as the rest of its reading comes: marked once more, unless the reader has moved on
    let card = mark();
    for (const t0 = Date.now(); Date.now() - t0 < 2500; ) {
      await sleep(120);
      if (st.token !== tok || touched > t0 || tab.hidden || box.contains(document.activeElement)) return;
      if ((!seen && at()) || !card.isConnected || !card.classList.contains("so-flash")) card = mark();
    }
  }

  /* ---------- hands and keys ---------- */
  function refocus() { (phone() ? body : input).focus({ preventScroll: true }); }
  // the app's own controls take the focus as a topic sets them: it comes back to the box, unless the reader took it there
  ["pointerdown", "keydown"].forEach(ev => window.addEventListener(ev, e => { if (e.isTrusted && !box.contains(e.target)) touched = Date.now(); }, true));
  document.addEventListener("focusin", e => { if (running && isOpen() && !box.contains(e.target) && Date.now() - touched > 600 && e.target.closest("#panel")) refocus(); });

  box.addEventListener("click", e => {
    const b = e.target.closest("[data-ask]");
    if (!b || !box.contains(b)) return;
    const act = b.dataset.ask, sec = b.closest("[data-turn]"), turn = sec && turns.find(t => String(t.id) === sec.dataset.turn), ci = b.closest("[data-i]"), it = turn && ci ? turn.items[+ci.dataset.i] : null;
    if (act === "ex") ask(b.textContent);
    else if (act === "clear") { seq++; turns = []; before = last = null; if (kept) kept.item = null; drawAll(); refocus(); }
    else if (act === "list") { listOn = true; drawAll(); $(".ask-lt", body).focus({ preventScroll: true }); }
    else if (act === "unlist") { listOn = false; drawAll(); if (turns.length) toTurn(turns[turns.length - 1]); refocus(); }
    else if (act === "wipe") { keepList([]); turns.forEach(t => { t.keptNow = false; }); drawAll(); $(".ask-lt", body).focus({ preventScroll: true }); }
    else if (act === "copy") {
      const text = kepts().map(x => x.q).join("\n");
      navigator.clipboard.writeText(text).then(() => { b.textContent = "Copied"; say("Copied"); }, () => { const r = document.createRange(); r.selectNodeContents($(".ask-l", body)); const s = getSelection(); s.removeAllRanges(); s.addRange(r); b.textContent = "Selected: copy it now"; });
    } else if (!turn) return;
    else if (act === "reask") ask(turn.q);
    // the focus goes to the notice, not to its Yes, and a second tap at once is no answer to it
    else if (act === "help") { if (helpWord() === "yes") byHelper(turn, ci ? +ci.dataset.i : "mean"); else { turn.offer = ci ? +ci.dataset.i : "mean"; turn.offerAt = Date.now(); draw(turn, ".ask-help"); inView(elOf(turn).querySelector(".ask-help")); } }
    else if ((act === "send" || act === "nosend") && Date.now() - (turn.offerAt || 0) < 600) return;
    else if (act === "send") { setHelp("yes"); byHelper(turn, ci ? +ci.dataset.i : "mean"); }
    else if (act === "nosend") { setHelp("no"); turn.offer = null; draw(turn, `${ci ? `[data-i="${ci.dataset.i}"] ` : ""}[data-ask="help"]`); say("Nothing was sent"); }
    else if (act === "nohelp") { setHelp("no"); turns.filter(t => t.helped).forEach(t => draw(t)); say("The AI helper is off"); refocus(); }
    else if (act === "mean") { turn.p = { ...turn.p, topics: [b.dataset.k], sure: true }; setItems(turn, [b.dataset.k]); refocus(); run(turn); }
    else if (act === "either") { const e = turn.either, v = e.list[+b.dataset.n]; turn.p = { ...turn.p, [e.kind]: v, unused: (turn.p.unused || []).filter(x => x !== e.txt) }; setItems(turn, turn.known); refocus(); run(turn); }
    else if (act === "rest") { const x = turn.rest.splice(+b.dataset.n, 1)[0], n = { ...x, state: "none", a: null }; refocus(); if (x.q) { draw(turn); ask(x.q); } else { turn.items.push(n); run(turn, n); } }
    else if (act === "two") placedTwo(turn);
    else if (act === "keep") { const a = kepts(); if (!a.some(x => x.q === turn.q)) a.push({ q: turn.q, on: new Date().toISOString().slice(0, 10) }); turn.keptNow = keepList(a); draw(turn, '[data-ask="list"]'); say(turn.keptNow ? "Kept on this device" : NOKEEP); }
    else if (act === "alt") { const r = turn.others[+b.dataset.n], rest = turn.others.filter(x => x !== r); placedAlt(turn, r, rest); }
    else if (act === "locate") myPlace(turn, b);
    else if (act === "hit") { const r = (b.closest(".ask-w").hits || [])[+b.dataset.n]; if (r) placed(turn, r); }
    else if (!it) return;
    else if (act === "pick") { it.pick = it.pick === b.dataset.k ? null : b.dataset.k; draw(turn, it.pick ? `[data-i="${ci.dataset.i}"] .ask-p :is(.on, input, select, button)` : `[data-i="${ci.dataset.i}"] [data-ask="pick"][data-k="${b.dataset.k}"]`); inView(elOf(turn).querySelector(`[data-i="${ci.dataset.i}"] .ask-p`)); }
    else if (act === "set") { const v = b.dataset.v; change(turn, it, it.pick, it.pick === "period" ? { days: +v.slice(1) } : v || null); }
    else if (act === "use") useTyped(turn, it, b);
    else if (act === "topic") { it.key = b.dataset.k; it.p = { ...it.p, topics: [it.key], sure: true }; run(turn, it); }
    else if (act === "again") run(turn, it);
    else if (act === "wrong") { it.wrong = !it.wrong; draw(turn, `[data-i="${ci.dataset.i}"] [data-ask="wrong"]`); if (it.wrong) inView(elOf(turn).querySelector(`[data-i="${ci.dataset.i}"] .ask-x`)); }
    else if (act === "card") seeCard(turn, it);
    else if (act === "act") { if (phone() && it.a.act.run) A.show(false, true); it.a.act.run(); }
    else if (act === "back") {
      let ok = false;
      try { ok = !!kept && !!FP().putBack && FP().putBack(kept.k); } catch (err) { console.warn("ask", err); }
      kept = null; it.said = ok ? "Your plan is back as it was." : "The plan could not be put back.";
      draw(turn); say(it.said); refocus();
    }
  });
  async function placedAlt(turn, r, rest) { // another town of the same name
    const was = turn.named, first = (turn.first ? [turn.first] : []).concat(rest).slice(0, 4);
    turn.first = r;
    await placed(turn, r);
    if (was && turn.named && first.length) { turn.others = first; draw(turn); }
  }

  async function placedTwo(turn) { // the question's second place: the first one is offered in its stead
    const r = turn.two;
    turn.two = turn.first || null; turn.first = r;
    refocus();
    await placed(turn, r);
  }

  let lookSeq = 0;
  async function listHits(i) {
    const w = i.closest(".ask-w"), my = ++lookSeq;
    let rows = [], bad = null;
    try { rows = await lookup(i.value); } catch (e) { bad = e; }
    if (my !== lookSeq || !w.isConnected) return [];
    const can = rows.filter(r => !r.later);
    w.hits = can;
    w.querySelector(".ask-hits").innerHTML = can.length ? can.map((r, n) => `<button type="button" data-ask="hit" data-n="${n}"><b>${esc(r.title)}</b><small>${esc(r.sub || "")}</small></button>`).join("")
      : i.value.trim().length < 3 ? "" : `<p class="ask-n">${bad ? "The place list could not be read." : rows.length ? `Outside ${esc(covers())}.` : "No place found."}</p>`;
    inView(w);
    return can;
  }
  box.addEventListener("input", e => { if (e.target.matches("[data-ask-place]")) listHits(e.target); });
  body.addEventListener("keydown", e => {
    const f = e.target, sec = f.closest("[data-turn]"), turn = sec && turns.find(t => String(t.id) === sec.dataset.turn), ci = f.closest("[data-i]"), it = turn && ci ? turn.items[+ci.dataset.i] : null;
    if (e.key === "Enter" && f.matches("[data-ask-place]")) { e.preventDefault(); listHits(f).then(r => { if (r[0] && turn) placed(turn, r[0]); }); return; }
    if (e.key === "Enter" && f.matches("[data-ask-v]") && it) { e.preventDefault(); useTyped(turn, it, f); return; }
    if (e.key === "Escape" && it && it.pick) { e.preventDefault(); e.stopPropagation(); const k = it.pick; it.pick = null; draw(turn, `[data-i="${ci.dataset.i}"] [data-ask="pick"][data-k="${k}"]`); return; }
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const w = f.closest(".ask-w"), list = w ? [w.querySelector("[data-ask-place]"), ...w.querySelectorAll('[data-ask="hit"]')] : f.closest(".ask-ex") ? [...f.closest(".ask-ex").children] : null, i = list ? list.indexOf(f) : -1;
    if (i < 0) return;
    const to = list[i + (e.key === "ArrowDown" ? 1 : -1)];
    e.preventDefault();
    if (to) to.focus();
  });
  $("#askForm").addEventListener("submit", e => { e.preventDefault(); const q = input.value; if (!q.trim()) return; input.value = ""; ask(q); });
  $("#areaBtn").addEventListener("click", () => { if (isOpen()) A.show(false, true); }); // the area's own panel stands in the same place

  /* a phone's keyboard covers the foot of the page: the sheet stands on it (visualViewport), so that the box typed in is seen */
  const vv = window.visualViewport;
  function onKeys() {
    const k = phone() ? Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop)) : 0;
    box.style.setProperty("--kb", `${k > 40 ? k : 0}px`);
    box.style.setProperty("--vh", `${Math.round(vv.height)}px`);
  }
  if (vv) { vv.addEventListener("resize", onKeys); vv.addEventListener("scroll", onKeys); onKeys(); }

  // Esc while nothing has the focus, as after a tap on the map: the box closes, when no other window is open
  window.addEventListener("keydown", e => {
    if (e.key !== "Escape" || e.defaultPrevented || !isOpen() || (document.activeElement && document.activeElement !== document.body)) return;
    if ([...document.querySelectorAll('[role="dialog"]')].some(d => d !== box && d.getClientRects().length)) return;
    e.preventDefault(); e.stopPropagation(); A.show(false);
  }, true);

  /* the box closed (js/app.js): a place being opened, or a plan being set for an answer nobody saw, is stopped, and the plan
     is as it was. A soil or a weather reading goes on: it changes nothing */
  function closed() {
    const t = turns.find(x => x.ask === "read" || x.items.some(it => it.state === "wait")), it = t && t.items.find(x => x.state === "wait");
    if (!t || (t.ask !== "read" && !["crop", "water", "goal", "sys", "date"].some(k => has((T()[(it || {}).key] || {}).uses, k)))) return;
    halt = "Stopped when the box was closed."; seq++;
  }

  function open(q) {
    const was = isOpen();
    if (!was) A.show(true);
    if (!turns.length || !was) { drawAll(); if (turns.length) toTurn(turns[turns.length - 1]); }
    if (phone()) box.focus({ preventScroll: true }); else input.focus({ preventScroll: true }); // on a phone the keyboard would hide the questions to try
    if (q && String(q).trim()) return ask(q);
    return null;
  }
  drawAll();
  return { open, close: () => A.show(false), closed, ask, isOpen };
})();
