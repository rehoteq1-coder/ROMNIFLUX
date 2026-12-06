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
    this._paint();
  }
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

  _wrap(text, size, maxW) {
    this.g.font = `600 ${size}px 'Segoe UI', system-ui, sans-serif`;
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
    const sY = wantY ? sizeY : 0, sE = wantE ? sizeE : 0;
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
  _paint() {
    const g = this.g, W = this.canvas.width, H = this.canvas.height;
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#4C1D95'); bg.addColorStop(0.55, '#251266'); bg.addColorStop(1, '#1E1B4B');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(0, 0, W, 4);
    g.textBaseline = 'top'; g.textAlign = 'left';
    if (!this.ref) {
      g.fillStyle = '#9ba3bc'; g.font = "600 42px 'Segoe UI', sans-serif";
      g.textAlign = 'center'; g.fillText('Bible display', W / 2, H / 2 - 30);
      g.font = "400 24px 'Segoe UI', sans-serif";
      g.fillText('Pick a passage to put it on this board', W / 2, H / 2 + 24);
      g.textAlign = 'left';
      return;
    }
    const pad = 70;
    g.fillStyle = '#00d4ff'; g.font = "800 50px 'Segoe UI', sans-serif";
    g.fillText(this.ref, pad, 48);
    if (this.label) {
      g.fillStyle = '#9ba3bc'; g.font = "500 20px 'Segoe UI', sans-serif";
      g.textAlign = 'right'; g.fillText(this.label, W - pad, 60); g.textAlign = 'left';
    }
    g.fillStyle = 'rgba(0,212,255,0.35)'; g.fillRect(pad, 118, W - pad * 2, 2);
    const page = this.pages[this.pageIdx] || [];
    const wantY = this.lang !== 'en', wantE = this.lang !== 'yo';
    const maxW = W - pad * 2 - 46, bodyTop = 150, bodyBot = H - 84, avail = bodyBot - bodyTop;
    // measure at base sizes, then scale down to fit if needed
    const measured = page.map(vs => ({
      yl: wantY ? this._wrap(vs.y || vs.e, sizeY, maxW) : [],
      el: wantE ? this._wrap(vs.e, sizeE, maxW) : []
    }));
    const base = page.reduce((a, _, i) =>
      a + measured[i].yl.length * sizeY * 1.42 + measured[i].el.length * sizeE * 1.42 + 16, 0);
    const f = base > avail ? Math.max(0.55, avail / base) : 1;
    const sY = Math.max(24, sizeY * f), sE = Math.max(15, sizeE * f);
    let y = bodyTop;
    page.forEach((vs, i) => {
      // verse number
      g.fillStyle = 'rgba(125,227,255,0.9)'; g.font = `800 ${Math.round(sY * 0.5)}px 'Segoe UI', sans-serif`;
      g.fillText(String(vs.v), pad, y + Math.round((sY - sY * 0.5) / 2));
      if (wantY) {
        const lines = this._wrap(vs.y || vs.e, sY, maxW);
        g.fillStyle = '#ffffff'; g.font = `600 ${sY}px 'Segoe UI', sans-serif`;
        for (const l of lines) { g.fillText(l, pad + 46, y); y += sY * 1.42; }
      }
      if (wantE) {
        const lines = this._wrap(vs.e, sE, maxW);
        g.fillStyle = '#c9cfe8'; g.font = `500 ${sE}px 'Segoe UI', sans-serif`;
        for (const l of lines) { g.fillText(l, pad + 46, y); y += sE * 1.42; }
      }
      y += 16;
    });
    const info = this.info();
    g.fillStyle = 'rgba(255,255,255,0.6)'; g.font = "500 22px 'Segoe UI', sans-serif";
    g.fillText(`${info.page} of ${info.of}`, pad, H - 58);
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.font = "700 18px 'Segoe UI', sans-serif";
    g.textAlign = 'right'; g.fillText('ROMNIFLUX', W - pad, H - 56); g.textAlign = 'left';
  }
}
