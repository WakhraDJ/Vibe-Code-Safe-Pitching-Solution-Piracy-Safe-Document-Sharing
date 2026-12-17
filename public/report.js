// Interactive report page (the sample is a measurement audit). Content arrives as JSON from /api/page after the proof-of-work
// check, once per session, and is built with DOM APIs (no HTML strings from data).
(() => {
  'use strict';
  const app = document.getElementById('app');
  if (!app) return;
  const session = app.dataset.session;
  const challenge = app.dataset.challenge;
  const bits = Number(app.dataset.bits || 16);
  const status = document.getElementById('status');

  window.__vibesafeWipe = () => { app.replaceChildren(); };

  // ---------- small DOM helper ----------
  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'style') Object.assign(el.style, v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const c of children.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : String(c));
    return el;
  }
  const fmt = (n) => (n == null ? '–' : Number(n).toLocaleString('en-US'));
  const pct = (n) => (n == null ? '–' : `${Math.round(n * 100)}%`);

  // ---------- proof of work + fetch ----------
  const enc = new TextEncoder();
  async function zeros(text) {
    const b = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)));
    let n = 0;
    for (const x of b) { if (x === 0) { n += 8; continue; } return n + Math.clz32(x) - 24; }
    return n;
  }
  async function solve() {
    for (let base = 0; ; base += 512) {
      const batch = [];
      for (let i = 0; i < 512; i++) batch.push(zeros(`${challenge}:${(base + i).toString(36)}`));
      const hit = (await Promise.all(batch)).findIndex((z) => z >= bits);
      if (hit >= 0) return (base + hit).toString(36);
    }
  }
  const api = (path, body) => fetch(path, {
    method: 'POST', credentials: 'same-origin',
    headers: { 'content-type': 'application/json', 'x-vibesafe': '1' },
    body: JSON.stringify({ session, ...body }),
  });

  function watermark(text) {
    if (!text) return; // open team access
    const c = document.createElement('canvas');
    c.width = 560; c.height = 320;
    const x = c.getContext('2d');
    x.translate(280, 160); x.rotate(-Math.PI / 8);
    x.font = '500 15px system-ui, sans-serif';
    x.fillStyle = 'rgba(100,100,115,0.10)';
    x.textAlign = 'center';
    x.fillText(text, 0, 0);
    document.getElementById('wm').style.backgroundImage = `url(${c.toDataURL()})`;
  }

  // ---------- views ----------
  const PRIORITIES = ['Critical', 'High', 'Medium', 'Low'];
  let data, state = { tab: 'overview', priority: new Set(), owner: '', source: new Set(), q: '', open: new Set() };

  const badge = (p) => h('span', { class: `badge p-${p.toLowerCase()}` }, p);
  const srcName = (id) => data.sources.find((s) => s.id === id)?.name || id;

  function pdfButton(detailed = false) {
    const note = h('span', { class: 'pdf-note' }, detailed ? 'Full report, every finding with evidence and fix' : 'Executive summary, 2 pages');
    const btn = h('button', { class: 'pdf-btn', type: 'button' }, detailed ? 'Download detailed PDF' : 'Download PDF summary');
    btn.addEventListener('click', async () => {
      btn.disabled = true; note.textContent = 'Preparing…';
      try {
        const r = await api('/api/pdf', detailed ? { detailed: true } : {});
        if (!r.ok) { const e = await r.json().catch(() => ({})); note.textContent = e.error || 'Could not prepare the PDF.'; return; }
        const url = URL.createObjectURL(await r.blob());
        const a = document.createElement('a'); a.href = url; a.download = detailed ? 'audit-detailed.pdf' : 'audit-summary.pdf';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10000);
        note.textContent = 'Downloaded';
      } catch (_) { note.textContent = 'Could not prepare the PDF.'; } finally { btn.disabled = false; }
    });
    return h('p', { class: 'pdf-row' }, btn, note);
  }

  function header() {
    return h('header', { class: 'top' },
      h('div', { class: 'brand' }, 'VibeSafe · Sample audit'),
      h('h1', {}, data.title),
      h('p', { class: 'meta' }, `${data.client} · ${data.date}`),
      h('p', { class: 'meta small' }, `${data.property} · ${data.container}`),
      h('p', { class: 'summary' }, data.summary),
      pdfButton(),
      app.dataset.open === '1' ? pdfButton(true) : null,
      h('div', { class: 'kpis' }, data.kpis.map((k) => h('div', { class: `kpi${k.bad ? ' bad' : ''}` }, h('div', { class: 'kv' }, k.value), h('div', { class: 'kl' }, k.label)))),
    );
  }

  const TABS = [['overview', 'Overview'], ['findings', 'Findings'], ['funnel', 'Funnel'], ['journey', 'Live journey'], ['vendors', 'Third parties'], ['channels', 'Channels'], ['payments', 'Payments'], ['devices', 'Checkout by device'], ['cro', 'Test backlog'], ['plan', 'Fix plan']];
  function tabs() {
    return h('nav', { class: 'tabs', role: 'tablist' }, TABS.map(([id, label]) =>
      h('button', { role: 'tab', 'aria-selected': String(state.tab === id), class: state.tab === id ? 'on' : '', onclick: () => go(id) }, label)));
  }

  function go(tab, patch = {}) { Object.assign(state, { tab }, patch); render(); const a = document.getElementById('tabs-anchor'); if (a && window.scrollY > a.offsetTop) window.scrollTo({ top: a.offsetTop }); }

  function overview() {
    const counts = Object.fromEntries(PRIORITIES.map((p) => [p, data.findings.filter((f) => f.priority === p).length]));
    const owners = {};
    for (const f of data.findings) owners[f.owner] = (owners[f.owner] || 0) + 1;
    const top = data.findings.filter((f) => f.priority === 'Critical' || f.priority === 'High');
    return h('section', {},
      h('h2', {}, `${data.findings.length} findings`),
      h('div', { class: 'pcards' }, PRIORITIES.map((p) => h('button', { class: `pcard p-${p.toLowerCase()}`, onclick: () => go('findings', { priority: new Set([p]) }) },
        h('div', { class: 'pn' }, counts[p]), h('div', {}, p)))),
      h('h3', {}, 'What to fix first'),
      h('ol', { class: 'toplist' }, top.map((f) => h('li', {}, badge(f.priority), ' ',
        h('a', { href: `#${f.id}`, onclick: (e) => { e.preventDefault(); go('findings', { open: new Set([f.id]), priority: new Set(), q: '' }); } }, f.title),
        h('span', { class: 'muted' }, ` · ${f.owner}`)))),
      h('h3', {}, 'Who owns the work'),
      h('div', { class: 'owners' }, Object.entries(owners).sort((a, b) => b[1] - a[1]).map(([o, n]) =>
        h('button', { class: 'chip', onclick: () => go('findings', { owner: o, priority: new Set() }) }, `${o} · ${n}`))),
      h('h3', {}, 'Sources'),
      h('ul', { class: 'sources' }, data.sources.map((s) => h('li', {}, h('strong', {}, s.name), ` · ${s.detail}`))),
    );
  }

  function findings() {
    const owners = [...new Set(data.findings.map((f) => f.owner))].sort();
    const list = data.findings.filter((f) =>
      (!state.priority.size || state.priority.has(f.priority)) &&
      (!state.owner || f.owner === state.owner) &&
      (!state.source.size || f.sources.some((s) => state.source.has(s))));
    const toggle = (set, v) => { set.has(v) ? set.delete(v) : set.add(v); render(); };
    const search = h('input', { type: 'search', placeholder: 'Search findings', value: state.q, oninput: (e) => { state.q = e.target.value; renderList(); } });
    const holder = h('div', { class: 'cards' });
    function renderList() {
      const ql = state.q.toLowerCase();
      const rows = list.filter((f) => !ql || `${f.id} ${f.title} ${f.evidence} ${f.fix} ${f.area}`.toLowerCase().includes(ql));
      holder.replaceChildren(...(rows.length ? rows.map(card) : [h('p', { class: 'muted' }, 'No findings match these filters.')]));
    }
    renderList();
    return h('section', {},
      h('div', { class: 'filters' },
        h('div', { class: 'group' }, PRIORITIES.map((p) => h('button', { class: `chip p-${p.toLowerCase()}${state.priority.has(p) ? ' on' : ''}`, onclick: () => toggle(state.priority, p) }, p))),
        h('div', { class: 'group' }, data.sources.map((s) => h('button', { class: `chip${state.source.has(s.id) ? ' on' : ''}`, onclick: () => toggle(state.source, s.id) }, s.name))),
        h('select', { onchange: (e) => { state.owner = e.target.value; render(); } },
          h('option', { value: '' }, 'All owners'), owners.map((o) => h('option', { value: o, selected: state.owner === o }, o))),
        search,
        (state.priority.size || state.source.size || state.owner || state.q) ? h('button', { class: 'link', onclick: () => { Object.assign(state, { priority: new Set(), source: new Set(), owner: '', q: '' }); render(); } }, 'Clear') : null,
      ),
      holder,
    );
  }

  function card(f) {
    const open = state.open.has(f.id);
    return h('article', { class: `card${open ? ' open' : ''}`, id: f.id },
      h('button', { class: 'card-head', 'aria-expanded': String(open), onclick: () => { open ? state.open.delete(f.id) : state.open.add(f.id); render(); } },
        h('span', { class: 'fid' }, f.id), badge(f.priority), h('span', { class: 'ft' }, f.title),
        h('span', { class: 'fmeta' }, `${f.area} · ${f.owner} · ${f.effort} effort`)),
      open ? h('div', { class: 'card-body' },
        h('h4', {}, 'Evidence'), h('p', {}, f.evidence),
        h('h4', {}, 'Impact'), h('p', {}, f.impact),
        h('h4', {}, 'Fix'), h('p', { class: 'fix' }, f.fix),
        h('div', { class: 'srcs' }, 'Found in: ', f.sources.map((s) => h('span', { class: 'chip small' }, srcName(s))))) : null,
    );
  }

  function funnel() {
    const max = Math.log10(Math.max(...data.funnel.map((r) => r.count)) + 1);
    const label = { ok: 'Working', missing: 'Missing', misleading: 'Misleading', doubled: 'Double counted' };
    return h('section', {},
      h('h2', {}, 'Ecommerce events, last 90 days'),
      h('p', { class: 'muted' }, 'Bar length uses a log scale so small and large counts both show. Click a row to open its finding.'),
      h('div', { class: 'funnel' }, data.funnel.map((r) => {
        const ref = (r.note.match(/F\d+/) || [])[0];
        return h('button', { class: `frow s-${r.status}`, onclick: () => ref && go('findings', { open: new Set([ref]), priority: new Set(), source: new Set(), owner: '', q: '' }) },
          h('span', { class: 'fe' }, r.event),
          h('span', { class: 'fbar' }, h('span', { class: 'fill', style: { width: `${Math.max(r.count ? 2 : 0, (Math.log10(r.count + 1) / max) * 100)}%` } })),
          h('span', { class: 'fc' }, fmt(r.count)),
          h('span', { class: `fs s-${r.status}` }, label[r.status]),
          h('span', { class: 'fn' }, r.note));
      })),
    );
  }

  function journey() {
    const v = { ok: 'OK', warn: 'Issue', bad: 'Broken', na: 'Not tested' };
    return h('section', {},
      h('h2', {}, 'What happened in a live browser session'),
      h('p', { class: 'muted' }, data.journeyNote || ''),
      h('ol', { class: 'steps' }, data.journey.map((s, i) => h('li', { class: `step v-${s.verdict}` },
        h('div', { class: 'sn' }, String(i + 1)),
        h('div', { class: 'sb' },
          h('div', { class: 'st' }, s.step, ' ', h('span', { class: `vb v-${s.verdict}` }, v[s.verdict])),
          h('div', { class: 'sg' }, h('div', {}, h('span', { class: 'k' }, 'Site pushed'), s.push), h('div', {}, h('span', { class: 'k' }, 'Analytics received'), s.sent)),
          h('div', { class: 'note' }, s.note))))),
    );
  }

  function vendors() {
    const openRef = (r) => go('findings', { open: new Set([r]), priority: new Set(), source: new Set(), owner: '', q: '' });
    return h('section', {},
      h('h2', {}, 'What each tracker receives'),
      h('p', { class: 'muted' }, 'From the live browser session. Tap a finding to open it.'),
      h('div', { class: 'vlist' }, data.vendors.map((v) => h('article', { class: 'vcard' },
        h('div', { class: 'vh' }, h('strong', {}, v.vendor), h('span', { class: 'muted' }, ` · ${v.steps}`)),
        h('div', { class: 'sg' }, h('div', {}, h('span', { class: 'k' }, 'Sends'), v.sends), h('div', {}, h('span', { class: 'k' }, 'Gap'), v.gap)),
        v.ref ? h('div', {}, v.ref.split(', ').map((r) => h('button', { class: 'chip small', onclick: () => openRef(r) }, r))) : null))),
    );
  }

  let sortKey = 'sessions', sortDir = -1;
  function channels() {
    const total = data.channels.reduce((a, c) => a + c.sessions, 0);
    const rows = [...data.channels].sort((a, b) => ((a[sortKey] ?? -1) > (b[sortKey] ?? -1) ? 1 : -1) * sortDir);
    const th = (key, label) => h('th', { class: sortKey === key ? 'sorted' : '', onclick: () => { sortDir = sortKey === key ? -sortDir : -1; sortKey = key; render(); } }, label, sortKey === key ? (sortDir < 0 ? ' ↓' : ' ↑') : '');
    return h('section', {},
      h('h2', {}, 'Traffic by channel, last 90 days'),
      h('p', { class: 'muted' }, data.channelsNote || 'Click a heading to sort.'),
      h('div', { class: 'tblwrap' }, h('table', { class: 'tbl' },
        h('thead', {}, h('tr', {}, th('channel', 'Channel'), th('sessions', 'Sessions'), h('th', {}, 'Share'), th('engagement', 'Engagement'), th('duration', 'Avg. session (s)'), th('revenue', data.currency ? `Revenue (${data.currency})` : 'Revenue'))),
        h('tbody', {}, rows.map((c) => h('tr', { class: c.channel === 'Direct' ? 'hl' : '' },
          h('td', {}, c.channel), h('td', { class: 'num' }, fmt(c.sessions)),
          h('td', {}, h('span', { class: 'share' }, h('span', { class: 'fill', style: { width: `${(c.sessions / total) * 100}%` } })), ` ${Math.round((c.sessions / total) * 100)}%`),
          h('td', { class: 'num' }, pct(c.engagement)), h('td', { class: 'num' }, c.duration == null ? '–' : fmt(c.duration)), h('td', { class: 'num' }, fmt(c.revenue))))))),
    );
  }

  function plan() {
    const DONE_KEY = `vibesafe-plan-${data.title}`;
    const done = new Set(JSON.parse(localStorage.getItem(DONE_KEY) || '[]'));
    const all = data.plan.flatMap((p) => p.items);
    const save = () => localStorage.setItem(DONE_KEY, JSON.stringify([...done]));
    return h('section', {},
      h('h2', {}, 'Fix plan'),
      h('div', { class: 'progress' }, h('span', { class: 'fill', style: { width: `${(done.size / all.length) * 100}%` } })),
      h('p', { class: 'muted' }, `${done.size} of ${all.length} done. Ticks are saved in this browser only.`),
      data.plan.map((p) => h('div', { class: 'phase' }, h('h3', {}, p.phase),
        h('ul', { class: 'checks' }, p.items.map((it) => h('li', { class: done.has(it.id) ? 'done' : '' },
          h('label', {}, h('input', { type: 'checkbox', checked: done.has(it.id), onchange: (e) => { e.target.checked ? done.add(it.id) : done.delete(it.id); save(); render(); } }), ' ', it.text),
          ' ', it.ref.split(', ').map((r) => h('button', { class: 'chip small', onclick: () => (r.startsWith('PY') ? go('payments') : go('findings', { open: new Set([r]), priority: new Set(), source: new Set(), owner: '', q: '' })) }, r))))))),
    );
  }

  function payments() {
    const P = data.payments;
    const tone = { Verified: 'ok', 'Partly verified': 'warn', Confirm: 'todo' };
    return h('section', {},
      h('h2', {}, 'Payment step'),
      h('p', { class: 'muted' }, P.intro),
      h('div', { class: 'pay' }, P.checks.map(([id, sev, status, title, effect, how]) => {
        const base = sev.split(' ')[0];
        return h('article', { class: 'card open' },
          h('div', { class: 'card-head static' }, h('span', { class: 'fid' }, id), badge(base), h('span', { class: 'ft' }, title),
            h('span', { class: `status st-${tone[status]}` }, status === 'Confirm' ? 'To confirm' : status)),
          h('div', { class: 'card-body' },
            sev.includes('if') ? h('p', { class: 'muted' }, `Severity: ${sev}`) : null,
            h('h4', {}, 'Why it matters'), h('p', {}, effect),
            h('h4', {}, 'How to confirm'), h('p', { class: 'fix' }, how)));
      })));
  }

  function devices() {
    const U = data.devices, pct = (a, b) => Math.round((a / b) * 100);
    const rows = [...U.os].sort((a, b) => b.bought / b.began - a.bought / a.began);
    return h('section', {},
      h('h2', {}, 'Checkout completion by device'),
      h('p', { class: 'muted' }, U.note),
      h('div', { class: 'device-total' }, h('strong', {}, `${pct(U.total.bought, U.total.began)}%`), ` of ${fmt(U.total.began)} users who began checkout went on to purchase (${fmt(U.total.bought)}).`),
      h('div', { class: 'osbars' }, rows.map((r) => h('div', { class: 'osrow' },
        h('span', { class: 'osn' }, r.os),
        h('span', { class: 'osbar' }, h('span', { class: `fill ${pct(r.bought, r.began) < 26 ? 'low' : ''}`, style: { width: `${(r.bought / r.began) * 100 * 2}%` } })),
        h('span', { class: 'osv' }, `${pct(r.bought, r.began)}%`),
        h('span', { class: 'muted' }, `${fmt(r.bought)} of ${fmt(r.began)}`)))),
      U.footnote ? h('p', { class: 'muted' }, U.footnote) : null);
  }

  function cro() {
    const C = data.cro;
    return h('section', {},
      h('h2', {}, 'Test backlog'),
      h('p', { class: 'muted' }, C.note),
      h('div', { class: 'table-wrap' }, h('table', {},
        h('thead', {}, h('tr', {}, ['ID', 'Priority', 'Hypothesis', 'Change', 'Metric', 'Effort', 'Method'].map((x) => h('th', {}, x)))),
        h('tbody', {}, C.items.map(([id, pr, method, eff, hyp, change, metric]) => h('tr', {},
          h('td', {}, id), h('td', {}, badge(pr)), h('td', {}, hyp), h('td', {}, change), h('td', {}, metric), h('td', {}, eff), h('td', {}, method)))))));
  }

  const VIEWS = { overview, findings, funnel, journey, vendors, channels, payments, devices, cro, plan };
  function render() {
    app.replaceChildren(header(), h('div', { id: 'tabs-anchor' }), tabs(), h('main', {}, VIEWS[state.tab]()), h('footer', {}, app.dataset.open === '1' ? `${data.notice || 'Confidential.'} Shared through VibeSafe with open team access; this view is logged.` : `${data.notice || 'Confidential.'} Shared through VibeSafe; this view is watermarked and logged.`,
      h('a', { href: '/hp/archive', class: 'hp', tabindex: '-1', 'aria-hidden': 'true' }, 'archive')));
    const on = document.querySelector('.tabs button.on');
    if (on) on.parentElement.scrollLeft = on.offsetLeft - 16;
    if (state.tab === 'findings' && state.open.size === 1) {
      const el = document.getElementById([...state.open][0]);
      if (el) el.scrollIntoView({ block: 'start' });
    }
  }

  async function start() {
    const nonce = await solve();
    const r1 = await api('/api/pow', { nonce, webdriver: navigator.webdriver === true });
    if (!r1.ok) throw new Error('pow');
    const meta = await r1.json();
    const r2 = await api('/api/page', { nonce: meta.nonce });
    if (!r2.ok) throw new Error('page');
    data = await r2.json();
    document.title = data.title;
    watermark(meta.watermark);
    status.remove();
    render();
  }

  start().catch(() => { status.textContent = 'This page could not be opened. Ask the sender for a new link.'; });
})();
