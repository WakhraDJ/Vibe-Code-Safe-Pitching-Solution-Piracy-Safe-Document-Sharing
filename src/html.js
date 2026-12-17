// HTML responses. None of these ever contain deck content: slides arrive one at a
// time from /api/slide after the browser passes the proof-of-work check.

export const SECURITY_HEADERS = {
  'content-security-policy': [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self'",
    "img-src 'self' blob: data:",
    "connect-src 'self'",
    "font-src 'self'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; '),
  'x-frame-options': 'DENY',
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), display-capture=(), clipboard-write=()',
  'cross-origin-opener-policy': 'same-origin',
  'cross-origin-resource-policy': 'same-origin',
  'cache-control': 'no-store, private',
  'x-robots-tag': 'noindex, nofollow, noarchive, nosnippet, noimageindex',
};

export function html(body, status = 200, extra = {}) {
  return new Response(body, {
    status,
    headers: { 'content-type': 'text/html; charset=utf-8', ...SECURITY_HEADERS, ...extra },
  });
}

// What a flagged session, a bot or a bad link gets: a white page and nothing else.
export function blankShell(status = 200) {
  return html('<!doctype html><html><head><meta charset="utf-8"><meta name="robots" content="noindex"><title></title></head><body></body></html>', status);
}

// A tripped link: still a white page, with one pale line at the foot that lets the real
// viewer restore access (a limited number of times). The page holds no deck content.
export function lockedShell(token, left) {
  const safe = String(token).replace(/[^A-Za-z0-9._~%-]/g, '');
  const body = left > 0
    ? `<div id="u" data-k="${safe}" data-left="${left}"></div><script src="/unlock.js"></script>`
    : '';
  return html(`<!doctype html><html><head><meta charset="utf-8"><meta name="robots" content="noindex"><title></title><link rel="stylesheet" href="/unlock.css"></head><body>${body}</body></html>`);
}

// A short, polite page for humans whose link is no longer valid.
export function notice(message, status = 403) {
  const safe = String(message).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  return html(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>VibeSafe</title><link rel="stylesheet" href="/viewer.css"></head><body class="notice"><main><h1>VibeSafe</h1><p>${safe}</p></main></body></html>`, status);
}

export function viewerShell({ sessionId, challenge, bits, open = false }) {
  return html(`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>VibeSafe</title>
<link rel="stylesheet" href="/viewer.css">
</head>
<body${open ? ' class="open"' : ''}>
<div id="app" data-session="${sessionId}" data-challenge="${challenge}" data-bits="${bits}"${open ? ' data-open="1"' : ''}>
  <div id="status">Preparing your secure view…</div>
  <canvas id="stage" aria-label="Presentation slide"></canvas>
  <nav id="controls" hidden>
    <button id="prev" aria-label="Previous slide">‹</button>
    <span id="counter"></span>
    <button id="next" aria-label="Next slide">›</button>
  </nav>
  <a href="/hp/archive" class="hp" tabindex="-1" aria-hidden="true">archive</a>
</div>
<script src="/guard.js"></script>
<script src="/viewer.js"></script>
</body></html>`);
}

export function pageShell({ sessionId, challenge, bits, open = false }) {
  return html(`<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>VibeSafe</title>
<link rel="stylesheet" href="/report.css">
</head>
<body${open ? ' class="open"' : ''}>
<div id="app" data-session="${sessionId}" data-challenge="${challenge}" data-bits="${bits}"${open ? ' data-open="1"' : ''}>
  <div id="status">Preparing your secure view…</div>
  <a href="/hp/archive" class="hp" tabindex="-1" aria-hidden="true">archive</a>
</div>
<div id="wm" aria-hidden="true"></div>
<script src="/guard.js"></script>
<script src="/report.js"></script>
</body></html>`);
}
