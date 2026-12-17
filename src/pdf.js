// A small dependency-free PDF writer (built-in Helvetica, vector shapes, internal links).
// buildSummaryPdf is the executive brief: no event names, IDs, code or fix steps.
// buildDetailedPdf is the full report, offered only on open team access links.

const WIDTHS = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const clean = (s) => String(s).replace(/[^\x20-\x7e]/g, (c) => ({ '·': '-', '–': '-', '—': '-', '‘': "'", '’': "'", '“': '"', '”': '"' })[c] || '?');
const esc = (s) => clean(s).replace(/([\\()])/g, '\\$1');
const tw = (s, size, bold) => clean(s).split('').reduce((a, c) => a + (WIDTHS[c.charCodeAt(0) - 32] || 556), 0) / 1000 * size * (bold ? 1.06 : 1);

function wrap(text, size, maxW, bold) {
  const lines = []; let cur = '';
  for (const w of String(text).split(/\s+/)) {
    const t = cur ? `${cur} ${w}` : w;
    if (tw(t, size, bold) > maxW && cur) { lines.push(cur); cur = w; } else cur = t;
  }
  if (cur) lines.push(cur);
  return lines;
}

const rgb = (h) => [1, 3, 5].map((i) => (parseInt(h.slice(i, i + 2), 16) / 255).toFixed(3)).join(' ');
const C = { navy: '#0f2a4a', teal: '#1b8a8f', ink: '#1f2933', mute: '#667085', line: '#e4e7ec', soft: '#f4f6f9', white: '#ffffff',
  Critical: '#b42318', High: '#e0661a', Medium: '#d9a406', Low: '#6b8e9b' };
const SEV = ['Critical', 'High', 'Medium', 'Low'];

export function buildSummaryPdf(d, { viewer, session, mark = true }) {
  const W = 595, H = 842, M = 40, CW = W - 2 * M;
  const FOOT = 'Executive summary for discussion purposes. Detailed technical specifications and supporting data are provided separately. Confidential.';
  const pages = [];
  let ops, links;
  const begin = () => { ops = []; links = []; pages.push({ ops, links }); };
  const rect = (x, t, w, h, fill) => ops.push(`${rgb(fill)} rg ${x} ${H - t - h} ${w} ${h} re f\n`);
  const text = (s, x, t, size, { bold = false, color = C.ink, align = 'l', w = 0 } = {}) => {
    let xx = x;
    if (align === 'r') xx = x + w - tw(s, size, bold); else if (align === 'c') xx = x + (w - tw(s, size, bold)) / 2;
    ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgb(color)} rg ${xx.toFixed(1)} ${(H - t).toFixed(1)} Td (${esc(s)}) Tj ET\n`);
  };
  const para = (s, x, t, size, w, opts = {}, lead = size * 1.4) => { let tt = t; for (const l of wrap(s, size, w, opts.bold)) { text(l, x, tt, size, opts); tt += lead; } return tt; };
  const link = (x, t, w, h, page, top) => links.push({ x, y: H - t - h, w, h, page, top });
  const chip = (sev, x, t) => { rect(x, t - 7.5, 38, 9.5, C[sev]); text(sev.toUpperCase(), x, t - 0.5, 6, { bold: true, color: C.white, align: 'c', w: 38 }); };

  const sevCount = Object.fromEntries(SEV.map((s) => [s, d.findings.filter((f) => f[1] === s).length]));
  const byId = Object.fromEntries(d.findings.map((f) => [f[0], f]));

  const watermark = () => {
    if (!mark) return; // open team access: no viewer watermark
    const wm = esc(`${viewer} - ${String(session).slice(0, 8)}`);
    ops.push(`q BT /F1 30 Tf 0.93 g 0.866 0.5 -0.5 0.866 120 250 Tm (${wm}) Tj ET Q\n`);
  };
  const footer = (i) => {
    rect(M, H - 52, CW, 0.6, C.line);
    text(FOOT, M, H - 38, 7, { color: C.mute });
    text(`Page ${i + 1} of 2`, M, H - 38, 7, { color: C.mute, align: 'r', w: CW });
  };
  const nav = (t, onDark) => {
    const items = [['Overview', 0, 842], ['Top priorities', 0, 330], ['Findings by theme', 1, 842]];
    let x = M;
    for (const [label, pg, top] of items) {
      const w = tw(label, 8, true) + 18;
      rect(x, t, w, 17, onDark ? '#1d4170' : C.soft);
      text(label, x, t + 11.5, 8, { bold: true, color: onDark ? C.white : C.navy, align: 'c', w });
      link(x, t, w, 17, pg, top);
      x += w + 6;
    }
  };

  // ---------- page 1 ----------
  begin(); watermark();
  rect(0, 0, W, 112, C.navy);
  rect(0, 112, W, 3, C.teal);
  text(d.kicker || 'VIBESAFE  |  AUDIT SUMMARY', M, 34, 8, { bold: true, color: '#7fd1d5' });
  text(d.heading || 'Audit: executive brief', M, 62, 22, { bold: true, color: C.white });
  text(`${d.client}   |   ${d.date}`, M, 82, 10, { color: '#c8d3e0' });
  text(`Prepared for ${viewer}`, M, 100, 8, { color: '#8fa3bb' });
  nav(124, false);
  let y = para(d.summary, M, 164, 10.5, CW, { color: C.ink }, 15);

  // KPI tiles
  y += 10;
  const tileW = (CW - 3 * 10) / 4;
  d.kpis.forEach((k, i) => {
    const x = M + i * (tileW + 10);
    rect(x, y, tileW, 62, C.soft); rect(x, y, 3, 62, i === 3 ? C.Critical : C.teal);
    text(k.value, x + 14, y + 29, 16, { bold: true, color: C.navy });
    text(k.label, x + 14, y + 47, 8, { color: C.mute });
  });
  y += 88;

  // severity chart + theme heat grid
  text('Findings by severity', M, y, 12, { bold: true, color: C.navy });
  text('Where the issues sit', M + 250, y, 12, { bold: true, color: C.navy });
  const top = y + 16, max = Math.max(...Object.values(sevCount));
  SEV.forEach((s, i) => {
    const t = top + i * 30;
    text(s, M, t + 12, 9, { color: C.ink });
    const bw = Math.max(6, (sevCount[s] / max) * 150);
    rect(M + 52, t, bw, 18, C[s]);
    text(String(sevCount[s]), M + 52 + bw + 6, t + 13, 10, { bold: true, color: C.ink });
  });
  const gx = M + 250, cols = SEV.map((_, i) => gx + 138 + i * 30);
  SEV.forEach((s, i) => text(s === 'Critical' ? 'Crit' : s === 'Medium' ? 'Med' : s, cols[i], top + 4, 7, { bold: true, color: C.mute, align: 'c', w: 26 }));
  d.themes.forEach(([name, ids], r) => {
    const t = top + 12 + r * 17;
    text(name, gx, t + 11, 8.5, { color: C.ink });
    SEV.forEach((s, i) => {
      const n = ids.filter((id) => byId[id][1] === s).length;
      rect(cols[i], t, 26, 14, n ? C[s] : C.soft);
      if (n) text(String(n), cols[i], t + 10.5, 8.5, { bold: true, color: C.white, align: 'c', w: 26 });
    });
  });
  y = top + 12 + d.themes.length * 17 + 16;

  // top priorities
  text('Top priorities', M, y, 12, { bold: true, color: C.navy });
  y += 14;
  d.top.forEach(([title, why], i) => {
    rect(M, y, CW, 42, i % 2 ? C.white : C.soft);
    rect(M, y, 34, 42, C.navy);
    text(String(i + 1), M, y + 27, 16, { bold: true, color: C.white, align: 'c', w: 34 });
    text(title, M + 48, y + 17, 10.5, { bold: true, color: C.ink });
    para(why, M + 48, y + 30, 8.8, CW - 60, { color: C.mute }, 11);
    y += 46;
  });
  footer(0);

  // ---------- page 2 ----------
  begin(); watermark();
  rect(0, 0, W, 48, C.navy); rect(0, 48, W, 3, C.teal);
  text('Findings by theme', M, 31, 16, { bold: true, color: C.white });
  nav(58, false);
  // direction strip
  y = 84;
  const colW = (CW - 2 * 8) / 3;
  d.direction.forEach((t, i) => {
    const x = M + i * (colW + 8);
    rect(x, y, colW, 38, C.soft); rect(x, y, 3, 38, [C.teal, C.High, C.Low][i] || C.teal);
    para(t, x + 10, y + 12, 7.6, colW - 16, { color: C.ink }, 9.2);
  });
  y += 46;
  d.themes.forEach(([name, ids]) => {
    rect(M, y, CW, 16, C.navy);
    text(name, M + 10, y + 11.5, 9.5, { bold: true, color: C.white });
    text(`${ids.length} item${ids.length > 1 ? 's' : ''}`, M, y + 11.5, 7.5, { color: '#c8d3e0', align: 'r', w: CW - 10 });
    y += 16;
    [...ids].sort((a, b) => SEV.indexOf(byId[a][1]) - SEV.indexOf(byId[b][1])).forEach((id, i) => {
      const f = byId[id];
      if (i % 2 === 0) rect(M, y, CW, 12.6, C.soft);
      chip(f[1], M + 8, y + 9.5);
      text(f[3], M + 56, y + 9.5, 8.2, { color: C.ink });
      text(f[5], M, y + 9.5, 7, { color: C.mute, align: 'r', w: CW - 8 });
      y += 12.6;
    });
    y += 3;
  });
  footer(1);

  return assemble(pages, W, H, d.title, 'Executive summary for discussion purposes');
}

function assemble(pages, W, H, title, subject) {
  const objs = [];
  const add = (s) => objs.push(s);
  add('<< /Type /Catalog /Pages 2 0 R >>');
  add(`<< /Type /Pages /Kids [${pages.map((_, i) => `${5 + i * 2} 0 R`).join(' ')}] /Count ${pages.length} >>`);
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  pages.forEach((p, i) => {
    const annots = p.links.map((l) => `<< /Type /Annot /Subtype /Link /Border [0 0 0] /Rect [${l.x} ${l.y} ${l.x + l.w} ${l.y + l.h}] /Dest [${5 + l.page * 2} 0 R /XYZ 0 ${l.top} 0] >>`).join(' ');
    add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${6 + i * 2} 0 R /Annots [${annots}] >>`);
    const body = p.ops.join('');
    add(`<< /Length ${body.length} >>\nstream\n${body}endstream`);
  });
  add(`<< /Title (${esc(title)}) /Subject (${esc(subject)}) /Producer (VibeSafe) >>`);
  let out = '%PDF-1.4\n';
  const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${objs.length} 0 R >>\nstartxref\n${x}\n%%EOF`;
  return new TextEncoder().encode(out);
}

// The full audit as a flowing, multi-page PDF: every finding with evidence, impact and fix,
// the funnel, journey, vendors, channels, payments, checkout by device, test backlog and fix plan.
export function buildDetailedPdf(d) {
  const W = 595, H = 842, M = 40, CW = W - 2 * M, BOTTOM = H - 60;
  const pages = [];
  let ops, y;
  const begin = () => {
    ops = []; pages.push({ ops, links: [] });
    rect(0, 0, W, 30, C.navy);
    text(`${d.title}  |  detailed report`, M, 19, 8, { bold: true, color: C.white });
    text(`${d.client}  |  ${d.date}`, M, 19, 8, { color: '#c8d3e0', align: 'r', w: CW });
    y = 54;
  };
  const rect = (x, t, w, h, fill) => ops.push(`${rgb(fill)} rg ${x} ${H - t - h} ${w} ${h} re f\n`);
  const text = (s, x, t, size, { bold = false, color = C.ink, align = 'l', w = 0 } = {}) => {
    let xx = x;
    if (align === 'r') xx = x + w - tw(s, size, bold); else if (align === 'c') xx = x + (w - tw(s, size, bold)) / 2;
    ops.push(`BT /${bold ? 'F2' : 'F1'} ${size} Tf ${rgb(color)} rg ${xx.toFixed(1)} ${(H - t).toFixed(1)} Td (${esc(s)}) Tj ET\n`);
  };
  const need = (h) => { if (y + h > BOTTOM) begin(); };
  // A paragraph that may run over several pages, optionally with a bold label in front.
  const para = (s, { size = 9, color = C.ink, bold = false, indent = 0, label = '', lead = size * 1.4, gap = 3 } = {}) => {
    const x = M + indent, w = CW - indent;
    const lw = label ? tw(`${label} `, size, true) : 0;
    const lines = wrap(String(s ?? ''), size, w - lw, bold);
    lines.forEach((l, i) => {
      need(lead);
      if (i === 0 && label) text(label, x, y + size, size, { bold: true, color: C.navy });
      text(l, x + lw, y + size, size, { bold, color });
      y += lead;
    });
    y += gap;
  };
  const heading = (s) => { need(60); y += 8; rect(M, y, CW, 20, C.navy); text(s, M + 10, y + 14, 11, { bold: true, color: C.white }); y += 28; };
  const sub = (s) => { need(40); y += 4; text(s, M, y + 11, 10.5, { bold: true, color: C.navy }); y += 17; };
  const chip = (sev, x, t) => { rect(x, t - 7.5, 40, 9.5, C[sev] || C.Low); text(String(sev).toUpperCase(), x, t - 0.5, 6, { bold: true, color: C.white, align: 'c', w: 40 }); };
  const row = (cells, widths, { bold = false, shade = false, size = 8 } = {}) => {
    const wrapped = cells.map((c, i) => wrap(String(c ?? ''), size, widths[i] - 6, bold));
    const h = Math.max(...wrapped.map((l) => l.length)) * size * 1.3 + 5;
    need(h);
    if (shade) rect(M, y, CW, h, C.soft);
    let x = M;
    wrapped.forEach((lines, i) => {
      lines.forEach((l, j) => text(l, x + 3, y + size + 2 + j * size * 1.3, size, { bold, color: bold ? C.navy : C.ink }));
      x += widths[i];
    });
    y += h;
  };
  const table = (head, rows, fr) => {
    const total = fr.reduce((a, b) => a + b, 0), widths = fr.map((f) => (f / total) * CW);
    row(head, widths, { bold: true });
    rect(M, y - 1, CW, 0.6, C.line);
    rows.forEach((r, i) => row(r, widths, { shade: i % 2 === 0 }));
    y += 6;
  };
  const src = (id) => (d.sources || []).find((x) => x.id === id)?.name || id;

  begin();
  text(`${d.title}: detailed report`, M, y + 20, 20, { bold: true, color: C.navy }); y += 32;
  if (d.property) para(d.property, { size: 9, color: C.mute, gap: 0 });
  if (d.container) para(d.container, { size: 9, color: C.mute });
  para(d.summary, { size: 10.5, lead: 15 });
  if (d.kpis) table(['Measure', 'Value'], d.kpis.map((k) => [k.label, k.value]), [3, 1]);
  if (d.sources) { sub('Sources'); table(['Source', 'Detail'], d.sources.map((x) => [x.name, x.detail]), [1, 2]); }

  heading(`Findings (${d.findings.length})`);
  const SEVS = ['Critical', 'High', 'Medium', 'Low'];
  [...d.findings].sort((a, b) => SEVS.indexOf(a.priority) - SEVS.indexOf(b.priority)).forEach((f) => {
    need(70);
    rect(M, y, CW, 0.6, C.line); y += 6;
    chip(f.priority, M, y + 9);
    text(`${f.id}  ${f.title}`, M + 48, y + 9, 10, { bold: true, color: C.ink });
    y += 15;
    para(`${f.area}  |  Owner: ${f.owner}  |  Effort: ${f.effort}  |  Sources: ${(f.sources || []).map(src).join(', ')}`, { size: 8, color: C.mute });
    para(f.evidence, { label: 'Evidence:' });
    para(f.impact, { label: 'Impact:' });
    para(f.fix, { label: 'Fix:', color: '#14532d' });
    y += 4;
  });

  if (d.funnel) { heading('Ecommerce funnel'); table(['Event', 'Count', 'Status', 'Note'], d.funnel.map((r) => [r.event, Number(r.count).toLocaleString('en-US'), r.status, r.note]), [2, 1, 1, 4]); }
  if (d.journey) { heading('Live journey'); table(['Step', 'dataLayer push', 'Sent', 'Verdict', 'Note'], d.journey.map((r) => [r.step, r.push, r.sent, r.verdict, r.note]), [1.3, 2, 2, 0.8, 2.5]); }
  if (d.vendors) { heading('Third parties'); table(['Vendor', 'Steps', 'Sends', 'Gap', 'Ref'], d.vendors.map((r) => [r.vendor, r.steps, r.sends, r.gap, r.ref]), [1.5, 1, 2.5, 2.5, 0.8]); }
  if (d.channels) {
    heading('Channels');
    table(['Channel', 'Sessions', 'Engagement', 'Avg duration (s)', 'Revenue'], d.channels.map((r) => [r.channel, Number(r.sessions).toLocaleString('en-US'), `${Math.round(r.engagement * 100)}%`, r.duration, Number(r.revenue).toLocaleString('en-US')]), [2, 1, 1, 1, 1]);
  }
  if (d.payments) {
    heading('Payments checks');
    para(d.payments.intro, { size: 9, color: C.mute });
    table(['ID', 'Severity', 'Status', 'Check', 'Effect', 'How to confirm'], d.payments.checks, [0.6, 0.9, 0.9, 2.2, 2.5, 2.5]);
  }
  if (d.devices) {
    heading('Checkout by device');
    para(d.devices.note, { size: 9, color: C.mute });
    const pct = (a, b) => `${Math.round((a / b) * 100)}%`;
    table(['Operating system', 'Began checkout', 'Purchased', 'Completion'],
      [...d.devices.os.map((r) => [r.os, r.began, r.bought, pct(r.bought, r.began)]), ['All', d.devices.total.began, d.devices.total.bought, pct(d.devices.total.bought, d.devices.total.began)]], [2, 1, 1, 1]);
  }
  if (d.cro) {
    heading('Conversion test backlog');
    para(d.cro.note, { size: 9, color: C.mute });
    table(['ID', 'Priority', 'Method', 'Effort', 'Hypothesis', 'Change', 'Metric'], d.cro.items, [0.5, 0.8, 1, 0.8, 2.2, 2.6, 1.4]);
  }
  if (d.plan) {
    heading('Fix plan');
    d.plan.forEach((p) => { sub(p.phase); table(['ID', 'Action', 'Findings'], p.items.map((i) => [i.id, i.text, i.ref]), [0.6, 5, 1.2]); });
  }

  pages.forEach((p, i) => {
    p.ops.push(`${rgb(C.line)} rg ${M} ${52 - 0.6} ${CW} 0.6 re f\n`);
    p.ops.push(`BT /F1 7 Tf ${rgb(C.mute)} rg ${M} 40 Td (${esc('Confidential. Detailed report shared with the internal team.')}) Tj ET\n`);
    const label = `Page ${i + 1} of ${pages.length}`;
    p.ops.push(`BT /F1 7 Tf ${rgb(C.mute)} rg ${(M + CW - tw(label, 7)).toFixed(1)} 40 Td (${esc(label)}) Tj ET\n`);
  });
  return assemble(pages, W, H, `${d.title} - detailed report`, 'Detailed report');
}
