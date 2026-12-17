import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildSummaryPdf, buildDetailedPdf } from '../src/pdf.js';

const page = JSON.parse(readFileSync(new URL('../src/pages/sample-audit.json', import.meta.url)));
const brief = JSON.parse(readFileSync(new URL('../src/pages/sample-audit.pdf.json', import.meta.url)));
const str = (b) => new TextDecoder().decode(b);

test('the summary PDF carries the viewer watermark unless turned off', () => {
  assert.match(str(buildSummaryPdf(brief, { viewer: 'Team: Ops', session: 'abcdef123456' })), /Team: Ops - abcdef12/);
  assert.doesNotMatch(str(buildSummaryPdf(brief, { viewer: 'Team: Ops', session: 'abcdef123456', mark: false })), /Team: Ops - abcdef12/);
});

test('the summary PDF is a valid two-page PDF', () => {
  const out = str(buildSummaryPdf(brief, { viewer: 'a@example.com', session: 'abcdef123456' }));
  assert.ok(out.startsWith('%PDF-1.4') && out.trimEnd().endsWith('%%EOF'));
  assert.equal(Number(out.match(/\/Type \/Pages \/Kids \[[^\]]*\] \/Count (\d+)/)[1]), 2);
});

test('the detailed PDF holds every finding and is a valid multi-page PDF', () => {
  const out = str(buildDetailedPdf(page));
  assert.ok(out.startsWith('%PDF-1.4') && out.trimEnd().endsWith('%%EOF'));
  const count = Number(out.match(/\/Type \/Pages \/Kids \[[^\]]*\] \/Count (\d+)/)[1]);
  assert.ok(count > 2);
  for (const f of page.findings) assert.ok(out.includes(`(${f.id}  `), `missing ${f.id}`);
});
