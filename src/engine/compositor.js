/* ROMNIFLUX v3 — Compositor
   Canvas 2D frame engine. Sources render per-frame; program/preview buses
   mix with cut, dissolve, wipe and a manual T-bar. Output never goes black:
   a dropped source keeps its last good frame until replaced. */
const HB_SRC = `let iv=null; self.onmessage = (e) => { const d = e.data || {};
  if (d.stop) { if (iv) clearInterval(iv); iv = null; return; }
  const ms = d.ms || 40; if (iv) clearInterval(iv); iv = setInterval(() => postMessage(0), ms); };`;

export class Compositor {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.sources = new Map();      // id -> source {id,label,type,el,canvas,lastDrawn}
    this.program = null;           // source id
    this.preview = null;
    this.transition = { mode: 'cut', durationMs: 500, t: 1, active: false };
    this.onchange = null;
    this.onframe = null;
    this.text = null;   // on-air text: {title, sub, mode, live}
    this.overlay = null;   // floating source over program (hymn/bible/message over video)
    this._raf = null;
    this._tick = null;
    this._hb = null;
    this._transStarted = 0;
    this.frames = 0;
    this.previewCanvas = null;   // small monitor showing the preview bus before TAKE
    this.upnext = null;          // 'Up Next' announcement card
    this.decor = null;           // festive season decor {level:'gentle'|'full'}
    this._decoRects = [];
    this._snow = null;
    this._snowT = 0;
    this.captions = null;         // live AI captions {on, lines, interim}
    this.topbar = null;           // news dress: top channel bar {on, name, sub}
    this.greet = null;            // news dress: greetings strip {on, text}
    this.site = null;             // news dress: website bar {on, text}
    this.plate = false;           // lower third drawn as a news plate (badge + banner)
    this.split = null;            // split view {dir:'v'|'h', side:'left'|'right'|'above'|'below'}
  }

  start() {
    /* Adaptive rate: cameras and desktops need every frame, but text boards
       (hymn / Bible / message) and colour mats stand still, and rendering
       those at 60fps burned the CPU on modest church laptops. When nothing
       on air moves, hold ~12fps; recordings and the projector feed stay
       alive, the laptop stays cool. */
    const loop = (now) => {
      const fxHot = typeof window !== 'undefined' && window.ROMNIFLUX_FX_UNTIL && performance.now() < window.ROMNIFLUX_FX_UNTIL;
      const gap = this._hasLive() || this.transition.active || fxHot || (this.ticker && this.ticker.on) ? 0 : ((this._decorAnimating() || (this.logo && (this.logo.spin || this.logo.anim || this.logo.video))) ? 40 : 80);
      if (now - (this._lastR || 0) >= gap) { this._lastR = now; this.render(); }
      this._raf = requestAnimationFrame(loop);
    };
    this._raf = requestAnimationFrame(loop);
    // keeps frames flowing (recordings included) when the tab sits in the
    // background. Browsers clamp a hidden tab's own timers to one tick a
    // second, which turned this fallback into a 1fps slideshow on the
    // projector whenever the display window sat fullscreen in front of the
    // studio. A worker's timer is never throttled, so the heartbeat below
    // keeps the real rate while hidden.
    if (!this._hb) {
      try {
        this._hb = new Worker(URL.createObjectURL(new Blob([HB_SRC], { type: 'text/javascript' })));
        this._hb.onmessage = () => { if (document.hidden) this.render(); };
        this._hb.postMessage({ ms: 40 });
      } catch (e) {
        if (!this._tick) this._tick = setInterval(() => { if (document.hidden) this.render(); }, 1000);
      }
    }
  }

  /* True when a live moving source (camera, desktop, video file) is on air
     or sitting in preview. */
  _hasLive() {
    for (const id of [this.program, this.preview]) {
      if (id == null) continue;
      const e = this.sources.get(id);
      if (e && e.el instanceof HTMLVideoElement) return true;
    }
    return false;
  }
  stop() { if (this._raf) cancelAnimationFrame(this._raf); }

  addSource(src) {
    const entry = { ...src, orient: src.orient || '', rotate: (src.rotate != null ? src.rotate : null), zoom: src.zoom || 1, zoomX: 0.5, zoomY: 0.5, lastDrawn: null };
    // offscreen holder keeps the last good frame for never-black behaviour
    entry.hold = document.createElement('canvas');
    entry.hold.width = this.canvas.width; entry.hold.height = this.canvas.height;
    this.sources.set(src.id, entry);
    if (this.program === null) this.program = src.id;
    this._emit();
    return src.id;
  }

  /* When a camera track mutes (network squeeze), hold the last good frame
     instead of painting black until frames resume. */
  setFreeze(id, frozen) { const e = this.sources.get(id); if (e) e.freeze = !!frozen; }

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

  /* Overlay slot: one source floats on top of the program picture. A text
     board with a transparent or half-clear background gives hymn/Bible text
     over the live camera, OBS-style. The overlay ignores transitions. */
  setOverlay(id) {
    if (id != null && !this.sources.has(id)) return;
    this.overlay = id == null ? null : id;
    if (id == null) this.split = null;
    this._emit(); this.render();
  }

  /* Split view (v78): the live picture keeps half the screen and the board
     on air (Bible quote, message, hymn) takes the other half, then full
     picture returns when the board leaves the air. dir v = side by side,
     h = stacked; side = where the reading sits. */
  setSplit(s) {
    this.split = s ? { dir: s.dir === 'h' ? 'h' : 'v', side: ['left', 'right', 'above', 'below'].includes(s.side) ? s.side : 'right' } : null;
    this.render();
  }
  /* Frame mode (v79): how one source fills the screen. fill crops the
     edges so the picture always covers, fit keeps the whole picture inside
     with black bars, stretch ignores the aspect ratio. */
  setFrame(id, mode) {
    const e = this.sources.get(id);
    if (!e) return;
    e.fill = ['fill', 'fit', 'stretch'].includes(mode) ? mode : (e.type === 'camera' || e.type === 'companion' ? 'fill' : 'fit');
    this.render();
  }
  _drawSplit(ctx, ov) {
    const W = this.canvas.width, H = this.canvas.height;
    const dir = this.split.dir, side = this.split.side, gap = 4;
    let cam, board;
    if (dir === 'v') {
      const w = Math.round((W - gap) / 2);
      if (side === 'left') { cam = { x: w + gap, y: 0, w: W - w - gap, h: H }; board = { x: 0, y: 0, w, h: H }; }
      else { cam = { x: 0, y: 0, w, h: H }; board = { x: w + gap, y: 0, w: W - w - gap, h: H }; }
    } else {
      const h = Math.round((H - gap) / 2);
      if (side === 'above') { cam = { x: 0, y: h + gap, w: W, h: H - h - gap }; board = { x: 0, y: 0, w: W, h }; }
      else { cam = { x: 0, y: 0, w: W, h }; board = { x: 0, y: h + gap, w: W, h: H - h - gap }; }
    }
    const pg = this.program != null ? this.sources.get(this.program) : null;
    ctx.save(); ctx.beginPath(); ctx.rect(cam.x, cam.y, cam.w, cam.h); ctx.clip();
    if (pg && pg.el) this._drawSource(ctx, pg, 1, null, cam.w, cam.h); else this._drawBars(ctx, cam.w, cam.h);
    ctx.restore();
    const season = (this._seasonKey && this._seasonKey() !== 'ordinary');
    ctx.fillStyle = season ? '#170a2e' : '#0e1226';
    ctx.fillRect(board.x, board.y, board.w, board.h);
    const el = ov.el;
    const sw = el.videoWidth || el.width, sh = el.videoHeight || el.height;
    if (sw && sh) {
      const s = Math.min(board.w / sw, board.h / sh) * 0.94;
      const w = sw * s, h = sh * s;
      ctx.drawImage(el, board.x + (board.w - w) / 2, board.y + (board.h - h) / 2, w, h);
    }
    ctx.fillStyle = '#f5c542';
    if (dir === 'v') ctx.fillRect(Math.min(cam.x + cam.w, board.x + board.w), 0, gap, H);
    else ctx.fillRect(0, Math.min(cam.y + cam.h, board.y + board.h), W, gap);
  }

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
  rotate(id, dir = 1) {
    const e = this.sources.get(id);
    if (!e) return;
    const cur = e.rotate != null ? e.rotate : this._rotFor(e, e.el && (e.el.videoWidth || e.width) || 0, e.el && (e.el.videoHeight || e.height) || 0);
    e.rotate = (cur + 90 * dir + 360) % 360;
    this.render(); this._emit();
  }

  setTbar(t) { this.transition.t = Math.max(0, Math.min(1, t)); this.render(); }

  _commit() {
    // real-switcher semantics: TAKE swaps program and preview
    const p = this.preview, old = this.program;
    this.program = p; this.preview = old; this.transition.t = 1;
    this._emit();
  }

  /* Fit a frame onto the 16:9 canvas. Portrait frames (a phone held upright)
     are rotated 90 degrees so they land landscape, like a real switcher. */
  /* Rotation (deg, clockwise) comes from a manual ROT press, else auto: every
     portrait (taller than wide) frame stands up 90deg to fill the 16:9 program
     landscape, however the phone is held. Landscape frames never rotate. */
  _rotFor(entry, sw, sh) {
    if (entry && entry.rotate != null) return entry.rotate;
    if (sh > sw) return 90;
    return 0;
  }

  /* Digital zoom: the picture is drawn zoom× larger around the centre; the
     canvas crops the overflow. Works on any phone, no camera support needed. */
  setZoom(id, z) {
    const e = this.sources.get(id); if (!e) return;
    e.zoom = Math.max(1, Math.min(4, Number(z) || 1));
    /* Manual zoom zooms around the centre: auto-frame may have left the pan
       point anywhere, and a fresh manual pick should not inherit it. */
    e.zoomX = 0.5; e.zoomY = 0.5;
    this.render();   // zoom acts at once, never waits for the next loop tick
  }

  /* Zoom with a point of interest (v64, for the auto-frame AI): the crop
     centres on (zx, zy), each 0..1 across the source picture. */
  setZoomPan(id, z, zx, zy) {
    const e = this.sources.get(id); if (!e) return;
    e.zoom = Math.max(1, Math.min(4, Number(z) || 1));
    if (e.zoom > 1) { e.zoomX = Math.max(0, Math.min(1, Number(zx) || 0)); e.zoomY = Math.max(0, Math.min(1, Number(zy) || 0)); }
    else { e.zoomX = 0.5; e.zoomY = 0.5; }
    this.render();
  }

  /* A small, un-zoomed, correctly-rotated snapshot of a source for the
     auto-frame AI, so it always sees the whole scene, not the crop. */
  captureScene(id, cw = 320, ch = 180) {
    const e = this.sources.get(id); if (!e || !e.el) return null;
    const el = e.el;
    if (el instanceof HTMLVideoElement && (el.readyState < 2 || !el.videoWidth)) return null;
    const c = document.createElement('canvas'); c.width = cw; c.height = ch;
    try { this._fitDraw(c.getContext('2d'), el, { ...e, zoom: 1 }, cw, ch); } catch (err) { return null; }
    return c;
  }

  /* A source's picture onto a small monitor canvas, honouring its zoom and
     rotation, so the row and multiview previews show the zoom the moment it
     is picked instead of ignoring it. */
  drawThumb(canvas, id) {
    const g = canvas.getContext('2d');
    g.fillStyle = '#101318'; g.fillRect(0, 0, canvas.width, canvas.height);
    const e = this.sources.get(id); if (!e || !e.el) return;
    const el = e.el;
    if (el instanceof HTMLVideoElement && (el.readyState < 2 || !el.videoWidth)) return;
    try { this._fitDraw(g, el, e, canvas.width, canvas.height); } catch (err) {}
  }

  _fitDraw(g, frame, entry = {}, cw = this.canvas.width, ch = this.canvas.height) {
    const sw = frame.videoWidth || frame.width, sh = frame.videoHeight || frame.height;
    if (!sw || !sh) return;
    const rot = this._rotFor(entry, sw, sh);
    const swap = rot % 180 !== 0;
    const ew = swap ? sh : sw, eh = swap ? sw : sh;
    /* v79: cameras and phones fill the screen by default (the edges crop),
       so a vertical phone no longer shrinks the picture into black bars.
       Boards and files keep the fit-inside behaviour. A per-source frame
       dropdown can pick fill, fit or stretch. */
    const fillMode = entry.fill || ((entry.type === 'camera' || entry.type === 'companion') ? 'fill' : 'fit');
    const z = (entry && entry.zoom > 1) ? entry.zoom : 1;
    let w, h;
    if (fillMode === 'stretch') { w = cw; h = ch; }
    else {
      const s = (fillMode === 'fill' ? Math.max(cw / ew, ch / eh) : Math.min(cw / ew, ch / eh)) * z;
      w = sw * s; h = sh * s;
    }
    g.save();
    g.translate(cw / 2, ch / 2);
    if (z > 1 && entry.zoomX != null) {
      const mx = Math.max(0, (w - cw) / 2), my = Math.max(0, (h - ch) / 2);
      g.translate(Math.max(-mx, Math.min(mx, (0.5 - entry.zoomX) * w)), Math.max(-my, Math.min(my, (0.5 - entry.zoomY) * h)));
    }
    g.rotate(rot * Math.PI / 180);
    g.drawImage(frame, -w / 2, -h / 2, w, h);
    g.restore();
  }

  _drawSource(ctx, entry, alpha, wipeX, cw = this.canvas.width, ch = this.canvas.height) {
    const el = entry.el;
    if (!el) { if (entry.lastDrawn) ctx.drawImage(entry.hold, 0, 0); else this._drawBars(ctx); return; }
    const isVideo = el instanceof HTMLVideoElement;
    const frame = (isVideo || el instanceof HTMLCanvasElement) ? el : null;
    const ready = isVideo ? (el.readyState >= 2 && !entry.freeze) : true;
    if (frame && ready) {
      const sw = frame.videoWidth || frame.width, sh = frame.videoHeight || frame.height;
      if (sw && sh) {
        ctx.save();
        if (alpha < 1) ctx.globalAlpha = alpha;
        if (wipeX != null) { ctx.beginPath(); ctx.rect(0, 0, wipeX, ch); ctx.clip(); }
        this._fitDraw(ctx, frame, entry, cw, ch);
        ctx.restore();
        // record last good frame
        this._fitDraw(entry.hold.getContext('2d'), frame, entry);
        entry.lastDrawn = true;
        return;
      }
    }
    // fallback: hold last good frame (never-black) else bars
    if (entry.lastDrawn) { ctx.drawImage(entry.hold, 0, 0); }
    else this._drawBars(ctx);
  }


  /* Preview bus monitor: the source sitting in PRV, drawn raw (no on-air
     text, ticker or logo), so the operator checks a shot before TAKE. */
  _renderPreviewBus() {
    const c = this.previewCanvas, g = c.getContext('2d');
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#0d1020'; g.fillRect(0, 0, c.width, c.height);
    const entry = this.preview != null ? this.sources.get(this.preview) : null;
    if (entry) this._drawSource(g, entry, 1, null, c.width, c.height);
    else this._drawBars(g, c.width, c.height);
  }

  setText(t) { this.text = t ? { ...t } : null; this.render(); }

  _drawOverlay(ctx) {
    const t = this.text || {}, cw = this.canvas.width, ch = this.canvas.height;
    const S = window.Season ? Season.cur() : null;
    const title = (t.title || '').trim(), sub = (t.sub || '').trim();
    if (t.live) {
      const w = 148, hgt = 52, x = cw - w - 26, y = 24;
      ctx.fillStyle = 'rgba(185,28,28,.94)';
      ctx.beginPath(); ctx.roundRect(x, y, w, hgt, 10); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(x + 30, y + hgt / 2, 9, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.font = 'bold 30px "Segoe UI", Arial, sans-serif';
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText('LIVE', x + 52, y + hgt / 2 + 1);
      this._decoRects.push({ kind: 'live', x, y, w, h: hgt });
    }
    if (!title && !sub) return;
    const fit = (text, weight, size, maxW) => {
      ctx.font = `${weight} ${size}px "Segoe UI", Arial, sans-serif`;
      while (size > 14 && ctx.measureText(text).width > maxW) {
        size -= 2;
        ctx.font = `${weight} ${size}px "Segoe UI", Arial, sans-serif`;
      }
      return size;
    };
    if (t.mode === 'center') {
      const bh = 84 + (sub ? 44 : 0), y0 = ch / 2 - bh / 2;
      const g = ctx.createLinearGradient(cw * 0.5 - cw * 0.36, 0, cw * 0.5 + cw * 0.36, 0);
      const bA = S ? S.barA : 'rgba(30,27,75,';
      g.addColorStop(0, bA + '0)'); g.addColorStop(0.18, bA + '.82)');
      g.addColorStop(0.82, bA + '.82)'); g.addColorStop(1, bA + '0)');
      ctx.fillStyle = g; ctx.fillRect(0, y0, cw, bh);
      ctx.fillStyle = S ? S.edge : '#22d3ee'; ctx.fillRect(cw / 2 - 90, y0 + bh - 6, 180, 4);
      if (title) {
        fit(title, 'bold', 52, cw * 0.62);
        ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
        ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 10;
        ctx.fillText(title, cw / 2, y0 + 58); ctx.shadowBlur = 0;
      }
      if (sub) {
        fit(sub, '600', 28, cw * 0.6);
        ctx.fillStyle = S ? S.sub : '#a5b4fc'; ctx.textAlign = 'center';
        ctx.fillText(sub, cw / 2, y0 + 100);
      }
      this._decoRects.push({ kind: 'card', x: 0, y: y0, w: cw, h: bh });
      ctx.textAlign = 'left'; return;
    }
    if (t.mode === 'bug') {
      /* Persistent programme title bug: a small corner card that stays on air
         all service, the way broadcast channels keep their name on screen. */
      const pad = 20, lift = this._bottomLift(), tlift = this._topLift();
      let ts = 30, ss = 19;
      if (title) { ts = fit(title, 'bold', 30, cw * 0.5); }
      if (sub) { ss = fit(sub, '600', 19, cw * 0.5); }
      ctx.font = `bold ${ts}px "Segoe UI", Arial, sans-serif`;
      const tw = title ? ctx.measureText(title).width : 0;
      ctx.font = `600 ${ss}px "Segoe UI", Arial, sans-serif`;
      const sw2 = sub ? ctx.measureText(sub).width : 0;
      const w = Math.ceil(Math.max(tw, sw2)) + pad * 2 + 10;
      const h = pad + (title ? 30 : 0) + (sub ? 26 : 0) + pad - 8;
      let x, y;
      if (t.bugPos === 'tr') { x = cw - w - pad; y = pad + tlift + (t.live ? 66 : 0); }
      else if (t.bugPos === 'bl') { x = pad; y = ch - h - pad - lift; }
      else if (t.bugPos === 'br') { x = cw - w - pad; y = ch - h - pad - lift; }
      else { x = pad; y = pad + tlift; }
      ctx.save();
      ctx.fillStyle = 'rgba(10,10,28,.78)';
      ctx.beginPath(); ctx.roundRect(x, y, w, h, 8); ctx.fill();
      ctx.fillStyle = S ? S.edge : '#22d3ee';
      ctx.fillRect(x, y + 6, 5, h - 12);
      ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      let by = y + pad + 24;
      if (title) {
        fit(title, 'bold', 30, w - pad * 2 - 10);
        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 8;
        ctx.fillText(title, x + pad + 8, by); ctx.shadowBlur = 0;
        by += 26;
      }
      if (sub) {
        fit(sub, '600', 19, w - pad * 2 - 10);
        ctx.fillStyle = S ? S.edge : '#22d3ee';
        ctx.fillText(sub, x + pad + 8, by);
      }
      this._decoRects.push({ kind: 'card', x, y, w, h });
      ctx.restore();
      return;
    }
    if (this.plate && t.mode === 'lower' && title) {
      /* News plate: the church logo (or gold initials) in a badge square, the
         name on a blue banner beside it, and a small LIVE NOW chip on top —
         the layered name plate news channels carry over the picture. */
      const pad = 24, lift = this._bottomLift();
      const badge = 92, gap = 14, bannerH = 84, y0 = ch - bannerH - pad - lift;
      fit(title, 'bold', 44, cw * 0.56);
      const tw = ctx.measureText(title).width;
      const bx = pad, by = y0 + (bannerH - badge) / 2;
      ctx.fillStyle = 'rgba(8,10,26,.92)';
      ctx.beginPath(); ctx.roundRect(bx, by, badge, badge, 12); ctx.fill();
      ctx.lineWidth = 3; ctx.strokeStyle = S ? S.edge : '#22d3ee'; ctx.stroke();
      const limg = (this.logo && this.logo.img) ? this.logo.img : ((this.logo && this.logo.anim && this.logo.anim.frames && this.logo.anim.frames.length) ? this.logo.anim.frames[0] : null);
      if (limg && limg.width) {
        const ih = badge - 22, iw = Math.min(badge - 22, ih * (limg.width / limg.height));
        ctx.drawImage(limg, bx + (badge - iw) / 2, by + (badge - ih) / 2, iw, ih);
      } else {
        const words = title.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => (w[0] || '')).join('');
        ctx.fillStyle = S ? S.edge : '#22d3ee'; ctx.font = 'bold 34px "Segoe UI", Arial, sans-serif';
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(words || 'TV', bx + badge / 2, by + badge / 2);
        ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      }
      const bxx = bx + badge + gap, skew = 26, bwd = Math.max(140, tw + 46);
      const g2 = ctx.createLinearGradient(bxx, y0, bxx, y0 + bannerH);
      g2.addColorStop(0, 'rgba(37,99,235,.96)'); g2.addColorStop(1, 'rgba(29,78,216,.96)');
      ctx.fillStyle = g2;
      ctx.beginPath();
      ctx.moveTo(bxx, y0); ctx.lineTo(bxx + bwd, y0); ctx.lineTo(bxx + bwd - skew, y0 + bannerH); ctx.lineTo(bxx, y0 + bannerH);
      ctx.closePath(); ctx.fill();
      ctx.fillStyle = S ? S.edge : '#22d3ee'; ctx.fillRect(bxx, y0, 5, bannerH);
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 8;
      ctx.fillText(title, bxx + 20, y0 + bannerH / 2 + 15);
      ctx.shadowBlur = 0;
      if (t.live) {
        ctx.font = 'bold 18px "Segoe UI", Arial, sans-serif';
        const chw = 100, chh = 30;
        ctx.fillStyle = 'rgba(220,38,38,.96)';
        ctx.beginPath(); ctx.roundRect(bxx, y0 - chh - 6, chw, chh, 8); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('LIVE NOW', bxx + chw / 2, y0 - chh / 2 - 6);
        ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      }
      this._decoRects.push({ kind: 'card', x: pad, y: y0 - (t.live ? 36 : 0), w: bxx + bwd - pad, h: bannerH + (t.live ? 36 : 0) });
      return;
    }
    const top = t.mode === 'banner';
    const barH = 96 + (sub ? 34 : 0), y0 = top ? this._topLift() : ch - barH - this._bottomLift();
    const g = ctx.createLinearGradient(0, y0, 0, y0 + barH);
    g.addColorStop(0, top ? (S ? S.barA + '.88)' : 'rgba(30,27,75,.88)') : (S ? S.barB + '.86)' : 'rgba(76,29,149,.86)'));
    g.addColorStop(1, top ? (S ? S.barB + '.86)' : 'rgba(76,29,149,.86)') : (S ? S.barA + '.88)' : 'rgba(30,27,75,.88)'));
    ctx.fillStyle = g; ctx.fillRect(0, y0, cw * 0.62, barH);
    ctx.fillStyle = S ? S.edge : '#22d3ee'; ctx.fillRect(0, top ? 0 : y0, 8, barH);
    const tx = 36;
    if (title) {
      fit(title, 'bold', 44, cw * 0.56);
      ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
      ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 8;
      ctx.fillText(title, tx, y0 + (top ? 56 : 62)); ctx.shadowBlur = 0;
    }
    if (sub) {
      fit(sub, '600', 26, cw * 0.56);
      ctx.fillStyle = '#7dd3fc'; ctx.textAlign = 'left';
      ctx.fillText(sub, tx, y0 + (top ? 90 : 100));
    }
    ctx.textBaseline = 'alphabetic';
    this._decoRects.push({ kind: 'card', x: 0, y: y0, w: cw * 0.62, h: barH });
  }

  _drawBars(ctx, cw = this.canvas.width, ch = this.canvas.height) {
    const bar = cw / 7;
    const cols = ['#c0c0c0','#c0c000','#00c0c0','#00c000','#c000c0','#c00000','#0000c0'];
    cols.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(i * bar, 0, bar + 1, ch); });
  }

  render() {
    this._decoRects = [];
    this._renderFrame();
    const ov = this.overlay != null ? this.sources.get(this.overlay) : null;
    if (this.split && ov && ov.el) this._drawSplit(this.ctx, ov);
    else if (ov && ov.el) this._drawSource(this.ctx, ov, 1, null);
    if (this.text) this._drawOverlay(this.ctx);
    if (this.ticker && this.ticker.on) this._drawTicker(this.ctx);
    if (this.topbar && this.topbar.on) this._drawTopBar(this.ctx);
    if (this.greet && this.greet.on) this._drawGreet(this.ctx);
    if (this.site && this.site.on) this._drawSite(this.ctx);
    if (this.logo && (this.logo.img || this.logo.video)) this._drawLogo(this.ctx);
    if (this.captions) this._drawCaptions(this.ctx);
    if (this.upnext) this._drawUpNext(this.ctx);
    if (this.decor && this._seasonKey() !== 'ordinary') this._drawSeasonDecor(this.ctx);
    if (this.previewCanvas) this._renderPreviewBus();
    if (this.onframe) { try { this.onframe(); } catch (e) {} }
  }

  /* 'Up Next' announcement: a gold-chip card that slides in above the ticker,
     announces the next item of the service, and clears itself on a hold. */
  setUpNext(u) { this.upnext = u ? { ...u, born: performance.now() } : null; this.render(); }

  setCaptions(c) { this.captions = c && (c.on || (c.lines || []).length || c.interim) ? { ...c } : null; this.render(); }

  /* Live caption bars: the spoken line on a dark rounded bar, its translation
     on the bar beneath in soft gold. Same visual family as the hymn subtitle
     bars; sits above the ticker, never touches the broadcast path. */
  _drawCaptions(ctx) {
    const cw = this.canvas.width, ch = this.canvas.height, k = cw / 1280;
    const C = this.captions || {};
    /* v113: one block on air. The old two-entry stack flooded the picture
       with lines nobody asked for. Now: the latest finished caption, or the
       live interim while it is being heard, never both. The translation is
       capped so a chatty interpreter cannot fill the screen. */
    const inter = String(C.interim || '').trim();
    let entries;
    if (inter) {
      entries = [{ text: inter, dim: true }];
    } else {
      const last = (C.lines || []).slice(-1)[0];
      if (!last) return;
      const sub = String(last.other || '');
      entries = [{ text: last.spoken || '', sub: sub.length > 120 ? sub.slice(0, 117) + '\u2026' : sub }];
    }
    const look = C.look === 'capcut' ? 'capcut' : 'bar';
    const pad = 18 * k, gap = 10 * k, maxW = look === 'capcut' ? cw * 0.9 : cw * 0.84;
    const fs = (look === 'capcut' ? 34 : 30) * k, fs2 = (look === 'capcut' ? 23 : 21) * k;
    const wrap = (text, font, w) => {
      ctx.font = font;
      const words = String(text).split(/\s+/), out = [];
      let cur = '';
      for (const wd of words) { const t = cur ? cur + ' ' + wd : wd; if (ctx.measureText(t).width > w && cur) { out.push(cur); cur = wd; } else cur = t; }
      if (cur) out.push(cur);
      return out.slice(0, 2);
    };
    const blocks = entries.map((e) => {
      const big = wrap(e.text, (look === 'capcut' ? '800 ' : '600 ') + fs + 'px "Segoe UI", Arial, sans-serif', maxW - pad * 2);
      const small = e.sub ? wrap(e.sub, '500 ' + fs2 + 'px "Segoe UI", Arial, sans-serif', maxW - pad * 2) : [];
      const h = pad * 1.6 + big.length * fs * 1.28 + (small.length ? small.length * fs2 * 1.3 + 6 * k : 0);
      return { ...e, big, small, h };
    });
    const widthOf = (b) => {
      ctx.font = '600 ' + fs + 'px "Segoe UI", Arial, sans-serif';
      let w = 0;
      b.big.forEach((t) => { w = Math.max(w, ctx.measureText(t).width); });
      ctx.font = '500 ' + fs2 + 'px "Segoe UI", Arial, sans-serif';
      b.small.forEach((t) => { w = Math.max(w, ctx.measureText(t).width); });
      return Math.min(maxW, Math.max(w, 60 * k) + pad * 2);
    };
    const lift = this._bottomLift() * k;
    let y = ch - lift - 26 * k;
    for (let i = blocks.length - 1; i >= 0; i--) {
      const b = blocks[i], w = widthOf(b), y0 = y - b.h;
      ctx.save();
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (look === 'capcut') {
        /* CapCut look: no bar, big bold white words with a heavy dark
           outline, the translation beneath in gold with a thin outline. */
        ctx.lineJoin = 'round';
        ctx.font = '800 ' + fs + 'px "Segoe UI", Arial, sans-serif';
        ctx.strokeStyle = 'rgba(0,0,0,.92)'; ctx.lineWidth = Math.max(3, fs * 0.2);
        ctx.fillStyle = b.dim ? 'rgba(255,255,255,.75)' : '#ffffff';
        ctx.shadowColor = 'rgba(0,0,0,.65)'; ctx.shadowBlur = 12;
        let ty = y0 + pad * 0.6;
        b.big.forEach((t) => { ctx.strokeText(t, cw / 2, ty + fs * 0.64); ctx.fillText(t, cw / 2, ty + fs * 0.64); ty += fs * 1.28; });
        ctx.shadowBlur = 0;
        if (b.small.length) {
          ty += 4 * k;
          ctx.font = '700 ' + fs2 + 'px "Segoe UI", Arial, sans-serif';
          ctx.lineWidth = Math.max(2.5, fs2 * 0.18);
          ctx.fillStyle = '#ffd54a';
          b.small.forEach((t) => { ctx.strokeText(t, cw / 2, ty + fs2 * 0.65); ctx.fillText(t, cw / 2, ty + fs2 * 0.65); ty += fs2 * 1.3; });
        }
      } else {
        ctx.fillStyle = b.dim ? 'rgba(12,12,32,.55)' : 'rgba(10,10,28,.74)';
        ctx.beginPath(); ctx.roundRect((cw - w) / 2, y0, w, b.h, 12 * k); ctx.fill();
        const fb = '600 ' + fs + 'px "Segoe UI", Arial, sans-serif';
        let ty = y0 + pad * 0.8;
        ctx.fillStyle = '#ffffff'; ctx.font = fb;
        ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 8;
        b.big.forEach((t) => { ctx.fillText(t, cw / 2, ty + fs * 0.64); ty += fs * 1.28; });
        ctx.shadowBlur = 0;
        if (b.small.length) {
          ty += 4 * k;
          ctx.fillStyle = '#fde68a'; ctx.font = '500 ' + fs2 + 'px "Segoe UI", Arial, sans-serif';
          b.small.forEach((t) => { ctx.fillText(t, cw / 2, ty + fs2 * 0.65); ty += fs2 * 1.3; });
        }
      }
      ctx.restore();
      ctx.textAlign = 'left';
      y = y0 - gap;
    }
  }

  _drawUpNext(ctx) {
    const t = this.upnext, cw = this.canvas.width, ch = this.canvas.height;
    const S = window.Season ? Season.cur() : null;
    const now = performance.now();
    if (t.until != null && t.until !== Infinity && now > t.until) { this.upnext = null; return; }
    const k = Math.min(1, (now - (t.born || now)) / 450), ease = 1 - Math.pow(1 - k, 3);
    const text = String(t.text || '');
    ctx.font = 'bold 30px "Segoe UI", Arial, sans-serif';
    const tw = ctx.measureText(text).width;
    const label = 'UP NEXT';
    ctx.font = 'bold 17px "Segoe UI", Arial, sans-serif';
    const lw = ctx.measureText(label).width;
    const chipW = lw + 28, w = chipW + 14 + tw + 26, h = 64;
    const y0 = ch - h - (28 + this._bottomLift());
    const x = -w + (28 + w) * ease;
    this._decoRects.push({ kind: 'chip', x, y: y0, w, h });
    ctx.save();
    ctx.globalAlpha = ease;
    ctx.fillStyle = 'rgba(10,10,28,.85)';
    ctx.beginPath(); ctx.roundRect(x, y0, w, h, 10); ctx.fill();
    ctx.fillStyle = S ? S.edge : '#22d3ee';
    ctx.beginPath(); ctx.roundRect(x, y0, chipW, h, 10); ctx.fill();
    ctx.fillRect(x + chipW - 12, y0, 12, h);
    ctx.fillStyle = 'rgba(10,10,28,.92)'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = 'bold 17px "Segoe UI", Arial, sans-serif';
    ctx.fillText(label, x + chipW / 2, y0 + h / 2 + 1);
    ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left';
    ctx.font = 'bold 30px "Segoe UI", Arial, sans-serif';
    ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 8;
    ctx.fillText(text, x + chipW + 14, y0 + h / 2 + 1);
    ctx.restore();
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  }

  setTicker(t) { this.ticker = t && t.on ? { ...t } : null; this.render(); }
  setTopBar(t) { this.topbar = t && t.on ? { ...t } : null; this.render(); }
  setGreet(t) { this.greet = t && t.on ? { ...t } : null; this.render(); }
  setSite(t) { this.site = t && t.on ? { ...t } : null; this.render(); }
  setPlate(v) { this.plate = !!v; this.render(); }
  /* News dress: the bottom bars stack from the screen bottom upward (website
     bar, greetings strip, ticker on top of them) and the channel bar sits at
     the top. Every lifted overlay asks the stack how far to rise instead of
     guessing one fixed ticker height. */
  _belowTicker() {
    let l = 0;
    if (this.site && this.site.on && String(this.site.text || '').trim()) l += 48;
    if (this.greet && this.greet.on && String(this.greet.text || '').trim()) l += 78;
    return l;
  }
  _bottomLift() { return this._belowTicker() + ((this.ticker && this.ticker.on && (this.ticker.text || '').split('\n').some((s) => s.trim())) ? 64 : 0); }
  _topLift() {
    if (!(this.topbar && this.topbar.on && String(this.topbar.name || '').trim())) return 0;
    return String(this.topbar.sub || '').trim() ? 100 : 76;
  }

  setLogo(l) { this.logo = l && (l.img || l.video || (l.anim && l.anim.frames && l.anim.frames.length)) ? { ...l } : null; this._keyCache = null; this.render(); }

  /* Church logo watermark: drawn on the program output at a chosen corner.
     Lifts above the info ticker when both are on; steps under the LIVE badge
     when sitting top-right. */
  _drawLogo(ctx) {
    /* Animated logo: pick the frame the clock says is on air; a still logo
       keeps its one image. Everything after this draws the same way. */
    let img = this.logo.img;
    if (this.logo.anim && this.logo.anim.frames && this.logo.anim.frames.length) {
      const A = this.logo.anim, t = performance.now() % A.total;
      let acc = 0, idx = A.frames.length - 1;
      for (let i = 0; i < A.frames.length; i++) { acc += A.durations[i]; if (t < acc) { idx = i; break; } }
      img = A.frames[idx];
    }
    if (this.logo.video && this.logo.video.videoWidth) img = this.logo.video;
    const iw = img.videoWidth || img.naturalWidth || img.width, ih = img.videoHeight || img.naturalHeight || img.height;
    if (!img || !iw || !ih) return;
    if (this.logo.key && this.logo.key.on) img = this._keyed(img, this.logo.key);
    if (!img) return;
    const cw = this.canvas.width, ch = this.canvas.height;
    const sc = ch / 720;
    const frac = Math.min(20, Math.max(4, Number(this.logo.size) || 10)) / 100;
    const h2 = ch * frac;
    let w2 = h2 * (iw / ih);
    if (w2 > h2 * 3) w2 = h2 * 3;
    const pad = Math.round(24 * sc);
    const lift = Math.round(this._bottomLift() * sc);
    const pos = this.logo.pos || 'bottom-right';
    let x, y;
    if (pos === 'bottom-left') { x = pad; y = ch - h2 - pad - lift; }
    else if (pos === 'top-left') { x = pad; y = pad + Math.round(this._topLift() * sc); }
    else if (pos === 'top-right') { x = cw - w2 - pad; y = pad + Math.round(this._topLift() * sc) + ((this.text && this.text.live) ? Math.round(60 * sc) : 0); }
    else { x = cw - w2 - pad; y = ch - h2 - pad - lift; }
    ctx.save();
    ctx.globalAlpha = 0.95;
    if (this.logo.spin) {
      /* Slow spin: one full turn every 20 seconds around the logo's centre. */
      const ang = (performance.now() / 1000) * (Math.PI * 2 / 20);
      ctx.translate(Math.round(x + w2 / 2), Math.round(y + h2 / 2));
      ctx.rotate(ang);
      ctx.drawImage(img, -w2 / 2, -h2 / 2, w2, h2);
    } else {
      ctx.drawImage(img, Math.round(x), Math.round(y), Math.round(w2), Math.round(h2));
    }
    ctx.restore();
  }

  /* Logo background removal: flood-fills the frame's edge colour away so a
     logo cut from any plain background floats clean over the programme.
     Images and animation frames are immutable and cache; a video logo keys
     its live frame every draw. */
  _keyed(src, key) {
    const w = src.videoWidth || src.width, h = src.videoHeight || src.height;
    if (!w || !h) return src;
    const cap = 480;
    const kk = Math.max(w, h) > cap ? cap / Math.max(w, h) : 1;
    const rw = Math.max(1, Math.round(w * kk)), rh = Math.max(1, Math.round(h * kk));
    const cacheable = !(this.logo && this.logo.video === src);
    let cache = cacheable && this._keyCache ? this._keyCache.get(src) : null;
    if (cache && cache.w === rw && cache.tol === key.tol) return cache.cnv;
    if (!this._keyWork) { this._keyWork = document.createElement('canvas'); this._keyCache = new WeakMap(); }
    const c = this._keyWork; c.width = rw; c.height = rh;
    const cx = c.getContext('2d', { willReadFrequently: true });
    cx.drawImage(src, 0, 0, rw, rh);
    let data;
    try { data = cx.getImageData(0, 0, rw, rh); } catch (e) { return src; }
    const d = data.data, W = rw, H = rh, N = W * H;
    const rs = [], gs = [], bs = [];
    for (let x = 0; x < W; x += 2) {
      let i = x * 4; rs.push(d[i]); gs.push(d[i + 1]); bs.push(d[i + 2]);
      i = ((H - 1) * W + x) * 4; rs.push(d[i]); gs.push(d[i + 1]); bs.push(d[i + 2]);
    }
    for (let y = 0; y < H; y += 2) {
      let i = y * W * 4; rs.push(d[i]); gs.push(d[i + 1]); bs.push(d[i + 2]);
      i = (y * W + W - 1) * 4; rs.push(d[i]); gs.push(d[i + 1]); bs.push(d[i + 2]);
    }
    const med = (a) => { a.sort((p, q) => p - q); return a[Math.floor(a.length / 2)] || 0; };
    const kr = med(rs), kg = med(gs), kb = med(bs), tol = Math.max(8, key.tol | 0);
    const close = new Uint8Array(N), mask = new Uint8Array(N), q = new Int32Array(N);
    for (let i = 0; i < N; i++) {
      const dr = d[i * 4] - kr, dg = d[i * 4 + 1] - kg, db = d[i * 4 + 2] - kb;
      if (dr * dr + dg * dg + db * db <= tol * tol) close[i] = 1;
    }
    let qh = 0, qt = 0;
    const push = (i) => { if (close[i] && !mask[i]) { mask[i] = 1; q[qt++] = i; } };
    for (let x = 0; x < W; x++) { push(x); push((H - 1) * W + x); }
    for (let y = 0; y < H; y++) { push(y * W); push(y * W + W - 1); }
    while (qh < qt) {
      const i = q[qh++], x = i % W;
      if (x > 0) push(i - 1);
      if (x < W - 1) push(i + 1);
      if (i >= W) push(i - W);
      if (i < N - W) push(i + W);
    }
    for (let i = 0; i < N; i++) d[i * 4 + 3] = mask[i] ? 0 : 255;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (mask[i] || !d[i * 4 + 3]) continue;
      const nb = (x > 0 && mask[i - 1]) + (x < W - 1 && mask[i + 1]) + (y > 0 && mask[i - W]) + (y < H - 1 && mask[i + W]);
      if (nb) d[i * 4 + 3] = 170;
    }
    cx.putImageData(data, 0, 0);
    const out = document.createElement('canvas'); out.width = rw; out.height = rh;
    out.getContext('2d').drawImage(c, 0, 0);
    if (cacheable) this._keyCache.set(src, { cnv: out, w: rw, tol: key.tol });
    return out;
  }

  /* Scrolling info crawl along the bottom: announcements the operator edits
     live while on air. One line = one announcement, joined with bullets. */
  _drawTicker(ctx) {
    const cw = this.canvas.width, ch = this.canvas.height;
    const items = (this.ticker.text || '').split('\n').map(s => s.trim()).filter(Boolean);
    if (!items.length) return;
    const h = 64, y0 = ch - h - this._belowTicker();
    const S = window.Season ? Season.cur() : null;
    const msg = items.join('      •      ');
    ctx.save();
    const B = window.Backdrops ? Backdrops.paintBar(ctx, 0, y0, cw, h, 'ticker') : null;
    ctx.fillStyle = B ? B.bar : (S ? S.tickerBg : 'rgba(10,10,28,.88)');
    ctx.fillRect(0, y0, cw, h);
    ctx.fillStyle = B ? B.accent : (S ? S.edge : '#22d3ee');
    ctx.fillRect(0, y0, cw, 3);
    ctx.font = 'bold 26px "Segoe UI", Arial, sans-serif';
    const label = this.ticker.label || 'INFO';
    const lw = Math.max(96, ctx.measureText(label).width + 36);
    ctx.fillStyle = B ? B.chip : (S ? S.tickerChip : 'rgba(76,29,149,.95)');
    ctx.fillRect(0, y0 + 3, lw, h - 3);
    ctx.fillStyle = '#ffffff';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(label, lw / 2, y0 + h / 2 + 1);
    ctx.font = '600 32px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'left';
    const gap = 160;
    const tw = ctx.measureText(msg).width + gap;
    const speed = Number(this.ticker.speed) || 110;
    const off = (performance.now() / 1000 * speed) % tw;
    ctx.save();
    ctx.beginPath(); ctx.rect(lw, y0, cw - lw, h); ctx.clip();
    let x = cw - off;
    while (x < cw) { ctx.fillText(msg, x, y0 + h / 2 + 1); x += tw; }
    this._decoRects.push({ kind: 'ticker', x: 0, y: y0, w: cw, h });
    ctx.restore();
    ctx.restore();
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
  }

  /* Top channel bar: the channel name across the top of the picture, the way
     streaming channels carry their name above the programme. */
  _drawTopBar(ctx) {
    const name = String(this.topbar.name || '').trim();
    if (!name) return;
    const cw = this.canvas.width;
    const sub = String(this.topbar.sub || '').trim();
    const h = sub ? 100 : 76;
    const S = window.Season ? Season.cur() : null;
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, S ? S.barA + '.92)' : 'rgba(15,18,40,.92)');
    g.addColorStop(1, 'rgba(8,10,26,.95)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, cw, h);
    ctx.fillStyle = S ? S.edge : '#22d3ee'; ctx.fillRect(0, h - 4, cw, 4);
    let fs = 40;
    const fam = 'Georgia, "Times New Roman", serif';
    ctx.font = `700 ${fs}px ${fam}`;
    while (fs > 22 && ctx.measureText(name).width > cw * 0.8) { fs -= 2; ctx.font = `700 ${fs}px ${fam}`; }
    ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 8;
    ctx.fillText(name, cw / 2, sub ? 48 : 50);
    ctx.shadowBlur = 0;
    if (sub) {
      fs = 22; ctx.font = `600 ${fs}px "Segoe UI", Arial, sans-serif`;
      while (fs > 14 && ctx.measureText(sub).width > cw * 0.8) { fs -= 2; ctx.font = `600 ${fs}px "Segoe UI", Arial, sans-serif`; }
      ctx.fillStyle = S ? S.edge : '#22d3ee';
      ctx.fillText(sub, cw / 2, 84);
    }
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    this._decoRects.push({ kind: 'card', x: 0, y: 0, w: cw, h });
  }

  /* Greetings strip: a seasonal wish on a script line with snowflakes, above
     the website bar and under the ticker. */
  _drawGreet(ctx) {
    const text = String(this.greet.text || '').trim();
    if (!text) return;
    const cw = this.canvas.width, ch = this.canvas.height;
    const siteH = (this.site && this.site.on && String(this.site.text || '').trim()) ? 48 : 0;
    const h = 78, y0 = ch - siteH - h;
    const S = window.Season ? Season.cur() : null;
    const g = ctx.createLinearGradient(0, y0, 0, y0 + h);
    g.addColorStop(0, 'rgba(30,58,138,.94)'); g.addColorStop(1, 'rgba(23,37,84,.96)');
    ctx.fillStyle = g; ctx.fillRect(0, y0, cw, h);
    ctx.fillStyle = S ? S.edge : '#22d3ee'; ctx.fillRect(0, y0, cw, 3);
    let fs = 46;
    const fam = '"Great Vibes", "Dancing Script", "Segoe Script", cursive';
    ctx.font = `${fs}px ${fam}`;
    while (fs > 24 && ctx.measureText(text).width > cw * 0.7) { fs -= 2; ctx.font = `${fs}px ${fam}`; }
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = 8;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, cw / 2, y0 + h / 2 + 2);
    ctx.shadowBlur = 0;
    ctx.font = '26px "Segoe UI", Arial, sans-serif';
    ctx.fillStyle = '#bfdbfe';
    ctx.fillText('\u2744', cw * 0.10, y0 + h / 2 + 2); ctx.fillText('\u2744', cw * 0.90, y0 + h / 2 + 2);
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    this._decoRects.push({ kind: 'card', x: 0, y: y0, w: cw, h });
  }

  /* Website bar: the church web address on a thin dark line at the very
     bottom of the picture. */
  _drawSite(ctx) {
    const text = String(this.site.text || '').trim();
    if (!text) return;
    const cw = this.canvas.width, ch = this.canvas.height;
    const h = 48, y0 = ch - h;
    const S = window.Season ? Season.cur() : null;
    ctx.fillStyle = 'rgba(8,10,26,.94)'; ctx.fillRect(0, y0, cw, h);
    ctx.fillStyle = S ? S.edge : '#22d3ee'; ctx.fillRect(0, y0, cw, 3);
    ctx.fillStyle = '#e2e8f0'; ctx.font = '600 24px "Segoe UI", Arial, sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, cw / 2, y0 + h / 2 + 1);
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    this._decoRects.push({ kind: 'card', x: 0, y: y0, w: cw, h });
  }

  _renderFrame() {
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
      if (pg) this._drawSource(ctx, pg, 1, null);
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, x, ch); ctx.clip();
      this._drawSource(ctx, pv, 1, null); ctx.restore();
    } else if (tr.mode === 'slide-left' || tr.mode === 'slide-right' || tr.mode === 'slide-up') {
      if (pg) this._drawSource(ctx, pg, 1, null);
      ctx.save();
      if (tr.mode === 'slide-left') ctx.translate(cw * (1 - t), 0);
      else if (tr.mode === 'slide-right') ctx.translate(-cw * (1 - t), 0);
      else ctx.translate(0, ch * (1 - t));
      this._drawSource(ctx, pv, 1, null);
      ctx.restore();
    } else if (tr.mode === 'zoom') {
      if (pg) this._drawSource(ctx, pg, 1, null);
      const s = 0.25 + 0.75 * t;
      ctx.save(); ctx.globalAlpha = t;
      ctx.translate(cw / 2, ch / 2); ctx.scale(s, s); ctx.translate(-cw / 2, -ch / 2);
      this._drawSource(ctx, pv, 1, null);
      ctx.restore();
    } else if (tr.mode === 'black') {
      if (t < 0.5) { if (pg) this._drawSource(ctx, pg, 1 - t * 2, null); }
      else this._drawSource(ctx, pv, (t - 0.5) * 2, null);
    }
  }

  _emit() { if (this.onchange) this.onchange(this.state()); }
  state() {
    return {
      program: this.program, preview: this.preview,
      sources: [...this.sources.values()].map(s => ({ id: s.id, label: s.label, type: s.type, sessionCode: s.sessionCode, orient: s.orient, zoom: s.zoom || 1, fill: s.fill })),
      overlay: this.overlay,
      transition: { ...this.transition }
    };
  }


  /* ---- Festive season decor ------------------------------------------
     Animated Christmas dressing on the program output: twinkling lights on
     the info ticker, drifting snow on the title bars and cards, a pulsing
     glow on the LIVE badge, sparkles on the Up Next chip and a sprig on each
     card. level 'full' also snows softly across the whole picture; 'gentle'
     keeps it to the graphics only; 'off' clears it. Drives the render loop
     a little faster while it animates, still far below the 60fps video rate. */
  setDecor(d) { this.decor = d && d.level && d.level !== 'off' ? { ...d } : null; this._snow = null; this.render(); }
  _seasonKey() { try { return window.Season && Season.cur().key ? Season.cur().key : 'ordinary'; } catch (e) { return 'ordinary'; } }
  _decorAnimating() {
    if (!this.decor || this._seasonKey() === 'ordinary') return false;
    if (this.decor.level === 'full') return true;
    return !!(this.text || this.upnext);
  }
  _drawSeasonDecor(ctx) {
    const key = this._seasonKey(), now = performance.now();
    for (const r of (this._decoRects || [])) {
      if (r.kind === 'live') this._decoBadge(ctx, r, now, key);
      else if (r.kind === 'ticker') this._decoTicker(ctx, r, now, key);
      else if (r.kind === 'chip') this._decoChip(ctx, r, now, key);
      else this._decoCard(ctx, r, now, key);
    }
    if (this.decor.level === 'full') this._decoSnowfall(ctx, now);
  }
  _decoStar(ctx, x, y, r) {
    ctx.beginPath();
    for (let i = 0; i < 8; i++) { const a = (Math.PI / 4) * i, rr = i % 2 ? r * 0.38 : r; const px = x + Math.cos(a) * rr, py = y + Math.sin(a) * rr; if (i) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
    ctx.closePath(); ctx.fill();
  }
  _decoSprig(ctx, x, y, now, key) {
    const tw = 0.75 + 0.25 * Math.sin(now / 400);
    ctx.save(); ctx.translate(x, y);
    if (key === 'yuletide') {
      ctx.fillStyle = '#16a34a'; ctx.globalAlpha = 0.95;
      for (const s of [-1, 1]) {
        ctx.save(); ctx.rotate(s * 0.55);
        ctx.beginPath(); ctx.ellipse(7, 0, 8, 3.2, s * 0.5, 0, Math.PI * 2); ctx.fill(); ctx.restore();
      }
      ctx.fillStyle = '#ef4444';
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc((i - 1) * 4, 2, 2.4, 0, Math.PI * 2); ctx.fill(); }
    } else {
      ctx.fillStyle = '#fde047'; ctx.globalAlpha = tw;
      this._decoStar(ctx, 0, 0, 6);
    }
    ctx.restore();
  }
  _decoCard(ctx, r, now, key) {
    ctx.save();
    ctx.beginPath(); ctx.rect(r.x, r.y, r.w, r.h); ctx.clip();
    ctx.fillStyle = '#ffffff';
    const n = Math.max(4, Math.round(r.w / 110));
    for (let i = 0; i < n; i++) {
      const x = r.x + ((i * 137.5 + now / 1000 * (10 + (i % 4) * 6)) % (r.w + 40)) - 20;
      const y = r.y + ((i * 53.7 + now / 1000 * (14 + (i % 5) * 6)) % (r.h + 14)) - 7;
      ctx.globalAlpha = 0.26 + 0.14 * Math.sin(now / 700 + i * 1.7);
      ctx.beginPath(); ctx.arc(x, y, 1.5 + (i % 3) * 0.7, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    this._decoSprig(ctx, r.x + r.w - 16, r.y + 2, now, key);
    ctx.restore();
  }
  _decoBadge(ctx, r, now, key) {
    ctx.save();
    ctx.strokeStyle = window.Season ? Season.accent : '#fbbf24';
    ctx.globalAlpha = 0.35 + 0.3 * (0.5 + 0.5 * Math.sin(now / 350));
    ctx.lineWidth = 2.5;
    if (ctx.roundRect) { ctx.beginPath(); ctx.roundRect(r.x - 3, r.y - 3, r.w + 6, r.h + 6, 12); ctx.stroke(); }
    const cols = key === 'yuletide' ? ['#ef4444', '#22c55e', '#fde047'] : ['#fde047', '#93c5fd'];
    ctx.lineWidth = 1;
    for (let i = 0; i < cols.length; i++) {
      const bx = r.x + 16 + i * ((r.w - 32) / Math.max(1, cols.length - 1));
      ctx.globalAlpha = 0.55 + 0.4 * (0.5 + 0.5 * Math.sin(now / 300 + i * 1.3));
      ctx.fillStyle = cols[i]; ctx.beginPath(); ctx.arc(bx, r.y - 4, 3, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  _decoTicker(ctx, r, now, key) {
    const cols = key === 'yuletide' ? ['#ef4444', '#fde047', '#22c55e', '#fde047'] : ['#fde047', '#93c5fd', '#fde047'];
    const step = 34, n = Math.ceil(r.w / step);
    ctx.save();
    ctx.shadowColor = 'rgba(255,255,255,0.5)'; ctx.shadowBlur = 5;
    for (let i = 0; i < n; i++) {
      ctx.globalAlpha = 0.45 + 0.5 * (0.5 + 0.5 * Math.sin(now / 260 + i * 0.85));
      ctx.fillStyle = cols[i % cols.length];
      ctx.beginPath(); ctx.arc(8 + i * step, r.y + 8, 2.6, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }
  _decoChip(ctx, r, now, key) {
    ctx.save(); ctx.fillStyle = '#ffffff';
    for (let i = 0; i < 5; i++) {
      const a = 0.5 + 0.5 * Math.sin(now / 240 + i * 1.9);
      if (a < 0.55) continue;
      ctx.globalAlpha = (a - 0.55) * 1.6;
      const x = r.x + 14 + ((i * 61) % Math.max(10, r.w - 28));
      const y = r.y + 8 + ((i * 29) % Math.max(6, r.h - 16));
      this._decoStar(ctx, x, y, 2.4);
    }
    ctx.restore();
  }
  _decoSnowfall(ctx, now) {
    const cw = this.canvas.width, ch = this.canvas.height;
    if (!this._snow) {
      let s = 987654321;
      const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
      this._snow = [];
      for (let i = 0; i < 110; i++) this._snow.push({ x: rnd(), y: rnd(), r: 1.1 + rnd() * 2.6, sp: 16 + rnd() * 40, dr: (rnd() - 0.5) * 26, ph: rnd() * 6.28, a: 0.3 + rnd() * 0.55 });
    }
    const dt = Math.min(0.12, (now - (this._snowT || now)) / 1000); this._snowT = now;
    ctx.save(); ctx.fillStyle = '#ffffff';
    for (const f of this._snow) {
      f.y = (f.y + (f.sp * dt) / ch) % 1;
      f.x = (f.x + (f.dr * dt) / cw + 1) % 1;
      ctx.globalAlpha = f.a * (0.72 + 0.28 * Math.sin(now / 520 + f.ph));
      ctx.beginPath(); ctx.arc(f.x * cw, f.y * ch, f.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  /* Program output as a live stream (for recording / display / WHIP). */
  captureStream(fps = 30) { return this.canvas.captureStream(fps); }
}
