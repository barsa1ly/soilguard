/* The long notes of the panel's cards, folded as the legend's are (js/app.js foldNotes): the paragraphs that say how a
   value is worked out, where it comes from and what it leaves out wait under one small "More" button at the foot of each
   card and Overview tile, so each card shows its results first. A note is folded when it is a p.fine of 140 characters or more (MIN) inside a
   .card, with no button, box, choice or colour key in it (used, or read with a chart), not a card's lead into another
   tab (.cta), not in the Download tab (its notes go with its choices) and not marked data-nofold. Never folded either:
   a note that says something is being read, has failed, is missing here or is outside the states (KEEP below), and the
   few results written as notes (RESULT); a Reload button keeps its note in view by the rule above. Values, tables,
   charts and warning boxes are not p.fine and stay as they are. A facts row's note or an input's hint over 70 characters
   folds too, but only inside a .card or a tile (.stat), which holds the button; elsewhere (the risk card) it stays in view. A card's open or shut is its own and is kept on
   this device under its tab and heading, so a card drawn again (a new point, other units, a Reload) keeps it. The cards
   are drawn by many files at any time: a MutationObserver on the panel's body looks again before the next frame, so a
   long note does not show first and then jump away. Loaded after app.js. */
(function () {
  const body = document.getElementById("panelBody");
  if (!body) return;
  const MIN = 140, STORE = "fg.cardnotes";
  // the words of a note that must stay in view (an error, a read in progress, a gap at this point); a method note that
  // happens to use one stays open too, the safe side
  const KEEP = /could not|couldn['’]t|cannot|can['’]t be|failed|failure|\berror\b|unavailable|not available|try again|\bbusy\b|did(?: not|n['’]t) answer|timed? out|\bdown (?:just now|for)\b|\bre(?:load|try)\b|\b(?:has|gives|gave) no\b|\bnone in\b|\b(?:reading|loading|measuring|waiting)\b|no .{0,80}?\b(?:here|at this point|for this (?:point|place|location|site))\b|outside (?:the|this|your)|not mapped/i;
  // results written as a note: the point's watershed with its HUC and area (Basin), a period's days and dates (Soil moisture)
  const RESULT = /^\d+ days?, /;
  let open;
  try { open = new Set(JSON.parse(localStorage.getItem(STORE) || "[]")); } catch (e) { open = new Set(); }
  const save = () => { try { localStorage.setItem(STORE, JSON.stringify([...open].slice(-200))); } catch (e) { /* storage off: for this visit */ } };
  // a card by its tab and heading, its numbers left out (a heading that names a value or a year keeps its choice)
  const keyOf = card => { const tab = card.closest("section.tab[id]"), h = card.querySelector("h3, h4"); return `${tab ? tab.id : ""}|${(h ? h.textContent : "").replace(/\d[\d.,]*/g, "#").replace(/\s+/g, " ").trim().slice(0, 80)}`; };
  // a note with a colour key in it (a chart's swatches) is that chart's legend: it stays in view too
  const fits = p => { const t = (p.textContent || "").replace(/\s+/g, " ").trim();
    return !p.hidden && t.length >= MIN && !p.querySelector("button, input, select, textarea, .skeleton, .sw, [style*='background'], svg") && !p.closest("[data-nofold], .cta, #tab-download") && !KEEP.test(t) && !RESULT.test(t); };
  const SAY = on => (on ? "Less" : "More");
  const TFAIL = /^\s*(could not|reading|looking|loading|no )/i;
  // a note is a leaf: text and inline marks only, none of the parts that are results, choices or tables
  const INLINE = "b, i, em, strong, a, span, small, sup, sub, code, br, abbr";
  const SKIP = "table, .wx-kv, .facts, .kv, .stat, .chips, .chip, .card-h, .card-tools, .month-strip, label, .seg, .legend, .chart-legend, .sm-chip-note, .bs-leg, .bs-warn, .warn, .err, .fail, .cta, [role=alert], [data-nofold], #tab-download";
  const leaf = el => !el.querySelector(":scope > :not(" + INLINE + ")") && !el.querySelector("button, input, select, textarea, .skeleton, .sw, svg, .wx-retry");
  const scopeOf = el => el.closest(".stat") || el.closest(".card");
  const keyOf2 = sc => { const card = sc.closest(".card") || sc; let k = keyOf(card);
    if (sc.classList.contains("stat")) { const h = sc.querySelector(".k"); k += "|" + (h ? h.textContent : "").replace(/\d[\d.,]*/g, "#").replace(/\s+/g, " ").trim().slice(0, 40); }
    return k; };
  function scan() {
    const scopes = new Map(), add = el => { const sc = scopeOf(el); if (!sc) return; if (!scopes.has(sc)) scopes.set(sc, []); scopes.get(sc).push(el); };
    // 1 notes: p.fine and other long leaf paragraphs or divs of a card
    body.querySelectorAll(".card p, .card div").forEach(p => {
      const on = !p.closest(SKIP) && !p.closest(".stat") && (p.matches("p.fine") ? fits(p) : (p.tagName === "P" || !p.className || /\b(fine|bs-help|note|sm-note)\b/.test(p.className)) && leaf(p) && fits(p));
      if (on !== p.classList.contains("fold-p")) p.classList.toggle("fold-p", on);
      if (!on) { p.classList.remove("fold-show"); return; }
      add(p);
    });
    // 2 tile sub-lines
    body.querySelectorAll(".stat .s").forEach(s => {
      if (s.closest("[data-nofold]")) return; // a box that folds its own notes (the Field plan)
      if (!s.querySelector(":scope > .tf-more")) {
        const t = (s.textContent || "").replace(/\s+/g, " ").trim();
        if (t.length < 45 || TFAIL.test(t) || KEEP.test(t) || s.querySelector(".wx-retry, .skeleton, button")) return;
        const nodes = [...s.childNodes], lead = nodes[0] && nodes[0].nodeName === "B" ? nodes[0] : null, rest = nodes.slice(lead ? 1 : 0);
        if (rest.map(n => n.textContent).join("").trim().length < 20) return;
        const more = document.createElement("span"); more.className = "tf-more";
        rest.forEach(n => more.appendChild(n));
        s.append(more);
      }
      add(s.querySelector(":scope > .tf-more"));
    });
    // 3 long notes of the facts rows, in a card or a tile, which holds the More button (the risk card's stay in view)
    body.querySelectorAll(".facts .n").forEach(n => {
      if (!scopeOf(n) || n.closest("[data-nofold]")) { n.classList.remove("tf-nh", "fold-show"); return; }
      const v = n.previousElementSibling, t = (n.textContent || "").trim();
      if (!n.classList.contains("tf-nh")) {
        if (!v || !v.classList.contains("v") || t.length <= 70 || TFAIL.test(t) || KEEP.test(t) || n.querySelector(".wx-retry, button")) return;
        n.classList.add("tf-nh");
      }
      add(n);
    });
    // 4 long hints under inputs, in a card or a tile as above
    body.querySelectorAll(".form-grid label > small, .bs-ctl label > small").forEach(sm => {
      if (!scopeOf(sm) || sm.closest("[data-nofold]")) { sm.classList.remove("tf-hint", "fold-show"); return; }
      const t = (sm.textContent || "").trim();
      if (!sm.classList.contains("tf-hint")) {
        if (t.length <= 70 || sm.matches(".sel-full, .bs-warn, [data-bs-cnote], [data-bs-pnote], [role=alert], [data-nofold]") || KEEP.test(t)) return;
        sm.classList.add("tf-hint");
      }
      add(sm);
    });
    // a button left where nothing is folded any more goes
    body.querySelectorAll(".fold-tg").forEach(b => { if (!scopes.has(b.parentElement)) b.remove(); });
    scopes.forEach((els, sc) => {
      const on = open.has(keyOf2(sc)), tgs = [...sc.children].filter(b => b.classList.contains("fold-tg"));
      els.forEach(e => { if (e.classList.contains("fold-show") !== on) e.classList.toggle("fold-show", on); });
      tgs.slice(1).forEach(b => b.remove());
      let b = tgs[0];
      if (!b) { b = document.createElement("button"); b.type = "button"; b.className = "fold-tg"; }
      // the last thing of the card or tile
      if (sc.lastElementChild !== b) sc.append(b);
      if (b.textContent !== SAY(on)) b.textContent = SAY(on);
      if (b.getAttribute("aria-expanded") !== String(on)) b.setAttribute("aria-expanded", String(on));
    });
  }
  /* The chosen words of a drop-down list, in full under it, where the list is too narrow for them (a phone, larger text): a
     closed list shows one line and cannot wrap. Only for a list in its own label (.toolbar's sit in a row), and not where the
     Field plan's own line already says it in full ([data-fp-full], a choice with a shortened name). Read out once:
     the line is hidden from screen readers, which read the list itself. Measured when a list's own width changes (drawn,
     shown, the text size, the window) and when its choice does, so a scan alone reads no layout */
  const pen = document.createElement("canvas").getContext("2d"), ARROW = 20, was = new WeakMap();
  const chosen = s => { const o = s.selectedOptions[0]; return o ? o.text.trim() : ""; };
  const fullLine = s => {
    const lab = s.parentElement, t = chosen(s), next = s.nextElementSibling, m = next && next.classList.contains("sel-full") ? next : null;
    was.set(s, t);
    if (!s.clientWidth || !lab || lab.tagName !== "LABEL" || lab.closest(".toolbar")) return;
    const c = getComputedStyle(s);
    pen.font = `${c.fontStyle} ${c.fontWeight} ${c.fontSize} ${c.fontFamily}`;
    if (lab.querySelector("[data-fp-full]:not([hidden])") || pen.measureText(t).width <= s.clientWidth - parseFloat(c.paddingLeft) - parseFloat(c.paddingRight) - ARROW) { if (m) m.remove(); return; }
    if (m) { if (m.textContent !== t) m.textContent = t; return; }
    const line = document.createElement("small");
    line.className = "sel-full"; line.setAttribute("aria-hidden", "true"); line.textContent = t;
    s.after(line);
  };
  const sizes = window.ResizeObserver ? new ResizeObserver(list => list.forEach(e => fullLine(e.target))) : null;
  const lists = () => body.querySelectorAll("label > select").forEach(s => {
    if (!was.has(s)) { was.set(s, chosen(s)); if (sizes) sizes.observe(s); else fullLine(s); }
    else if (was.get(s) !== chosen(s)) fullLine(s);
  });
  body.addEventListener("change", e => { if (e.target.matches && e.target.matches("label > select")) setTimeout(() => fullLine(e.target)); }); // after the card's own answer to it
  // before the next frame, or within 100 ms where frames wait (a page in the background); a scan's own button wakes it
  // once more and finds nothing to change
  let due = false;
  const soon = () => {
    if (due) return;
    due = true;
    const go = () => { if (due) { due = false; scan(); lists(); } };
    requestAnimationFrame(go);
    setTimeout(go, 100);
  };
  new MutationObserver(soon).observe(body, { childList: true, subtree: true, characterData: true });
  body.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest(".fold-tg"), sc = b && b.parentElement;
    if (!sc) return;
    e.preventDefault();
    const k = keyOf2(sc);
    if (open.has(k)) open.delete(k); else open.add(k);
    save();
    scan();
  });
  scan();
  lists();
  WG.fold = { scan, fullLine }; // fullLine: also for a check in a page that draws no frames
})();
