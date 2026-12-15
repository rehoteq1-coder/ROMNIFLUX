/* ROMNIFLUX v3 — Countdown board
   A big ticking time to service start. Lives on program like any other
   source and ticks itself, so the compositor just draws its canvas.
   Duration is picked from dropdowns in the studio; the label is editable. */
export class CountdownBoard {
  constructor(canvas) {
    canvas.width = 1280; canvas.height = 720;
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.st = { font: 'Verdana', bg: 'brand', bgColor: '#1e1b4b', bgAlpha: 100, label: 'SERVICE BEGINS IN' };
    this.running = null;  // 'down' = counting to zero, 'up' = live elapsed
    this.end = null;      // epoch ms when it hits zero (running)
    this.base = null;     // epoch ms the count-up started from
    this.frozen = null;   // ms shown when stopped
    this.timer = null;
    this.onEnd = null;
    this.lastPaint = { kind: 'count', empty: true };
    this._paint();
  }
  style(o) { Object.assign(this.st, o || {}); this._paint(); }
  fontCss(size, weight) { return `${weight || 700} ${size}px '${this.st.font}', sans-serif`; }
  leftMs() {
    if (this.end != null) return Math.max(0, this.end - Date.now());
    return this.frozen;
  }
  elapsed() { return this.base != null ? Date.now() - this.base : 0; }
  fmt(ms) {
    const s = Math.max(0, Math.round(ms / 1000));
    const p = n => String(n).padStart(2, '0');
    return `${p(Math.floor(s / 3600))}:${p(Math.floor((s % 3600) / 60))}:${p(s % 60)}`;
  }
  start(ms, label) {
    if (label != null && String(label).trim()) this.st.label = String(label).trim();
    this.running = 'down';
    this.end = Date.now() + Math.max(1000, Number(ms) || 0);
    this.base = null;
    this.frozen = null;
    this._run();
  }
  /* Count-up mode: flip it on live and it ticks from 00:00:00. */
  startUp(label) {
    if (label != null && String(label).trim()) this.st.label = String(label).trim();
    this.running = 'up';
    this.base = Date.now();
    this.end = null;
    this.frozen = null;
    this._run();
  }
  _run() {
    if (this.timer) clearInterval(this.timer);
    this.timer = setInterval(() => {
      if (this.running == null) { clearInterval(this.timer); this.timer = null; return; }
      if (this.running === 'down' && this.end != null && this.end - Date.now() <= 0) {
        this.running = null; this.end = null; this.frozen = 0; clearInterval(this.timer); this.timer = null;
        this._paint();
        if (this.onEnd) this.onEnd();
        return;
      }
      this._paint();
    }, 250);
    this._paint();
  }
  stop() {
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
    if (this.running === 'down' && this.end != null) { this.frozen = Math.max(0, this.end - Date.now()); this.end = null; }
    else if (this.running === 'up' && this.base != null) { this.frozen = Date.now() - this.base; this.base = null; }
    this.running = null;
    this._paint();
  }
  /* Background modes: 'brand' (season-aware gradient), any colour, or 'none'
     = fully transparent, matching the other boards. */
  _paintBg(g, W, H) {
    const a = Math.max(0, Math.min(100, this.st.bgAlpha != null ? Number(this.st.bgAlpha) : 100)) / 100;
    const bg = this.st.bg != null ? this.st.bg : 'brand';
    g.clearRect(0, 0, W, H);
    if (bg === 'none' || a <= 0) return;
    g.save(); g.globalAlpha = a;
    if (bg === 'brand') {
      if (window.Season && Season.paintBoardBg(g, W, H)) { g.restore(); return; }
      const grad = g.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, '#4C1D95'); grad.addColorStop(0.55, '#251266'); grad.addColorStop(1, '#1E1B4B');
      g.fillStyle = grad;
    } else g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.restore();
  }
  _paint() {
    const g = this.g, W = this.canvas.width, H = this.canvas.height;
    this._paintBg(g, W, H);
    g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(0, 0, W, 4);
    g.textBaseline = 'top'; g.textAlign = 'center';
    const acc = window.Season ? Season.accent : '#00d4ff';
    if (this.running == null && this.frozen == null) {
      g.fillStyle = '#9ba3bc'; g.font = this.fontCss(42, 600);
      g.fillText('Countdown', W / 2, H / 2 - 30);
      g.font = this.fontCss(24, 400);
      g.fillText('Pick a length and press Start', W / 2, H / 2 + 24);
      g.textAlign = 'left';
      this.lastPaint = { kind: 'count', empty: true };
      return;
    }
    const label = String(this.st.label || 'SERVICE BEGINS IN').toUpperCase();
    g.fillStyle = acc; g.font = this.fontCss(46, 800);
    g.fillText(label, W / 2, 56);
    g.fillStyle = window.Season ? Season.soft : 'rgba(0,212,255,0.35)';
    const lw = Math.min(W * 0.7, g.measureText(label).width);
    g.fillRect(W / 2 - lw / 2, 118, lw, 2);
    const t = this.fmt(this.running === 'up' ? this.elapsed() : (this.leftMs() || 0));
    g.shadowColor = 'rgba(0,0,0,.8)'; g.shadowBlur = 10;
    g.fillStyle = '#ffffff'; g.font = this.fontCss(Math.floor(H * 0.3), 800);
    g.fillText(t, W / 2, H / 2 - 30);
    g.shadowBlur = 0; g.textAlign = 'left';
    this.lastPaint = { kind: 'count', label, t };
  }
}
