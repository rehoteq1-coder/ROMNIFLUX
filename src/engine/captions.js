/* ROMNIFLUX live captions (AI), v2.
   Two engines behind one panel:
   - "gemini": microphone audio in ~5s chunks is decoded and converted to
     16 kHz mono WAV right here in the browser (WAV is a format Google's API
     accepts unconditionally), then sent to the Gemini API with the
     operator's own free key (stays in this browser). One call returns the
     spoken line plus its translation in the other language.
   - "browser": the browser's own speech recognition, instant and free; solid
     for English, but it only offers Yoruba if the browser ships it.
   Every event lands in the panel's status line, so a silent engine is never
   a mystery. The desk only produces text; the compositor paints the caption
   bars, so nothing in the broadcast or recording path changes. */
const CAPT_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.1-flash-lite', 'gemini-flash-latest'];
const CAPT_LANGS = { yo: 'Yoruba', en: 'English', ha: 'Hausa', ig: 'Igbo' };
export class CaptionDesk {
  constructor(opts = {}) {
    this.log = opts.log || (() => {});
    this.onStatus = opts.onStatus || (() => {});
    this.onChange = opts.onChange || (() => {});
    this.on = false;
    this.engine = 'gemini';
    this.lang = 'yo';
    this.key = '';
    this.model = CAPT_MODELS[0];
    this.lines = [];      // finalized entries {spoken, other}
    this.interim = '';
    this._rec = null;
    this._stopT = null;
    this._restartT = null;
    this._stream = null;
    this._sr = null;
    this._busy = false;
    this._wantStop = false;
    this._trans = new Map();
    this._triedModels = [];
    this._fails = {};   // consecutive busy (429/503) failures per model
    this.listen = opts.listen || 'mic';            // 'mic' (laptop microphone) or 'mix' (the program mix on air)
    this.getMix = opts.getMixStream || null;       // studio hands over the silent program tap
    this.onSpoken = opts.onSpoken || null;         // every finalized spoken line (PewBeam listens here)
  }
  _spoken(t) { if (this.onSpoken) { try { this.onSpoken(t); } catch (e) {} } }
  view() { return { on: this.on, lines: this.lines.slice(-2), interim: this.interim }; }
  _emit() { this.onChange(this.view()); }
  _status(t) { this.onStatus(t); }
  start() {
    this._wantStop = false;
    this.on = true; try { window.__ROMNIFLUX_CAPTIONS_ON = true; } catch (e) {}
    this._triedModels = [];
    this._fails = {};
    if (this.engine === 'browser') this._startBrowser(); else this._startGemini();
    this._emit();
  }
  stop() {
    this._wantStop = true;
    this.on = false;
    clearTimeout(this._stopT); clearTimeout(this._restartT);
    try { if (this._rec && this._rec.state !== 'inactive') this._rec.stop(); } catch (e) {}
    try { if (this._sr) this._sr.abort(); } catch (e) {}
    /* The program-mix tap's track is shared with the audio desk: never stop
       it, or the next captions start records a dead stream and the recorder
       refuses to start. Only a stream we opened ourselves (the mic) stops. */
    try { if (this._stream && this._streamOwned !== false) this._stream.getTracks().forEach((t) => t.stop()); } catch (e) {}
    this._rec = null; this._sr = null; this._stream = null;
    this.interim = '';
    try { window.__ROMNIFLUX_CAPTIONS_ON = false; } catch (e) {}
    this._emit();
  }
  /* ---- Gemini engine ---- */
  async _startGemini() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { this._status('No microphone access in this browser'); this.log('captions: this browser cannot open a microphone'); this.stop(); return; }
    /* Source: the laptop microphone, or the program mix the desk mixes for
       air (the mixer line-in and live phone mics). The mix tap is what the
       broadcast hears, so captions finally read the same sound the stream
       carries — and it never reaches the speakers, so no echo. */
    let stream = null;
    if (this.listen === 'mix' && this.getMix) {
      try { stream = this.getMix(); } catch (e) { stream = null; }
      if (stream && stream.getAudioTracks().length) { this.log('captions listening to the program mix'); this._streamOwned = false; }
      else stream = null;
    }
    if (!stream) {
      if (this.listen === 'mix') this.log('captions: the program mix is not available yet, so the laptop microphone is carrying captions for now. Attach a live audio source (mixer line-in or a phone camera) and restart captions to hear it.');
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      } catch (e) { this._status('Microphone refused or missing'); this.log('captions: could not open the microphone (' + ((e && e.name) || '') + ')'); this.stop(); return; }
    }
    this._stream = stream;
    this._status('Listening (' + (CAPT_LANGS[this.lang] || '') + ', Gemini, ' + (this.listen === 'mix' ? 'program mix' : 'microphone') + ')...');
    this.log('captions listening (' + (CAPT_LANGS[this.lang] || '') + ', Gemini engine, model ' + this.model + ')');
    this._recCycle();
  }
  _recCycle() {
    if (!this.on || !this._stream) return;
    const chunks = [];
    let r;
    try { r = new MediaRecorder(this._stream); } catch (e) { this._status('Audio recording not supported here'); this.stop(); return; }
    r.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    r.onstop = () => {
      const blob = new Blob(chunks, { type: 'audio/webm' });
      if (!this._wantStop) this._sendChunk(blob);
      if (this.on && !this._wantStop) {
        /* Back off when the network is failing, so a thin hotspot that is
           also carrying the live stream is not hammered every five seconds.
           The gap grows 5s, 10s, 15s... up to 30s and clears on success. */
        const gap = Math.min(30000, (this._netFails || 0) * 5000);
        this._restartT = setTimeout(() => this._recCycle(), 200 + gap);
      }
    };
    try { r.start(); } catch (e) { this._status('Recorder failed to start'); this.stop(); return; }
    this._rec = r;
    this._stopT = setTimeout(() => { try { if (r.state !== 'inactive') r.stop(); } catch (e) {} }, 8000);
  }
  /* Audio -> 16 kHz mono WAV, entirely in the browser: decode the webm the
     recorder produced, downmix and resample with an OfflineAudioContext, then
     hand-code the PCM WAV. WAV needs no special server support. */
  async _chunkToWav(blob) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    const ac = new AC();
    try {
      const buf = await ac.decodeAudioData(await blob.arrayBuffer());
      const rate = 16000;
      const off = new OfflineAudioContext(1, Math.max(1, Math.ceil(buf.duration * rate)), rate);
      const src = off.createBufferSource();
      src.buffer = buf;
      src.connect(off.destination);
      src.start();
      const out = await off.startRendering();
      const pcm = out.getChannelData(0);
      const n = pcm.length;
      const bytes = new ArrayBuffer(44 + n * 2);
      const dv = new DataView(bytes);
      const wstr = (o, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(o + i, s.charCodeAt(i)); };
      wstr(0, 'RIFF'); dv.setUint32(4, 36 + n * 2, true); wstr(8, 'WAVE'); wstr(12, 'fmt ');
      dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true);
      dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true);
      wstr(36, 'data'); dv.setUint32(40, n * 2, true);
      for (let i = 0; i < n; i++) { const v = Math.max(-1, Math.min(1, pcm[i])); dv.setInt16(44 + i * 2, v < 0 ? v * 0x8000 : v * 0x7fff, true); }
      return new Blob([bytes], { type: 'audio/wav' });
    } catch (e) { return null; }
    finally { try { ac.close(); } catch (x) {} }
  }
  async _sendChunk(blob) {
    if (this._busy) return;
    this._busy = true;
    try {
      const wav = await this._chunkToWav(blob);
      if (!wav || wav.size < 4000) return;   // silence this round
      const b64 = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(',')[1] || ''); fr.onerror = rej; fr.readAsDataURL(wav); });
      const L = CAPT_LANGS[this.lang] || 'the language being spoken';
      const prompt = 'You are captioning a church service live. The service is mainly in ' + L + ' and English.\n'
        + 'Listen to this audio clip and transcribe ONLY clear human speech: ignore music, drums, noise, laughter and unclear talk.\n'
        + 'Reply in EXACTLY this format and nothing else:\n'
        + 'SPOKEN: <the transcription, in the language actually spoken>\n'
        + 'EN: <translate the MEANING into short natural English for viewers reading at a glance: at most 15 words, never word-for-word, never repeat a phrase; repeat the SPOKEN line if it is already English>\n'
        + 'YO: <translate the MEANING into short natural Yoruba: at most 15 words, never word-for-word, never repeat a phrase; repeat the SPOKEN line if it is already Yoruba>\n'
        + 'If there is no clear speech, reply exactly: SPOKEN: (none)';
      const tryModels = [this.model].concat(CAPT_MODELS.filter((m) => m !== this.model && !this._triedModels.includes(m)));
      let lastErr = '';
      for (const model of tryModels) {
        const ctl = new AbortController();
        const to = setTimeout(() => ctl.abort(), 20000);
        let res;
        try {
          res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent?key=' + encodeURIComponent(this.key), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: ctl.signal,
            body: JSON.stringify({
              contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: 'audio/wav', data: b64 } }] }],
              generationConfig: { temperature: 0.1, maxOutputTokens: 300 }
            })
          });
        } catch (e) {
          clearTimeout(to); lastErr = 'network';
          this._netFails = (this._netFails || 0) + 1;
          this._status('Network hiccup, retrying (attempt ' + this._netFails + ')...');
          this.log('captions: could not reach Gemini (' + ((e && e.message) || e) + '), next try in ' + Math.min(30, this._netFails * 5) + 's');
          if (this._netFails === 3) this.log('captions: the network keeps dropping. Captions, AI auto-frame and the live stream all share the same hotspot upload; on a thin link, pause AI auto-frame or run captions on its own.');
          return;
        }
        clearTimeout(to);
        if (res.ok) {
          this._busyFails = 0;
          this._netFails = 0;
          this._fails[model] = 0;
          this._triedModels = [];
          if (model !== this.model) { this.model = model; this._persistModel(model); }
          const j = await res.json();
          const parts = (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
          const raw = parts.map((p) => p.text || '').join('\n');
          const got = this._absorb(raw);
          if (got === 'none') this.log('captions: Gemini answered but no caption came out of it' + (raw.trim() ? ', reply started: ' + raw.slice(0, 70).replace(/\n/g, ' | ') : ' (it returned an empty reply)'));
          lastErr = '';
          break;
        }
        const body = await res.text().catch(() => '');
        const msg = (() => { try { return (JSON.parse(body).error && JSON.parse(body).error.message) || body.slice(0, 140); } catch (e) { return body.slice(0, 140); } })();
        if (res.status === 404) { this._triedModels.push(model); continue; }
        if (res.status === 400 || res.status === 403 || res.status === 401) { this._status('Gemini refused the key'); this.log('captions: Gemini refused the request (' + res.status + '): ' + msg); this.stop(); return; }
        if (res.status === 429 || res.status === 503) {
          /* Busy is transient: wait patiently (growing pauses, or as long as
             Google's retryDelay asks) and hop models after two stubborn
             rounds, so a busy key is never hammered every five seconds. */
          this._busyFails = (this._busyFails || 0) + 1;
          const m2 = (msg || '').match(/"retryDelay":\s*"(\d+)s"/) || (msg || '').match(/retry in (\d+)s/i);
          const asked = m2 ? Math.min(30, Math.max(3, Number(m2[1]))) : null;
          const wait = Math.min(30000, asked ? asked * 1000 : 5000 + (this._busyFails - 1) * 4000);
          this._fails[model] = (this._fails[model] || 0) + 1;
          const next = CAPT_MODELS.find((m) => m !== model && (this._fails[m] || 0) < 2);
          if (this._fails[model] >= 2 && next) {
            this.model = next;
            this._persistModel(next);
            this._status('Gemini busy on ' + model + ', switching to ' + next);
            this.log('captions: ' + res.status + ' (busy) on ' + model + ', switching to ' + next);
          } else {
            this._status('Gemini busy, next try in ' + Math.round(wait / 1000) + 's...');
            this.log('captions: ' + res.status + ' (busy) on ' + model + ', waiting ' + Math.round(wait / 1000) + 's before the next try');
            if (this._busyFails === 3) this.log('captions: if this keeps up it is the free key pace, since captions and AI auto-frame share one key. v75 already slows the pace for you: captions send every 8 seconds and auto-frame steps aside while captions run.');
            await new Promise((r2) => setTimeout(r2, wait));
          }
          break;
        }
        lastErr = res.status;
        this._status('Gemini error ' + res.status);
        this.log('captions: Gemini call failed (' + res.status + '): ' + msg);
        break;
      }
      if (lastErr && lastErr !== 'busy' && lastErr !== 'network') this.log('captions: engine gave up this round (' + lastErr + ')');
    } finally { this._busy = false; }
  }
  _persistModel(m) {
    try { const s = JSON.parse(localStorage.getItem('romniflux.captions') || 'null') || {}; s.model = m; localStorage.setItem('romniflux.captions', JSON.stringify(s)); } catch (e) {}
  }
  _absorb(txt) {
    const t = String(txt || '').replace(/\*\*/g, '');
    const grab = (tag) => { const m = t.match(new RegExp('(?:^|\\n)\\s*' + tag + '\\s*:\\s*(.+?)(?:\\n|$)', 'i')); return m ? m[1].trim() : ''; };
    const clean = (s) => s.replace(/^\(|\)$/g, '').trim();
    let spoken = clean(grab('SPOKEN'));
    if (!spoken) spoken = clean(t.split(/\n/).filter((l) => !/^\s*(EN|YO)\s*:/i.test(l)).join(' '));
    if (!spoken || spoken === 'none') return 'none';
    const last = this.lines[this.lines.length - 1];
    if (last && last.spoken === spoken) return 'dup';
    const other = clean(this.lang === 'yo' ? grab('EN') : grab('YO'));
    this.lines.push({ spoken, other });
    this._spoken(spoken);
    if (this.lines.length > 4) this.lines.shift();
    this.interim = '';
    this._status('On air: ' + spoken.slice(0, 46));
    this._emit();
    return 'new';
  }
  /* ---- Browser engine ---- */
  _startBrowser() {
    /* The built-in recogniser always listens to the laptop microphone; it
       cannot take the program mix. Say so plainly instead of going quiet. */
    if (this.listen === 'mix') {
      this.log('captions: the browser engine can only hear the laptop microphone. To caption the program mix (the mixer line-in and phone feeds), switch the engine to Gemini and keep the source on the program mix. Listening to the microphone for now.');
    }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { this._status('No built-in speech recognition; use Gemini'); this.log('captions: this browser has no built-in speech recognition — use the Gemini engine'); this.stop(); return; }
    const codes = { yo: 'yo-NG', en: 'en-NG', ha: 'ha-NG', ig: 'ig-NG' };
    const r = new SR();
    r.lang = codes[this.lang] || 'en-NG';
    r.continuous = true; r.interimResults = true;
    r.onresult = async (e) => {
      let inter = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const rr = e.results[i];
        if (rr.isFinal) {
          const t = String(rr[0].transcript || '').trim();
          if (t) await this._pushBrowserLine(t);
        } else inter += rr[0].transcript;
      }
      this.interim = inter.trim();
      if (this.interim) this._status('Hearing: ' + this.interim.slice(0, 40));
      this._emit();
    };
    r.onerror = (e) => {
      if (e.error === 'language-not-supported') { this._status("Browser can't hear " + (CAPT_LANGS[this.lang] || 'that language') + '; use Gemini'); this.log("captions: this browser's recogniser doesn't offer " + (CAPT_LANGS[this.lang] || 'that language') + ' — switch the engine to Gemini for it'); this.stop(); }
      else if (e.error === 'not-allowed') { this._status('Microphone permission refused'); this.log('captions: microphone permission was refused'); this.stop(); }
      else if (e.error === 'network') { this._status('Speech service unreachable'); this.log('captions: the speech service is unreachable'); }
    };
    r.onend = () => { if (this.on && !this._wantStop) this._restartT = setTimeout(() => { if (this.on && this._sr) { try { this._sr.start(); } catch (e) {} } }, 300); };
    this._sr = r;
    try { r.start(); this._status('Listening (' + (CAPT_LANGS[this.lang] || '') + ', browser)...'); this.log('captions listening (' + (CAPT_LANGS[this.lang] || '') + ', browser engine)'); } catch (e) { this._status('Could not start the recogniser'); this.stop(); }
  }
  async _pushBrowserLine(t) {
    const entry = { spoken: t, other: '' };
    entry.other = await this._translate(t, this.lang === 'yo' ? 'en' : 'yo');
    this.lines.push(entry);
    this._spoken(t);
    if (this.lines.length > 4) this.lines.shift();
    this._status('On air: ' + t.slice(0, 46));
    this._emit();
  }
  async _translate(text, to) {
    try {
      /* Route 1: the free translate endpoint — no key, no quota, works even
         while the Gemini API is jammed. Route 2: Chrome's on-device
         Translator, which only exists where the language pack downloaded. */
      const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=' + this.lang + '&tl=' + to + '&dt=t&q=' + encodeURIComponent(text);
      const res = await fetch(url);
      if (res.ok) {
        const j = await res.json();
        const out = (j[0] || []).map((p) => p[0] || '').join('');
        if (out && out.trim()) return out.trim();
      }
      if (typeof Translator === 'undefined') return '';
      const kk = this.lang + '>' + to;
      if (this._trans.has(kk)) {
        const v = this._trans.get(kk);
        if (v === 'no') return '';
        return await v.translate(text);
      }
      const avail = await Translator.availability({ sourceLanguage: this.lang, targetLanguage: to });
      if (avail !== 'available') { this._trans.set(kk, 'no'); return ''; }
      const tr = new Translator({ sourceLanguage: this.lang, targetLanguage: to });
      this._trans.set(kk, tr);
      return await tr.translate(text);
    } catch (e) { return ''; }
  }
}
