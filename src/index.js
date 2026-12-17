import { randomId, signLink, verifyLink, verifyPow } from './crypto.js';
import { screenRequest, screenApi } from './bot.js';
import { limit } from './limiter.js';
import { html, blankShell, lockedShell, notice, viewerShell, pageShell, SECURITY_HEADERS } from './html.js';
import { buildSummaryPdf, buildDetailedPdf } from './pdf.js';
import sampleAuditPdf from './pages/sample-audit.pdf.json';
import sampleAudit from './pages/sample-audit.json';
import schema from '../migrations/0001_init.sql';

export { RateLimiter } from './limiter.js';

const DAY = 86_400_000;

// Interactive pages (reports) live in the Worker bundle, never in public assets. They are
// served at /<slug>?k=<signed link> and their content is only sent after proof of work.
// The bundled sample uses fictional dummy data: replace it with your own pages.
const PAGES = {
  'sample-audit': sampleAudit,
};

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    const isApi = path.startsWith('/api/') || path.startsWith('/admin/api/');
    const isPage = Boolean(PAGES[path.replace(/^\/|\/$/g, '')]);
    try {
      if (!env.LINK_SECRET || !env.ADMIN_TOKEN) {
        console.error('LINK_SECRET and ADMIN_TOKEN secrets must be set');
        if (isApi) return json({ error: 'Server not configured: add the LINK_SECRET and ADMIN_TOKEN secrets in Cloudflare' }, 503);
        if (path.startsWith('/v/') || isPage) return notice('This site is not configured yet.', 503);
      }
      if (isApi || isPage || path.startsWith('/v/') || path.startsWith('/hp/')) await ensureSchema(env);
      if (path.startsWith('/v/') && request.method === 'GET') return await openLink(request, env, ctx, path.slice(3));
      const slug = path.replace(/^\/|\/$/g, '');
      if (PAGES[slug] && request.method === 'GET') {
        const k = url.searchParams.get('k');
        if (!k) return notice('This page is private. Open it with the link you were sent.', 403);
        return await openLink(request, env, ctx, k, slug);
      }
      if (path === '/api/page' && request.method === 'POST') return await page(request, env, url.origin);
      if (path.startsWith('/hp/')) return await honeypot(request, env);
      if (path === '/api/pow' && request.method === 'POST') return await pow(request, env, url.origin);
      if (path === '/api/slide' && request.method === 'POST') return await slide(request, env, url.origin);
      if (path === '/api/pdf' && request.method === 'POST') return await pdf(request, env, url.origin);
      if (path === '/api/unlock' && request.method === 'POST') return await unlock(request, env, url.origin);
      if (path === '/api/trip' && request.method === 'POST') return await trip(request, env);
      if (path.startsWith('/admin/api/')) return await admin(request, env, url);
      if (path === '/robots.txt') return new Response('User-agent: *\nDisallow: /\n', { headers: { 'content-type': 'text/plain' } });
      if (env.ASSETS) return env.ASSETS.fetch(request);
      return blankShell(404);
    } catch (err) {
      console.error(err);
      if (path.startsWith('/admin/api/')) return json({ error: `Server error: ${err.message}` }, 500);
      if (isApi) return json({ error: 'server' }, 500);
      return blankShell(500);
    }
  },
};

// ---------- helpers ----------

// Creates the D1 tables on first use, so the site works even if migrations were not run.
let schemaReady = null;
function ensureSchema(env) {
  if (!schemaReady) {
    const statements = schema.split(';').map((q) => q.replace(/--.*$/gm, '').trim()).filter(Boolean);
    schemaReady = env.DB.batch(statements.map((q) => env.DB.prepare(q))).catch((err) => { schemaReady = null; throw err; });
  }
  return schemaReady;
}

const ip = (req) => req.headers.get('cf-connecting-ip') || '0.0.0.0';

function cookies(req) {
  const out = {};
  for (const part of (req.headers.get('cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}

const cookie = (name, value, maxAgeSec) =>
  `${name}=${value}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; Secure; SameSite=Strict`;

function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json', ...SECURITY_HEADERS, ...extra },
  });
}

async function log(env, kind, { linkId = null, sessionId = null, detail = null, request = null } = {}) {
  await env.DB.prepare('INSERT INTO events (at, link_id, session_id, kind, detail, ip) VALUES (?,?,?,?,?,?)')
    .bind(Date.now(), linkId, sessionId, kind, detail, request ? ip(request) : null)
    .run();
}

const teamOf = (env, linkId) => env.DB.prepare('SELECT * FROM team_links WHERE link_id = ?').bind(linkId).first();
// Open team access: copy, print and scraping allowed, no watermark, no DevTools blanking.
const isOpen = async (env, linkId) => Boolean(await env.DB.prepare('SELECT 1 AS x FROM open_links WHERE link_id = ?').bind(linkId).first());
const clientOf = (env, linkId, deviceId) => (deviceId
  ? env.DB.prepare('SELECT * FROM clients WHERE link_id = ? AND device_id = ?').bind(linkId, deviceId).first()
  : Promise.resolve(null));

async function tripSession(env, session, reason, request) {
  // Open team access never blocks: the signal is only logged for the sender to see.
  if (session.open_access) {
    await log(env, 'note', { linkId: session.link_id, sessionId: session.id, detail: `open:${reason}`, request });
    return;
  }
  // A team link is shared, so a trip blocks only the browser that caused it.
  const team = await teamOf(env, session.link_id);
  await env.DB.batch([
    env.DB.prepare('UPDATE sessions SET tripped = ? WHERE id = ?').bind(reason, session.id),
    team
      ? env.DB.prepare('UPDATE clients SET tripped = ? WHERE link_id = ? AND device_id = ? AND tripped IS NULL').bind(reason, session.link_id, cookies(request).pd || '')
      : env.DB.prepare('UPDATE links SET tripped = ? WHERE id = ? AND tripped IS NULL').bind(reason, session.link_id),
  ]);
  await log(env, 'trip', { linkId: session.link_id, sessionId: session.id, detail: reason, request });
}

async function loadSession(env, request, body) {
  const id = body?.session;
  if (typeof id !== 'string' || id !== cookies(request).ps) return null;
  return env.DB.prepare(
    `SELECT s.*, l.deck_id, l.viewer, l.revoked, l.expires_at, l.tripped AS link_tripped,
            (o.link_id IS NOT NULL) AS open_access
       FROM sessions s JOIN links l ON l.id = s.link_id LEFT JOIN open_links o ON o.link_id = s.link_id WHERE s.id = ?`,
  ).bind(id).first();
}

// API screening. Open team access keeps the same-origin checks but drops the
// automation/user-agent screening, so scripted tools and headless browsers may read the page.
const screenFor = (s, request, origin) => (s?.open_access ? screenApi(request, origin, { relaxed: true }) : screenApi(request, origin));

const sessionDead = (s) => !s || s.tripped || s.link_tripped || s.revoked || s.expires_at < Date.now();

// ---------- viewer routes ----------

async function openLink(request, env, ctx, token, slug = null) {
  const perIp = await limit(env, `ip:${ip(request)}`, 30, 60_000);
  if (!perIp.ok) return blankShell(429);

  const parsed = await verifyLink(env.LINK_SECRET, decodeURIComponent(token));
  if (!parsed) return notice('This link is not valid or has expired. Ask the sender for a new one.', 404);

  const link = await env.DB.prepare('SELECT * FROM links WHERE id = ?').bind(parsed.linkId).first();
  if (!link || link.revoked) return notice('This link has been withdrawn by the sender.', 410);
  const isPage = Boolean(PAGES[link.deck_id]);
  if (slug && link.deck_id !== slug) return notice('This link is for a different page.', 404);
  if (isPage && !slug) return Response.redirect(new URL(`/${link.deck_id}?k=${encodeURIComponent(token)}`, request.url), 302);

  const open = await isOpen(env, link.id);
  const botReason = open ? null : screenRequest(request);
  if (botReason) {
    ctx.waitUntil(log(env, 'bot', { linkId: link.id, detail: botReason, request }));
    return blankShell();
  }

  const team = await teamOf(env, link.id);
  const c = cookies(request);
  let deviceId = c.pd;
  if (team) {
    // Team link: any device may open it. Each browser is a "client" with its own allowances.
    deviceId = deviceId || randomId();
    let client = await clientOf(env, link.id, deviceId);
    if (!client) {
      const n = await env.DB.prepare('SELECT COUNT(*) AS n FROM clients WHERE link_id = ?').bind(link.id).first();
      if (n.n >= team.max_clients) {
        ctx.waitUntil(log(env, 'blocked', { linkId: link.id, detail: 'team-full', request }));
        return notice('This team link has reached its maximum number of devices. Ask the sender.', 429);
      }
      await env.DB.prepare('INSERT OR IGNORE INTO clients (link_id, device_id, first_at) VALUES (?,?,?)').bind(link.id, deviceId, Date.now()).run();
      client = { tripped: null, unlocks: 0, pdfs: 0, opens: 0 };
    }
    if (!client.tripped && client.opens >= team.client_max) {
      ctx.waitUntil(log(env, 'blocked', { linkId: link.id, detail: 'client-open-limit', request }));
      return notice(`This device has reached its limit of ${team.client_max} opens for this team link. Ask the sender.`, 429);
    }
    if (!client.tripped) await env.DB.prepare('UPDATE clients SET opens = opens + 1 WHERE link_id = ? AND device_id = ?').bind(link.id, deviceId).run();
    if (client.tripped) {
      ctx.waitUntil(log(env, 'blocked', { linkId: link.id, detail: `tripped:${client.tripped}`, request }));
      const left = await unlocksLeft(env, link, team, client);
      const res = left > 0 ? lockedShell(token, left) : blankShell();
      res.headers.append('set-cookie', cookie('pd', deviceId, 365 * 86400));
      return res;
    }
  } else if (link.tripped) {
    // Once DevTools or automation was seen on this link, every reload gets only a white page.
    ctx.waitUntil(log(env, 'blocked', { linkId: link.id, detail: `tripped:${link.tripped}`, request }));
    const left = await unlocksLeft(env, link, null, null);
    return left > 0 ? lockedShell(token, left) : blankShell();
  }
  if (link.views >= link.max_views) return notice('This link has reached its view limit. Ask the sender for a new one.', 410);

  const perLink = await limit(env, `link:${link.id}`, team ? 300 : 20, 10 * 60_000);
  if (!perLink.ok) return blankShell(429);

  // A personal link is bound to the first device that opens it.
  const headers = {};
  if (team) {
    // no device binding
  } else if (!link.device_id) {
    deviceId = deviceId || randomId();
    await env.DB.prepare('UPDATE links SET device_id = ? WHERE id = ? AND device_id IS NULL').bind(deviceId, link.id).run();
  } else if (deviceId !== link.device_id) {
    ctx.waitUntil(log(env, 'blocked', { linkId: link.id, detail: 'other-device', request }));
    return notice('This link is already in use on another device. Ask the sender to approve this device.');
  }

  const sessionId = randomId();
  const challenge = randomId();
  await env.DB.batch([
    env.DB.prepare('INSERT INTO sessions (id, link_id, challenge, ip, ua, created_at) VALUES (?,?,?,?,?,?)')
      .bind(sessionId, link.id, challenge, ip(request), (request.headers.get('user-agent') || '').slice(0, 300), Date.now()),
    env.DB.prepare('UPDATE links SET views = views + 1 WHERE id = ?').bind(link.id),
  ]);
  ctx.waitUntil(log(env, 'open', { linkId: link.id, sessionId, detail: open ? 'open-access' : null, request }));

  const shell = isPage ? pageShell : viewerShell;
  const res = shell({ sessionId, challenge, bits: Number(env.POW_DIFFICULTY || 16), open });
  res.headers.append('set-cookie', cookie('pd', deviceId, 365 * 86400));
  res.headers.append('set-cookie', cookie('ps', sessionId, 4 * 3600));
  return res;
}

async function pow(request, env, origin) {
  const body = await request.json().catch(() => null);
  const s = await loadSession(env, request, body);
  if (screenFor(s, request, origin)) return json({ error: 'blocked' }, 403);
  if (sessionDead(s)) return json({ error: 'gone' }, 410);
  if (Date.now() - s.created_at > 5 * 60_000) return json({ error: 'expired' }, 410);
  if (body?.webdriver === true && !s.open_access) {
    await tripSession(env, s, 'webdriver', request);
    return json({ error: 'gone' }, 410);
  }
  if (!(await verifyPow(s.challenge, body?.nonce, Number(env.POW_DIFFICULTY || 16)))) return json({ error: 'pow' }, 400);

  const nonce = randomId();
  const watermark = s.open_access ? '' : `${s.viewer} · ${s.id.slice(0, 8)}`;
  if (PAGES[s.deck_id]) {
    await env.DB.prepare('UPDATE sessions SET verified = 1, nonce = ? WHERE id = ?').bind(nonce, s.id).run();
    return json({ type: 'page', title: PAGES[s.deck_id].title, watermark, nonce });
  }
  const manifest = await env.DECKS.get(`decks/${s.deck_id}/manifest.json`);
  if (!manifest) return json({ error: 'missing-deck' }, 404);
  const m = await manifest.json();
  await env.DB.prepare('UPDATE sessions SET verified = 1, nonce = ? WHERE id = ?').bind(nonce, s.id).run();
  return json({
    title: m.title,
    slides: m.slides,
    width: m.width,
    height: m.height,
    watermark,
    nonce,
  });
}

async function page(request, env, origin) {
  const body = await request.json().catch(() => null);
  const s = await loadSession(env, request, body);
  if (screenFor(s, request, origin)) return json({ error: 'blocked' }, 403);
  if (sessionDead(s) || !s.verified || !PAGES[s.deck_id]) return json({ error: 'gone' }, 410);
  if (s.open_access) {
    // Open team access: the content may be fetched again, within a per-session rate limit.
    const rl = await limit(env, `page:${s.id}`, 20, 60_000);
    if (!rl.ok) return json({ error: 'slow down' }, 429);
    await log(env, 'page', { linkId: s.link_id, sessionId: s.id, detail: 'open-access', request });
    return json(PAGES[s.deck_id]);
  }
  // The content is handed out once per session; a second request means a script, not the page.
  if (typeof body.nonce !== 'string' || body.nonce !== s.nonce) {
    await tripSession(env, s, 'page-replay', request);
    return json({ error: 'gone' }, 410);
  }
  await env.DB.prepare('UPDATE sessions SET nonce = NULL, last_at = ? WHERE id = ?').bind(Date.now(), s.id).run();
  await log(env, 'page', { linkId: s.link_id, sessionId: s.id, request });
  return json(PAGES[s.deck_id]);
}

async function slide(request, env, origin) {
  const body = await request.json().catch(() => null);
  const s = await loadSession(env, request, body);
  if (screenFor(s, request, origin)) return json({ error: 'blocked' }, 403);
  if (sessionDead(s) || !s.verified) return json({ error: 'gone' }, 410);

  const rl = await limit(env, `session:${s.id}`, 60, 60_000);
  if (!rl.ok && s.open_access) return json({ error: 'slow down' }, 429);
  if (!rl.ok) {
    await tripSession(env, s, 'rate-limit', request);
    return json({ error: 'gone' }, 410);
  }

  // Each slide request must carry the nonce from the previous response: replays and
  // parallel scripted fetches fail.
  if (typeof body.nonce !== 'string' || body.nonce !== s.nonce) return json({ error: 'nonce' }, 409);
  const now = Date.now();
  if (!s.open_access && now - s.last_at < Number(env.SLIDE_MIN_INTERVAL_MS || 250)) {
    await tripSession(env, s, 'too-fast', request);
    return json({ error: 'gone' }, 410);
  }

  const n = Number(body.n);
  if (!Number.isInteger(n) || n < 1 || n > 500) return json({ error: 'range' }, 400);
  const manifest = await (await env.DECKS.get(`decks/${s.deck_id}/manifest.json`))?.json();
  if (!manifest || n > manifest.slides) return json({ error: 'range' }, 400);
  const obj = await env.DECKS.get(`decks/${s.deck_id}/${n}.${manifest.ext || 'webp'}`);
  if (!obj) return json({ error: 'missing' }, 404);

  const next = randomId();
  await env.DB.prepare('UPDATE sessions SET nonce = ?, last_at = ? WHERE id = ?').bind(next, now, s.id).run();
  await log(env, 'slide', { linkId: s.link_id, sessionId: s.id, detail: String(n), request });
  return new Response(obj.body, {
    headers: {
      ...SECURITY_HEADERS,
      'content-type': obj.httpMetadata?.contentType || 'image/webp',
      'content-disposition': 'inline; filename="x"',
      'x-next-nonce': next,
    },
  });
}

const PDFS = { 'sample-audit': sampleAuditPdf };
const MAX_PDFS = 3;

// High-level summary PDF, generated per viewer. Needs a live, verified session on the same
// link, and is capped per link. It never contains the detailed report data.
async function pdf(request, env, origin) {
  const body = await request.json().catch(() => null);
  const s = await loadSession(env, request, body);
  if (screenFor(s, request, origin)) return json({ error: 'blocked' }, 403);
  if (sessionDead(s) || !s.verified || !PDFS[s.deck_id]) return json({ error: 'gone' }, 410);
  // The detailed PDF holds the full report, so only open team access links get it.
  const detailed = body?.detailed === true;
  if (detailed && (!s.open_access || !PAGES[s.deck_id])) return json({ error: 'The detailed PDF is only available on open team access links.' }, 403);
  const team = await teamOf(env, s.link_id);
  if (team) {
    const dev = cookies(request).pd;
    const client = await clientOf(env, s.link_id, dev);
    if (!client || client.pdfs >= team.client_max) return json({ error: `Download limit reached (${team.client_max} per device). Ask the sender.` }, 429);
    await env.DB.prepare('UPDATE clients SET pdfs = pdfs + 1 WHERE link_id = ? AND device_id = ?').bind(s.link_id, dev).run();
  } else {
    const used = await env.DB.prepare("SELECT COUNT(*) AS n FROM events WHERE link_id = ? AND kind = 'pdf'").bind(s.link_id).first();
    if (used.n >= MAX_PDFS) return json({ error: `Download limit reached (${MAX_PDFS}). Ask the sender for a new link.` }, 429);
  }
  await log(env, 'pdf', { linkId: s.link_id, sessionId: s.id, detail: detailed ? 'detailed' : 'summary', request });
  const bytes = detailed
    ? buildDetailedPdf(PAGES[s.deck_id])
    : buildSummaryPdf(PDFS[s.deck_id], { viewer: s.viewer, session: s.id, mark: !s.open_access });
  const name = detailed ? 'audit-detailed.pdf' : 'audit-summary.pdf';
  return new Response(bytes, { headers: { 'content-type': 'application/pdf', 'content-disposition': `attachment; filename="${name}"`, ...SECURITY_HEADERS } });
}

const MAX_UNLOCKS = 2;
// Automation and abuse never get the self-service unlock; only a DevTools-style trip does.
const NO_UNLOCK = /^(webdriver|honeypot|page-replay|too-fast|rate-limit)$/;

async function unlocksLeft(env, link, team, client) {
  if (team) return NO_UNLOCK.test(client.tripped || '') ? 0 : Math.max(0, team.client_max - client.unlocks);
  if (NO_UNLOCK.test(link.tripped || '')) return 0;
  const row = await env.DB.prepare('SELECT used FROM unlocks WHERE link_id = ?').bind(link.id).first();
  return MAX_UNLOCKS - (row ? row.used : 0);
}

async function unlock(request, env, origin) {
  const perIp = await limit(env, `unlock:${ip(request)}`, 6, 60_000);
  if (!perIp.ok) return json({ error: 'slow down' }, 429);
  if (screenApi(request, origin)) return json({ error: 'no' }, 403);
  const body = await request.json().catch(() => null);
  const parsed = body && typeof body.k === 'string' ? await verifyLink(env.LINK_SECRET, decodeURIComponent(body.k)) : null;
  if (!parsed) return json({ error: 'invalid' }, 404);
  const link = await env.DB.prepare('SELECT * FROM links WHERE id = ?').bind(parsed.linkId).first();
  if (!link || link.revoked) return json({ error: 'invalid' }, 409);
  const team = await teamOf(env, link.id);
  const dev = cookies(request).pd;
  let left, write;
  if (team) {
    const client = await clientOf(env, link.id, dev);
    if (!client || !client.tripped) return json({ error: 'invalid' }, 409);
    left = await unlocksLeft(env, link, team, client);
    write = [env.DB.prepare('UPDATE clients SET tripped = NULL, unlocks = unlocks + 1 WHERE link_id = ? AND device_id = ?').bind(link.id, dev)];
  } else {
    if (!link.tripped) return json({ error: 'invalid' }, 409);
    if (link.device_id && dev !== link.device_id) return json({ error: 'device' }, 403);
    left = await unlocksLeft(env, link, null, null);
    write = [
      env.DB.prepare('INSERT INTO unlocks (link_id, used) VALUES (?, 1) ON CONFLICT(link_id) DO UPDATE SET used = used + 1').bind(link.id),
      env.DB.prepare('UPDATE links SET tripped = NULL WHERE id = ?').bind(link.id),
    ];
  }
  if (left <= 0) return json({ error: 'none left', left: 0 }, 403);
  await env.DB.batch(write);
  await log(env, 'reset', { linkId: link.id, detail: 'self-unlock', request });
  return json({ ok: true, left: left - 1 });
}

async function trip(request, env) {
  // Sent with navigator.sendBeacon when the page detects DevTools or automation.
  const body = await request.json().catch(() => null);
  const s = await loadSession(env, request, body);
  if (s && !s.tripped) await tripSession(env, s, String(body.reason || 'client').slice(0, 40), request);
  return new Response(null, { status: 204 });
}

async function honeypot(request, env) {
  // Hidden links no human sees or clicks. Any request here flags the session.
  const id = cookies(request).ps;
  if (id) {
    const s = await env.DB.prepare('SELECT s.*, (o.link_id IS NOT NULL) AS open_access FROM sessions s LEFT JOIN open_links o ON o.link_id = s.link_id WHERE s.id = ?').bind(id).first();
    if (s) await tripSession(env, s, 'honeypot', request);
  } else {
    await log(env, 'bot', { detail: 'honeypot', request });
  }
  return blankShell();
}

// ---------- admin API (Bearer ADMIN_TOKEN; put Cloudflare Access in front too) ----------

async function admin(request, env, url) {
  const auth = request.headers.get('authorization') || '';
  if (!env.ADMIN_TOKEN || auth !== `Bearer ${env.ADMIN_TOKEN}`) {
    const rl = await limit(env, `admin-fail:${ip(request)}`, 10, 10 * 60_000);
    return json({ error: rl.ok ? 'unauthorized' : 'locked' }, 401);
  }
  const parts = url.pathname.replace('/admin/api/', '').split('/');

  if (parts[0] === 'decks' && request.method === 'GET') {
    const list = await env.DECKS.list({ prefix: 'decks/', delimiter: '/' });
    return json({ decks: [...Object.keys(PAGES), ...list.delimitedPrefixes.map((p) => p.slice(6, -1))] });
  }

  if (parts[0] === 'events' && request.method === 'GET') {
    const { results } = await env.DB.prepare('SELECT * FROM events ORDER BY at DESC LIMIT 200').all();
    return json({ events: results });
  }

  if (parts[0] === 'links' && parts.length === 1 && request.method === 'GET') {
    const { results } = await env.DB.prepare('SELECT l.*, t.client_max, t.max_clients, (o.link_id IS NOT NULL) AS open_access, (SELECT COUNT(*) FROM clients c WHERE c.link_id = l.id) AS clients FROM links l LEFT JOIN team_links t ON t.link_id = l.id LEFT JOIN open_links o ON o.link_id = l.id ORDER BY l.created_at DESC LIMIT 200').all();
    return json({ links: results });
  }

  if (parts[0] === 'links' && parts.length === 1 && request.method === 'POST') {
    const b = await request.json().catch(() => ({}));
    const deckId = String(b.deckId || '');
    const team = b.team === true || b.team === 'true';
    const openAccess = b.openAccess === true || b.openAccess === 'true';
    if (openAccess && !team) return json({ error: 'Open team access is only for team links: tick "Team link" too' }, 400);
    const viewer = (team ? `Team: ${String(b.viewer || '').trim()}` : String(b.viewer || '')).slice(0, 120);
    if (!/^[a-z0-9-]{1,64}$/.test(deckId) || !viewer || viewer === 'Team:') return json({ error: 'deckId and viewer are required' }, 400);
    if (!PAGES[deckId] && !(await env.DECKS.head(`decks/${deckId}/manifest.json`))) return json({ error: 'deck not uploaded' }, 404);
    const days = Math.min(Math.max(Number(b.days) || 7, 1), 90);
    const maxViews = Math.min(Math.max(Number(b.maxViews) || (team ? 2000 : 20), 1), 5000);
    const id = randomId(12);
    let expiresAt = Date.now() + days * DAY;
    if (team) {
      // Optional expiry date; without one a team link lasts 90 days.
      const picked = b.expires ? Date.parse(`${b.expires}T23:59:59Z`) : NaN;
      expiresAt = Number.isFinite(picked) && picked > Date.now() ? Math.min(picked, Date.now() + 365 * DAY) : Date.now() + 90 * DAY;
    }
    await env.DB.prepare('INSERT INTO links (id, deck_id, viewer, expires_at, max_views, created_at) VALUES (?,?,?,?,?,?)')
      .bind(id, deckId, viewer, expiresAt, maxViews, Date.now()).run();
    if (team) {
      const clientMax = Math.min(Math.max(Math.round(Number(b.clientMax)) || 6, 1), 50);
      const maxClients = Math.min(Math.max(Math.round(Number(b.maxClients)) || 25, 1), 500);
      await env.DB.prepare('INSERT INTO team_links (link_id, client_max, max_clients) VALUES (?,?,?)').bind(id, clientMax, maxClients).run();
      if (openAccess) await env.DB.prepare('INSERT INTO open_links (link_id, created_at) VALUES (?,?)').bind(id, Date.now()).run();
    }
    const token = await signLink(env.LINK_SECRET, id, expiresAt);
    const link = PAGES[deckId] ? `${url.origin}/${deckId}?k=${encodeURIComponent(token)}` : `${url.origin}/v/${token}`;
    return json({ id, url: link, expiresAt, openAccess });
  }

  if (parts[0] === 'links' && parts.length === 3 && request.method === 'POST') {
    const [, id, action] = parts;
    if (action === 'revoke') await env.DB.prepare('UPDATE links SET revoked = 1 WHERE id = ?').bind(id).run();
    else if (action === 'reset') await env.DB.batch([
      env.DB.prepare('UPDATE links SET tripped = NULL WHERE id = ?').bind(id),
      env.DB.prepare('UPDATE clients SET tripped = NULL WHERE link_id = ?').bind(id),
    ]);
    else if (action === 'unbind') await env.DB.batch([
      env.DB.prepare('UPDATE links SET device_id = NULL WHERE id = ?').bind(id),
      env.DB.prepare('DELETE FROM clients WHERE link_id = ?').bind(id), // frees every device and its allowances
    ]);
    else return json({ error: 'unknown action' }, 400);
    await log(env, action, { linkId: id, request });
    return json({ ok: true });
  }

  return json({ error: 'not found' }, 404);
}
