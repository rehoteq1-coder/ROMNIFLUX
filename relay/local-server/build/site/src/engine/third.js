/* ROMNIFLUX v3 — Lower third
   Broadcast-style name plate for a speaker or programme item: dark plate,
   season accent bar, name + title, slide-in animation when shown and a
   slide-out on hide. Transparent canvas, so it sits over camera video. */
export class LowerThirdBoard {
  constructor(canvas) {
    canvas.width = 1280; canvas.height = 720;
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.st = { font: 'Segoe UI', size: 100, pos: 'left', name: '', title: '' };
    this.anim = null;   // {t0, dur, dir:'in'|'out'} while animating
    this.visible = false;
    this._raf = null;
    this._paint();
  }
  style(o) { Object.assign(this.st, o || {}); this._paint(); }
  set(name, title) { this.st.name = name || ''; this.st.title = title || ''; if (this.visible && !this.anim) this._paint(); }
  fontCss(size, weight) { return `${weight || 700} ${size}px '${this.st.font}', sans-serif`; }
  scale() {
    const s = { small: 0.8, medium: 1, large: 1.25 }[this.st.size] != null ? { small: 0.8, medium: 1, large: 1.25 }[this.st.size] : 1;
    return s;
  }
  show() { if (!String(this.st.name).trim()) return false; this.visible = true; this._animate('in'); this._startDecorLoop(); return true; }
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
  stop() { this.visible = false; if (this._decorRaf) { cancelAnimationFrame(this._decorRaf); this._decorRaf = null; } }

  _paint(p) {
    const g = this.g, W = this.canvas.width, H = this.canvas.height;
    g.clearRect(0, 0, W, H);
    if (!this.visible) return;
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
    g.font = this.fontCss(Math.round(58 * sc), 800);
    const nameW = g.measureText(name).width;
    let titleW = 0;
    if (title) { g.font = this.fontCss(Math.round(30 * sc), 600); titleW = g.measureText(title).width; }
    const padX = 44, barW = 12, gap = 26;
    const plateW = Math.ceil(Math.max(nameW, titleW) + barW + gap + padX * 2);
    const nameH = Math.round(58 * sc * 1.18);
    const titleH = title ? Math.round(30 * sc * 1.5) : 0;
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
    g.font = this.fontCss(Math.round(58 * sc), 800);
    g.textBaseline = 'alphabetic'; g.textAlign = 'left';
    g.shadowColor = 'rgba(0,0,0,.7)'; g.shadowBlur = 6;
    g.fillText(name, cx + barW + gap + padX, y0 + 30 + nameH * 0.9);
    if (title) {
      g.shadowBlur = 0;
      g.fillStyle = acc;
      g.font = this.fontCss(Math.round(30 * sc), 600);
      g.fillText(title, cx + barW + gap + padX, y0 + 30 + nameH + titleH * 0.75);
    }
    // festive dressing: a sprig on the plate corner and twinkling sparkles
    if (window.Season && Season.cur().key !== 'ordinary') {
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
    g.restore();
  }
}
