/* ROMNIFLUX v3 — Board backdrops
   Background designs for the surfaces that carry text on air: the Bible
   board, the special message board, the info ticker (scroll message) and
   the lower third (info plate). One dropdown per surface in the studio.
   Season look (auto) keeps the calendar dressing in charge; a named design
   takes over that surface only. Choices persist in localStorage. */
(function () {
  const KEY = 'romniflux.bg';
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { saved = {}; }

  const STYLES = {
    midnight:  { name: 'Midnight blue',         a: '#0b1026', b: '#101a3a', c: '#0d1330', glow: 'rgba(96,165,250,0.14)', accent: '#60a5fa', chip: 'rgba(30,58,138,0.95)' },
    royal:     { name: 'Royal purple and gold', a: '#2a0a4a', b: '#20093c', c: '#160529', glow: 'rgba(245,197,66,0.17)', accent: '#f5c542', chip: 'rgba(146,64,14,0.95)' },
    cathedral: { name: 'Cathedral stone',       a: '#161b26', b: '#1e2536', c: '#0e1118', glow: 'rgba(255,178,96,0.13)', accent: '#f0b464', chip: 'rgba(120,53,15,0.95)' },
    aurora:    { name: 'Aurora green',          a: '#06231f', b: '#0b3a33', c: '#123f2e', glow: 'rgba(45,212,191,0.14)', accent: '#2dd4bf', chip: 'rgba(19,78,74,0.95)' },
    sunset:    { name: 'Sunset ember',          a: '#2a0d18', b: '#3d1220', c: '#1d0810', glow: 'rgba(251,146,60,0.18)', accent: '#fb923c', chip: 'rgba(154,52,18,0.95)' },
    ocean:     { name: 'Ocean blue',            a: '#061a33', b: '#0a2a52', c: '#071527', glow: 'rgba(56,189,248,0.14)', accent: '#38bdf8', chip: 'rgba(12,74,110,0.95)' },
    velvet:    { name: 'Velvet red',            a: '#3a0a18', b: '#2a0711', c: '#1b040b', glow: 'rgba(244,63,94,0.14)', accent: '#f43f5e', chip: 'rgba(136,19,55,0.95)' },
    forest:    { name: 'Forest green',          a: '#0a2318', b: '#123024', c: '#081a12', glow: 'rgba(74,222,128,0.13)', accent: '#4ade80', chip: 'rgba(20,83,45,0.95)' },
    classic:   { name: 'Classic black',         a: '#05060f', b: '#05060f', c: '#03040a', glow: null,                    accent: '#94a3b8', chip: 'rgba(15,23,42,0.95)' }
  };

  function paintBoard(g, W, H, slot) {
    const s = saved[slot] && STYLES[saved[slot]];
    if (!s) return false;
    const grad = g.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, s.a); grad.addColorStop(0.55, s.b); grad.addColorStop(1, s.c);
    g.fillStyle = grad; g.fillRect(0, 0, W, H);
    if (s.glow) {
      const r = Math.max(W, H) * 0.62;
      const gl = g.createRadialGradient(W * 0.5, H * 0.26, 0, W * 0.5, H * 0.26, r);
      gl.addColorStop(0, s.glow); gl.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gl; g.fillRect(0, 0, W, H);
    }
    const vg = g.createLinearGradient(0, 0, 0, H);
    vg.addColorStop(0, 'rgba(0,0,0,0.24)'); vg.addColorStop(0.22, 'rgba(0,0,0,0)');
    vg.addColorStop(0.78, 'rgba(0,0,0,0)'); vg.addColorStop(1, 'rgba(0,0,0,0.32)');
    g.fillStyle = vg; g.fillRect(0, 0, W, H);
    return true;
  }

  function paintBar(g, x, y, w, h, slot) {
    const s = saved[slot] && STYLES[saved[slot]];
    if (!s) return null;
    const grad = g.createLinearGradient(x, 0, x + w, 0);
    grad.addColorStop(0, s.chip); grad.addColorStop(0.3, s.b); grad.addColorStop(1, s.a);
    g.fillStyle = grad; g.fillRect(x, y, w, h);
    return { bar: grad, accent: s.accent, chip: s.chip };
  }

  window.Backdrops = {
    paintBoard, paintBar,
    get: (slot) => saved[slot] || 'auto',
    set: (slot, key) => { if (key === 'auto') delete saved[slot]; else if (STYLES[key]) saved[slot] = key; try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch (e) {} },
    list: () => Object.keys(STYLES).map((id) => ({ id, name: STYLES[id].name }))
  };
})();
