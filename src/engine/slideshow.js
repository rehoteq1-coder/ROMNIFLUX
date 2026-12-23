/* ROMNIFLUX v3 — Slides (v85): photo slideshow and other presentations.
   One source that holds a list of photos and paints the current one onto a
   canvas the compositor already knows how to draw, so the show goes on air
   like any camera. Photos paint fit-inside on a dark backdrop. */
export function addSlideshow(label, opts) {
  const c = document.createElement('canvas'); c.width = 1920; c.height = 1080;
  const g = c.getContext('2d');
  const st = { images: [], urls: [], idx: 0, timer: null, onChange: (opts && opts.onChange) || null };

  function paint() {
    g.fillStyle = '#0e1226'; g.fillRect(0, 0, c.width, c.height);
    const img = st.images[st.idx];
    if (!img) {
      g.fillStyle = '#64748b'; g.font = 'bold 64px sans-serif'; g.textAlign = 'center';
      g.fillText('No photo yet', c.width / 2, c.height / 2);
      return;
    }
    const s = Math.min(c.width / img.width, c.height / img.height);
    const w = img.width * s, h = img.height * s;
    g.drawImage(img, (c.width - w) / 2, (c.height - h) / 2, w, h);
  }
  function stopAuto() { if (st.timer) { clearInterval(st.timer); st.timer = null; } }
  function startAuto(sec) {
    stopAuto(); st.seconds = sec;
    if (sec > 0) st.timer = setInterval(() => { if (st.images.length > 1) next(); }, sec * 1000);
  }
  function show(i) { if (!st.images.length) return; st.idx = (i + st.images.length) % st.images.length; paint(); if (st.onChange) st.onChange(); }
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
    api: { addFiles, next, prev, show, remove, startAuto, stopAuto, paint,
           count: () => st.images.length, current: () => st.idx, urls: () => st.urls.slice() }
  };
  return src;
}
