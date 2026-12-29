/* ROMNIFLUX v3 — Remote desk (studio side), v86.
   A tab or phone pairs by code the same way a camera phone does, but the link
   carries control instead of camera media: the studio pushes state and picture
   snapshots out, the remote sends commands back. Firebase RTDB pairs, WebRTC
   carries the link, and the children stay separate from the camera pairing
   (remote_offer / studio_answer_r / remote_ice / studio_ice_r) so a camera and
   a remote can even share one session code without touching each other. */
const FB_CONFIG = {
  apiKey: 'AIzaSyDD3wVYkVOvJreNQ-s4H_fV0NkyABXQJNU',
  authDomain: 'romniflux.firebaseapp.com',
  databaseURL: 'https://romniflux-default-rtdb.europe-west1.firebasedatabase.app',
  projectId: 'romniflux',
  storageBucket: 'romniflux.firebasestorage.app'
};
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] };

export class RemoteHub {
  constructor(hooks = {}) {
    this.onCmd = hooks.onCmd || (() => {});
    this.onStatus = hooks.onStatus || (() => {});
    this.onLink = hooks.onLink || (() => {});
    this.db = null; this.codes = new Set();
    this.code = null; this.pc = null; this.dc = null; this.oid = null;
    this.unsub = []; this.pairUnsub = [];
  }
  async init() {
    if (this.db) return;
    if (!window.firebase) {
      await Promise.all([
        'https://www.gstatic.com/firebasejs/10.12.0/firebase-app-compat.js',
        'https://www.gstatic.com/firebasejs/10.12.0/firebase-database-compat.js'
      ].map(u => new Promise((res, rej) => { const s = document.createElement('script'); s.src = u; s.onload = res; s.onerror = rej; document.head.appendChild(s); })));
    }
    if (!firebase.apps.length) firebase.initializeApp(FB_CONFIG);
    this.db = firebase.database();
  }
  newCode() {
    const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    let code;
    do { code = [...Array(6)].map(() => abc[Math.floor(Math.random() * abc.length)]).join(''); }
    while (this.codes.has(code));
    this.codes.add(code);
    return code;
  }
  async openSession(code) {
    await this.init();
    this.code = code;
    this.unsub.forEach(f => { try { f(); } catch (e) {} }); this.unsub = [];
    const base = this.db.ref('omniflux/sessions/' + code);
    const offerRef = base.child('remote_offer');
    const cb = offerRef.on('value', snap => { this._answer(snap.val()); });
    this.unsub.push(() => offerRef.off('value', cb));
    this.onStatus('waiting for the remote on code ' + code);
    return code;
  }
  _answer(offer) {
    if (!offer || !offer.sdp) return;
    if (offer.oid && this.oid === offer.oid) return;   /* same pairing attempt */
    /* v111: a healthy desk must not be killed by another knock. Two tabs on
       one code (or a stray retry from the live tab) used to tear the live
       link down and ping-pong connect-kill every few seconds. One desk serves
       one tab: while this desk is genuinely connected, a new knock waits. A
       dead or dying link pairs as normal. */
    if (this.dc && this.dc.readyState === 'open' && this.pc && this.pc.connectionState === 'connected') {
      this.onStatus('second knock while connected - holding the live link (one desk serves one tab)');
      return;
    }
    this._teardownLink();   /* v110: link only - answering must NOT kill the offer listener */
    this.oid = offer.oid || null;
    const code = this.code;
    const base = this.db.ref('omniflux/sessions/' + code);
    // v91: the studio wipes nothing here. The tab clears both ICE piles itself
    // when it starts the pairing, so everything in them belongs to this attempt.
    // (The v89 wipe here deleted candidates the tab had already gathered and
    // would never resend, hanging the link on connecting.)
    const pc = new RTCPeerConnection(ICE);
    this.pc = pc;
    this.onStatus('remote joining…');
    pc.ondatachannel = e => {
      this.dc = e.channel;
      this.dc.onopen = () => { this.onStatus('remote desk connected on ' + code); this.onLink('connected'); };
      this.dc.onclose = () => { this.onStatus('remote desk link closed'); this.onLink('closed'); };
      this.dc.onmessage = ev => {
        try { const m = JSON.parse(ev.data); if (m && m.cmd) this.onCmd(m); } catch (err) {}
      };
    };
    pc.onicecandidate = ev => { if (ev.candidate) base.child('studio_ice_r').push(ev.candidate.toJSON()).catch(() => {}); };
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      if (s === 'connected') this.onStatus('remote desk ' + code + ': connected');
      if (s === 'disconnected') this.onStatus('remote desk ' + code + ': link weak, holding - the tab rejoins itself');
      if (s === 'failed') this.onStatus('remote desk ' + code + ': failed, rejoin from the tab');
    };
    const iceRef = base.child('remote_ice');
    const iceCb = iceRef.on('child_added', snap => {
      const c = snap.val();
      if (c && pc.remoteDescription) { try { pc.addIceCandidate(new RTCIceCandidate(c)); } catch (e) {} }
    });
    this.pairUnsub.push(() => iceRef.off('child_added', iceCb));
    (async () => {
      try {
        await pc.setRemoteDescription(new RTCSessionDescription({ type: offer.type, sdp: offer.sdp }));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await base.child('studio_answer_r').set({ type: answer.type, sdp: answer.sdp, oid: this.oid });
        this.onStatus('remote desk ' + code + ': answer sent, connecting…');
      } catch (e) { this.onStatus('remote pairing failed: ' + e.message); }
    })();
  }
  connected() { return !!(this.dc && this.dc.readyState === 'open'); }
  send(obj) {
    if (!this.connected()) return;
    // v90: a stalled link must not bank megabytes of unsent pictures
    if (this.dc.bufferedAmount > 4 * 1024 * 1024) return;
    try { this.dc.send(JSON.stringify(obj)); } catch (e) {}
  }
  _teardown() {
    // v90: every teardown must also drop its Firebase listeners; one left
    // behind holds the whole old connection in memory and they pile up on
    // every re-pair until the studio runs out
    this.unsub.forEach(f => { try { f(); } catch (e) {} });
    this.unsub = [];
    this._teardownLink();
  }
  _teardownLink() {
    // v110: per-pair cleanup only (old pc, dc and this pair's ICE listener).
    // The full teardown also kills the offer listener, and answering used to
    // call it: the studio answered the FIRST pairing on a desk code and then
    // went deaf to every retry, so the tab sat on "reaching the studio" until
    // somebody opened a fresh desk code. The offer listener survives the
    // answer now; the tab's own retries get a fresh answer each time.
    (this.pairUnsub || []).forEach(f => { try { f(); } catch (e) {} });
    this.pairUnsub = [];
    if (this.dc) { try { this.dc.close(); } catch (e) {} }
    if (this.pc) { try { this.pc.close(); } catch (e) {} }
    this.dc = null; this.pc = null;
  }
  async closeSession(code) {
    this.unsub.forEach(f => { try { f(); } catch (e) {} }); this.unsub = [];
    this._teardown();
    this.oid = null; this.code = null;
    this.codes.delete(code);
    if (this.db) {
      const base = this.db.ref('omniflux/sessions/' + code);
      base.child('remote_offer').remove().catch(() => {});
      base.child('studio_answer_r').remove().catch(() => {});
      base.child('remote_ice').remove().catch(() => {});
      base.child('studio_ice_r').remove().catch(() => {});
    }
  }
}
