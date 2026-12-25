/* ROMNIFLUX v3 — Lower third
   Broadcast-style name plate for a speaker or programme item. Classic look:
   dark plate, season accent bar, name + title, slide-in animation when shown
   and a slide-out on hide. News looks (CNN, BBC, NTA, Arise style) draw the
   channel strap: a solid masthead bar with the name, a wider bar below with
   the title, and an optional third bar that rolls through short messages on
   a timer. Bars motion: slide, grow, roll or jump, in and out. Long text is
   shrunk to fit so no position cuts out of the frame. Transparent canvas. */
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16);
  const c = (v) => Math.max(0, Math.min(255, Math.round(v * (1 + amt))));
  const r = c((n >> 16) & 255), g2 = c((n >> 8) & 255), b = c(n & 255);
  return '#' + ((1 << 24) + (r << 16) + (g2 << 8) + b).toString(16).slice(1);
}
export class LowerThirdBoard {
  constructor(canvas) {
    canvas.width = 1280; canvas.height = 720;
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.st = { font: 'Segoe UI', size: 100, pos: 'left', name: '', title: '', look: 'classic', motion: 'slide', roll: [], rollEvery: 10 };
    this.anim = null;   // {t0, dur, dir:'in'|'out'} while animating
    this.visible = false;
    this._raf = null;
    this._rollTimer = null;
    this._rollIdx = 0;
    this._paint();
  }
  style(o) { Object.assign(this.st, o || {}); this._restartRollTimer(); this._paint(); }
  set(name, title) { this.st.name = name || ''; this.st.title = title || ''; if (this.visible && !this.anim) this._paint(); }
  setRoll(lines) {
    this.st.roll = Array.isArray(lines) ? lines.slice(0, 24) : [];
    const n = this.st.roll.filter(s => String(s).trim()).length || 1;
    if (this._rollIdx >= n) this._rollIdx = 0;
    this._restartRollTimer();
    if (this.visible && !this.anim) this._paint();
  }
  fontCss(size, weight) { return `${weight || 700} ${size}px '${this.st.font}', sans-serif`; }
  scale() {
    const s = { small: 0.8, medium: 1, large: 1.25 }[this.st.size] != null ? { small: 0.8, medium: 1, large: 1.25 }[this.st.size] : 1;
    return s;
  }
  show() { if (!String(this.st.name).trim()) return false; this.visible = true; this._animate('in'); this._restartRollTimer(); this._startDecorLoop(); return true; }
  hide() { this.visible = false; this._animate('out'); }
  _animate(dir) {
    this.anim = { t0: performance.now(), dur: 550, dir };
    if (this._raf) cancelAnimationFrame(this._raf);
    const step = (now) => {
      if (!this.anim) return;
      const p = Math.min(1, (now - this.anim.t0) / this.anim.dur);
      this._paint(p);
      if (p < 1) { this._raf = requestAnimationFrame(step); return; }
      this.anim = null; this._raf = null;
      this._paint(1);
    };
    this._raf = requestAnimationFrame(step);
  }
  _restartRollTimer() {
    if (this._rollTimer) { clearInterval(this._rollTimer); this._rollTimer = null; }
    const lines = (this.st.roll || []).filter(s => String(s).trim());
    const secs = Number(this.st.rollEvery) || 0;
    if (!lines.length || !secs) return;
    this._rollTimer = setInterval(() => {
      const ls = (this.st.roll || []).filter(s => String(s).trim());
      if (!ls.length || !this.visible) return;
      this._rollIdx = (this._rollIdx + 1) % ls.length;
      if (!this.anim) this._paint();
    }, secs * 1000);
  }
  /* Festive dressing keeps the third alive on air: a sprig and twinkles
     repaint at a gentle rate while the plate is visible in a season look. */
  _startDecorLoop() {
    if (this._decorRaf) return;
    if (!(window.Season && Season.cur().key !== 'ordinary')) return;
    let last = 0;
    const step = (now) => {
      if (!this.visible) { this._decorRaf = null; return; }
      if (now - last > 70) { last = now; this._paint(); }
      this._decorRaf = requestAnimationFrame(step);
    };
    this._decorRaf = requestAnimationFrame(step);
  }
  stop() { this.visible = false; if (this._decorRaf) { cancelAnimationFrame(this._decorRaf); this._decorRaf = null; } if (this._rollTimer) { clearInterval(this._rollTimer); this._rollTimer = null; } }

  _paint(p) {
    const g = this.g, W = this.canvas.width, H = this.canvas.height;
    g.clearRect(0, 0, W, H);
    if (!this.visible) return;
    if (this.st.look === 'classic') this._paintClassic(p);
    else this._paintNews(p);
  }

  _paintClassic(p) {
    const g = this.g, W = this.canvas.width, H = this.canvas.height;
    const prog = p != null ? p : 1;
    const e = 1 - Math.pow(1 - prog, 3); // ease-out cubic
    const out = this.anim && this.anim.dir === 'out';
    const alpha = out ? 1 - e : e;
    const slide = (out ? 1 - e : e) * -120; // slides from the left edge
    const sc = this.scale();
    const name = String(this.st.name || '').toUpperCase();
    const title = String(this.st.title || '').trim();
    const acc = window.Season ? Season.accent : '#00d4ff';
    g.save();
    g.globalAlpha = alpha;
    // shrink to fit so long names never cut out of the frame
    let k = 1, nameW, titleW = 0;
    const measAt = (kf) => {
      g.font = this.fontCss(Math.round(58 * sc * kf), 800);
      const nw = g.measureText(name).width;
      let tw = 0;
      if (title) { g.font = this.fontCss(Math.round(30 * sc * kf), 600); tw = g.measureText(title).width; }
      return { nw, tw };
    };
    let mm = measAt(1);
    const padX = 44, barW = 12, gap = 26;
    let plateW = Math.ceil(Math.max(mm.nw, mm.tw) + barW + gap + padX * 2);
    const avail = W - 112;
    if (plateW > avail) { k = Math.max(0.55, avail / plateW); mm = measAt(k); plateW = Math.min(plateW, Math.ceil(Math.max(mm.nw, mm.tw) + barW + gap + padX * 2)); }
    nameW = mm.nw; titleW = mm.tw;
    const nameH = Math.round(58 * sc * k * 1.18);
    const titleH = title ? Math.round(30 * sc * k * 1.5) : 0;
    const plateH = Math.ceil(30 + nameH + titleH + 26);
    const bottomY = H - 64;
    const x0 = this.st.pos === 'centre' ? (W - plateW) / 2 : this.st.pos === 'right' ? W - plateW - 56 : 56;
    const y0 = bottomY - plateH;
    const cx = x0 + slide;
    // plate
    const r = 14;
    const B = window.Backdrops ? Backdrops.paintBar(g, cx, y0, plateW, plateH, 'lower') : null;
    g.fillStyle = B ? B.bar : 'rgba(8,8,16,0.82)';
    g.beginPath();
    g.moveTo(cx + r, y0);
    g.arcTo(cx + plateW, y0, cx + plateW, y0 + plateH, r);
    g.arcTo(cx + plateW, y0 + plateH, cx, y0 + plateH, r);
    g.arcTo(cx, y0 + plateH, cx, y0, r);
    g.arcTo(cx, y0, cx + plateW, y0, r);
    g.closePath();
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.14)'; g.lineWidth = 1.5; g.stroke();
    // season accent bar
    g.fillStyle = B ? B.accent : acc;
    g.fillRect(cx, y0 + 10, barW, plateH - 20);
    // name + title
    g.fillStyle = '#ffffff';
    g.font = this.fontCss(Math.round(58 * sc * k), 800);
    g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    g.shadowColor = 'rgba(0,0,0,.7)'; g.shadowBlur = 6;
    g.fillText(name, cx + barW + gap + padX, y0 + 30 + nameH * 0.9);
    if (title) {
      g.shadowBlur = 0;
      g.fillStyle = acc;
      g.font = this.fontCss(Math.round(30 * sc * k), 600);
      g.fillText(title, cx + barW + gap + padX, y0 + 30 + nameH + titleH * 0.75);
    }
    this._dress(cx, plateW, y0, alpha);
    g.restore();
  }

  /* News channel straps: solid masthead bar carrying the name, wider bar
     below carrying the title, and an optional third bar that rolls through
     short messages on a timer. Bars enter and leave with the chosen motion. */
  _paintNews(p) {
    const g = this.g, W = this.canvas.width, H = this.canvas.height;
    const prog = p != null ? p : 1;
    const out = this.anim && this.anim.dir === 'out';
    const sc = this.scale();
    const name = String(this.st.name || '').toUpperCase();
    const title = String(this.st.title || '').trim();
    const lines = (this.st.roll || []).map(s => String(s).trim()).filter(Boolean);
    const rollText = lines.length ? lines[this._rollIdx % lines.length] : '';
    const LOOKS = {
      cnn:   { top: '#0e3a75', top2: '#1c55a8', bot: '#0e1220', tab: '#d71920', name: '#ffffff', title: '#cfe3ff', roll: '#d71920', rollText: '#ffffff' },
      bbc:   { top: '#bb1919', top2: '#d22222', bot: '#f4f4f4', tab: '#7f0f0f', name: '#ffffff', title: '#161616', roll: '#1a1a1a', rollText: '#ffffff' },
      nta:   { top: '#0a6e38', top2: '#0e8f4a', bot: '#f4f4f4', tab: '#d42127', name: '#ffffff', title: '#0a5c30', roll: '#d42127', rollText: '#ffffff' },
      arise: { top: '#c8102e', top2: '#e01235', bot: '#1c1c1c', tab: '#d4a017', name: '#ffffff', title: '#e8d9a0', roll: '#d4a017', rollText: '#1c1c1c' }
    };
    const L = LOOKS[this.st.look] || LOOKS.cnn;
    const padX = 30, tabW = 12, gap = 5;
    const nName = 44, nTitle = 26, nRoll = 26;
    const measAt = (kf) => {
      g.font = this.fontCss(Math.round(nName * sc * kf), 800);
      const nw = g.measureText(name).width;
      g.font = this.fontCss(Math.round(nTitle * sc * kf), 600);
      const tw = title ? g.measureText(title).width : 0;
      g.font = this.fontCss(Math.round(nRoll * sc * kf), 700);
      const rw = rollText ? g.measureText(rollText).width : 0;
      const topW = Math.ceil(nw + tabW + padX * 2);
      const midW = title ? Math.ceil(tw + padX * 2 + 26) : 0;
      const rollW = rollText ? Math.ceil(rw + tabW + padX * 2) : 0;
      return { topW, midW, rollW, maxW: Math.max(topW, midW, rollW) };
    };
    let k = 1, m = measAt(1);
    const avail = W - 112;
    if (m.maxW > avail) { k = Math.max(0.55, avail / m.maxW); m = measAt(k); }
    const topH = Math.round(nName * sc * k * 1.5);
    const midH = title ? Math.round(nTitle * sc * k * 1.7) : 0;
    const rollH = rollText ? Math.round(nRoll * sc * k * 1.7) : 0;
    const n = 1 + (title ? 1 : 0) + (rollText ? 1 : 0);
    const x0 = this.st.pos === 'centre' ? Math.max(56, (W - m.maxW) / 2) : this.st.pos === 'right' ? W - m.maxW - 56 : 56;
    const y0 = H - 64 - (topH + (midH ? midH + gap : 0) + (rollH ? rollH + gap : 0));
    const ease = (t) => 1 - Math.pow(1 - t, 3);
    const back = (t) => { const c1 = 1.70158, c3 = c1 + 1; const u = t - 1; return 1 + c3 * u * u * u + c1 * u * u; };
    const motion = this.st.motion || 'slide';
    const barF = (i) => {
      const t = Math.min(1, Math.max(0, prog * n - (out ? (n - 1 - i) : i)));
      if (out) return 1 - ease(t);
      return motion === 'jump' ? back(t) : ease(t);
    };
    g.save();
    g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    const drawBar = (i, kind) => {
      const f = barF(i);
      if (f <= 0.02) return;
      let by, bw, bh, fill, txt, tcol, tsize, tweight;
      if (kind === 'mast') { by = y0; bw = m.topW; bh = topH; txt = name; tcol = L.name; tsize = nName * sc * k; tweight = 800; }
      else if (kind === 'title') { by = y0 + topH + gap; bw = m.midW; bh = midH; txt = title; tcol = L.title; tsize = nTitle * sc * k; tweight = 600; }
      else { by = y0 + topH + (midH ? midH + gap : 0) + gap; bw = m.rollW; bh = rollH; txt = rollText; tcol = L.rollText; tsize = nRoll * sc * k; tweight = 700; }
      const reveal = (motion === 'grow' || motion === 'roll') ? bw * f : bw;
      const xo = motion === 'slide' ? (1 - f) * -120 : 0;
      const yo = motion === 'jump' ? (1 - f) * 110 : 0;
      g.save();
      g.globalAlpha = Math.min(1, Math.max(0, f));
      g.translate(x0 + xo, by + yo);
      g.fillStyle = L.tab; g.fillRect(0, 0, tabW, bh);
      if (kind === 'mast') {
        const grd = g.createLinearGradient(tabW, 0, tabW, bh);
        grd.addColorStop(0, L.top2); grd.addColorStop(1, L.top);
        g.fillStyle = grd;
      } else {
        g.fillStyle = kind === 'roll' ? L.roll : L.bot;
      }
      g.fillRect(tabW, 0, Math.max(0, reveal - tabW), bh);
      if (motion === 'roll' && f < 0.98) {
        // the rolled edge: a small tube where the bar is still unrolling
        g.fillStyle = shade(kind === 'roll' ? L.roll : L.bot, -0.28);
        g.beginPath(); g.arc(reveal, bh / 2, Math.min(bh / 2, 9), 0, Math.PI * 2); g.fill();
      }
      g.fillStyle = tcol;
      if (kind === 'mast') { g.shadowColor = 'rgba(0,0,0,.55)'; g.shadowBlur = 4; }
      g.font = this.fontCss(Math.round(tsize), tweight);
      g.fillText(txt, tabW + padX, bh * 0.5 + tsize * 0.35);
      g.restore();
    };
    drawBar(0, 'mast');
    if (title) drawBar(1, 'title');
    if (rollText) drawBar(2, 'roll');
    this._dress(x0, m.topW, y0, out ? 1 - ease(prog) : ease(prog));
    g.restore();
  }

  /* Festive dressing: a sprig on the plate corner and twinkling sparkles. */
  _dress(cx, plateW, y0, alpha) {
    const g = this.g;
    if (!(window.Season && Season.cur().key !== 'ordinary')) return;
    const key = Season.cur().key, now = performance.now();
    const sx = cx + plateW - 22, sy = y0 + 1;
    g.save();
    if (key === 'yuletide') {
      g.fillStyle = '#16a34a'; g.globalAlpha = alpha * 0.95;
      for (const sg of [-1, 1]) {
        g.save(); g.translate(sx, sy); g.rotate(sg * 0.55);
        g.beginPath(); g.ellipse(7, 4, 8, 3.2, sg * 0.5, 0, Math.PI * 2); g.fill(); g.restore();
      }
      g.fillStyle = '#ef4444';
      for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(sx + (i - 1) * 4, sy + 5, 2.2, 0, Math.PI * 2); g.fill(); }
    } else {
      g.fillStyle = '#fde047'; g.globalAlpha = alpha * (0.7 + 0.3 * Math.sin(now / 380));
      g.beginPath();
      for (let i = 0; i < 8; i++) { const a = (Math.PI / 4) * i, rr = i % 2 ? 2.2 : 5.5; const px = sx + Math.cos(a) * rr, py = sy + 5 + Math.sin(a) * rr; if (i) g.lineTo(px, py); else g.moveTo(px, py); }
      g.closePath(); g.fill();
    }
    for (let i = 0; i < 3; i++) {
      const tw = 0.5 + 0.5 * Math.sin(now / 300 + i * 1.4);
      if (tw < 0.62) continue;
      g.globalAlpha = alpha * (tw - 0.62) * 2.4; g.fillStyle = '#ffffff';
      const px = cx + plateW * (0.35 + i * 0.22), py = y0 + 4;
      g.beginPath();
      for (let k = 0; k < 8; k++) { const a = (Math.PI / 4) * k, rr = k % 2 ? 1.1 : 2.6; const qx = px + Math.cos(a) * rr, qy = py + Math.sin(a) * rr; if (k) g.lineTo(qx, qy); else g.moveTo(qx, qy); }
      g.closePath(); g.fill();
    }
    g.restore();
  }
}
