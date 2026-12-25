/* ROMNIFLUX camera desk (v62): drives any PTZ camera that speaks VISCA over
   IP — Canon CR-N, PTZOptics, AVer, Lumens and friends. The browser cannot
   open the raw TCP socket a VISCA camera listens on, so commands travel
   through the tiny bridge running beside the relay (ptz-bridge.py, port
   8091). Saved cameras live on this laptop only. */

const KEY = 'romniflux.ptz';
const hex = (v) => Number(v).toString(16).padStart(2, '0');

export class PtzDesk {
  constructor() {
    let s = {};
    try { s = JSON.parse(localStorage.getItem(KEY) || 'null') || {}; } catch (e) {}
    this.cams = Array.isArray(s.cams) ? s.cams : [];
    this.bridge = s.bridge || 'http://localhost:8091';
    this.sel = s.sel || (this.cams[0] ? this.cams[0].id : '');
    this.speed = s.speed || 8;
  }
  _save() { try { localStorage.setItem(KEY, JSON.stringify({ cams: this.cams, bridge: this.bridge, sel: this.sel, speed: this.speed })); } catch (e) {} }
  cur() { return this.cams.find((c) => c.id === this.sel) || null; }
  add(name, host, port) {
    const c = { id: 'c' + Date.now(), name: String(name || '').trim() || 'Camera', host: String(host).trim(), port: parseInt(port, 10) || 5678 };
    this.cams.push(c);
    this.sel = c.id;
    this._save();
    return c;
  }
  remove(id) { this.cams = this.cams.filter((c) => c.id !== id); if (this.sel === id) this.sel = this.cams[0] ? this.cams[0].id : ''; this._save(); }
  setSel(id) { this.sel = id; this._save(); }
  setBridge(u) { this.bridge = u; this._save(); }
  setSpeed(v) { this.speed = v; this._save(); }

  async send(cmdHex) {
    const c = this.cur();
    if (!c) return { ok: false, error: 'save a camera first' };
    try {
      const res = await fetch(this.bridge.replace(/\/+$/, '') + '/ptz', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ cam: c.host + ':' + c.port, cmd: cmdHex })
      });
      const j = await res.json();
      if (!j.ok) j.error = j.error || 'camera did not answer';
      return j;
    } catch (e) {
      return { ok: false, error: 'bridge not running at ' + this.bridge };
    }
  }
  move(dir) {
    const p = Math.min(Math.max(this.speed, 1), 24);
    const t = Math.min(Math.max(this.speed, 1), 20);
    const pd = dir === 'left' ? 2 : dir === 'right' ? 1 : 3;
    const td = dir === 'up' ? 1 : dir === 'down' ? 2 : 3;
    return this.send('81 01 06 01 ' + hex(p) + ' ' + hex(t) + ' ' + hex(pd) + ' ' + hex(td) + ' FF');
  }
  zoom(z) { return this.send('81 01 04 07 ' + (z === 'in' ? '02' : z === 'out' ? '03' : '00') + ' FF'); }
  home() { return this.send('81 01 06 04 FF'); }
  preset(n, setIt) { return this.send('81 01 04 3F ' + (setIt ? '01' : '02') + ' ' + hex(n) + ' FF'); }
}
