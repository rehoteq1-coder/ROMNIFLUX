/* ROMNIFLUX v3 - Slides (v85; v117 adds change styles): photo slideshow and
   other presentations. One source that holds a list of photos and paints the
   current one onto a canvas the compositor already knows how to draw, so the
   show goes on air like any camera. Photos paint fit-inside on a dark
   backdrop; a style dropdown makes each change fade, slide or zoom instead of
   cutting. */
export function addSlideshow(label, opts) {
  const c = document.createElement('canvas'); c.width = 1920; c.height = 1080;
  const g = c.getContext('2d');
  let saved = 'fade';
  try { saved = localStorage.getItem('romniflux.slidestyle') || 'fade'; } catch (e) {}
  const st = { images: [], urls: [], idx: 0, timer: null, onChange: (opts && opts.onChange) || null,
               style: ['cut', 'fade', 'slide', 'zoom'].indexOf(saved) >= 0 ? saved : 'fade',
               dur: 800, anim: null, tok: 0 };

  function drawImg(img, alpha, dx, scale) {
    g.save(); g.globalAlpha = Math.max(0, Math.min(1, alpha));
    const s = Math.min(c.width / img.width, c.height / img.height) * (scale || 1);
    const w = img.width * s, h = img.height * s;
    g.drawImage(img, (c.width - w) / 2 + dx, (c.height - h) / 2, w, h);
    g.restore();
  }
  function paint() {
    st.anim = null;
    g.fillStyle = '#0e1226'; g.fillRect(0, 0, c.width, c.height);
    const img = st.images[st.idx];
    if (!img) {
      g.fillStyle = '#64748b'; g.font = 'bold 64px sans-serif'; g.textAlign = 'center';
      g.fillText('No photo yet', c.width / 2, c.height / 2);
      return;
    }
    drawImg(img, 1, 0, 1);
  }
  function tick(tok) {
    const a = st.anim;
    if (!a || a.tok !== tok) return;
    const t = Math.min(1, (performance.now() - a.start) / st.dur);
    g.fillStyle = '#0e1226'; g.fillRect(0, 0, c.width, c.height);
    if (st.style === 'slide') {
      drawImg(a.to, 1, c.width * (1 - t), 1);
      if (a.from) drawImg(a.from, 1, -c.width * t, 1);
    } else if (st.style === 'zoom') {
      drawImg(a.to, t, 0, 1 + 0.18 * (1 - t));
    } else {
      drawImg(a.to, t, 0, 1);
      if (a.from) drawImg(a.from, 1 - t, 0, 1);
    }
    if (t >= 1) { st.anim = null; paint(); return; }
    requestAnimationFrame(() => tick(tok));
  }
  function animate(fromIdx, toIdx) {
    if (st.style === 'cut' || !st.images[fromIdx]) { paint(); return; }
    st.tok += 1;
    st.anim = { tok: st.tok, from: st.images[fromIdx], to: st.images[toIdx], start: performance.now() };
    requestAnimationFrame(() => tick(st.tok));
  }
  function stopAuto() { if (st.timer) { clearInterval(st.timer); st.timer = null; } }
  function startAuto(sec) {
    stopAuto(); st.seconds = sec;
    if (sec > 0) st.timer = setInterval(() => { if (st.images.length > 1) next(); }, sec * 1000);
  }
  function setStyle(mode) {
    if (['cut', 'fade', 'slide', 'zoom'].indexOf(mode) < 0) return;
    st.style = mode;
    try { localStorage.setItem('romniflux.slidestyle', mode); } catch (e) {}
  }
  function show(i) {
    if (!st.images.length) return;
    const prev = st.idx;
    st.idx = (i + st.images.length) % st.images.length;
    if (st.idx !== prev) animate(prev, st.idx); else paint();
    if (st.onChange) st.onChange();
  }
  function next() { show(st.idx + 1); }
  function prev() { show(st.idx - 1); }
  function remove(i) {
    if (i < 0 || i >= st.images.length) return;
    try { URL.revokeObjectURL(st.urls[i]); } catch (e) {}
    st.images.splice(i, 1); st.urls.splice(i, 1);
    if (st.idx >= st.images.length) st.idx = Math.max(0, st.images.length - 1);
    paint(); if (st.onChange) st.onChange();
  }
  function addFiles(files) {
    const list = [...files];
    if (!list.length) return Promise.resolve(0);
    return new Promise((res) => {
      let left = list.length;
      for (const f of list) {
        const img = new Image(); const url = URL.createObjectURL(f);
        const done = () => { if (--left === 0) { paint(); res(st.images.length); } };
        img.onload = () => { st.images.push(img); st.urls.push(url); done(); };
        img.onerror = done;
        img.src = url;
      }
    });
  }
  paint();
  const src = {
    label: label || 'Slideshow', type: 'slideshow', el: c, stream: null,
    api: { addFiles, next, prev, show, remove, startAuto, stopAuto, paint, setStyle,
           style: () => st.style,
           count: () => st.images.length, current: () => st.idx, urls: () => st.urls.slice() }
  };
  return src;
}
