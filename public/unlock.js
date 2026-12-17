(() => {
  const el = document.getElementById('u');
  if (!el) return;
  const b = document.createElement('button');
  b.textContent = `Restore access (${el.dataset.left} left)`;
  b.addEventListener('click', async () => {
    b.disabled = true;
    try {
      const r = await fetch('/api/unlock', { method: 'POST', headers: { 'content-type': 'application/json', 'x-vibesafe': '1' }, body: JSON.stringify({ k: el.dataset.k }) });
      if (r.ok) return location.reload();
    } catch (_) {}
    b.textContent = 'Could not restore access';
  });
  el.appendChild(b);
})();
