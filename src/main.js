/* ROMNIFLUX v3 — Studio wiring. */
import { Compositor } from './engine/compositor.js';
import { AudioDesk } from './engine/audio-desk.js';
import { Recorder } from './engine/recorder.js';
import { addCamera, addDesktop, addColor, addFile, listCameras } from './engine/media.js';
import { CompanionHub } from './net/companion.js';
import { DisplayFeed } from './net/display.js';

const $ = id => document.getElementById(id);
const studio = {
  comp: null, audio: new AudioDesk(), rec: new Recorder(),
  companions: new CompanionHub(), display: null, sessionCode: null, nextId: 1
};

async function boot() {
  studio.comp = new Compositor($('program-canvas'));
  studio.comp.start();
  studio.display = new DisplayFeed(studio.comp);
  studio.comp.onchange = st => {
    renderSources();
    if (studio.display) studio.display.sendState({ program: st.program, preview: st.preview });
  };
  $('display-start').onclick = () => {
    const url = `${location.origin}${location.pathname.replace(/[^/]*$/, '')}display.html`;
    window.open(url, 'romniflux_display', 'width=1280,height=720');
    studio.display.start(12);
    log('projector feed on');
  };
  studio.companions.onStream = (code, stream, label) => addSourceStream(studio.companions.toSource(code, stream, label));
  studio.companions.onStatus = s => $('companion-status').textContent = s;
  $('companion-url').textContent = `${location.origin}${location.pathname.replace(/[^/]*$/, '')}companion.html`;
  await refreshCameras();
  fillColorPalette();
  meterLoop();
  log('studio ready');
}

function addSourceStream(src) {
  const id = studio.nextId++;
  src.id = id;
  studio.comp.addSource(src);
  if (src.stream) studio.audio.attach(id, src.stream);
  renderSources();
  return id;
}

async function refreshCameras() {
  const cams = await listCameras();
  $('camera-select').innerHTML = cams.map(c => `<option value="${c.deviceId}">${c.label}</option>`).join('');
}

function fillColorPalette() {
  const pal = ['#000000', '#ffffff', '#1e1b4b', '#4c1d95', '#0f766e', '#b91c1c'];
  $('color-palette').innerHTML = pal.map(c =>
    `<button class="swatch" style="background:${c}" data-color="${c}" title="Colour mat ${c}"></button>`).join('');
  $('color-palette').onclick = e => {
    const b = e.target.closest('.swatch'); if (!b) return;
    addSourceStream(addColor(`Mat ${b.dataset.color}`, b.dataset.color));
  };
}

function renderSources() {
  const st = studio.comp.state();
  $('source-list').innerHTML = st.sources.map(s => `
    <div class="source-row ${s.id === st.program ? 'on-program' : ''}" data-id="${s.id}">
      <span class="src-label">${s.label}</span>
      <span class="src-actions">
        <button data-act="pgm" data-id="${s.id}">PGM</button>
        <button data-act="prv" data-id="${s.id}">PRV</button>
        <button data-act="del" data-id="${s.id}">✕</button>
      </span>
      <input type="range" data-gain="1" min="0" max="100" value="100" style="width:70px"/>
      <span class="meter" data-meter="${s.id}"><i></i></span>
    </div>`).join('') || '<div class="muted">No sources yet. Add a camera, colour mat or file.</div>';
}

$('source-list').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  const id = Number(b.dataset.id);
  if (b.dataset.act === 'pgm') studio.comp.setProgram(id);
  if (b.dataset.act === 'prv') studio.comp.setPreview(id);
  if (b.dataset.act === 'del') { studio.audio.detach(id); studio.comp.removeSource(id); renderSources(); }
});

$('add-camera').onclick = async () => { try { addSourceStream(await addCamera($('camera-select').selectedOptions[0]?.label)); } catch (e) { log('camera failed: ' + e.message); } };
$('add-screen').onclick = async () => { try { addSourceStream(await addDesktop()); } catch (e) { log('screen share failed: ' + e.message); } };
$('add-file').onchange = async e => { const f = e.target.files[0]; if (f) { try { addSourceStream(await addFile(f.name, f)); } catch (err) { log('media failed: ' + err.message); } } };

/* Transitions */
document.querySelectorAll('[data-transition]').forEach(b => b.onclick = () => {
  document.querySelectorAll('[data-transition]').forEach(x => x.classList.remove('sel'));
  b.classList.add('sel');
  studio.comp.setTransitionMode(b.dataset.transition, Number($('trans-dur').value));
});
$('trans-dur').oninput = e => studio.comp.setTransitionMode(document.querySelector('[data-transition].sel')?.dataset.transition || 'cut', Number(e.target.value));
$('take-btn').onclick = () => studio.comp.take();
$('tbar').oninput = e => studio.comp.setTbar(1 - Number(e.target.value) / 1000);

/* Audio desk UI */
function meterLoop() {
  setInterval(() => {
    const st = studio.comp.state();
    st.sources.forEach(s => {
      const lv = studio.audio.level(s.id);
      const bar = document.querySelector(`[data-meter="${s.id}"]`);
      if (bar && lv != null) bar.style.width = `${Math.round(lv * 100)}%`;
    });
  }, 150);
}
$('source-list').addEventListener('input', e => {
  const row = e.target.closest('.source-row'); if (!row || e.target.dataset.gain == null) return;
  studio.audio.setGain(Number(row.dataset.id), Number(e.target.value) / 100);
});

/* Companion session */
$('companion-new').onclick = async () => {
  studio.sessionCode = studio.companions.newCode();
  await studio.companions.openSession(studio.sessionCode);
  $('companion-code').textContent = studio.sessionCode;
  drawQr($('companion-qr'), `${$('companion-url').textContent}?code=${studio.sessionCode}`);
};

function drawQr(canvas, text) {
  canvas.style.display = 'inline-block';
  const qr = window.qrcode(0, 'M');
  qr.addData(text); qr.make();
  const n = qr.getModuleCount(), cell = Math.max(1, Math.floor(canvas.width / n));
  const off = Math.floor((canvas.width - cell * n) / 2);
  const g = canvas.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = '#000000';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) g.fillRect(off + c * cell, off + r * cell, cell, cell);
}

/* Recorder */
$('rec-btn').onclick = async () => {
  if (!studio.rec.active) {
    studio.rec.start(studio.comp.captureStream(30), studio.audio.outputStream());
    $('rec-btn').textContent = 'STOP REC'; $('rec-btn').classList.add('rec-on');
    log('recording');
  } else {
    const blob = await studio.rec.stop();
    studio.rec.download(blob);
    $('rec-btn').textContent = 'REC'; $('rec-btn').classList.remove('rec-on');
    log('recording saved');
  }
};

function log(msg) { const el = $('log'); el.textContent = `[${new Date().toLocaleTimeString()}] ${msg}\n` + el.textContent; }

boot();
