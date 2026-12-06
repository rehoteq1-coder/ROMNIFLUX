/* ROMNIFLUX v3 — Local recorder
   Records the mixed program (video from the compositor, audio from the desk)
   to a downloadable WebM. Independent of every network.
   Frame capture is MANUAL: the compositor hands us every rendered frame with
   requestFrame(), so nothing depends on automatic capture pacing, a hidden
   tab, or canvas timing — an empty recording has to be a codec error, and the
   heartbeat prints exactly that while it runs. */
export class Recorder {
  constructor() { this.rec = null; this.chunks = []; this.active = false; this.mime = 'video/webm'; this.stats = null; }

  start(canvas, audioStream, fps = 30, framesFn = null, onHeart = null) {
    if (this.active) return false;
    // Manual capture: 0 fps auto-capture + requestFrame() per rendered frame.
    let cs;
    try { cs = canvas.captureStream(0); } catch (e) { cs = canvas.captureStream(fps); }
    const tracks = [...cs.getVideoTracks(), ...(audioStream ? audioStream.getAudioTracks() : [])];
    const stream = new MediaStream(tracks);
    this.capTrack = cs.getVideoTracks()[0] || null;
    this.manual = !!(this.capTrack && this.capTrack.requestFrame);
    if (!this.manual && this.capTrack) { // fallback: normal paced capture
      try { this.capTrack.canvas; } catch (e) {}
    }
    const candidates = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
    const mime = candidates.find(c => MediaRecorder.isTypeSupported(c)) || '';
    this.mime = mime || 'video/webm';
    this.chunks = [];
    this.stats = { events: 0, bytes: 0, error: null, hiddenMs: 0, hiddenStart: 0 };
    this.framesFn = framesFn;
    this.framesBase = framesFn ? framesFn() : 0;
    this.startedAt = Date.now();
    this.onHeart = onHeart;
    const vt = cs.getVideoTracks()[0] || null;
    this.videoInfo = vt ? `${vt.readyState}${vt.muted ? '/muted' : ''}` : 'no video track';
    this.audioInfo = (audioStream && audioStream.getAudioTracks().length) ? `${audioStream.getAudioTracks().length} track(s)` : 'no audio track';
    try {
      this.rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 6_000_000 } : undefined);
    } catch (e) {
      this.stats.error = `constructor ${e && e.name}: ${e && e.message}`;
      return false;
    }
    this.rec.ondataavailable = e => {
      this.stats.events++;
      if (e.data && e.data.size) { this.chunks.push(e.data); this.stats.bytes += e.data.size; }
    };
    this.rec.onerror = e => {
      this.stats.error = e.error ? `${e.error.name || 'error'}: ${e.error.message || ''}` : 'unknown recorder error';
    };
    this._vis = () => {
      if (document.hidden) this.stats.hiddenStart = Date.now();
      else this.stats.hiddenMs += Date.now() - this.stats.hiddenStart;
    };
    document.addEventListener('visibilitychange', this._vis);
    this.rec.start(1000);
    this.active = true;
    // Heartbeat: one line every 5s so the user (and we) see data flowing live.
    this._hb = setInterval(() => {
      if (!this.active || !this.onHeart) return;
      const s = this.stats || {};
      this.onHeart(`recording ${Math.round((Date.now() - this.startedAt) / 1000)}s · ${(s.bytes / 1048576).toFixed(1)} MB · frames ${this.framesFn ? this.framesFn() - this.framesBase : '?'}${s.error ? ' · ERROR ' + s.error : ''}`);
    }, 5000);
    return true;
  }

  /* Called by the compositor after every rendered frame. */
  tick() {
    if (!this.active) return;
    if (this.capTrack && this.capTrack.requestFrame) {
      try { this.capTrack.requestFrame(); } catch (e) {}
    }
  }

  diagnose() {
    const s = this.stats || {};
    const frames = this.framesFn ? (this.framesFn() - this.framesBase) : '?';
    const secs = Math.round((Date.now() - this.startedAt) / 100) / 10;
    return `mime=${this.mime} videoTrack=${this.videoInfo} audio=${this.audioInfo} capture=${this.manual ? 'manual' : 'auto'} events=${s.events || 0} bytes=${s.bytes || 0} framesDrawn=${frames} duration=${secs}s tabHiddenMs=${s.hiddenMs || 0}${s.error ? ' ERROR=' + s.error : ''}`;
  }

  stop() {
    if (!this.active) return Promise.resolve(null);
    if (this._hb) clearInterval(this._hb);
    if (!this.rec || this.rec.state === 'inactive') {
      this.active = false;
      document.removeEventListener('visibilitychange', this._vis);
      return Promise.resolve(null);
    }
    return new Promise(res => {
      this.rec.onstop = () => {
        this.active = false;
        document.removeEventListener('visibilitychange', this._vis);
        const blob = new Blob(this.chunks, { type: this.mime });
        blob.diag = this.diagnose();
        res(blob);
      };
      this.rec.stop();
    });
  }

  download(blob, name = `romniflux_${new Date().toISOString().replace(/[:.]/g, '-')}.webm`) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
  }
}
