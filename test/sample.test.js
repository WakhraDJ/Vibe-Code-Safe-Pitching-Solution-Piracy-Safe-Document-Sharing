import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const page = JSON.parse(readFileSync(new URL('../src/pages/sample-audit.json', import.meta.url)));
const brief = JSON.parse(readFileSync(new URL('../src/pages/sample-audit.pdf.json', import.meta.url)));

test('every finding referenced by the sample exists', () => {
  const ids = new Set([...page.findings.map((f) => f.id), ...page.payments.checks.map((c) => c[0])]);
  const refs = [
    ...page.plan.flatMap((p) => p.items.flatMap((i) => i.ref.split(', '))),
    ...page.vendors.flatMap((v) => (v.ref ? v.ref.split(', ') : [])),
    ...page.funnel.flatMap((r) => r.note.match(/F\d+/g) || []),
  ];
  for (const r of refs) assert.ok(ids.has(r), `unknown reference ${r}`);
  const briefIds = new Set(brief.findings.map((f) => f[0]));
  for (const [, list] of brief.themes) for (const id of list) assert.ok(briefIds.has(id), `theme lists unknown ${id}`);
});

test('the sample is clearly marked as dummy data', () => {
  assert.match(page.client, /fictional/i);
  assert.match(page.notice, /dummy/i);
  assert.match(brief.summary, /fictional/i);
});
