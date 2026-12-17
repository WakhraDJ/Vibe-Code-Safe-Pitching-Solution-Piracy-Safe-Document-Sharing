// Request screening written in our own code (no Cloudflare bot product needed).
// Returns a reason string when the request looks automated, otherwise null.

const BAD_UA = /(headless|phantomjs|selenium|puppeteer|playwright|webdriver|python-requests|python-urllib|aiohttp|httpx|curl\/|wget\/|go-http-client|java\/|okhttp|libwww|scrapy|httpclient|node-fetch|axios|postman|insomnia|bot\b|spider|crawler|crawl)/i;

export function screenRequest(request) {
  const h = request.headers;
  const ua = h.get('user-agent') || '';
  if (!ua || ua.length < 20) return 'no-user-agent';
  if (BAD_UA.test(ua)) return 'automation-user-agent';
  if (!h.get('accept-language')) return 'no-accept-language';
  const accept = h.get('accept') || '';
  if (request.method === 'GET' && !accept.includes('text/html') && !accept.includes('*/*')) return 'odd-accept';
  // Real Chromium browsers (Chrome, Edge, Opera, Brave) always send Sec-Fetch-* and client hints.
  if (/Chrome\/\d+/.test(ua) && !/Mobile.*wv\)/.test(ua)) {
    if (!h.get('sec-fetch-mode')) return 'chromium-without-sec-fetch';
    if (!h.get('sec-ch-ua')) return 'chromium-without-client-hints';
  }
  return null;
}

// API calls must come from our own page, never cross-site or from a bare script.
// With { relaxed: true } (open team access) only the same-origin checks apply.
export function screenApi(request, origin, { relaxed = false } = {}) {
  const h = request.headers;
  if (h.get('origin') && h.get('origin') !== origin) return 'cross-origin';
  const site = h.get('sec-fetch-site');
  if (site && site !== 'same-origin') return 'cross-site';
  if (h.get('x-vibesafe') !== '1') return 'missing-client-header';
  return relaxed ? null : screenRequest(request);
}
