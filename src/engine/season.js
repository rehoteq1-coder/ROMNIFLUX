/* ROMNIFLUX v3 — Season looks
   The app and everything on air can dress for the season: Yuletide (Christmas),
   New Year, Easter. "Auto" follows the calendar: Yuletide runs Dec 13 - Jan 6,
   with New Year taking over Dec 31 - Jan 2. Easter has no fixed date, so it is
   a manual pick. Plain is the everyday brand purple. A pinned look wins until
   the operator changes it. */
(function () {
  'use strict';
  const KEY = 'romniflux.season';
  const LOOKS = {
    ordinary: {
      label: 'Plain · brand purple',
      board: null,
      accent: '#00d4ff', soft: 'rgba(0,212,255,0.35)',
      barA: 'rgba(30,27,75,', barB: 'rgba(76,29,149,',
      edge: '#22d3ee', sub: '#a5b4fc',
      tickerBg: 'rgba(10,10,28,.88)', tickerChip: 'rgba(76,29,149,.95)',
      ui: null,
    },
    yuletide: {
      label: 'Yuletide · Christmas',
      board: ['#7F1D1D', '#4A0A18', '#26070E'],
      accent: '#FBBF24', soft: 'rgba(251,191,36,0.45)',
      barA: 'rgba(38,7,14,', barB: 'rgba(127,29,29,',
      edge: '#FBBF24', sub: '#FDE68A',
      tickerBg: 'rgba(28,7,13,.9)', tickerChip: 'rgba(146,26,28,.95)',
      ui: 'season-yule',
    },
    newyear: {
      label: 'New Year',
      board: ['#0B1B3A', '#0A1230', '#05081A'],
      accent: '#FCD34D', soft: 'rgba(252,211,77,0.45)',
      barA: 'rgba(5,8,26,', barB: 'rgba(11,27,58,',
      edge: '#FCD34D', sub: '#BFDBFE',
      tickerBg: 'rgba(5,8,26,.9)', tickerChip: 'rgba(11,27,58,.95)',
      ui: 'season-newyear',
    },
    easter: {
      label: 'Easter',
      board: ['#166534', '#0B3B22', '#052413'],
      accent: '#FCD34D', soft: 'rgba(252,211,77,0.45)',
      barA: 'rgba(5,36,19,', barB: 'rgba(22,101,52,',
      edge: '#FCD34D', sub: '#BBF7D0',
      tickerBg: 'rgba(4,26,14,.9)', tickerChip: 'rgba(21,94,44,.95)',
      ui: 'season-easter',
    },
  };
  /* Deterministic sparkle field: the same dots every repaint, so they never
     jump when a verse or message changes. */
  function dots(n) {
    let s = 1234567;
    const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
    const out = [];
    for (let i = 0; i < n; i++) out.push({ x: rnd(), y: rnd(), r: 1 + rnd() * 2.2, a: 0.10 + rnd() * 0.28 });
    return out;
  }
  const SPARKS = dots(70);
  function star(g, x, y, r) {
    g.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = (Math.PI / 4) * i, rr = i % 2 ? r * 0.38 : r;
      const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr;
      if (i) g.lineTo(px, py); else g.moveTo(px, py);
    }
    g.closePath(); g.fill();
  }
  function inRange(m, d, fromM, fromD, toM, toD) {
    const v = m * 100 + d, a = fromM * 100 + fromD, b = toM * 100 + toD;
    return a <= b ? (v >= a && v <= b) : (v >= a || v <= b);
  }
  window.Season = {
    pick() { try { return localStorage.getItem(KEY) || 'auto'; } catch (e) { return 'auto'; } },
    setPick(v) { try { localStorage.setItem(KEY, v); } catch (e) {} },
    cur() {
      const p = this.pick();
      if (p !== 'auto' && LOOKS[p]) return Object.assign({ key: p }, LOOKS[p]);
      const d = new Date(), m = d.getMonth(), day = d.getDate();
      if (inRange(m, day, 11, 31, 0, 2)) return Object.assign({ key: 'newyear' }, LOOKS.newyear);
      if (inRange(m, day, 11, 13, 0, 6)) return Object.assign({ key: 'yuletide' }, LOOKS.yuletide);
      return Object.assign({ key: 'ordinary' }, LOOKS.ordinary);
    },
    get on() { return this.cur().key !== 'ordinary'; },
    get accent() { return this.cur().accent; },
    get soft() { return this.cur().soft; },
    get edge() { return this.cur().edge; },
    /* Paints the seasonal board background plus decor when a look is active.
       Returns true when it painted, false so the board draws its own brand bg. */
    paintBoardBg(g, W, H) {
      const c = this.cur();
      if (!c.board) return false;
      const grad = g.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, c.board[0]); grad.addColorStop(0.55, c.board[1]); grad.addColorStop(1, c.board[2]);
      g.fillStyle = grad; g.fillRect(0, 0, W, H);
      g.save();
      // thin gold inner frame
      g.strokeStyle = c.edge; g.fillStyle = c.edge;
      g.globalAlpha = 0.45; g.lineWidth = Math.max(2, Math.round(H * 0.006));
      const m = Math.round(H * 0.028);
      g.beginPath();
      if (g.roundRect) g.roundRect(m, m, W - m * 2, H - m * 2, 18); else g.rect(m, m, W - m * 2, H - m * 2);
      g.stroke();
      // a star in each corner
      g.globalAlpha = 0.8;
      const r = Math.max(9, H * 0.02), o = m * 2.1;
      star(g, o, o, r); star(g, W - o, o, r); star(g, o, H - o, r); star(g, W - o, H - o, r);
      // gentle sparkle field
      g.fillStyle = '#ffffff';
      for (const p of SPARKS) { g.globalAlpha = p.a; g.beginPath(); g.arc(p.x * W, p.y * H, p.r, 0, Math.PI * 2); g.fill(); }
      if (c.key === 'yuletide') {
        const cs = Math.max(24, H * 0.22); /* TEMP TEST */
        this.drawCap(g, W - m - cs * 3.2, m + cs * 1.32, cs, 0.35);
      }
      g.restore();
      return true;
    },
    /* Santa cap painted straight onto the board canvas, so every board on air
       wears one during Yuletide: red cone, fur brim, pom, gently tilted. */
    drawCap(g, cx, baseY, s, tilt) {
      g.save();
      g.globalAlpha = 1;
      g.translate(cx, baseY);
      g.rotate(tilt || 0);
      g.beginPath();
      g.moveTo(-s * 0.46, 0);
      g.bezierCurveTo(-s * 0.56, -s * 0.95, s * 0.02, -s * 1.26, s * 0.36, -s * 1.1);
      g.bezierCurveTo(s * 0.14, -s * 0.82, s * 0.3, -s * 0.48, s * 0.46, 0);
      g.closePath();
      g.fillStyle = '#00ff00'; g.fill(); /* TEMP TEST */
      g.beginPath();
      g.moveTo(s * 0.1, -s * 0.02);
      g.bezierCurveTo(s * 0.22, -s * 0.5, s * 0.26, -s * 0.72, s * 0.36, -s * 1.1);
      g.bezierCurveTo(s * 0.44, -s * 0.6, s * 0.48, -s * 0.28, s * 0.46, -s * 0.02);
      g.closePath();
      g.fillStyle = 'rgba(120,10,18,0.55)'; g.fill();
      g.fillStyle = '#ffffff';
      if (g.roundRect) { g.beginPath(); g.roundRect(-s * 0.56, -s * 0.22, s * 1.12, s * 0.28, s * 0.14); g.fill(); }
      else g.fillRect(-s * 0.56, -s * 0.22, s * 1.12, s * 0.28);
      g.beginPath(); g.arc(s * 0.38, -s * 1.12, s * 0.16, 0, Math.PI * 2); g.fill();
      g.restore();
    },
  };
})();
