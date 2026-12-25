/* ROMNIFLUX v3 — Bible board
   Renders a scripture passage onto a canvas source: the same deep-purple brand
   screen as the hymn board. Passage text comes from the bundled KJV (English)
   and Yoruba Bibles; the passage is packed into displayable pages that fit the
   screen, and the language can switch between Yoruba, English and both. */

const sizeY = 42, sizeE = 26;

export function bibleChunkVerses(kjvBook, yorBook, chap, from, to) {
  const kk = (kjvBook && kjvBook.chapters[chap]) || [];
  const yy = (yorBook && yorBook.chapters[chap]) || [];
  const n = Math.max(kk.length, yy.length);
  const lo = Math.max(1, from || 1), hi = Math.min(n, to || n);
  const verses = [];
  for (let v = lo; v <= hi; v++) verses.push({ v, e: (kk[v-1] || '').trim(), y: (yy[v-1] || '').trim() });
  return verses;
}

export class BibleBoard {
  constructor(canvas) {
    canvas.width = 1280; canvas.height = 720;
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.ref = null; this.label = ''; this.pages = []; this.pageIdx = 0;
    this.st = { font: 'Segoe UI', scale: 100, align: 'left' };
    this._paint();
  }
  style(o) { this.st = Object.assign(this.st, o || {}); if (this._verses) this.pages = this._pack(this._verses, this.lang); this._paint(); }
  fontCss(size, weight) { return `${weight || 600} ${size}px '${this.st.font}', sans-serif`; }
  /* kjv, yor: parsed bible data arrays; bi: book index; lang: 'yo'|'en'|'both' */
  setPassage(kjv, yor, bi, chap, from, to, lang) {
    const total = (kjv[bi].chapters[chap] || []).length;
    const verses = bibleChunkVerses(kjv[bi], yor && yor[bi], chap, from, to);
    const a = verses.length ? verses[0].v : 1, b = verses.length ? verses[verses.length - 1].v : 1;
    this.ref = `${(kjv[bi].name || '').toUpperCase()} ${chap + 1}${verses.length !== total ? `:${a === b ? a : a + '-' + b}` : ''}`;
    this.label = lang === 'en' ? 'KJV' : lang === 'yo' ? 'BIBELI' : 'KJV · BIBELI';
    this.lang = lang; this._verses = verses;
    this.pages = this._pack(verses, lang);
    this.pageIdx = 0; this._paint();
  }
  setLang(lang) {
    this.lang = lang;
    this.label = lang === 'en' ? 'KJV' : lang === 'yo' ? 'BIBELI' : 'KJV · BIBELI';
    if (this._verses) this.pages = this._pack(this._verses, lang);
    this.pageIdx = 0; this._paint();
  }
  step(d) {
    if (!this.pages.length) return;
    this.pageIdx = (this.pageIdx + d + this.pages.length) % this.pages.length;
    this._paint();
  }
  info() { return { page: this.pageIdx + 1, of: this.pages.length }; }
  /* Edit support: the operator can fix a page's wording before it goes on air.
     A line holding only --- separates the Yoruba block from the English one;
     a leading verse number on a line is kept as its verse number. */
  pageText(idx) {
    const page = this.pages[idx] || [];
    const y = page.map(v => `${v.v} ${v.y || v.e}`).join('\n');
    const e = page.map(v => `${v.v} ${v.e}`).join('\n');
    if (this.lang === 'both') return y + '\n---\n' + e;
    return this.lang === 'yo' ? y : e;
  }
  editPage(idx, raw) {
    this.overrides = this.overrides || {};
    const parse = s => String(s).split('\n').map(x => x.trim()).filter(Boolean).map(l => {
      const m = l.match(/^(\d+)\s+(.*)$/);
      return m ? { v: Number(m[1]), t: m[2] } : { v: null, t: l };
    });
    const parts = String(raw).split(/^\s*---\s*$/m).map(parse);
    if (this.lang === 'both') this.overrides[idx] = { y: parts[0] || [], e: parts[1] || [] };
    else if (this.lang === 'yo') this.overrides[idx] = { y: parts[0] || [], e: null };
    else this.overrides[idx] = { y: null, e: parts[0] || [] };
    this._paint();
  }

  _wrap(text, size, maxW) {
    this.g.font = this.fontCss(size);
    const out = [];
    for (let l of String(text).split('\n')) {
      l = l.trim(); if (!l) continue;
      let cur = '';
      for (const w of l.split(' ')) {
        const t = cur ? cur + ' ' + w : w;
        if (this.g.measureText(t).width > maxW && cur) { out.push(cur); cur = w; }
        else cur = t;
      }
      if (cur) out.push(cur);
    }
    return out;
  }
  _pack(verses, lang) {
    const W = this.canvas.width, H = this.canvas.height, pad = 70;
    const maxW = W - pad * 2 - 46, avail = H - 150 - 84;
    const wantY = lang !== 'en', wantE = lang !== 'yo';
    const sc = (this.st.scale || 100) / 100, sY = wantY ? Math.round(sizeY * sc) : 0, sE = wantE ? Math.round(sizeE * sc) : 0;
    const cost = vs => {
      let c = 12;
      if (wantY) c += this._wrap(vs.y || vs.e, sY, maxW).length * sY * 1.42;
      if (wantE) c += this._wrap(vs.e, sE, maxW).length * sE * 1.42;
      return c;
    };
    const pages = []; let cur = [], used = 0;
    for (const vs of verses) {
      const c = cost(vs);
      if (cur.length && used + c > avail) { pages.push(cur); cur = []; used = 0; }
      cur.push(vs); used += c;
    }
    if (cur.length) pages.push(cur);
    return pages;
  }
  _shadowOn() {
    const bg = this.st && this.st.bg != null ? this.st.bg : 'brand';
    const a = this.st && this.st.bgAlpha != null ? Number(this.st.bgAlpha) : 100;
    return bg === 'none' || bg === 'faded' || a < 100;
  }
  /* Background modes: 'brand' purple gradient (default), any colour, or
     'none' = fully transparent, so text floats straight over camera video.
     bgAlpha clears a solid or brand background for the see-through mix. */
  _paintBg(g, W, H) {
    const st = this.st || {};
    g.clearRect(0, 0, W, H);
    const a = Math.max(0, Math.min(100, st.bgAlpha != null ? Number(st.bgAlpha) : 100)) / 100;
    const bg = st.bg != null ? st.bg : 'brand';
    if (bg === 'none' || a <= 0) return;
    if (bg === 'faded') {
      /* CNN/BBC-style translucent panel for casting text over the live
         camera: a soft dark base for contrast, then the brand or season
         colour at just over half strength, with a gentle dark edge so the
         words stay readable against bright daylight shots. */
      g.fillStyle = 'rgba(5,6,18,0.5)'; g.fillRect(0, 0, W, H);
      g.save(); g.globalAlpha = 0.55 * a;
      if (window.Backdrops && Backdrops.paintBoard(g, W, H, 'bible')) { g.restore(); this._fadedVignette(g, W, H); return; }
      if (window.Season && Season.paintBoardBg(g, W, H)) { g.restore(); this._fadedVignette(g, W, H); return; }
      const grad = g.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, '#4C1D95'); grad.addColorStop(0.55, '#251266'); grad.addColorStop(1, '#1E1B4B');
      g.fillStyle = grad; g.fillRect(0, 0, W, H);
      g.restore(); this._fadedVignette(g, W, H); return;
    }
    g.save(); g.globalAlpha = a;
    if (bg === 'brand') {
      if (window.Backdrops && Backdrops.paintBoard(g, W, H, 'bible')) { g.restore(); return; }
      if (window.Season && Season.paintBoardBg(g, W, H)) return;
      const grad = g.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, '#4C1D95'); grad.addColorStop(0.55, '#251266'); grad.addColorStop(1, '#1E1B4B');
      g.fillStyle = grad;
    } else g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.restore();
  }
  _fadedVignette(g, W, H) {
    const v = g.createLinearGradient(0, 0, 0, H);
    v.addColorStop(0, 'rgba(0,0,20,0.5)'); v.addColorStop(0.25, 'rgba(0,0,20,0.05)');
    v.addColorStop(0.75, 'rgba(0,0,20,0.05)'); v.addColorStop(1, 'rgba(0,0,20,0.5)');
    g.fillStyle = v; g.fillRect(0, 0, W, H);
  }
  _paint() {
    const g = this.g, W = this.canvas.width, H = this.canvas.height;
    this._paintBg(g, W, H);
    if (!this._shadowOn()) { g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(0, 0, W, 4); }
    if (this._shadowOn()) { g.shadowColor = 'rgba(0,0,0,.8)'; g.shadowBlur = 8; }
    g.textBaseline = 'top'; g.textAlign = 'left';
    if (!this.ref) {
      g.fillStyle = '#9ba3bc'; g.font = this.fontCss(42);
      g.textAlign = 'center'; g.fillText('Bible display', W / 2, H / 2 - 30);
      g.font = this.fontCss(24, 400);
      g.fillText('Pick a passage to put it on this board', W / 2, H / 2 + 24);
      g.textAlign = 'left';
      this.lastPaint = { kind: 'bible', empty: true };
      return;
    }
    const pad = 70;
    g.fillStyle = window.Season ? Season.accent : '#00d4ff'; g.font = this.fontCss(50, 800);
    g.fillText(this.ref, pad, 48);
    if (this.label) {
      g.fillStyle = '#9ba3bc'; g.font = this.fontCss(20, 500);
      g.textAlign = 'right'; g.fillText(this.label, W - pad, 60); g.textAlign = 'left';
    }
    g.fillStyle = window.Season ? Season.soft : 'rgba(0,212,255,0.35)'; g.fillRect(pad, 118, W - pad * 2, 2);
    const page = this.pages[this.pageIdx] || [];
    const wantY = this.lang !== 'en', wantE = this.lang !== 'yo';
    const ov = (this.overrides || {})[this.pageIdx];
    const rows = [];
    const sc = (this.st.scale || 100) / 100;
    const sYr = Math.round(sizeY * sc), sEr = Math.round(sizeE * sc);
    if (ov) {
      if (ov.y) for (const r of ov.y) rows.push({ n: r.v, t: r.t, size: sYr, color: '#ffffff' });
      if (ov.e) for (const r of ov.e) rows.push({ n: r.v, t: r.t, size: sEr, color: '#c9cfe8' });
    } else {
      for (const vs of page) {
        if (wantY) rows.push({ n: vs.v, t: vs.y || vs.e, size: sYr, color: '#ffffff' });
        if (wantE) rows.push({ n: vs.v, t: vs.e, size: sEr, color: '#c9cfe8' });
      }
    }
    const maxW = W - pad * 2 - 46, bodyTop = 150, bodyBot = H - 84, avail = bodyBot - bodyTop;
    const measured = rows.map(r => ({ r, lines: this._wrap(r.t, r.size, maxW) }));
    const base = measured.reduce((a, m) => a + m.lines.length * m.r.size * 1.42, 0) + rows.length * 16;
    const f = base > avail ? Math.max(0.55, avail / base) : 1;
    let y = bodyTop;
    const rowsOut = [];
    for (const m of measured) {
      const size = Math.max(14, m.r.size * f);
      if (m.r.n != null) {
        g.fillStyle = 'rgba(125,227,255,0.9)'; g.font = this.fontCss(Math.round(size * 0.55), 800);
        g.fillText(String(m.r.n), pad, y + Math.round((size - size * 0.55) / 2));
      }
      const lines = this._wrap(m.r.t, size, maxW);
      g.fillStyle = m.r.color; g.font = this.fontCss(size);
      const al = this.st.align || 'left';
      g.textAlign = al;
      const bx = al === 'center' ? W / 2 : (al === 'right' ? W - pad : pad + 46);
      for (const l of lines) { g.fillText(l, bx, y); y += size * 1.42; }
      g.textAlign = 'left';
      rowsOut.push({ n: m.r.n, lines, size: Math.round(size), color: m.r.color });
      y += 16;
    }
    const info = this.info();
    g.fillStyle = 'rgba(255,255,255,0.6)'; g.font = this.fontCss(22, 500);
    g.fillText(`${info.page} of ${info.of}`, pad, H - 58);
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.font = this.fontCss(18, 700);
    g.textAlign = 'right'; g.fillText('ROMNIFLUX', W - pad, H - 56); g.textAlign = 'left';
    g.shadowBlur = 0;
    this.lastPaint = { kind: 'bible', empty: false, ref: this.ref, label: this.label || '', rows: rowsOut, pageLabel: `${info.page} of ${info.of}` };
  }
}
