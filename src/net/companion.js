/* ROMNIFLUX v3 — Companion (phone-as-camera), studio side.
   Firebase RTDB pairs the phone; the studio answers and speaks ICE.
   One source per phone: the video track fires the stream and the audio track
   rides along on the same MediaStream, so the desk gets ONE entry, not two.
   The phone's orientation rides with the offer so the studio can stand the
   picture up the right way. */
import { makeVideoEl } from '../engine/media.js';

const FB_CONFIG = {
  apiKey: 'AIzaSyDD3wVYkVOvJreNQ-s4H_fV0NkyABXQJNU',
  authDomain: 'romniflux.firebaseapp.com',
  databaseURL: 'https://romniflux-default-rtdb.europe-west1.firebasedatabase.app',
  projectId: 'romniflux',
  storageBucket: 'romniflux.firebasestorage.app'
};
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] };
const ICE_LOCAL = { iceServers: [] };   // same WiFi: direct connection, no STUN needed

/* Firebase push ids carry their own timestamp in the first 8 characters. */
function pushTime(pid) {
  const AL = '-0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_abcdefghijklmnopqrstuvwxyz';
  let t = 0;
  pid = String(pid);
  for (let i = 0; i < 8 && i < pid.length; i++) {
    const ix = AL.indexOf(pid[i]);
    if (ix < 0) return 0;
    t = t * 64 + ix;
  }
  return t;
}

export class CompanionHub {
  constructor(hooks = {}, opts = {}) {
    this.onStream = hooks.onStream || (() => {});
    this.onStatus = hooks.onStatus || (() => {});
    this.onError = hooks.onError || (() => {});
    this.onAudio = hooks.onAudio || (() => {});
    this.onGone = hooks.onGone || (() => {});
    this.onStats = hooks.onStats || (() => {});   // per-camera link readout: kb/s + round-trip ms
    this.mode = opts.mode || 'firebase';   // 'firebase' pairs over the internet, 'local' pairs on the church LAN only
    this.db = null;
    this.peers = new Map();   // code -> { pc, oid, mix, started, unsub, discTimer, orient }
    this.listening = new Set();
    this.codes = new Set();
    this._localPolls = new Map();
    this._stallTimers = new Map(); this._stallLast = new Map(); this._stallSince = new Map();
  }

  async init() {
    if (this.mode === 'local') return;
    if (this.db) return;
    await this._loadSdk();
    if (!firebase.apps.length) firebase.initializeApp(FB_CONFIG);
    this.db = firebase.database();
  }

  _loadSdk() {
    if (window.firebase) return Promise.resolve();
    return Promise.all([
      'https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js',
      'https://www.gstatic.com/firebasejs/10.12.0/firebase-database-compat.js'
    ].map(u => new Promise((res, rej) => { const s = document.createElement('script'); s.src = u; s.onload = res; s.onerror = rej; document.head.appendChild(s); })));
  }

  newCode() {
    const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    let code;
    do { code = [...Array(6)].map(() => abc[Math.floor(Math.random() * abc.length)]).join(''); }
    while (this.codes.has(code));
    this.codes.add(code);
    return code;
  }

  /* Open a session: returns the code phones join with. */
  async openSession(code) {
    await this.init();
    if (!this.listening.has(code)) { if (this.mode === 'local') this._listenLocal(code); else this._listen(code); this.listening.add(code); }
    this.onStatus(`waiting for camera on code ${code}`);
    return code;
  }

  _listen(code) {
    const base = this.db.ref(`omniflux/sessions/${code}`);
    const offerRef = base.child('companion_offer');
    const iceRef = base.child('companion_ice');
    const orientRef = base.child('companion_orient');
    offerRef.on('value', async snap => {
      const offer = snap.val();
      if (!offer || !offer.sdp) return;
      const prev = this.peers.get(code);
      if (prev) {
        if (prev.oid === offer.oid) return;      // same pairing attempt, already handled
        // the phone re-paired: drop the old connection before answering anew
        if (prev.unsub) prev.unsub();
        clearTimeout(prev.discTimer);
        clearInterval(prev.statTimer);
        try { prev.pc.close(); } catch (e) {}
        this.peers.delete(code);
        // v91: the phone wipes both ICE piles itself at pair start, so the
        // studio wipes nothing (its own wipe deleted already-gathered
        // candidates from the offer-to-answer gap)
      }
      const pc = new RTCPeerConnection(ICE);
      const entry = { pc, oid: offer.oid || null, orient: offer.orient || '', started: false, mix: null };
      this.peers.set(code, entry);
      orientRef.on('value', s => { entry.orient = s.val() || entry.orient; });
      pc.ontrack = e => {
        if (e.track.kind === 'video') {
          // live-feed mode: hold the receive buffer at its floor so the picture
          // rides as fresh as the link allows instead of banking seconds
          const rx = e.receiver;
          if (rx) { try { rx.jitterBufferTarget = 0; } catch (err) {} try { rx.playoutDelayHint = 0; } catch (err) {} }
          // hotspot power-save stalls the link in bursts; the track mutes while
          // frames stop. Report it so the compositor holds the last good frame
          // instead of painting black.
          e.track.onmute = () => { if (this.onFreeze) this.onFreeze(code, true); };
          e.track.onunmute = () => { if (this.onFreeze) this.onFreeze(code, false); };
          if (e.track.muted && this.onFreeze) this.onFreeze(code, true);
        }
        if (e.track.kind !== 'video') {
          if (entry.mix) { try { entry.mix.addTrack(e.track); this.onAudio(code, e.track); } catch (err) {} }
          else { (entry.audioWait = entry.audioWait || []).push(e.track); }
          return;
        }
        if (entry.started) return;
        entry.started = true;
        const mix = new MediaStream([e.track]);
        (entry.audioWait || []).forEach(t => { try { mix.addTrack(t); this.onAudio(code, t); } catch (err) {} });
        entry.audioWait = [];
        entry.mix = mix;
        this.onStream(code, mix, offer.device || 'Phone');
      };
      pc.onicecandidate = e => { if (e.candidate) base.child('studio_ice').push(e.candidate.toJSON()); };
      pc.onconnectionstatechange = () => {
        this.onStatus(`camera ${code}: ${pc.connectionState}`);
        if (pc.connectionState === 'connected') { clearTimeout(entry.discTimer); this._watchStall(code); this._statsLoop(code, entry); }
        if (pc.connectionState === 'disconnected') {
          // v45: a weak moment is never a teardown; the held picture covers it.
          // v100: a link still down after 30s is dead, not weak. Clear the path
          // (the offer listener stays) so the phone's own retry lands fresh.
          this.onStatus(`camera ${code}: link weak, holding`);
          clearTimeout(entry.discTimer);
          entry.discTimer = setTimeout(() => {
            const st = entry.pc.connectionState;
            if (st === 'disconnected' || st === 'failed') {
              this._stopStall(code);
              clearInterval(entry.statTimer);
              try { entry.pc.close(); } catch (e) {}
              this.peers.delete(code);
              this.onStatus(`camera ${code}: failed \u2014 the phone reconnects itself, hold on`);
              this._retuneHints(); this.onGone(code);
            }
          }, 30000);
        }
        if (pc.connectionState === 'failed') {
          this._stopStall(code);
          // v100: keep the offer listener alive; the phone retries on its own
          // and its next pairing must be answered.
          clearTimeout(entry.discTimer);
          clearInterval(entry.statTimer);
          try { pc.close(); } catch (e) {}
          this.peers.delete(code);
          this.onStatus(`camera ${code}: failed \u2014 the phone reconnects itself, hold on`);
          this._retuneHints(); this.onGone(code);
        }
      };
      try {
        await pc.setRemoteDescription(new RTCSessionDescription({ type: offer.type, sdp: offer.sdp }));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        base.child('studio_answer').set({ type: answer.type, sdp: answer.sdp, oid: offer.oid || null });
        /* The phone leg is local WiFi (hotspot), not the internet uplink, so
           cameras may send full-quality pictures; the guard on the broadcast
           leg protects the internet side. 4 phones still share, but generously. */
        this._retuneHints();
      } catch (e) {
        this.onError(`pairing ${code} failed: ${e.message}`);
        if (entry.unsub) entry.unsub();
        try { pc.close(); } catch (e2) {}
        clearInterval(entry.statTimer);
        this.peers.delete(code);
      }
      const iceOnce = s => {
        const c = s.val();
        if (c && pc.remoteDescription) { try { pc.addIceCandidate(new RTCIceCandidate(c)); } catch (e) {} }
      };
      iceRef.on('child_added', iceOnce);
      entry.unsub = () => { iceRef.off('child_added', iceOnce); orientRef.off(); };
    });
  }

  /* LAN-only pairing: the phone posts its offer to the little server running on
     the studio laptop, the studio answers the same way. No Firebase, no STUN,
     nothing leaves the church WiFi. */
  /* Phones that paired onto a code no studio is listening on (a stale code
     after a reload, a typo, or the studio that made it is closed). Report the
     fresh ones so the operator can adopt them with one click. */
  watchStrays(onStrays, maxAgeMs = 10 * 60 * 1000) {
    if (this.mode !== 'firebase') return;
    this.init().then(() => {
      this.db.ref('omniflux/sessions').on('value', (snap) => {
        const all = snap.val() || {};
        const strays = [];
        for (const code of Object.keys(all)) {
          const ses = all[code];
          const offer = ses && ses.companion_offer;
          if (!offer || !offer.sdp || ses.studio_answer) continue;
          if (this.listening.has(code)) continue;
          let newest = 0;
          const ice = ses.companion_ice || {};
          for (const pid of Object.keys(ice)) newest = Math.max(newest, pushTime(pid));
          if (!newest || Date.now() - newest > maxAgeMs) continue;
          strays.push({ code, device: offer.device || 'Phone' });
        }
        onStrays(strays);
      }, () => {});
    }).catch(() => {});
  }

  _listenLocal(code) {
    const seen = { oid: null };
    const tick = async () => {
      try {
        const r = await fetch(`/signal/${code}/offer`);
        if (r.status !== 200) return;
        const offer = await r.json();
        if (!offer || !offer.sdp || offer.oid === seen.oid) return;
        seen.oid = offer.oid;
        const prev = this.peers.get(code);
        if (prev) { try { prev.pc.close(); } catch (e) {} this.peers.delete(code); }
        this.onStatus(`camera joining on ${code}…`);
        const pc = new RTCPeerConnection(ICE_LOCAL);
        const entry = { pc, oid: offer.oid, orient: offer.orient || '', started: false, mix: null, unsub: null };
        this.peers.set(code, entry);
        pc.ontrack = ev => {
          if (ev.track.kind === 'video') {
            // same floor for LAN pairing
            const rx = ev.receiver;
            if (rx) { try { rx.jitterBufferTarget = 0; } catch (err) {} try { rx.playoutDelayHint = 0; } catch (err) {} }
            ev.track.onmute = () => { if (this.onFreeze) this.onFreeze(code, true); };
            ev.track.onunmute = () => { if (this.onFreeze) this.onFreeze(code, false); };
            entry.mix = new MediaStream([ev.track]);
            const p = this.peers.get(code);
            if (!p || !p.started) { if (p) p.started = true; this.onStream(code, entry.mix, offer.device || 'Phone'); }
            else entry.mix.addTrack(ev.track);
          } else {
            const p = this.peers.get(code);
            if (p && p.mix) { p.mix.addTrack(ev.track); this.onAudio(code); }
          }
        };
        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'connected') this._watchStall(code);
          if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
            this._stopStall(code);
            try { if (entry.unsub) entry.unsub(); } catch (e) {}
            this.peers.delete(code);
            this.onStatus(`camera ${code} dropped, waiting to rejoin…`);
            seen.oid = null;   // the phone re-offers; pair again on the next poll
            this._retuneHints(); this.onGone(code);
          }
        };
        pc.onicecandidate = e => {
          if (e.candidate) fetch(`/signal/${code}/studio_ice`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ c: e.candidate.toJSON() }) }).catch(() => {});
        };
        await pc.setRemoteDescription({ type: offer.type, sdp: offer.sdp });
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await fetch(`/signal/${code}/answer`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ oid: offer.oid, type: answer.type, sdp: answer.sdp }) });
        let iceIdx = 0;
        const icePoll = setInterval(async () => {
          try {
            const r2 = await fetch(`/signal/${code}/companion_ice?after=${iceIdx}`);
            if (r2.status === 200) {
              const j = await r2.json();
              iceIdx = j.next;
              (j.items || []).forEach(c => { try { if (pc.remoteDescription) pc.addIceCandidate(new RTCIceCandidate(c)); } catch (e) {} });
            }
          } catch (e) {}
        }, 700);
        const orPoll = setInterval(async () => {
          try {
            const r3 = await fetch(`/signal/${code}/orient`);
            if (r3.status === 200) { const o = (await r3.json()).orient; if (o) entry.orient = o; }
          } catch (e) {}
        }, 2500);
        entry.unsub = () => { clearInterval(icePoll); clearInterval(orPoll); };
        this.onStatus(`camera ${code}: answer sent, connecting…`);
      } catch (e) { this.onError(`pairing ${code} failed: ${e.message}`); }
    };
    const poll = setInterval(tick, 700);
    this._localPolls.set(code, poll);
    this.onStatus(`waiting for camera on code ${code} (church LAN)`);
  }

  /* Picture watchdog: a camera can sit "connected" while the phone has stopped
     sending frames (screen locked, browser throttled). Watch framesDecoded and
     if the picture is truly frozen for a while, drop the link and let the
     phone's auto-rejoin bring it back on the same code. */
  _watchStall(code) {
    if (this._stallTimers.has(code)) return;
    const t = setInterval(async () => {
      const p = this.peers.get(code);
      if (!p || p.pc.connectionState !== 'connected') { this._stallLast.delete(code); this._stallSince.delete(code); return; }
      try {
        let frames = null;
        const stats = await p.pc.getStats();
        stats.forEach((r) => { if (r.type === 'inbound-rtp' && (r.kind === 'video' || r.mediaType === 'video')) frames = r.framesDecoded || 0; });
        if (frames == null) return;
        const last = this._stallLast.has(code) ? this._stallLast.get(code) : frames;
        if (frames > last) { this._stallLast.set(code, frames); this._stallSince.delete(code); return; }
        if (!this._stallSince.has(code)) this._stallSince.set(code, Date.now());
        /* A squeezed link freezes the picture for a while and then recovers on
           its own; only a camera that is truly stuck (well past a squeeze)
           gets reeled in. 45s keeps brief hot-spot squeezes from tearing the
           link down. */
        if (Date.now() - this._stallSince.get(code) < 45000) return;
        this.onStatus(`camera ${code}: picture frozen over 45s, holding`);
        this._stopStall(code);
      } catch (e) {}
    }, 3000);
    this._stallTimers.set(code, t);
  }

  _stopStall(code) {
    const t = this._stallTimers.get(code);
    if (t) clearInterval(t);
    this._stallTimers.delete(code); this._stallLast.delete(code); this._stallSince.delete(code);
  }

  getOrient(code) { const p = this.peers.get(code); return p ? (p.orient || '') : ''; }

  /* v107: the picture ladder must count LIVE cameras only. this.codes keeps
     every code opened this session, so a day of old codes was capping every
     new camera at the lowest tier even with two cameras live. Every time the
     live count moves (a camera joins or truly dies) every live camera gets
     re-tuned to the tier its count earns. */
  _liveCount() {
    let n = 0;
    this.peers.forEach(p => { const s = p.pc && p.pc.connectionState; if (s === 'connected' || s === 'connecting' || s === 'new' || s === 'disconnected') n++; });
    return n;
  }
  _hintFor(n) { return n <= 1 ? 3500000 : (n === 2 ? 2500000 : (n === 3 ? 2000000 : 1800000)); }
  _retuneHints() {
    if (!this.db) return;
    const hint = this._hintFor(this._liveCount());
    this.peers.forEach((p, c) => { this.db.ref(`omniflux/sessions/${c}/bitrate_hint`).set(hint).catch(() => {}); });
  }

  /* Per-camera link readout (v121): poll WebRTC stats for each paired phone
     and hand the studio its live send rate and round-trip, so a starving
     feed is visible on the camera row before it turns into blur. */
  _statsLoop(code, entry) {
    if (entry.statTimer) clearInterval(entry.statTimer);
    let last = null;
    entry.statTimer = setInterval(async () => {
      if (entry.pc.connectionState !== 'connected') return;
      try {
        const rep = await entry.pc.getStats();
        let bytes = null, ts = null, fps = 0, rtt = null;
        rep.forEach(r => {
          if (r.type === 'outbound-rtp' && r.kind === 'video') { bytes = r.bytesSent; ts = r.timestamp; if (r.framesPerSecond) fps = r.framesPerSecond; }
          if (r.type === 'candidate-pair' && (r.selected === true || r.state === 'succeeded') && r.currentRoundTripTime != null) rtt = r.currentRoundTripTime;
        });
        if (bytes != null && ts != null && last && ts > last.ts && bytes >= last.bytes) {
          const kbps = Math.round(((bytes - last.bytes) * 8) / (ts - last.ts));   // bits per ms == kbit/s
          this.onStats(code, { kbps, rtt: rtt != null ? Math.round(rtt * 1000) : null, fps: Math.round(fps) });
        }
        if (bytes != null && ts != null) last = { bytes, ts };
      } catch (e) {}
    }, 2000);
  }

  closeSession(code) {
    this._stopStall(code);
    const p = this.peers.get(code);
    if (p) { if (p.unsub) p.unsub(); clearTimeout(p.discTimer); if (p.statTimer) clearInterval(p.statTimer); try { p.pc.close(); } catch (e) {} this.peers.delete(code); }
    this.listening.delete(code);
    const lp = this._localPolls && this._localPolls.get(code);
    if (lp) { clearInterval(lp); this._localPolls.delete(code); }
    if (this.db) this.db.ref(`omniflux/sessions/${code}`).remove().catch(() => {});
    this.codes.delete(code);
  }

  /* Stream into a source the compositor can take. */
  toSource(code, stream, label, orient) {
    const el = makeVideoEl(stream);
    return { label: `${label || 'Phone'} Cam`, type: 'companion', stream, el, sessionCode: code, orient: orient || '' };
  }
}
