/* ROMNIFLUX v3 — Special message board
   A typed announcement as a canvas source: the same deep-purple brand screen as
   the hymn and bible boards. The operator types the message in the studio, it
   lands as a source that can be TAKEn onto the program (and so onto the
   projector and the stream), and editing the text updates it live.
   Text style follows the same font / size / alignment controls. */

export class MessageBoard {
  constructor(canvas) {
    canvas.width = 1280; canvas.height = 720;
    this.canvas = canvas;
    this.g = canvas.getContext('2d');
    this.text = '';
    this.st = { font: 'Segoe UI', scale: 100, align: 'center' };
    this._paint();
  }
  style(o) { this.st = Object.assign(this.st, o || {}); this._paint(); }
  fontCss(size, weight) { return `${weight || 600} ${size}px '${this.st.font}', sans-serif`; }
  set(text) { this.text = String(text || ''); this._paint(); }

  _wrap(lines, size, maxW) {
    this.g.font = this.fontCss(size);
    const out = [];
    for (let l of lines) {
      l = String(l).trim();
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
  _paint() {
    const g = this.g, W = this.canvas.width, H = this.canvas.height;
    const bg = g.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#4C1D95'); bg.addColorStop(0.55, '#251266'); bg.addColorStop(1, '#1E1B4B');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    g.fillStyle = 'rgba(255,255,255,0.04)'; g.fillRect(0, 0, W, 4);
    g.textBaseline = 'top';
    const pad = 70;
    // header + footer chrome
    g.fillStyle = '#00d4ff'; g.font = this.fontCss(26, 800);
    g.textAlign = 'left'; g.fillText('SPECIAL MESSAGE', pad, 44);
    g.fillStyle = 'rgba(0,212,255,0.35)'; g.fillRect(pad, 92, W - pad * 2, 2);
    g.fillStyle = 'rgba(255,255,255,0.35)'; g.font = this.fontCss(18, 700);
    g.textAlign = 'right'; g.fillText('ROMNIFLUX', W - pad, H - 56); g.textAlign = 'left';
    const bodyTop = 130, bodyBot = H - 90;
    const bodyH = bodyBot - bodyTop;
    if (!String(this.text).trim()) {
      g.fillStyle = '#9ba3bc'; g.font = this.fontCss(30);
      g.textAlign = 'center';
      g.fillText('Type the message in the Special message panel', W / 2, H / 2 - 20);
      g.textAlign = 'left';
      return;
    }
    const lines = String(this.text).split('\n');
    const maxW = W - pad * 2;
    const sc = (this.st.scale || 100) / 100;
    const fit = this._fit(lines, maxW, bodyH, 22, 62);
    let size = Math.round(fit * sc);
    if (size !== fit) {
      const hgt = this._wrap(lines, size, maxW).length * size * 1.42;
      if (hgt > bodyH) size = fit;   // never let a big size spill off the screen
    }
    const wrapped = this._wrap(lines, size, maxW);
    const al = this.st.align || 'center';
    g.textAlign = al;
    const bx = al === 'center' ? W / 2 : (al === 'right' ? W - pad : pad);
    const hgt = wrapped.length * size * 1.42;
    let y = bodyTop + Math.max(0, (bodyH - hgt) / 2);   // vertical centring
    g.fillStyle = '#ffffff'; g.font = this.fontCss(size);
    for (const l of wrapped) { g.fillText(l, bx, y); y += size * 1.42; }
    g.textAlign = 'left';
  }
}
