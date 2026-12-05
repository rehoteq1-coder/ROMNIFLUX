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
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] };

export class CompanionHub {
  constructor(hooks = {}) {
    this.onStream = hooks.onStream || (() => {});
    this.onStatus = hooks.onStatus || (() => {});
    this.onError = hooks.onError || (() => {});
    this.onAudio = hooks.onAudio || (() => {});
    this.db = null;
    this.peers = new Map();   // code -> { pc, oid, mix, started, unsub, discTimer, orient }
    this.listening = new Set();
    this.codes = new Set();
  }

  async init() {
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
    if (!this.listening.has(code)) { this._listen(code); this.listening.add(code); }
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
        try { prev.pc.close(); } catch (e) {}
        this.peers.delete(code);
      }
      const pc = new RTCPeerConnection(ICE);
      const entry = { pc, oid: offer.oid || null, orient: offer.orient || '', started: false, mix: null };
      this.peers.set(code, entry);
      orientRef.on('value', s => { entry.orient = s.val() || entry.orient; });
      pc.ontrack = e => {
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
        if (pc.connectionState === 'connected') clearTimeout(entry.discTimer);
        if (pc.connectionState === 'disconnected') {
          // brief drops recover on their own; re-pair only after 6s of dead air
          entry.discTimer = setTimeout(() => {
            if (['disconnected', 'failed'].includes(pc.connectionState)) {
              if (entry.unsub) entry.unsub();
              try { pc.close(); } catch (e2) {}
              this.peers.delete(code);
              offerRef.remove().catch(() => {});
              this.onStatus(`camera ${code}: lost, waiting for the phone to rejoin`);
            }
          }, 6000);
        }
        if (pc.connectionState === 'failed') {
          if (entry.unsub) entry.unsub();
          try { pc.close(); } catch (e2) {}
          this.peers.delete(code);
          offerRef.remove().catch(() => {});
          this.onStatus(`camera ${code}: failed, waiting for the phone to rejoin`);
        }
      };
      try {
        await pc.setRemoteDescription(new RTCSessionDescription({ type: offer.type, sdp: offer.sdp }));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        base.child('studio_answer').set({ type: answer.type, sdp: answer.sdp, oid: offer.oid || null });
      } catch (e) {
        this.onError(`pairing ${code} failed: ${e.message}`);
        if (entry.unsub) entry.unsub();
        try { pc.close(); } catch (e2) {}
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

  getOrient(code) { const p = this.peers.get(code); return p ? (p.orient || '') : ''; }

  closeSession(code) {
    const p = this.peers.get(code);
    if (p) { if (p.unsub) p.unsub(); clearTimeout(p.discTimer); try { p.pc.close(); } catch (e) {} this.peers.delete(code); }
    this.listening.delete(code);
    if (this.db) this.db.ref(`omniflux/sessions/${code}`).remove().catch(() => {});
    this.codes.delete(code);
  }

  /* Stream into a source the compositor can take. */
  toSource(code, stream, label, orient) {
    const el = makeVideoEl(stream);
    return { label: `${label || 'Phone'} Cam`, type: 'companion', stream, el, sessionCode: code, orient: orient || '' };
  }
}
