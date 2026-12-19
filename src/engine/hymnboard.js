/* ROMNIFLUX v3 — Hymn board
   Renders a CCC hymn onto a canvas source: deep-purple brand background, big
   hymn number and section, auto-fitted verse text in Yoruba, English or both.
   A hymn is paged into displayable chunks; the two languages pair by verse. */
import { HYMNS, RESERVED } from '../hymnbook.js?v=9';

const norm = s => (s || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();

export function hymnTitle(h) {
  const seg = (h.e && h.e[0]) || (h.y && h.y[0]);
  let t = seg ? seg.t.join(' ') : '';
  t = t.replace(/^\d+\s*[:.]?\s*/, '').trim();
  return t.length > 46 ? t.slice(0, 46) + '…' : (t || `Hymn ${h.n}`);
}

export function isReserved(n) { return RESERVED.includes(Number(n)); }

export function searchHymns(q) {
  const nq = norm(q);
  if (!nq) return HYMNS.slice(0, 30).map(h => ({ h, rank: 5 }));
  const num = nq.replace(/ /g, '');
  const words = nq.split(' ');
  const res = [];
  for (const h of HYMNS) {
    const n = String(h.n);
    let rank = -1;
    if (/^\d+b?$/.test(num)) {
      if (n === num) rank = 0;
      else if (n.startsWith(num)) rank = 1;
    }
    const title = norm(hymnTitle(h));
    const secs = norm((h.se || '') + ' ' + (h.sy || ''));
    const body = norm((h.y || []).concat(h.e || []).map(s => s.t.join(' ')).join(' '));
    if (rank < 0 && words.every(w => title.includes(w) || secs.includes(w))) rank = 2;
    if (rank < 0 && words.every(w => body.includes(w))) rank = 3;
    if (rank < 0 && words.some(w => w.length > 2 && (title.includes(w) || secs.includes(w)))) rank = 4;
    if (rank < 0 && words.some(w => w.length > 2 && body.includes(w))) rank = 5;
    if (rank >= 0) res.push({ h, rank });
  }
  res.sort((a, b) => a.rank - b.rank || Number(String(a.h.n).replace('b','')) - Number(String(b.h.n).replace('b','')));
  return res.slice(0, 40);
}

const segKey = s => s.c ? 'c' : s.s ? 's' : `v${s.v}`;

export function hymnPages(h, lang) {
  let wantY = lang !== 'en' && h.y, wantE = lang !== 'yo' && h.e;
  if (!wantY && !wantE) wantY = h.y;          // requested language missing in the book
  if (lang === 'en' && !wantE) wantY = h.y;   // english-only display falls back
  const ylist = wantY ? wantY.slice() : [];
  const elist = wantE ? wantE.slice() : [];
  const usedE = new Set();
  const pages = [];
  for (const y of ylist) {
    let e = null;
    if (wantE) {
      const i = elist.findIndex((x, ix) => !usedE.has(ix) && segKey(x) === segKey(y));
      if (i >= 0) { e = elist[i]; usedE.add(i); }
    }
    pages.push({ y, e });
  }
  for (let i = 0; i < elist.length; i++) if (!usedE.has(i)) pages.push({ y: null, e: elist[i] });
  return pages;
}

export class HymnBoard {
  constructor(canvas) {
    canvas.width = 1280; canvas.height = 720;
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.hymn = null; this.lang = 'both'; this.pages = []; this.pageIdx = 0;
    this.st = { font: 'Segoe UI', scale: 100, align: 'left' };
    this._paint();
  }
  style(o) { this.st = Object.assign(this.st, o || {}); this._paint(); }
  fontCss(size, weight) { return `${weight || 600} ${size}px '${this.st.font}', sans-serif`; }
  set(hymn, lang) {
    this.hymn = hymn; this.lang = lang;
    this.pages = hymnPages(hymn, lang);
    this.pageIdx = 0; this._paint();
  }
  setLang(lang) { this.set(this.hymn, lang); }
  step(d) {
    if (!this.pages.length) return;
    this.pageIdx = (this.pageIdx + d + this.pages.length) % this.pages.length;
    this._paint();
  }
  info() { return { n: this.hymn ? this.hymn.n : '', page: this.pageIdx + 1, of: this.pages.length }; }
  /* Edit support: the operator can fix a page's wording before it goes on air.
     A line holding only --- separates the Yoruba block from the English one. */
  pageText(idx) {
    const p = this.pages[idx] || {};
    const Y = p.y ? p.y.t.join('\n') : '';
    const E = p.e ? p.e.t.join('\n') : '';
    if (this.lang === 'both') return Y + '\n---\n' + E;
    return this.lang === 'yo' ? Y : E;
  }
  editPage(idx, raw) {
    this.overrides = this.overrides || {};
    const parts = String(raw).split(/^\s*---\s*$/m).map(s => s.split('\n').map(x => x.trim()).filter(Boolean));
    if (this.lang === 'both') this.overrides[idx] = { y: parts[0] || [], e: parts[1] || [] };
    else if (this.lang === 'yo') this.overrides[idx] = { y: parts[0] || [], e: null };
    else this.overrides[idx] = { y: null, e: parts[0] || [] };
    this._paint();
  }

  _wrap(lines, size, maxW) {
    this.g.font = this.fontCss(size);
    const out = [];
    for (let l of lines) {
      l = l.trim();
      if (!l) { continue; }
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
  _fit(lines, maxW, maxH, minSize, maxSize) {
    let lo = minSize, hi = maxSize, best = minSize;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const wl = this._wrap(lines, mid, maxW);
      const hgt = wl.length * mid * 1.42;
      if (hgt <= maxH) { best = mid; lo = mid + 1; } else hi = mid - 1;
    }
    return best;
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
      if (window.Season && Season.paintBoardBg(g, W, H)) { g.restore(); this._fadedVignette(g, W, H); return; }
      const grad = g.createLinearGradient(0, 0, 0, H);
      grad.addColorStop(0, '#4C1D95'); grad.addColorStop(0.55, '#251266'); grad.addColorStop(1, '#1E1B4B');
      g.fillStyle = grad; g.fillRect(0, 0, W, H);
      g.restore(); this._fadedVignette(g, W, H); return;
    }
    g.save(); g.globalAlpha = a;
    if (bg === 'brand') {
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
    g.textBaseline = 'top';
    if (!this.hymn) {
      g.fillStyle = '#9ba3bc'; g.font = this.fontCss(42);
      g.textAlign = 'center'; g.fillText('Hymn display', W / 2, H / 2 - 30);
      g.font = this.fontCss(24, 400);
      g.fillText('Pick a hymn to put it on this board', W / 2, H / 2 + 24);
      g.textAlign = 'left';
      this.lastPaint = { kind: 'hymn', empty: true };
      return;
    }
    const h = this.hymn;
    const pad = 70;
    // header
    g.fillStyle = window.Season ? Season.accent : '#00d4ff'; g.font = this.fontCss(54, 800);
    g.fillText(`HYMN ${h.n}`, pad, 46);
    g.fillStyle = '#e8ecf4'; g.font = this.fontCss(30);
    let title = hymnTitle(h);
    let titleMax = W - pad * 2 - (pad + 260 - pad);
    if (h.se) {
      g.font = this.fontCss(20, 500);
      titleMax -= (g.measureText(h.se).width + 30);
      g.fillStyle = '#9ba3bc';
      g.textAlign = 'right'; g.fillText(h.se, W - pad, 62); g.textAlign = 'left';
    }
    g.font = this.fontCss(30);
    while (title.length > 4 && g.measureText(title).width > titleMax) title = title.slice(0, -2);
    if (title !== hymnTitle(h)) title = title.trimEnd() + '…';
    g.fillStyle = '#e8ecf4';
    g.fillText(title, pad + 260, 58);
    g.fillStyle = window.Season ? Season.soft : 'rgba(0,212,255,0.35)'; g.fillRect(pad, 118, W - pad * 2, 2);
    // body: up to two blocks (Yoruba, English)
    const page = this.pages[this.pageIdx] || {};
    const ov = (this.overrides || {})[this.pageIdx];
    const blocks = [];
    if (ov) {
      if (ov.y) blocks.push({ seg: { t: ov.y }, color: '#ffffff' });
      if (ov.e) blocks.push({ seg: { t: ov.e }, color: '#c9cfe8' });
    } else {
      if (page.y) blocks.push({ seg: page.y, color: '#ffffff' });
      if (page.e) blocks.push({ seg: page.e, color: '#c9cfe8' });
    }
    const bodyTop = 150, bodyBot = H - 84, avail = bodyBot - bodyTop;
    const gap = blocks.length > 1 ? 26 : 0;
    /* Two passes: fit each block to its own space, then if the whole page
       still overflows, shrink everything together so Yoruba and English
       never overlap. */
    const layout = blocks.map(b => {
      const seg = b.seg;
      const label = seg.c ? 'Chorus' : seg.s ? 'Tonic sol-fa' : (seg.v != null ? `Verse ${seg.v}` : '');
      const maxBody = avail - (label ? 34 : 0) - gap;
      const size = this._fit(seg.t.slice(), W - pad * 2, maxBody, 20, Math.round(62 * (this.st.scale || 100) / 100));
      const wrapped = this._wrap(seg.t.slice(), size, W - pad * 2);
      return { label, size, wrapped, color: b.color, text: seg.t.slice() };
    });
    let needed = layout.reduce((a, m) => a + (m.label ? 34 : 0) + m.wrapped.length * m.size * 1.42, 0) + gap;
    if (needed > avail) {
      const f = Math.max(0.5, avail / needed);
      for (const m of layout) {
        m.size = Math.max(11, Math.round(m.size * f));
        m.wrapped = this._wrap(m.text, m.size, W - pad * 2);
      }
      needed = layout.reduce((a, m) => a + (m.label ? 34 : 0) + m.wrapped.length * m.size * 1.42, 0) + gap;
    }
    let y = bodyTop;
    const blocksOut = [];
    for (const m of layout) {
      if (m.label) {
        g.fillStyle = 'rgba(255,255,255,0.55)'; g.font = this.fontCss(22, 700);
        g.fillText(m.label, pad, y); y += 34;
      }
      g.fillStyle = m.color; g.font = this.fontCss(m.size);
      const al = this.st.align || 'left';
      g.textAlign = al;
      const bx = al === 'center' ? W / 2 : (al === 'right' ? W - pad : pad);
      for (const l of m.wrapped) { g.fillText(l, bx, y); y += m.size * 1.42; }
      g.textAlign = 'left';
      y += gap;
      blocksOut.push({ label: m.label, lines: m.wrapped, size: m.size, color: m.color, align: al });
    }
    // footer
    const info = this.info();
    g.fillStyle = 'rgba(255,255,255,0.6)'; g.font = this.fontCss(22, 500);
    const lbl = ov ? 'Edited' : ((page.y && (page.y.c ? 'Chorus' : page.y.s ? 'Tonic sol-fa' : page.y.v != null ? `Verse ${page.y.v}` : '')) || '');
    g.fillText(lbl ? `${lbl} · ${info.page} of ${info.of}` : `${info.page} of ${info.of}`, pad, H - 58);
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.font = this.fontCss(18, 700);
    g.textAlign = 'right'; g.fillText('ROMNIFLUX', W - pad, H - 56); g.textAlign = 'left';
    g.shadowBlur = 0;
    this.lastPaint = { kind: 'hymn', empty: false, no: h.n, title, se: h.se || '', blocks: blocksOut, pageLabel: lbl ? `${lbl} · ${info.page} of ${info.of}` : `${info.page} of ${info.of}` };
  }
}
