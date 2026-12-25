/* ROMNIFLUX v3 — Audio Desk
   Web Audio channel strips: per-source gain + mute, master fader, level meters
   with peak hold, and a master meter tap for the sound bars and graphs. */
export class AudioDesk {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.channels = new Map(); // id -> {src,gain,analyser,data,vol,muted,peak}
    this.masterPeak = 0;
  }

  async init() {
    if (this.ctx) return;
    this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive', sampleRate: 48000 });
    /* The browser can silently suspend the audio engine mid-service (tab
       switching, device changes); auto-revive it whenever it dozes. */
    const revive = () => { if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); };
    this.ctx.onstatechange = revive;
    document.addEventListener('visibilitychange', revive);
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.9;
    /* Speaker monitor: the mixed program audio used to feed the laptop's own
       speakers unconditionally. With a live microphone in the mix that is a
       feedback loop — the room hears itself a beat late, and that echo is
       exactly what ruined the phone feeds and the captions. The monitor now
       stays OFF until the operator turns it on (headphones, ideally). The
       broadcast, recording and captions taps are separate branches and keep
       flowing either way. */
    this.monitorOn = false;
    this._monitorConnect();
    /* Master meter tap: the analyser sits on a dead-end (silent) branch so the
       audible path is untouched, but the desk can read the true program level. */
    this.masterAn = this.ctx.createAnalyser(); this.masterAn.fftSize = 512;
    this.masterData = new Uint8Array(this.masterAn.frequencyBinCount);
    const sink = this.ctx.createGain(); sink.gain.value = 0; sink.connect(this.ctx.destination);
    this.master.connect(this.masterAn); this.masterAn.connect(sink);
  }

  async attach(id, stream) {
    if (!stream || !stream.getAudioTracks().length) return; // video-only source (companion audio lands a beat later)
    await this.init();
    if (this.ctx.state === 'suspended') await this.ctx.resume();
    if (this.channels.has(id)) this.detach(id);
    const src = this.ctx.createMediaStreamSource(stream);
    const gain = this.ctx.createGain(); gain.gain.value = 1;
    const analyser = this.ctx.createAnalyser(); analyser.fftSize = 512;
    const data = new Uint8Array(analyser.frequencyBinCount);
    src.connect(gain); gain.connect(analyser); analyser.connect(this.master);
    this.channels.set(id, { src, gain, analyser, data, vol: 1, muted: false, peak: 0 });
  }

  detach(id) {
    const ch = this.channels.get(id); if (!ch) return;
    try { ch.src.disconnect(); } catch (e) {}
    try { ch.gain.disconnect(); } catch (e) {}
    try { ch.analyser.disconnect(); } catch (e) {}
    this.channels.delete(id);
  }

  setGain(id, v) { const ch = this.channels.get(id); if (!ch) return; ch.vol = v; ch.gain.gain.value = ch.muted ? 0 : v; }
  setMuted(id, m) { const ch = this.channels.get(id); if (!ch) return; ch.muted = m; ch.gain.gain.value = m ? 0 : (ch.vol != null ? ch.vol : 1); }
  isMuted(id) { const ch = this.channels.get(id); return !!(ch && ch.muted); }
  setMaster(v) { if (this.master) this.master.gain.value = v; }

  _monitorConnect() {
    if (!this.ctx || !this.master) return;
    try { this.master.disconnect(this.ctx.destination); } catch (e) {}
    if (this.monitorOn) this.master.connect(this.ctx.destination);
  }
  setMonitor(on) {
    this.monitorOn = !!on;
    if (this.ctx) this._monitorConnect();
  }

  /* A silent tap of the mixed program audio, for listeners that must hear
     exactly what airs (the captions desk). It never reaches the speakers,
     so listening to it adds no echo. */
  mixTap() {
    if (!this.ctx) return null;
    if (!this._tap) { this._tap = this.ctx.createMediaStreamDestination(); this.master.connect(this._tap); }
    return this._tap.stream;
  }

  /* RMS level 0..1 for meters; also keeps a decaying peak hold. Returns null
     when the channel has no audio. */
  level(id) {
    const ch = this.channels.get(id); if (!ch) return null;
    ch.analyser.getByteFrequencyData(ch.data);
    let sum = 0; for (let i = 0; i < ch.data.length; i++) sum += ch.data[i] * ch.data[i];
    const lv = Math.min(1, Math.sqrt(sum / ch.data.length) / 128);
    ch.peak = Math.max(lv, (ch.peak || 0) * 0.9);
    return lv;
  }
  peak(id) { const ch = this.channels.get(id); return ch ? (ch.peak || 0) : 0; }

  masterLevel() {
    if (!this.masterAn) return null;
    this.masterAn.getByteFrequencyData(this.masterData);
    let sum = 0; for (let i = 0; i < this.masterData.length; i++) sum += this.masterData[i] * this.masterData[i];
    const lv = Math.min(1, Math.sqrt(sum / this.masterData.length) / 128);
    this.masterPeak = Math.max(lv, this.masterPeak * 0.9);
    return lv;
  }
  masterPeakLevel() { return this.masterPeak; }

  /* The mixed program audio (for recording / streaming). */
  outputStream() {
    if (!this.ctx) return null;
    const dest = this.ctx.createMediaStreamDestination();
    this.master.connect(dest);
    return dest.stream;
  }
}
