#!/usr/bin/env node
// Turns an HTML deck or report into slide images and uploads them to private R2.
// No text from the source HTML reaches the viewer, only pictures of it.
//
//   node scripts/build-deck.mjs examples/sample-deck/index.html sample-deck "Sample deck" [--upload]
//
// Slides are the elements matching --selector (default "section.slide, .slide, section").
// A page with no slide elements (a long report) is cut into 16:9 screens from top to bottom.

import { chromium } from 'playwright';
import { mkdirSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const args = process.argv.slice(2);
const flag = (name, def) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : def; };
const [src, deckId, title] = args.filter((a, i) => !a.startsWith('--') && !(args[i - 1] || '').startsWith('--selector'));
if (!src || !/^[a-z0-9-]{1,64}$/.test(deckId || '')) {
  console.error('usage: build-deck.mjs <file.html> <deck-id: a-z 0-9 -> [title] [--upload] [--selector css]');
  process.exit(1);
}
const WIDTH = 1920, HEIGHT = 1080;
const selector = flag('--selector', 'section.slide, .slide, section');
const out = resolve('out', deckId);
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: WIDTH, height: HEIGHT }, deviceScaleFactor: 1 });
await page.goto(pathToFileURL(resolve(src)).href, { waitUntil: 'networkidle' });
await page.addStyleTag({ content: '*{animation:none!important;transition:none!important}' });

let count = 0;
const slides = await page.$$(selector);
if (slides.length) {
  for (const el of slides) {
    count++;
    await el.scrollIntoViewIfNeeded();
    writeFileSync(join(out, `${count}.jpg`), await el.screenshot({ type: 'jpeg', quality: 88 }));
  }
} else {
  const total = await page.evaluate(() => document.documentElement.scrollHeight);
  for (let y = 0; y < total; y += HEIGHT) {
    count++;
    writeFileSync(join(out, `${count}.jpg`), await page.screenshot({ type: 'jpeg', quality: 88, clip: { x: 0, y, width: WIDTH, height: Math.min(HEIGHT, total - y) }, fullPage: true }));
  }
}
await browser.close();

const manifest = { title: title || deckId, slides: count, width: WIDTH, height: HEIGHT, ext: 'jpg', builtAt: new Date().toISOString() };
writeFileSync(join(out, 'manifest.json'), JSON.stringify(manifest, null, 2));
console.log(`Built ${count} slides into ${out}`);

if (args.includes('--upload')) {
  const put = (file, key, type) =>
    execFileSync('npx', ['wrangler', 'r2', 'object', 'put', `vibesafe-decks/${key}`, '--file', file, '--content-type', type, '--remote'], { stdio: 'inherit' });
  for (let i = 1; i <= count; i++) put(join(out, `${i}.jpg`), `decks/${deckId}/${i}.jpg`, 'image/jpeg');
  put(join(out, 'manifest.json'), `decks/${deckId}/manifest.json`, 'application/json');
  console.log(`Uploaded to R2 as decks/${deckId}/`);
}
