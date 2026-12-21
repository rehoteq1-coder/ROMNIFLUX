/* ROMNIFLUX live captions (AI).
   Two engines behind one panel:
   - "gemini": microphone audio in ~5s chunks goes to Google's Gemini API with
     the operator's own free key (stays in this browser). It hears Yoruba
     properly and returns the spoken line plus its translation in the other
     language, all in one call.
   - "browser": the browser's own speech recognition, instant and free; solid
     for English, but it only offers Yoruba if the browser ships it.
   The desk only produces text; the compositor paints the caption bars, so
   nothing in the broadcast or recording path changes. */
export class CaptionDesk {
  constructor(opts = {}) {
    this.log = opts.log || (() => {});
    this.onChange = opts.onChange || (() => {});
    this.on = false;
    this.engine = 'gemini';
    this.lang = 'yo';
    this.key = '';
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
  }
  view() { return { on: this.on, lines: this.lines.slice(-2), interim: this.interim }; }
  _emit() { this.onChange(this.view()); }
  start() {
    this._wantStop = false;
    this.on = true;
    if (this.engine === 'browser') this._startBrowser(); else this._startGemini();
    this._emit();
  }
  stop() {
    this._wantStop = true;
    this.on = false;
    clearTimeout(this._stopT); clearTimeout(this._restartT);
    try { if (this._rec && this._rec.state !== 'inactive') this._rec.stop(); } catch (e) {}
    try { if (this._sr) this._sr.abort(); } catch (e) {}
    try { if (this._stream) this._stream.getTracks().forEach((t) => t.stop()); } catch (e) {}
    this._rec = null; this._sr = null; this._stream = null;
    this.interim = '';
    this._emit();
  }
  /* ---- Gemini engine ---- */
  async _startGemini() {
    const LANGS = { yo: 'Yoruba', en: 'English', ha: 'Hausa', ig: 'Igbo' };
    try {
      this._stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: true } });
    } catch (e) { this.log('captions: could not open the microphone (' + (e && e.name || '') + ')'); this.stop(); return; }
    this.log('captions listening (' + (LANGS[this.lang] || '') + ', Gemini engine)');
    this._recCycle();
  }
  _recCycle() {
    if (!this.on || !this._stream) return;
    const chunks = [];
    let r;
    try { r = new MediaRecorder(this._stream); } catch (e) { this.log('captions: audio recording not supported in this browser'); this.stop(); return; }
    r.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    r.onstop = () => {
      const blob = new Blob(chunks, { type: 'audio/webm' });
      if (blob.size > 12000 && !this._wantStop) this._sendChunk(blob);
      if (this.on && !this._wantStop) this._restartT = setTimeout(() => this._recCycle(), 200);
    };
    try { r.start(); } catch (e) { this.log('captions: recorder failed to start'); this.stop(); return; }
    this._rec = r;
    this._stopT = setTimeout(() => { try { if (r.state !== 'inactive') r.stop(); } catch (e) {} }, 5000);
  }
  async _sendChunk(blob) {
    if (this._busy) return;
    this._busy = true;
    try {
      const dataUrl = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result)); fr.onerror = rej; fr.readAsDataURL(blob); });
      const b64 = dataUrl.split(',')[1] || '';
      const LANGS = { yo: 'Yoruba', en: 'English', ha: 'Hausa', ig: 'Igbo' };
      const L = LANGS[this.lang] || 'the language being spoken';
      const prompt = 'You are captioning a church service live. The service is mainly in ' + L + ' and English.\n'
        + 'Listen to this audio clip and transcribe ONLY clear human speech: ignore music, drums, noise, laughter and unclear talk.\n'
        + 'Reply in EXACTLY this format and nothing else:\n'
        + 'SPOKEN: <the transcription, in the language actually spoken>\n'
        + 'EN: <its English translation; repeat the SPOKEN line if it is already English>\n'
        + 'YO: <its Yoruba translation; repeat the SPOKEN line if it is already Yoruba>\n'
        + 'If there is no clear speech, reply exactly: SPOKEN: (none)';
      const res = await fetch('https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=' + encodeURIComponent(this.key), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }, { inline_data: { mime_type: 'audio/webm', data: b64 } }] }],
          generationConfig: { temperature: 0.1, maxOutputTokens: 300 }
        })
      });
      if (!res.ok) {
        if (res.status === 400 || res.status === 403) { this.log('captions: Gemini rejected the API key — check it in the Captions panel'); this.stop(); return; }
        if (res.status === 429) { await new Promise((r) => setTimeout(r, 6000)); return; }
        this.log('captions: Gemini call failed (' + res.status + ')');
        return;
      }
      const j = await res.json();
      const parts = (j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || [];
      this._absorb(parts.map((p) => p.text || '').join('\n'));
    } catch (e) { this.log('captions: could not reach Gemini (' + ((e && e.message) || e) + ')'); }
    finally { this._busy = false; }
  }
  _absorb(txt) {
    const grab = (tag) => { const m = String(txt).match(new RegExp('^\\s*' + tag + '\\s*:\\s*(.+)$', 'mi')); return m ? m[1].trim() : ''; };
    const clean = (s) => s.replace(/^\(|\)$/g, '').trim();
    const spoken = clean(grab('SPOKEN'));
    if (!spoken || spoken === 'none') return;
    const last = this.lines[this.lines.length - 1];
    if (last && last.spoken === spoken) return;
    const other = clean(this.lang === 'yo' ? grab('EN') : grab('YO'));
    this.lines.push({ spoken, other });
    if (this.lines.length > 4) this.lines.shift();
    this.interim = '';
    this._emit();
  }
  /* ---- Browser engine ---- */
  _startBrowser() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) { this.log('captions: this browser has no built-in speech recognition — use the Gemini engine'); this.stop(); return; }
    const NAMES = { yo: 'Yoruba', en: 'English', ha: 'Hausa', ig: 'Igbo' };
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
      this._emit();
    };
    r.onerror = (e) => {
      if (e.error === 'language-not-supported') { this.log("captions: this browser's recogniser doesn't offer " + (NAMES[this.lang] || 'that language') + ' — switch the engine to Gemini for it'); this.stop(); }
      else if (e.error === 'not-allowed') { this.log('captions: microphone permission was refused'); this.stop(); }
      else if (e.error === 'network') this.log('captions: the speech service is unreachable');
    };
    r.onend = () => { if (this.on && !this._wantStop) this._restartT = setTimeout(() => { if (this.on && this._sr) { try { this._sr.start(); } catch (e) {} } }, 300); };
    this._sr = r;
    try { r.start(); this.log('captions listening (' + (NAMES[this.lang] || '') + ', browser engine)'); } catch (e) { this.log('captions: could not start the recogniser'); this.stop(); }
  }
  async _pushBrowserLine(t) {
    const entry = { spoken: t, other: '' };
    entry.other = await this._translate(t, this.lang === 'yo' ? 'en' : 'yo');
    this.lines.push(entry);
    if (this.lines.length > 4) this.lines.shift();
    this._emit();
  }
  async _translate(text, to) {
    try {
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
