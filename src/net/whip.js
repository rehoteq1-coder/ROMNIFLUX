/* ROMNIFLUX v3 — WHIP publisher: sends the program feed to the relay (MediaMTX).
   v92 network guard: while ON AIR the stream heals itself after a drop (retry
   ladder with growing waits, keeps trying until the link returns) and watches
   the link health: when it struggles the picture eases down a step instead of
   freezing, and eases back up when the link clears. The guard is a dropdown on
   the Broadcast panel (Auto recommended, Off = fixed quality). */
export class WhipPublisher {
  constructor(hooks = {}) {
    this.onStatus = hooks.onStatus || (() => {});
    this.onNote = hooks.onNote || (() => {});
    this.pc = null;
    this.active = false;
    this._wanted = false;
    this._last = null;
    this._guard = true;
    this._ever = false;
    this._attempt = 0;
    this._retryTimer = null;
    this._disTimer = null;
    this._guardTimer = null;
    this._lvl = 0;
    this._good = 0;
    this._bad = 0;
    this._lost = null;
    this._sent = null;
  }

  async start({ canvas, audioStream, endpoint, quality, guard }) {
    this._wanted = true;
    this._last = { canvas, audioStream, endpoint, quality };
    this._guard = guard !== false;
    this.onStatus('connecting');
    try {
      await this._connect();
    } catch (e) {
      this.onStatus('offline');
      throw e;
    }
  }

  async _connect() {
    const { canvas, audioStream, endpoint } = this._last;
    const pc = new RTCPeerConnection();
    this.pc = pc;
    pc.oniceconnectionstatechange = () => this._watch();
    const vs = canvas.captureStream(30);
    vs.getVideoTracks().forEach(t => pc.addTrack(t, vs));
    if (audioStream) audioStream.getAudioTracks().forEach(t => pc.addTrack(t, audioStream));
    /* A real bitrate cap, with a ladder the guard walks down and back up.
       High keeps resolution over frame rate so text and small print stay
       crisp; Light steps the picture down so a weak upload keeps moving. */
    try {
      const sender = pc.getSenders().find(s => s.track && s.track.kind === 'video');
      if (sender) {
        const prm = sender.getParameters();
        prm.degradationPreference = this._guard ? 'balanced' : ((this._last.quality || 'high') === 'light' ? 'balanced' : 'maintain-resolution');
        if (!prm.encodings || !prm.encodings.length) prm.encodings = [{}];
        prm.encodings[0].maxBitrate = this._caps()[0];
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
      if (this._ever) { this._scheduleRetry(); return; }
      throw new Error(`relay not reachable at ${endpoint} (is MediaMTX running? run push-start.cmd)`);
    }
    if (!res.ok) {
      if (this._ever) { this._scheduleRetry(); return; }
      throw new Error(`relay refused the stream at ${endpoint} (HTTP ${res.status})`);
    }
    const answer = await res.text();
    await pc.setRemoteDescription({ type: 'answer', sdp: answer });
    this.active = true;
    this._ever = true;
    this._attempt = 0;
    this._lvl = 0;
    this._good = 0;
    this._bad = 0;
    this.onStatus('live');
    this._startKeyRotation();
    if (this._guard) this._startGuard(); else this._stopGuard();
  }

  /* The retry ladder: 4s, 6s, 8s... capped at 12s, keeps trying while the
     operator has the stream ON. The 12s wait never abandons a service. */
  _scheduleRetry() {
    if (!this._wanted || this.active || this._retryTimer) return;
    if (this._disTimer) { clearTimeout(this._disTimer); this._disTimer = null; }
    this._attempt++;
    const wait = Math.min(2000 + this._attempt * 2000, 12000);
    this.onStatus('reconnecting');
    this.onNote(`stream dropped — reconnecting (attempt ${this._attempt}, next try in ${Math.round(wait / 1000)}s)`);
    this._retryTimer = setTimeout(async () => {
      this._retryTimer = null;
      if (!this._wanted || this.active) return;
      try { if (this.pc) this.pc.close(); } catch (e) {}
      this.pc = null;
      this._stopGuard();
      this._stopKeyRotation();
      try {
        await this._connect();
        this.onNote('stream recovered — back on air');
      } catch (e) {
        this._scheduleRetry();
      }
    }, wait);
  }

  /* A short blip often heals on its own: disconnected waits 4s before a
     rebuild, and a self-healed link flips straight back to live. */
  _watch() {
    const st = this.pc && this.pc.iceConnectionState;
    if (!this._wanted) return;
    if (st === 'connected' && !this.active && this._ever) {
      this.active = true;
      this.onStatus('live');
      return;
    }
    if (st === 'failed' || st === 'closed') {
      this.active = false;
      this._scheduleRetry();
      return;
    }
    if (st === 'disconnected') {
      if (this._disTimer || !this.active) return;
      this.active = false;
      this.onStatus('reconnecting');
      this._disTimer = setTimeout(() => {
        this._disTimer = null;
        const s2 = this.pc && this.pc.iceConnectionState;
        if (!this._wanted) return;
        if (s2 === 'connected') { this.active = true; this.onStatus('live'); return; }
        this._scheduleRetry();
      }, 4000);
    }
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

  _caps() {
    const q = (this._last && this._last.quality) || 'high';
    return q === 'light' ? [1200000, 900000, 650000, 450000] : [4500000, 3200000, 2000000, 1000000];
  }

  async _applyRate(bps) {
    try {
      const sender = this.pc && this.pc.getSenders().find(s => s.track && s.track.kind === 'video');
      if (!sender) return;
      const prm = sender.getParameters();
      if (!prm.encodings || !prm.encodings.length) prm.encodings = [{}];
      prm.encodings[0].maxBitrate = bps;
      await sender.setParameters(prm);
    } catch (e) { /* the encoder keeps its own pace */ }
  }

  /* Watch the link every 4s. Loss above 5 percent, a round trip over 600ms or
     an available rate well under the current cap eases the picture down one
     step (two bad checks in a row); three clean checks in a row eases it back. */
  _startGuard() {
    this._stopGuard();
    this._lvl = 0;
    this._good = 0;
    this._bad = 0;
    this._lost = null;
    this._sent = null;
    this._guardTimer = setInterval(async () => {
      if (!this.active || !this.pc) return;
      try { await this._guardTick(); } catch (e) {}
    }, 4000);
  }

  _stopGuard() {
    if (this._guardTimer) { clearInterval(this._guardTimer); this._guardTimer = null; }
  }

  async _guardTick() {
    const rep = await this.pc.getStats();
    let loss = 0, sent = 0, avail = 0, rtt = 0;
    rep.forEach(r => {
      if (r.type === 'outbound-rtp' && r.kind === 'video') { loss += r.packetsLost || 0; sent += r.packetsSent || 0; }
      if (r.type === 'candidate-pair' && r.state === 'succeeded') {
        if (r.availableOutgoingBitrate) avail = Math.max(avail, r.availableOutgoingBitrate);
        if (r.currentRoundTripTime) rtt = Math.max(rtt, r.currentRoundTripTime * 1000);
      }
    });
    const dLoss = this._lost == null ? 0 : Math.max(0, loss - this._lost);
    const dSent = this._sent == null ? 0 : Math.max(0, sent - this._sent);
    this._lost = loss;
    this._sent = sent;
    const lossPct = dSent > 20 ? dLoss / dSent : 0;
    const ladder = this._caps();
    const cap = ladder[this._lvl];
    let step = 0;
    if (lossPct > 0.05 || rtt > 600 || (avail && avail < cap * 0.55)) step = -1;
    else if (lossPct === 0 && rtt > 0 && rtt < 350) step = 1;
    if (step < 0) { this._bad++; this._good = 0; }
    else if (step > 0) { this._good++; this._bad = 0; }
    else { this._bad = Math.max(0, this._bad - 1); }
    if (this._bad >= 2 && this._lvl < ladder.length - 1) {
      this._lvl++;
      this._good = 0;
      this._bad = 0;
      await this._applyRate(ladder[this._lvl]);
      this.onNote(`weak link: easing the picture to ${(ladder[this._lvl] / 1000000).toFixed(1)} Mbps so the stream keeps moving instead of freezing`);
    } else if (this._good >= 3 && this._lvl > 0) {
      this._lvl--;
      this._good = 0;
      await this._applyRate(ladder[this._lvl]);
      this.onNote(`link recovered: easing the picture back up to ${(ladder[this._lvl] / 1000000).toFixed(1)} Mbps`);
    }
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

  stop() {
    this._wanted = false;
    this._stopKeyRotation();
    this._stopGuard();
    this.active = false;
    this._ever = false;
    this._attempt = 0;
    if (this._retryTimer) { clearTimeout(this._retryTimer); this._retryTimer = null; }
    if (this._disTimer) { clearTimeout(this._disTimer); this._disTimer = null; }
    try { if (this.pc) this.pc.close(); } catch (e) {}
    this.pc = null;
    this.onStatus('offline');
  }
}
