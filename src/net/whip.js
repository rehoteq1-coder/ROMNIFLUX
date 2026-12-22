/* ROMNIFLUX v3 — WHIP publisher: sends the program feed to the relay (MediaMTX). */
export class WhipPublisher {
  constructor(hooks = {}) {
    this.onStatus = hooks.onStatus || (() => {});
    this.pc = null;
    this.active = false;
    this._wanted = false;
    this._last = null;
  }

  async start({ canvas, audioStream, endpoint, quality }) {
    this._wanted = true;
    this._last = { canvas, audioStream, endpoint, quality };
    this.onStatus('connecting');
    await this._connect();
  }

  async _connect() {
    const { canvas, audioStream, endpoint, quality } = this._last;
    const q = quality || 'high';
    const pc = new RTCPeerConnection();
    this.pc = pc;
    pc.oniceconnectionstatechange = () => this._watch();
    const vs = canvas.captureStream(30);
    vs.getVideoTracks().forEach(t => pc.addTrack(t, vs));
    if (audioStream) audioStream.getAudioTracks().forEach(t => pc.addTrack(t, audioStream));
    /* A real bitrate cap. High keeps resolution over frame rate so text and
       small print stay crisp; Light steps the picture down so a weak upload
       keeps moving instead of freezing. */
    try {
      const sender = pc.getSenders().find(s => s.track && s.track.kind === 'video');
      if (sender) {
        const prm = sender.getParameters();
        prm.degradationPreference = q === 'light' ? 'balanced' : 'maintain-resolution';
        if (!prm.encodings || !prm.encodings.length) prm.encodings = [{}];
        prm.encodings[0].maxBitrate = q === 'light' ? 1200000 : 2500000;
        await sender.setParameters(prm);
      }
    } catch (e) { /* browser defaults are fine */ }
    const offer = await pc.createOffer({ offerToReceiveAudio: false, offerToReceiveVideo: false });
    await pc.setLocalDescription(offer);
    await this._iceDone(pc);
    let res;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/sdp' },
        body: pc.localDescription.sdp
      });
    } catch (e) {
      throw new Error(`relay not reachable at ${endpoint} (is MediaMTX running? run push-start.cmd)`);
    }
    if (!res.ok) throw new Error(`relay refused the stream at ${endpoint} (HTTP ${res.status})`);
    const answer = await res.text();
    await pc.setRemoteDescription({ type: 'answer', sdp: answer });
    this.active = true;
    this.onStatus('live');
    this._startKeyRotation();
  }

  /* Browsers only emit a keyframe at publish start and on request, so a reader
     that joins later (the relay pusher) can starve: it decodes nothing until it
     sees a keyframe. Rotating the capture track forces a fresh keyframe every
     few seconds, so any reader catches one quickly. */
  _startKeyRotation() {
    this._stopKeyRotation();
    this._keyTimer = setInterval(() => this._rotateKey(), 3000);
  }

  _stopKeyRotation() {
    if (this._keyTimer) { clearInterval(this._keyTimer); this._keyTimer = null; }
  }

  _rotateKey() {
    try {
      const { canvas } = this._last || {};
      if (!this.pc || !canvas || !this.active) return;
      const sender = this.pc.getSenders().find(s => s.track && s.track.kind === 'video');
      if (!sender) return;
      const vs = canvas.captureStream(30);
      sender.replaceTrack(vs.getVideoTracks()[0]);
    } catch (e) { /* rotation is best-effort */ }
  }

  _iceDone(pc) {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise(resolve => {
      const done = () => { pc.removeEventListener('icegatheringstatechange', check); clearTimeout(tid); resolve(); };
      const check = () => { if (pc.iceGatheringState === 'complete') done(); };
      pc.addEventListener('icegatheringstatechange', check);
      const tid = setTimeout(done, 1500);
    });
  }

  _watch() {
    const st = this.pc && this.pc.iceConnectionState;
    if (!this._wanted) return;
    if (st === 'failed' || st === 'disconnected' || st === 'closed') {
      this.active = false;
      this.onStatus('reconnecting');
      setTimeout(async () => {
        if (!this._wanted || this.active) return;
        try { if (this.pc) this.pc.close(); } catch (e) {}
        try { await this._connect(); } catch (e) { this.onStatus('reconnecting'); setTimeout(() => this._watch(), 3000); }
      }, 2000);
    }
  }

  stop() {
    this._wanted = false;
    this._stopKeyRotation();
    this.active = false;
    try { if (this.pc) this.pc.close(); } catch (e) {}
    this.pc = null;
    this.onStatus('offline');
  }
}
