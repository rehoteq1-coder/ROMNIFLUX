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
  show() { if (!String(this.st.name).trim()) return false; this.visible = true; this._animate('in'); return true; }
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
    g.fillStyle = 'rgba(8,8,16,0.82)';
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
    g.fillStyle = acc;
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
    g.restore();
  }
}
