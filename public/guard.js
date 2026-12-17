// Client-side deterrents. These stop casual copying and inspection only: anyone can
// disable JavaScript or photograph the screen. The real protection is on the server.
(() => {
  'use strict';
  const app = document.getElementById('app');
  const session = app && app.dataset.session;
  // Open team access (trusted internal team links): no copy blocks, no DevTools blanking.
  if (app && app.dataset.open === '1') return;
  let tripped = false;
  const timers = [];

  function wipe(reason) {
    if (tripped) return;
    tripped = true;
    timers.forEach(clearInterval);
    try { window.__vibesafeWipe && window.__vibesafeWipe(); } catch (_) {}
    // Replace the whole document with an empty white page: the Elements panel shows nothing.
    const doc = document.documentElement;
    doc.replaceChildren(document.createElement('head'), document.createElement('body'));
    doc.removeAttribute('class');
    if (session) {
      const data = new Blob([JSON.stringify({ session, reason })], { type: 'application/json' });
      navigator.sendBeacon('/api/trip', data);
    }
  }
  window.__vibesafeTrip = wipe;

  // ---- automation ----
  if (navigator.webdriver) return wipe('webdriver');

  // ---- copy, save, print and shortcut blocks ----
  const stop = (e) => { e.preventDefault(); e.stopPropagation(); return false; };
  ['copy', 'cut', 'paste', 'contextmenu', 'dragstart', 'selectstart', 'beforeprint'].forEach((t) =>
    document.addEventListener(t, stop, { capture: true }));

  document.addEventListener('keydown', (e) => {
    const k = (e.key || '').toLowerCase();
    const mod = e.ctrlKey || e.metaKey;
    if (k === 'f12') { stop(e); return wipe('devtools-key'); }
    if (mod && (e.shiftKey || e.altKey) && ['i', 'j', 'c', 'k'].includes(k)) { stop(e); return wipe('devtools-key'); }
    if (mod && ['c', 'x', 'a', 's', 'p', 'u'].includes(k)) return stop(e);
    if (k === 'printscreen') { document.body.classList.add('shield'); setTimeout(() => document.body.classList.remove('shield'), 1500); }
  }, { capture: true });

  // Hide the slide while the tab is in the background or loses focus (screen tools often steal focus).
  const shield = () => document.body && document.body.classList.toggle('shield', document.hidden || !document.hasFocus());
  document.addEventListener('visibilitychange', shield);
  window.addEventListener('blur', shield);
  window.addEventListener('focus', shield);

  // ---- DevTools detection: three independent signals ----
  const touch = matchMedia('(pointer: coarse)').matches;

  // 1. Docked DevTools leave a large gap between the outer and inner window size.
  //    Needs two hits in a row so a briefly resized window does not trip it.
  let sizeHits = 0;
  timers.push(setInterval(() => {
    if (touch) return;
    const gapW = window.outerWidth - window.innerWidth;
    const gapH = window.outerHeight - window.innerHeight;
    sizeHits = gapW > 220 || gapH > 260 ? sizeHits + 1 : 0;
    if (sizeHits >= 2) wipe('devtools-size');
  }, 600));

  // 2. A debugger statement only pauses when DevTools is open; the pause shows up as lost time.
  timers.push(setInterval(() => {
    const t = performance.now();
    // eslint-disable-next-line no-debugger
    debugger;
    if (performance.now() - t > 120) wipe('devtools-debugger');
  }, 1000));

  // 3. The console reads an element's id only when it renders it, i.e. when the console is open.
  const probe = document.createElement('div');
  Object.defineProperty(probe, 'id', { get() { wipe('devtools-console'); return ''; } });
  timers.push(setInterval(() => { console.debug(probe); console.clear(); }, 1500));
})();
