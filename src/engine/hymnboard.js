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
    this.hymn = null; this.lang = 'both'; this.pages = []; this.pageIdx = 0; this.lineIdx = 0;
    this.st = { font: 'Segoe UI', scale: 100, align: 'left', subtitle: false, subLines: 2 };
    this._paint();
  }
  style(o) { this.st = Object.assign(this.st, o || {}); this._paint(); }
  fontCss(size, weight) { return `${weight || 600} ${size}px '${this.st.font}', sans-serif`; }
  set(hymn, lang) {
    this.hymn = hymn; this.lang = lang;
    this.pages = hymnPages(hymn, lang);
    this.pageIdx = 0; this.lineIdx = 0; this._paint();
  }
  setLang(lang) { this.set(this.hymn, lang); }
  /* Page-move effects: when the verse buttons or auto read advance the hymn,
     the change animates in a chosen style instead of snapping. The new page
     is painted once into a buffer; the old frame is snapshotted, then the
     two are blended per style. Instant = plain repaint. */
  _captureSnap() {
    const s = this._snap || (this._snap = document.createElement('canvas'));
    if (s.width !== this.canvas.width || s.height !== this.canvas.height) { s.width = this.canvas.width; s.height = this.canvas.height; }
    const sg = s.getContext('2d');
    sg.clearRect(0, 0, s.width, s.height);
    sg.drawImage(this.canvas, 0, 0);
    return s;
  }
  _pageFx() {
    const fx = this.st && this.st.pageFx != null ? this.st.pageFx : 'fade';
    return fx && fx !== 'none' ? fx : null;
  }
  _runFx(fx, snap) {
    if (this._fxRaf) cancelAnimationFrame(this._fxRaf);
    const g = this.g, W = this.canvas.width, H = this.canvas.height;
    const buf = this._buf || (this._buf = document.createElement('canvas'));
    if (buf.width !== W || buf.height !== H) { buf.width = W; buf.height = H; }
    const bg = buf.getContext('2d');
    bg.clearRect(0, 0, W, H);
    this._paint(bg);   /* the new page, painted once */
    const dur = Math.max(150, Math.min(2000, Number(this.st.pageFxMs) || 450));
    try { window.ROMNIFLUX_FX_UNTIL = performance.now() + dur + 60; } catch (e) {}
    const t0 = performance.now();
    const anim = (now) => {
      const t = Math.min(1, (now - t0) / dur);
      g.clearRect(0, 0, W, H);
      if (fx === 'fade') {
        g.globalAlpha = 1; g.drawImage(buf, 0, 0);
        g.globalAlpha = 1 - t; g.drawImage(snap, 0, 0); g.globalAlpha = 1;
      } else if (fx === 'slide-up') {
        g.drawImage(buf, 0, 0);
        g.drawImage(snap, 0, H * t);
      } else if (fx === 'slide-down') {
        g.drawImage(buf, 0, 0);
        g.drawImage(snap, 0, -H * (1 - t));
      } else if (fx === 'slide-left') {
        g.drawImage(buf, 0, 0);
        g.drawImage(snap, -W * t, 0);
      } else if (fx === 'wipe') {
        g.drawImage(buf, 0, 0);
        g.save(); g.beginPath(); g.rect(0, 0, W * (1 - t), H); g.clip();
        g.drawImage(snap, 0, 0); g.restore();
      } else { /* zoom: the new page grows in over the old */
        g.drawImage(snap, 0, 0);
        const s = 0.55 + 0.45 * t;
        g.save(); g.globalAlpha = t;
        g.translate(W / 2, H / 2); g.scale(s, s); g.translate(-W / 2, -H / 2);
        g.drawImage(buf, 0, 0); g.restore();
      }
      if (t < 1) this._fxRaf = requestAnimationFrame(anim);
      else { this._fxRaf = null; g.clearRect(0, 0, W, H); this._paint(); }
    };
    this._fxRaf = requestAnimationFrame(anim);
  }
  step(d) {
    if (!this.pages.length) return;
    const fx = this._pageFx();
    const snap = fx ? this._captureSnap() : null;
    if (this.st.subtitle) {
      /* Bars mode: the Verse buttons walk the verse line by line and roll
         from verse to verse, karaoke style. */
      const sd = this._subData(this.pageIdx);
      if (sd.total) {
        const li = (this.lineIdx || 0) + d;
        if (li >= sd.total) { this.pageIdx = (this.pageIdx + 1) % this.pages.length; this.lineIdx = 0; }
        else if (li < 0) {
          const prev = (this.pageIdx - 1 + this.pages.length) % this.pages.length;
          this.pageIdx = prev;
          this.lineIdx = Math.max(0, this._subData(prev).total - (this.st.subLines || 2));
        } else this.lineIdx = li;
        if (fx && snap) { this._runFx(fx, snap); return; }
        this._paint(); return;
      }
    }
    this.pageIdx = (this.pageIdx + d + this.pages.length) % this.pages.length;
    this.lineIdx = 0;
    if (fx && snap) { this._runFx(fx, snap); return; }
    this._paint();
  }
  info() {
    if (this.st.subtitle && this.hymn) {
      const sd = this._subData(this.pageIdx);
      return { n: this.hymn.n, page: (this.lineIdx || 0) + 1, of: Math.max(1, sd.total), sub: sd.label };
    }
    return { n: this.hymn ? this.hymn.n : '', page: this.pageIdx + 1, of: this.pages.length };
  }
  /* Raw lines of one page for the bars mode: Yoruba and English side lists,
     the operator's edits win when present. */
  _subData(idx) {
    const p = this.pages[idx] || {};
    const ov = (this.overrides || {})[idx];
    const clean = arr => (arr || []).map(x => (x || '').trim()).filter(Boolean);
    const yl = clean(ov && ov.y ? ov.y : (p.y ? p.y.t : []));
    const el = clean(ov && ov.e ? ov.e : (p.e ? p.e.t : []));
    const label = p.y ? (p.y.c ? 'Chorus' : p.y.s ? 'Tonic sol-fa' : (p.y.v != null ? `Verse ${p.y.v}` : '')) : (p.e ? 'Verse' : '');
    return { yl, el, total: Math.max(yl.length, el.length), label };
  }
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
    /* bars mode paints the chosen backdrop too: the Background dropdown now
       governs what sits behind the subtitle bars (none = pure float). */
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
  _paint(target) {
    const g = target || this.g, W = this.canvas.width, H = this.canvas.height;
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
    if (this.st.subtitle) { this._paintSub(g, W, H); return; }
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
  /* Subtitle-bars look: rounded see-through bars low on the picture, one hymn
     line per bar, the current window of the verse. English rides under its
     Yoruba line in a slimmer bar when Both is on. */
  _paintSub(g, W, H) {
    const h = this.hymn, sd = this._subData(this.pageIdx);
    if (!sd.total) return;
    const base = Math.round(46 * (this.st.scale || 100) / 100);
    const win = Math.max(1, this.st.subLines || 2);
    const start = this.lineIdx || 0;
    const n = Math.min(win, sd.total - start);
    const sizeY = base, sizeE = Math.max(18, Math.round(base * 0.72));
    const maxW = Math.round(W * 0.84), padX = 30, padY = 11, gap = 9;
    const items = [];
    for (let k = 0; k < n; k++) {
      const i = start + k;
      if (sd.yl[i] != null) items.push({ lines: this._wrap([sd.yl[i]], sizeY, maxW), size: sizeY, color: '#ffffff', strong: true });
      if (sd.el[i] != null) items.push({ lines: this._wrap([sd.el[i]], sizeE, maxW), size: sizeE, color: '#e6e9f6', strong: false });
    }
    /* the hymn number always comes first: a slim gold badge above the bars */
    items.unshift({ lines: [`HYMN ${h.n}`], size: Math.max(15, Math.round(base * 0.5)), color: '#fbbf24', strong: true });
    if (!items.length) return;
    /* bar colour + opacity are operator-settable (Bar colour / Bar opacity) */
    const barCol = (this.st && this.st.barColor) || '#161720';
    const bAlpha = (this.st && this.st.barAlpha != null) ? Math.max(0, Math.min(100, Number(this.st.barAlpha))) / 100 : null;
    const fillFor = strong => bAlpha != null ? this._hexA(barCol, strong ? bAlpha : bAlpha * 0.74) : (strong ? 'rgba(22,23,30,0.68)' : 'rgba(22,23,30,0.5)');
    g.textBaseline = 'middle';
    const heights = items.map(it => it.lines.length * it.size * 1.25 + padY * 2);
    const totalH = heights.reduce((x, yv) => x + yv, 0) + gap * (items.length - 1);
    let y = H - 52 - totalH;
    for (let i = 0; i < items.length; i++) {
      const it = items[i], bh = heights[i];
      g.font = this.fontCss(it.size, it.strong ? 700 : 500);
      let tw = 0; for (const l of it.lines) tw = Math.max(tw, g.measureText(l).width);
      const bw = Math.min(W * 0.9, tw + padX * 2), bx = (W - bw) / 2;
      g.fillStyle = fillFor(it.strong);
      this._rrect(g, bx, y, bw, bh, Math.min(bh / 2, 26));
      g.save();
      g.shadowColor = 'rgba(0,0,0,0.6)'; g.shadowBlur = 6;
      g.fillStyle = it.color; g.textAlign = 'center';
      const lh = it.size * 1.25;
      let ty = y + bh / 2 - (it.lines.length - 1) * lh / 2;
      for (const l of it.lines) { g.fillText(l, W / 2, ty); ty += lh; }
      g.restore();
      g.textAlign = 'left';
      y += bh + gap;
    }
    this.lastPaint = { kind: 'hymn', empty: false, subtitle: true, no: h.n, pageLabel: sd.label };
  }
  _hexA(hex, a) {
    let hpx = String(hex || '').replace('#', '');
    if (hpx.length === 3) hpx = hpx.split('').map(c => c + c).join('');
    const n = parseInt(hpx || '161720', 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  _rrect(g, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, h / 2, w / 2));
    g.beginPath();
    g.moveTo(x + r, y);
    g.arcTo(x + w, y, x + w, y + h, r);
    g.arcTo(x + w, y + h, x, y + h, r);
    g.arcTo(x, y + h, x, y, r);
    g.arcTo(x, y, x + w, y, r);
    g.closePath(); g.fill();
  }
}
