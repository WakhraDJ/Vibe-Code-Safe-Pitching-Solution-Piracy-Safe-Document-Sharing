(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  let token = sessionStorage.getItem('vibesafe-admin') || '';
  $('token').value = token;

  async function call(path, opts = {}) {
    const res = await fetch(`/admin/api/${path}`, {
      ...opts,
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { throw new Error(`The server did not answer with data (HTTP ${res.status}). Check that the Worker is deployed and its secrets are set.`); }
    if (!res.ok) throw new Error(data.error === 'unauthorized' ? 'Wrong admin token' : data.error || `HTTP ${res.status}`);
    return data;
  }

  const cell = (text, cls) => { const td = document.createElement('td'); td.textContent = text; if (cls) td.className = cls; return td; };
  const when = (ms) => new Date(ms).toLocaleString();

  async function refresh() {
    if (!token) return;
    const [{ decks }, { links }, { events }] = await Promise.all([call('decks'), call('links'), call('events')]);
    $('deck').replaceChildren(...decks.map((d) => Object.assign(document.createElement('option'), { value: d, textContent: d })));

    $('links').tBodies[0].replaceChildren(...links.map((l) => {
      const tr = document.createElement('tr');
      const state = l.revoked ? 'revoked' : l.tripped ? `blocked: ${l.tripped}` : l.expires_at < Date.now() ? 'expired' : 'active';
      tr.append(cell(l.open_access ? `${l.viewer} [open access]` : l.viewer, l.open_access ? 'warn' : ''), cell(l.deck_id), cell(l.max_clients ? `${l.views} opens, ${l.clients}/${l.max_clients} devices, ${l.client_max} each` : `${l.views}/${l.max_views}`), cell(when(l.expires_at)), cell(state, state === 'active' ? 'ok' : 'bad'));
      const actions = document.createElement('td');
      for (const a of ['revoke', 'reset', 'unbind']) {
        const b = Object.assign(document.createElement('button'), { textContent: a });
        b.onclick = async () => { await call(`links/${l.id}/${a}`, { method: 'POST' }); refresh(); };
        actions.append(b);
      }
      tr.append(actions);
      return tr;
    }));

    $('events').tBodies[0].replaceChildren(...events.map((e) => {
      const tr = document.createElement('tr');
      tr.append(cell(when(e.at)), cell(e.kind, ['trip', 'bot', 'blocked'].includes(e.kind) ? 'bad' : ''), cell(e.link_id || ''), cell(e.detail || ''), cell(e.ip || ''));
      return tr;
    }));
  }

  $('save').onclick = () => { token = $('token').value.trim(); sessionStorage.setItem('vibesafe-admin', token); refresh().catch((e) => alert(e.message)); };
  $('openAccess').onchange = () => { if ($('openAccess').checked) $('team').checked = true; };
  $('team').onchange = () => { if (!$('team').checked) $('openAccess').checked = false; };
  $('create').onsubmit = async (e) => {
    e.preventDefault();
    try {
      const r = await call('links', { method: 'POST', body: JSON.stringify({ deckId: $('deck').value, viewer: $('viewer').value, days: $('days').value, maxViews: $('maxViews').value, team: $('team').checked, openAccess: $('openAccess').checked, clientMax: $('clientMax').value, maxClients: $('maxClients').value, expires: $('expires').value }) });
      $('newlink').textContent = r.openAccess ? `${r.url}  (open team access: copy allowed, no watermark)` : r.url;
      refresh();
    } catch (err) { alert(err.message); }
  };
  refresh().catch(() => {});
})();
