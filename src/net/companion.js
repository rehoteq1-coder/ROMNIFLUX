/* ROMNIFLUX v3 — Companion (phone-as-camera), studio side.
   Ported from v2's working WebRTC flow: studio listens on a 6-char session code,
   phone posts its offer to Firebase RTDB, studio answers, ICE both ways.
   Default path is the church's own hotspot/LAN; Firebase only does pairing. */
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
    this.db = null;
    this.peers = new Map(); // code -> { pc, ref listeners }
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
    this._listen(code);
    this.onStatus(`waiting for camera on code ${code}`);
    return code;
  }

  _listen(code) {
    const base = this.db.ref(`omniflux/sessions/${code}`);
    const offerRef = base.child('companion_offer');
    const iceRef = base.child('companion_ice');
    offerRef.on('value', async snap => {
      const offer = snap.val();
      if (!offer || !offer.sdp || this.peers.has(code)) return;
      const pc = new RTCPeerConnection(ICE);
      this.peers.set(code, { pc });
      pc.ontrack = e => { if (e.streams[0]) this.onStream(code, e.streams[0], offer.device || 'Mobile'); };
      pc.onicecandidate = e => { if (e.candidate) base.child('studio_ice').push(e.candidate.toJSON()); };
      pc.onconnectionstatechange = () => {
        this.onStatus(`camera ${code}: ${pc.connectionState}`);
        if (['failed', 'disconnected'].includes(pc.connectionState)) {
          // auto-reconnect: clear the offer so the phone can re-offer into the same slot
          offerRef.remove();
          this.peers.delete(code);
        }
      };
      await pc.setRemoteDescription(new RTCSessionDescription({ type: offer.type, sdp: offer.sdp }));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      base.child('studio_answer').set({ type: answer.type, sdp: answer.sdp });
      const iceOnce = iceRef.on('child_added', async s => {
        const c = s.val();
        if (c && pc.remoteDescription) { try { await pc.addIceCandidate(new RTCIceCandidate(c)); } catch (e) {} }
      });
      this.peers.get(code).unsub = () => { iceRef.off('child_added', iceOnce); };
    });
  }

  closeSession(code) {
    const p = this.peers.get(code);
    if (p) { p.unsub && p.unsub(); try { p.pc.close(); } catch (e) {} this.peers.delete(code); }
    if (this.db) this.db.ref(`omniflux/sessions/${code}`).remove().catch(() => {});
    this.codes.delete(code);
  }

  /* Stream into a source the compositor can take. */
  toSource(code, stream, label) {
    const el = makeVideoEl(stream);
    return { label: `${label || 'Mobile'} Cam`, type: 'companion', stream, el, sessionCode: code };
  }
}
