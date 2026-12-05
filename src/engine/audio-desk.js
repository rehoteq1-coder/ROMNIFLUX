/* ROMNIFLUX v3 — Audio Desk
   Web Audio channel strips: per-source gain + mute, master fader, level meters. */
export class AudioDesk {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.channels = new Map(); // id -> {src,gain,analyser,data}
  }

  async init() {
    if (this.ctx) return;
    this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive', sampleRate: 48000 });
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(this.ctx.destination);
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
    this.channels.set(id, { src, gain, analyser, data, muted: false });
  }

  detach(id) {
    const ch = this.channels.get(id); if (!ch) return;
    try { ch.src.disconnect(); } catch (e) {}
    try { ch.gain.disconnect(); } catch (e) {}
    try { ch.analyser.disconnect(); } catch (e) {}
    this.channels.delete(id);
  }

  setGain(id, v) { const ch = this.channels.get(id); if (ch) ch.gain.gain.value = ch.muted ? 0 : v; }
  setMuted(id, m) { const ch = this.channels.get(id); if (!ch) return; ch.muted = m; ch.gain.gain.value = m ? 0 : (ch.gain.gain.value || 1); }
  setMaster(v) { if (this.master) this.master.gain.value = v; }

  /* RMS level 0..1 for meters; returns null when the channel has no audio. */
  level(id) {
    const ch = this.channels.get(id); if (!ch) return null;
    ch.analyser.getByteFrequencyData(ch.data);
    let sum = 0; for (let i = 0; i < ch.data.length; i++) sum += ch.data[i] * ch.data[i];
    return Math.min(1, Math.sqrt(sum / ch.data.length) / 128);
  }

  /* The mixed program audio (for recording / streaming). */
  outputStream() {
    if (!this.ctx) return null;
    const dest = this.ctx.createMediaStreamDestination();
    this.master.connect(dest);
    return dest.stream;
  }
}
