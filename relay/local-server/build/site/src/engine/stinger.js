/* ROMNIFLUX v3 — Stinger (animated intro card)
   A full-screen opener card that plays ONCE over the program picture and
   clears itself when it finishes: season-accent wipe / fade / slide,
   big title line + sub-line, selectable hold length. Transparent canvas. */
const HOLD_S = { '3s': 3, '5s': 5, '8s': 8 };
const IN_MS = 650, OUT_MS = 650;
const ease = (p) => 1 - Math.pow(1 - p, 3);
const clamp01 = (x) => Math.max(0, Math.min(1, x));

export class StingerBoard {
  constructor(canvas) {
    canvas.width = 1280; canvas.height = 720;
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.st = { mode: 'wipe', hold: '5s', font: 'Segoe UI', title: '', sub: '' };
    this.run = null;      // {t0, holdMs} while playing
    this._raf = null;
    this._clear();
  }
  style(o) { Object.assign(this.st, o || {}); if (!this.run) this._clear(); }
  set(title, sub) { this.st.title = title || ''; this.st.sub = sub || ''; if (!this.run) this._clear(); }
  start() {
    if (!String(this.st.title).trim()) return false;
    this.run = { t0: performance.now(), holdMs: (HOLD_S[this.st.hold] || 5) * 1000 };
    if (this._raf) cancelAnimationFrame(this._raf);
    const step = (now) => {
      if (!this.run) return;
      const total = IN_MS + this.run.holdMs + OUT_MS;
      const t = now - this.run.t0;
      this._paint(t);
      if (t < total) { this._raf = requestAnimationFrame(step); return; }
      this.run = null; this._raf = null; this._clear();
    };
    this._raf = requestAnimationFrame(step);
    return true;
  }
  stop() {
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = null; this.run = null; this._clear();
  }
  _clear() {
    const g = this.g;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.canvas.width, this.canvas.height);
  }
  _paint(t) {
    const g = this.g, W = this.canvas.width, H = this.canvas.height;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, W, H);
    const holdMs = this.run ? this.run.holdMs : 5000;
    const acc = window.Season ? Season.accent : '#00d4ff';
    let inP, holdP, outP;
    if (t < IN_MS) { inP = t / IN_MS; holdP = 0; outP = 0; }
    else if (t < IN_MS + holdMs) { inP = 1; holdP = 1; outP = 0; }
    else { inP = 1; holdP = 1; outP = clamp01((t - IN_MS - holdMs) / OUT_MS); }

    // full-frame scrim fades with the content
    const scrimA = this.st.mode === 'wipe' ? 0.58 : 0.6;
    const appear = this.st.mode === 'fade' ? ease(inP) : 1;
    let contentA = 1;
    if (this.st.mode === 'fade') contentA = ease(inP) * (1 - ease(outP));
    else contentA = (this.st.mode === 'wipe'
      ? clamp01((inP - 0.4) / 0.35) * (1 - clamp01((outP - 0.3) / 0.45))
      : ease(inP) * (1 - ease(outP)));
    g.globalAlpha = scrimA * (this.st.mode === 'fade' ? appear * (1 - outP) : 1);
    g.fillStyle = 'rgba(5,5,14,1)';
    g.fillRect(0, 0, W, H);
    g.globalAlpha = 1;

    const cy = H / 2;
    const slideY = this.st.mode === 'slide' ? (1 - ease(inP)) * 90 - ease(outP) * 70 : 0;
    const scale = this.st.mode === 'fade' ? 0.96 + 0.04 * ease(inP) : 1;
    g.save();
    g.globalAlpha = contentA;
    g.translate(W / 2, cy + slideY);
    g.scale(scale, scale);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    // accent rules above and below
    g.fillStyle = acc;
    g.fillRect(-130, -128, 260, 5);
    g.fillRect(-130, 122, 260, 5);
    // title
    g.fillStyle = '#ffffff';
    g.shadowColor = 'rgba(0,0,0,.75)'; g.shadowBlur = 10;
    g.font = `800 92px '${this.st.font}', sans-serif`;
    const title = String(this.st.title || '').toUpperCase();
    let lines = [title], two = null;
    if (title.length > 18 && title.includes(' ')) {
      const mid = title.lastIndexOf(' ', Math.ceil(title.length / 2) + 2);
      if (mid > 0) two = [title.slice(0, mid), title.slice(mid + 1)];
    }
    const show = two || lines;
    show.forEach((ln, i) => g.fillText(ln.trim(), 0, -34 + i * 88));
    // sub-line
    const sub = String(this.st.sub || '').trim();
    if (sub) {
      g.shadowBlur = 0;
      g.fillStyle = acc;
      g.font = `600 34px '${this.st.font}', sans-serif`;
      g.fillText(sub, 0, 88);
    }
    g.restore();

    // season-accent wipe band
    if (this.st.mode === 'wipe' && (inP < 1 || outP > 0)) {
      let bx;
      if (outP > 0) bx = -W * 0.35 + ease(outP) * (W * 1.7);
      else bx = -W * 0.35 + ease(inP) * (W * 1.7);
      g.save();
      g.translate(W / 2, H / 2);
      g.rotate(-0.30);
      const bw = W * 0.30;
      const grad = g.createLinearGradient(bx - bw, 0, bx, 0);
      grad.addColorStop(0, 'rgba(0,0,0,0)');
      grad.addColorStop(1, acc);
      g.fillStyle = grad;
      g.fillRect(bx - bw, -H, bw, H * 2);
      g.fillStyle = 'rgba(255,255,255,0.85)';
      g.fillRect(bx, -H, 5, H * 2);
      g.restore();
    }
  }
}
