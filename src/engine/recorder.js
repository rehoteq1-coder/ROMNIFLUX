/* ROMNIFLUX v3 — Local recorder
   Records the mixed program (video from the compositor, audio from the desk)
   to a downloadable WebM. Independent of every network.
   Carries its own diagnostics: when a recording comes back empty the log can
   say exactly why (codec, track state, frames drawn, recorder errors). */
export class Recorder {
  constructor() { this.rec = null; this.chunks = []; this.active = false; this.mime = 'video/webm'; this.stats = null; }

  start(canvasStream, audioStream, fps = 30, framesFn = null) {
    if (this.active) return false;
    const tracks = [...canvasStream.getVideoTracks(), ...(audioStream ? audioStream.getAudioTracks() : [])];
    const stream = new MediaStream(tracks);
    const candidates = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
    const mime = candidates.find(c => MediaRecorder.isTypeSupported(c)) || '';
    this.mime = mime || 'video/webm';
    this.chunks = [];
    this.stats = { events: 0, bytes: 0, error: null, hiddenMs: 0, hiddenStart: 0 };
    this.framesFn = framesFn;
    this.framesBase = framesFn ? framesFn() : 0;
    this.startedAt = Date.now();
    const vt = canvasStream.getVideoTracks()[0] || null;
    this.videoInfo = vt ? `${vt.readyState}${vt.muted ? '/muted' : ''}` : 'no video track';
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
    return true;
  }

  diagnose() {
    const s = this.stats || {};
    const frames = this.framesFn ? (this.framesFn() - this.framesBase) : '?';
    const secs = Math.round((Date.now() - this.startedAt) / 100) / 10;
    return `mime=${this.mime} videoTrack=${this.videoInfo} events=${s.events || 0} bytes=${s.bytes || 0} framesDrawn=${frames} duration=${secs}s tabHiddenMs=${s.hiddenMs || 0}${s.error ? ' ERROR=' + s.error : ''}`;
  }

  stop() {
    if (!this.active) return null;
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
