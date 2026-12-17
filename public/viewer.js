// Secure slide player: proves it is a real browser (proof of work), then fetches one
// slide at a time, draws it on a canvas with a per-viewer watermark, and keeps only
// the current slide in memory.
(() => {
  'use strict';
  const app = document.getElementById('app');
  if (!app) return;
  const session = app.dataset.session;
  const challenge = app.dataset.challenge;
  const bits = Number(app.dataset.bits || 16);
  const canvas = document.getElementById('stage');
  const ctx = canvas.getContext('2d');
  const status = document.getElementById('status');
  const controls = document.getElementById('controls');
  const counter = document.getElementById('counter');

  let deck = null;
  let nonce = null;
  let current = 0;
  let bitmap = null;
  let busy = false;
  let lastFetch = 0;
  const MIN_GAP = 350; // stays above the server's minimum interval

  window.__vibesafeWipe = () => {
    if (bitmap) bitmap.close();
    bitmap = null;
    deck = null;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
  };

  const enc = new TextEncoder();
  async function leadingZeros(text) {
    const b = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(text)));
    let n = 0;
    for (const x of b) { if (x === 0) { n += 8; continue; } return n + Math.clz32(x) - 24; }
    return n;
  }

  async function solve() {
    for (let base = 0; ; base += 512) {
      const batch = [];
      for (let i = 0; i < 512; i++) batch.push(leadingZeros(`${challenge}:${(base + i).toString(36)}`));
      const res = await Promise.all(batch);
      const hit = res.findIndex((z) => z >= bits);
      if (hit >= 0) return (base + hit).toString(36);
    }
  }

  async function api(path, body) {
    return fetch(path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'content-type': 'application/json', 'x-vibesafe': '1' },
      body: JSON.stringify({ session, ...body }),
    });
  }

  function end(message) {
    window.__vibesafeWipe();
    controls.hidden = true;
    canvas.hidden = true;
    status.hidden = false;
    status.textContent = message;
  }

  function fit() {
    if (!deck) return;
    const ratio = deck.width / deck.height;
    const w = Math.min(window.innerWidth, window.innerHeight * ratio);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${w / ratio}px`;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round((w / ratio) * dpr);
    draw();
  }

  function watermark() {
    if (!deck.watermark) return; // open team access
    const { width: W, height: H } = canvas;
    const size = Math.max(14, Math.round(W / 55));
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate(-Math.PI / 7);
    ctx.font = `500 ${size}px system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(110,110,120,0.10)';
    ctx.textAlign = 'center';
    const stepX = ctx.measureText(deck.watermark).width + size * 6;
    const stepY = size * 7;
    for (let y = -H; y < H; y += stepY) {
      for (let x = -W; x < W; x += stepX) ctx.fillText(deck.watermark, x + ((y / stepY) % 2) * (stepX / 2), y);
    }
    ctx.restore();
    // A faint second layer in a fixed corner pattern, hard to notice and to crop away.
    ctx.save();
    ctx.font = `${Math.max(9, size / 2)}px monospace`;
    ctx.fillStyle = 'rgba(0,0,0,0.02)';
    for (let y = size; y < H; y += size * 3) ctx.fillText(session.slice(0, 12), (y * 7) % W, y);
    ctx.restore();
  }

  function draw() {
    if (!bitmap || !deck) return;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    watermark();
    counter.textContent = `${current} / ${deck.slides}`;
  }

  async function show(n) {
    if (!deck || busy || n < 1 || n > deck.slides || n === current) return;
    const wait = MIN_GAP - (Date.now() - lastFetch);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    busy = true;
    try {
      lastFetch = Date.now();
      const res = await api('/api/slide', { n, nonce });
      if (res.status === 410 || res.status === 403) return end('This view has ended. Ask the sender for a new link.');
      if (!res.ok) return;
      nonce = res.headers.get('x-next-nonce');
      const next = await createImageBitmap(await res.blob());
      if (bitmap) bitmap.close();
      bitmap = next;
      current = n;
      draw();
    } finally {
      busy = false;
    }
  }

  async function start() {
    const nonceFound = await solve();
    const res = await api('/api/pow', { nonce: nonceFound, webdriver: navigator.webdriver === true });
    if (!res.ok) return end('This view could not be opened. Ask the sender for a new link.');
    deck = await res.json();
    nonce = deck.nonce;
    document.title = deck.title || 'VibeSafe';
    status.hidden = true;
    controls.hidden = false;
    fit();
    await show(1);
  }

  document.getElementById('prev').addEventListener('click', () => show(current - 1));
  document.getElementById('next').addEventListener('click', () => show(current + 1));
  document.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (['ArrowRight', 'PageDown', ' '].includes(e.key)) show(current + 1);
    if (['ArrowLeft', 'PageUp'].includes(e.key)) show(current - 1);
  });
  let touchX = null;
  canvas.addEventListener('touchstart', (e) => { touchX = e.touches[0].clientX; }, { passive: true });
  canvas.addEventListener('touchend', (e) => {
    if (touchX === null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    if (Math.abs(dx) > 40) show(current + (dx < 0 ? 1 : -1));
    touchX = null;
  });
  window.addEventListener('resize', fit);

  start().catch(() => end('This view could not be opened. Ask the sender for a new link.'));
})();
