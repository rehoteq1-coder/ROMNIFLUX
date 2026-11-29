/* ROMNIFLUX v3 — Projector display feed.
   Same-machine tab or second device on the church LAN: program frames go out
   as low-rate JPEG over BroadcastChannel; control state also mirrors to
   Firebase so a projector page on another device can follow. */
export class DisplayFeed {
  constructor(compositor, dbRef) {
    this.ch = null; this.timer = null; this.dbRef = dbRef || null;
    try { this.ch = new BroadcastChannel('romniflux_display'); } catch (e) {}
    this.compositor = compositor;
  }

  start(fps = 10) {
    if (this.timer) return;
    const out = document.createElement('canvas');
    out.width = 1280; out.height = 720;
    const g = out.getContext('2d');
    this.timer = setInterval(() => {
      g.drawImage(this.compositor.canvas, 0, 0, out.width, out.height);
      const payload = { type: 'frame', data: out.toDataURL('image/jpeg', 0.72), ts: Date.now() };
      if (this.ch) this.ch.postMessage(payload);
    }, Math.round(1000 / fps));
  }

  stop() { if (this.timer) { clearInterval(this.timer); this.timer = null; } }

  sendState(state) {
    const payload = { type: 'state', state, ts: Date.now() };
    if (this.ch) this.ch.postMessage(payload);
    if (this.dbRef) this.dbRef.child('display/command').set({ ...state, ts: Date.now() }).catch(() => {});
  }
}
