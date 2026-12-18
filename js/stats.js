/* Visitor statistics through Cloudflare Web Analytics (free; the owner's choice of 2026-12-18, in place of Umami Cloud):
   page views and visits by country, page, referrer and device, kept in the owner's Cloudflare account. Only the
   published site (barsa1ly.github.io) loads Cloudflare's beacon; a local test or a copy elsewhere loads nothing.
   - The token below only names the site to count: it is meant to be in the page.
   - Cloudflare does "not log query strings to avoid collecting potentially sensitive data" (its Web Analytics FAQ), so
     the chosen location's coordinates in the address (?lat=…&lon=…) are not kept.
   - "spa": false: only real page loads count, not each change of the address as the map and the panel move.
   See README.md, "Visitor statistics", and docs/METHODS.md §9. */
(function () {
  const CF_TOKEN = "e6979264f8b94167a6f04c10af060bcf"; // the site's beacon token from Cloudflare Web Analytics (data-cf-beacon)
  const SITE = "barsa1ly.github.io"; // the published site's host
  if (!/^[0-9a-f]{32}$/.test(CF_TOKEN) || location.hostname !== SITE) return;
  const s = document.createElement("script");
  s.defer = true;
  s.src = "https://static.cloudflareinsights.com/beacon.min.js";
  s.setAttribute("data-cf-beacon", JSON.stringify({ token: CF_TOKEN, spa: false }));
  document.head.appendChild(s);
})();
