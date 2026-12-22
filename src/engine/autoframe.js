/* ROMNIFLUX auto-frame (v64): AI tracking for cameras that cannot move —
   phones and fixed cameras. Every few seconds a small, un-zoomed snapshot
   goes to Gemini, which reports where the main person stands; the picture
   then glides on digital pan + zoom to keep them framed, like a camera
   operator's quiet hand. Uses the same free Gemini key as the captions. */

const KEY_STORE = 'romniflux.autoframe';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export class AutoFrame {
  constructor({ comp, keyOf, log }) {
    this.comp = comp; this.keyOf = keyOf; this.log = log;
    this.model = 'gemini-3.5-flash-lite';
    let s = {};
    try { s = JSON.parse(localStorage.getItem(KEY_STORE) || 'null') || {}; } catch (e) {}
    this.on = s.on || {};
    this._timers = new Map();   // sourceId -> pending round timer
    this._cur = new Map();      // sourceId -> eased zoom/pan state
    this._fails = new Map();    // sourceId -> consecutive failed rounds
  }
  _save() { try { localStorage.setItem(KEY_STORE, JSON.stringify({ on: this.on })); } catch (e) {} }
  isEnabled(id) { return !!this.on[id]; }

  toggle(id, want) {
    id = Number(id);
    if (want) {
      this.on[id] = true;
      this._fails.set(id, 0);
      this._cur.set(id, { z: 1, x: 0.5, y: 0.5 });
      this._schedule(id, 300);
    } else {
      delete this.on[id];
      const t = this._timers.get(id); if (t) clearTimeout(t);
      this._timers.delete(id);
      const c = this._cur.get(id); if (c && c._anim) cancelAnimationFrame(c._anim);
      this._cur.delete(id); this._fails.delete(id);
      try { this.comp.setZoomPan(id, 1, 0.5, 0.5); } catch (e) {}
    }
    this._save();
  }

  _schedule(id, ms) {
    const t = this._timers.get(id); if (t) clearTimeout(t);
    this._timers.set(id, setTimeout(() => this._round(id), ms));
  }

  async _round(id) {
    if (!this.on[id]) return;
    if (!this.comp.sources.get(id)) { delete this.on[id]; this._save(); return; }
    let target = null;
    try { target = await this._ask(id); } catch (e) {}
    if (target && !target.none) this._steer(id, target);
    const fails = this._fails.get(id) || 0;
    /* Captions and auto-frame share one key: while captions run, auto-frame
       steps aside (about 12s per snapshot) so captions keep their quota. */
    const capOn = (typeof window !== 'undefined' && window.__ROMNIFLUX_CAPTIONS_ON) || false;
    this._schedule(id, capOn ? (fails >= 3 ? 20000 : 12000) : (fails >= 3 ? 9000 : 4200));
  }

  async _ask(id) {
    const scene = this.comp.captureScene(id, 320, 180);
    if (!scene) { this._fails.set(id, (this._fails.get(id) || 0) + 1); return null; }
    const key = this.keyOf();
    if (!key) { this._fails.set(id, (this._fails.get(id) || 0) + 1); return null; }
    const body = {
      contents: [{ parts: [
        { text: 'This is a frame from a church live camera feed. Find the main person (the speaker or pastor). Reply with ONLY compact JSON, nothing else: {"x": horizontal center of the person as a percent of frame width, "y": vertical center as a percent of frame height, "h": the person\'s height as a percent of frame height}. If you cannot see a person, reply {"none":true}.' },
        { inlineData: { mimeType: 'image/jpeg', data: scene.toDataURL('image/jpeg', 0.55).split(',')[1] } }
      ] }]
    };
    const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + this.model + ':generateContent?key=' + encodeURIComponent(key), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body)
    });
    if (!res.ok) {
      this._fails.set(id, (this._fails.get(id) || 0) + 1);
      if (res.status === 404 && this.model !== 'gemini-flash-latest') { this.model = 'gemini-flash-latest'; this.log('auto-frame: model retired, switching to Flash latest'); }
      return null;
    }
    const j = await res.json();
    const parts = (((j.candidates || [])[0] || {}).content || {}).parts || [];
    const m = parts.map((p) => p.text || '').join('').match(/\{[\s\S]*\}/);
    if (!m) { this._fails.set(id, (this._fails.get(id) || 0) + 1); return null; }
    try {
      const o = JSON.parse(m[0]);
      this._fails.set(id, 0);
      return o;
    } catch (e) { this._fails.set(id, (this._fails.get(id) || 0) + 1); return null; }
  }

  _steer(id, o) {
    const x = clamp(Number(o.x) || 50, 0, 100) / 100;
    const y = clamp(Number(o.y) || 45, 0, 100) / 100;
    const h = clamp(Number(o.h) || 40, 5, 100) / 100;
    const z = clamp(0.62 / h, 1.15, 2.4);
    const half = (1 - 1 / z) / 2;
    const zx = clamp(0.5 + (x - 0.5), 0.5 - half, 0.5 + half);
    const zy = clamp(0.5 + (y - 0.5), 0.5 - half, 0.5 + half);
    if (!this.on[id]) return;
    if (!this._cur.get(id)) this._cur.set(id, { z: 1, x: 0.5, y: 0.5 });
    const c = this._cur.get(id);
    c.tz = z; c.tx = zx; c.ty = zy;
    if (!c._anim) c._anim = requestAnimationFrame(() => this._animate(id));
  }

  _animate(id) {
    const c = this._cur.get(id);
    if (!c || !this.on[id]) { if (c) c._anim = null; return; }
    c.z += (c.tz - c.z) * 0.10;
    c.x += (c.tx - c.x) * 0.10;
    c.y += (c.ty - c.y) * 0.10;
    if (Math.abs(c.tz - c.z) < 0.01 && Math.abs(c.tx - c.x) < 0.005 && Math.abs(c.ty - c.y) < 0.005) {
      c.z = c.tz; c.x = c.tx; c.y = c.ty; c._anim = null;
    } else c._anim = requestAnimationFrame(() => this._animate(id));
    try { this.comp.setZoomPan(Number(id), c.z, c.x, c.y); } catch (e) {}
  }
}
