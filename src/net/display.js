/* ROMNIFLUX v3 — Projector display feed.
   Frames leave the studio on two paths so the projector page connects
   whichever it can:
     1. BroadcastChannel — same browser, same address (fastest).
     2. The local exe bridge — POST /display/frame with CORS open, so the
        projector page connects even from a different address or a second
        device on the church LAN (http://<laptop-ip>:8080/display.html).
   Encoding runs in a worker so the studio's render loop never stalls on
   the JPEG encode. Control state also mirrors to Firebase. */

const HB_SRC = `let iv=null; self.onmessage = (e) => { const d = e.data || {};
  if (d.stop) { if (iv) clearInterval(iv); iv = null; return; }
  const ms = d.ms || 40; if (iv) clearInterval(iv); iv = setInterval(() => postMessage(0), ms); };`;

const WORKER_SRC = `
  self.onmessage = async (e) => {
    const bmp = e.data.bmp;
    // Encode at the compositor's own size so a future 1080p canvas flows
    // straight through, and keep quality high: the projector screen shows
    // this frame blown up to full size, where 0.65 read visibly soft.
    const w = bmp.width || 1280, h = bmp.height || 720;
    const c = new OffscreenCanvas(w, h);
    const g = c.getContext('2d');
    g.drawImage(bmp, 0, 0, w, h);
    const blob = await c.convertToBlob({ type: 'image/jpeg', quality: 0.85 });
    bmp.close();
    self.postMessage({ blob });
  };`;

export class DisplayFeed {
  constructor(compositor, dbRef, getState) {
    this.ch = null; this.timer = null; this.dbRef = dbRef || null;
    this.getState = getState || null; this._lastState = ''; this.stateURL = null;
    try { this.ch = new BroadcastChannel('romniflux_display'); } catch (e) {}
    this.compositor = compositor;
    this.bridgeURL = null;   // set once a bridge accepts a frame
    this.bridgeTried = 0;    // re-probe at most every 5s when no bridge
    this._busy = false; this._out2 = null; this._hb = null; this._ms = 40;
    try {
      this.worker = new Worker(URL.createObjectURL(new Blob([WORKER_SRC], { type: 'text/javascript' })));
      this.worker.onmessage = (e) => { this._busy = false; this._out(e.data.blob); };
      this.worker.onerror = () => { this.worker = null; this._busy = false; };
    } catch (e) { this.worker = null; }
  }

  start(fps = 24) {
    /* Driven by a WORKER heartbeat, not a page timer: browsers clamp a hidden
       tab's timers to one tick a second, and the projector window sits in
       front of the studio almost always — that clamp is what made the feed a
       1-frame-per-second slideshow. A dedicated worker's timer is never
       throttled, and its message lands here as a regular task that runs at
       full rate even while the tab is hidden. */
    this._ms = Math.round(1000 / (fps || 10));
    if (this._hb) { try { this._hb.postMessage({ ms: this._ms }); } catch (e) {} return; }
    try {
      this._hb = new Worker(URL.createObjectURL(new Blob([HB_SRC], { type: 'text/javascript' })));
      this._hb.onmessage = () => this._grab();
      this._hb.postMessage({ ms: this._ms });
    } catch (e) {
      this._hb = null;
      if (this.timer) return;
      this.timer = setInterval(() => this._grab(), this._ms);   // rare fallback
    }
  }

  stop() {
    if (this._hb) { try { this._hb.postMessage({ stop: true }); } catch (e) {} }
    if (this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  _grab() {
    const src = this.compositor.canvas;
    if (!src.width) return;
    if (this.getState) {
      try {
        const st = this.getState();
        const core = { ...st }; delete core.ts;   // ts changes every grab; hash without it
        const j = JSON.stringify(core);
        if (j !== this._lastState) { this._lastState = j; this.sendState(st); }
      } catch (e) {}
    }
    if (this.worker) {
      if (this._busy) return;
      this._busy = true;                       // one encode in flight, ever
      createImageBitmap(src).then((bmp) => {
        this.worker.postMessage({ bmp }, [bmp]);
      }).catch(() => { this._busy = false; });
    } else {
      const out = this._out2 || (this._out2 = document.createElement('canvas'));
      out.width = src.width || 1280; out.height = src.height || 720;
      const g = out.getContext('2d');
      g.drawImage(src, 0, 0, out.width, out.height);
      out.toBlob((b) => { if (b) this._out(b); }, 'image/jpeg', 0.85);
    }
  }

  _out(blob) {
    const payload = { type: 'frame', blob, ts: Date.now() };
    if (this.ch) { try { this.ch.postMessage(payload); } catch (e) {} }
    this._bridge(blob);
  }

  async _bridge(blob) {
    // Backpressure: only ONE frame POST in flight at a time. If a frame
    // arrives while one is travelling, hold only the newest and send it
    // when the roundtrip finishes — a queue here is where seconds of lag
    // are born on church WiFi.
    if (this._postBusy) { this._nextBlob = blob; return; }
    if (this.bridgeURL) {
      this._postBusy = true;
      try {
        await fetch(this.bridgeURL, { method: 'POST', body: blob, headers: { 'Content-Type': 'image/jpeg', 'X-Frame-Seq': String(blob.ts || Date.now()) } });
      } catch (e) { this.bridgeURL = null; this.bridgeTried = Date.now(); }
      this._postBusy = false;
      if (this._nextBlob) { const nb = this._nextBlob; this._nextBlob = null; this._bridge(nb); }
      return;
    }
    if (Date.now() - this.bridgeTried < 5000) return;
    this.bridgeTried = Date.now();
    const bases = ['display/frame', 'http://localhost:8080/display/frame'];
    for (const u of bases) {
      const url = u.startsWith('http') ? u : new URL(u, location.href).href;
      try {
        const r = await fetch(url, { method: 'POST', body: blob, headers: { 'Content-Type': 'image/jpeg', 'X-Frame-Seq': String(blob.ts || Date.now()) } });
        if (r.ok) { this.bridgeURL = url; this._postBusy = false; return; }
      } catch (e) {}
    }
  }

  sendState(state) {
    const payload = { type: 'state', state, ts: Date.now() };
    if (this.ch) { try { this.ch.postMessage(payload); } catch (e) {} }
    if (this.dbRef) this.dbRef.child('display/command').set({ ...state, ts: Date.now() }).catch(() => {});
    this._bridgeState(state);
  }

  async _bridgeState(state) {
    if (this.stateURL) {
      try { await fetch(this.stateURL, { method: 'POST', body: JSON.stringify(state), headers: { 'Content-Type': 'application/json' } }); return; }
      catch (e) { this.stateURL = null; }
    }
    if (this.bridgeURL) {
      const u = this.bridgeURL.replace('/display/frame', '/display/state');
      try { await fetch(u, { method: 'POST', body: JSON.stringify(state), headers: { 'Content-Type': 'application/json' } }); this.stateURL = u; return; } catch (e) {}
    }
    const bases = ['display/state', 'http://localhost:8080/display/state'];
    for (const u of bases) {
      const url = u.startsWith('http') ? u : new URL(u, location.href).href;
      try {
        const r = await fetch(url, { method: 'POST', body: JSON.stringify(state), headers: { 'Content-Type': 'application/json' } });
        if (r.ok) { this.stateURL = url; return; }
      } catch (e) {}
    }
  }
}
