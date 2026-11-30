/* ROMNIFLUX v3 — Compositor
   Canvas 2D frame engine. Sources render per-frame; program/preview buses
   mix with cut, dissolve, wipe and a manual T-bar. Output never goes black:
   a dropped source keeps its last good frame until replaced. */
export class Compositor {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.sources = new Map();      // id -> source {id,label,type,el,canvas,lastDrawn}
    this.program = null;           // source id
    this.preview = null;
    this.transition = { mode: 'cut', durationMs: 500, t: 1, active: false };
    this.onchange = null;
    this._raf = null;
    this._tick = null;
    this._transStarted = 0;
    this.frames = 0;
  }

  start() {
    const loop = () => { this.render(); this._raf = requestAnimationFrame(loop); };
    this._raf = requestAnimationFrame(loop);
    // keeps frames flowing (recordings included) when the tab sits in the background
    if (!this._tick) this._tick = setInterval(() => { if (document.hidden) this.render(); }, 1000);
  }
  stop() { if (this._raf) cancelAnimationFrame(this._raf); }

  addSource(src) {
    const entry = { ...src, lastDrawn: null };
    // offscreen holder keeps the last good frame for never-black behaviour
    entry.hold = document.createElement('canvas');
    entry.hold.width = this.canvas.width; entry.hold.height = this.canvas.height;
    this.sources.set(src.id, entry);
    if (this.program === null) this.program = src.id;
    this._emit();
    return src.id;
  }

  removeSource(id) {
    const entry = this.sources.get(id);
    if (!entry) return;
    this.sources.delete(id);
    if (this.program === id) this.program = this._firstOther(id);
    if (this.preview === id) this.preview = this._firstOther(id);
    this._emit();
  }

  _firstOther(id) {
    for (const k of this.sources.keys()) if (k !== id) return k;
    return null;
  }

  setProgram(id) { if (this.sources.has(id)) { this.program = id; this._emit(); } }
  setPreview(id) { if (this.sources.has(id)) { this.preview = id; this._emit(); } }

  setTransitionMode(mode, durationMs) {
    this.transition.mode = mode;
    if (durationMs) this.transition.durationMs = durationMs;
  }

  /* Auto take: animate t from 0 -> 1 over durationMs, then commit. */
  take() {
    if (this.transition.active) {
      // a transition stalled in a hidden tab must never jam TAKE forever
      if (performance.now() - this._transStarted > this.transition.durationMs * 4 + 1000) {
        this.transition.active = false; this.transition.t = 1;
      } else return;
    }
    if (this.preview == null) return;
    const t0 = performance.now(), dur = this.transition.durationMs;
    if (this.transition.mode === 'cut') { this._commit(); return; }
    this.transition.active = true;
    this._transStarted = t0;
    const step = (now) => {
      const t = Math.min(1, (now - t0) / dur);
      this.transition.t = t; this.render();
      if (t < 1) requestAnimationFrame(step);
      else { this.transition.active = false; this.transition.t = 1; this._commit(); }
    };
    requestAnimationFrame(step);
  }

  /* Manual T-bar: 0 = full preview, 1 = full program. */
  setTbar(t) { this.transition.t = Math.max(0, Math.min(1, t)); this.render(); }

  _commit() {
    // real-switcher semantics: TAKE swaps program and preview
    const p = this.preview, old = this.program;
    this.program = p; this.preview = old; this.transition.t = 1;
    this._emit();
  }

  /* Fit a frame onto the 16:9 canvas. Portrait frames (a phone held upright)
     are rotated 90 degrees so they land landscape, like a real switcher. */
  _fitDraw(g, frame) {
    const cw = this.canvas.width, ch = this.canvas.height;
    const sw = frame.videoWidth || frame.width, sh = frame.videoHeight || frame.height;
    if (!sw || !sh) return;
    if (sh > sw) {
      const s = Math.min(cw / sh, ch / sw), dw = sw * s, dh = sh * s;
      g.save(); g.translate(cw / 2, ch / 2); g.rotate(-Math.PI / 2);
      g.drawImage(frame, -dw / 2, -dh / 2, dw, dh); g.restore();
    } else {
      const s = Math.min(cw / sw, ch / sh), w = sw * s, h = sh * s;
      g.drawImage(frame, (cw - w) / 2, (ch - h) / 2, w, h);
    }
  }

  _drawSource(ctx, entry, alpha, wipeX) {
    const el = entry.el;
    if (!el) { if (entry.lastDrawn) ctx.drawImage(entry.hold, 0, 0); else this._drawBars(ctx); return; }
    const isVideo = el instanceof HTMLVideoElement;
    const frame = (isVideo || el instanceof HTMLCanvasElement) ? el : null;
    const ready = isVideo ? el.readyState >= 2 : true;
    if (frame && ready) {
      const sw = frame.videoWidth || frame.width, sh = frame.videoHeight || frame.height;
      if (sw && sh) {
        ctx.save();
        if (alpha < 1) ctx.globalAlpha = alpha;
        if (wipeX != null) { ctx.beginPath(); ctx.rect(0, 0, wipeX, ch); ctx.clip(); }
        this._fitDraw(ctx, frame);
        ctx.restore();
        // record last good frame
        this._fitDraw(entry.hold.getContext('2d'), frame);
        entry.lastDrawn = true;
        return;
      }
    }
    // fallback: hold last good frame (never-black) else bars
    if (entry.lastDrawn) { ctx.drawImage(entry.hold, 0, 0); }
    else this._drawBars(ctx);
  }

  _drawBars(ctx) {
    const cw = this.canvas.width, ch = this.canvas.height, bar = cw / 7;
    const cols = ['#c0c0c0','#c0c000','#00c0c0','#00c000','#c000c0','#c00000','#0000c0'];
    cols.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(i * bar, 0, bar + 1, ch); });
  }

  render() {
    this.frames++;
    const ctx = this.ctx, cw = this.canvas.width, ch = this.canvas.height;
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, cw, ch);
    const pg = this.sources.get(this.program), pv = this.sources.get(this.preview);
    const tr = this.transition;
    if (!pg && !pv) { this._drawBars(ctx); return; }
    if (!pv || (!tr.active && tr.t >= 1)) {
      if (pg) this._drawSource(ctx, pg, 1, null);
      else this._drawSource(ctx, pv, 1, null);
      return;
    }
    const t = tr.t;
    if (tr.mode === 'dissolve') {
      if (pg) this._drawSource(ctx, pg, 1, null);
      this._drawSource(ctx, pv, t, null);
    } else if (tr.mode === 'wipe') {
      const x = Math.round(cw * t);
      if (pg) this._drawSource(ctx, pg, 1, x);
      this._drawSource(ctx, pv, 1, null);
      ctx.save(); ctx.globalCompositeOperation = 'destination-over';
      this._drawSource(ctx, pv, 1, null); ctx.restore();
      ctx.save(); ctx.beginPath(); ctx.rect(x, 0, cw - x, ch); ctx.clip();
      this._drawSource(ctx, pv, 1, null); ctx.restore();
    }
  }

  _emit() { if (this.onchange) this.onchange(this.state()); }
  state() {
    return {
      program: this.program, preview: this.preview,
      sources: [...this.sources.values()].map(s => ({ id: s.id, label: s.label, type: s.type })),
      transition: { ...this.transition }
    };
  }

  /* Program output as a live stream (for recording / display / WHIP). */
  captureStream(fps = 30) { return this.canvas.captureStream(fps); }
}
