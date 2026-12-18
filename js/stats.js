/* Visitor statistics through Cloudflare Web Analytics (free; the owner's choice of 2026-12-18, in place of Umami Cloud):
   page views and visits by country, page, referrer and device, kept in the owner's Cloudflare account. Only the
   published site (barsa1ly.github.io) loads Cloudflare's beacon; a local test or a copy elsewhere loads nothing.
   - The token below only names the site to count: it is meant to be in the page.
   - Cloudflare does "not log query strings to avoid collecting potentially sensitive data" (its Web Analytics FAQ), so
     the chosen location's coordinates in the address (?lat=…&lon=…) are not kept.
   - "spa": false: only real page loads count, not each change of the address as the map and the panel move.
   - The number of page views (all days counted, bots left out) shows at the start of the map's credits line: the Field
     plan's review service reads it from Cloudflare with the owner's read-only token (none set: nothing shown).
   See README.md, "Visitor statistics", and docs/METHODS.md §9. */
(function () {
  const CF_TOKEN = "e6979264f8b94167a6f04c10af060bcf"; // the site's beacon token from Cloudflare Web Analytics (data-cf-beacon)
  const SITE = "barsa1ly.github.io"; // the published site's host
  // the site's page views, all days counted: read by the Field plan's review service (WG.config.reviewApi) from Cloudflare
  // Web Analytics with the owner's read-only token, and shown at the start of the map's credits line once there is a number
  const api = WG.config && WG.config.reviewApi, ctl = WG.map && WG.map.attributionControl;
  if (typeof api === "string" && /^https:\/\/[a-z0-9.-]+$/i.test(api) && ctl && location.hostname === SITE)
    fetch(`${api}/views`, { credentials: "omit" }).then(r => (r.ok ? r.json() : null)).then(j => {
      if (!j || !Number.isFinite(j.total) || j.total <= 0) return;
      const since = /^\d{4}-\d{2}-\d{2}$/.test(j.since || "") ? new Date(`${j.since}T12:00:00Z`).toLocaleDateString(undefined, { timeZone: "UTC", year: "numeric", month: "short", day: "numeric" }) : "";
      ctl.setPrefix(`<span class="stats-link" title="Page views of this site${since ? ` since ${since}` : ""}, counted by Cloudflare Web Analytics (bots left out)">${j.total.toLocaleString()} view${j.total === 1 ? "" : "s"}</span>${ctl.options.prefix ? ` | ${ctl.options.prefix}` : ""}`);
    }).catch(() => { /* no number shown */ });
  if (!/^[0-9a-f]{32}$/.test(CF_TOKEN) || location.hostname !== SITE) return;
  const s = document.createElement("script");
  s.defer = true;
  s.src = "https://static.cloudflareinsights.com/beacon.min.js";
  s.setAttribute("data-cf-beacon", JSON.stringify({ token: CF_TOKEN, spa: false }));
  document.head.appendChild(s);
})();
