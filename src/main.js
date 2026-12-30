/* ROMNIFLUX v3 — Studio wiring. */
import { Compositor } from './engine/compositor.js?v=18';
import { CaptionDesk } from './engine/captions.js?v=7';
import { PtzDesk } from './engine/ptz.js?v=1';
import { AutoFrame } from './engine/autoframe.js?v=1';
import { AudioDesk } from './engine/audio-desk.js?v=2';
import { Recorder } from './engine/recorder.js?v=2';
import { aiRun } from './engine/operator.js?v=3';
import { PewBeam, parseRef } from './engine/pewbeam.js?v=1';
import { addCamera, addDesktop, addColor, addFile, listCameras, addLineIn, listLineIns } from './engine/media.js?v=2';
import { addSlideshow } from './engine/slideshow.js?v=3';
import { HymnBoard, searchHymns, isReserved, hymnTitle } from './engine/hymnboard.js?v=16';
import { HYMNS } from './hymnbook.js?v=9';
import { BibleBoard, bibleChunkVerses } from './engine/bibleboard.js?v=12';
import { MessageBoard } from './engine/messageboard.js?v=6';
import { CountdownBoard } from './engine/countboard.js?v=2';
import { LowerThirdBoard } from './engine/third.js?v=5';
import { StingerBoard } from './engine/stinger.js?v=1';
import { CompanionHub } from './net/companion.js?v=8';
import { RemoteHub } from './net/remote.js?v=8';
import { DisplayFeed } from './net/display.js?v=7';

/* Served by the studio laptop over the church WiFi (http) = everything local;
   GitHub Pages (https) = pairing goes through the internet. */
const LOCAL_MODE = location.protocol === 'http:';
import { WhipPublisher } from './net/whip.js?v=3';

const $ = id => document.getElementById(id);
/* Build stamp: the SYSTEM LOG prints it on boot, so a machine still running an
   old cached build (the pre-picker stream format) names itself instead of
   silently fighting the new broadcast flow. */
const BUILD = 'Dec 30 2026 7:29 AM WAT · v115 · PewBeam: while captions are listening, a verse the preacher calls out (John chapter 3 verse 16, Romans 8:28) is spotted, the passage is prepared on the Bible board, and it waits for one tap on air, or airs itself if the PewBeam dropdown says so; the AI operator now opens a named hymn by itself (hymn 426 on air works even when no hymn is open yet) and takes verse commands (verse john 3:16 on air) · v114 · the on-air behaviour now works over any picture on program, a running video included, not only live cameras, so the split you set on a board panel also splits beside a playing video · v113 · caption screen tamed: only the current caption block paints on the picture (no more stacked entries flooding it), the translation is capped to about one breath of text, and the interpreter is told to give short natural meaning instead of word-for-word repetition · v112 · on-air behaviour per board: the split and float choice moved onto the hymn, Bible and special message panels, so each reading carries its own on-air choice (below, side by side, float or replace), and the AI operator and the remote desk now follow the choice set on each board · v111 · remote desk churn fix: the tab used to re-pair on a one-second network blip even after the link had recovered, killing the live desk every few seconds; the desk now holds through blips, the studio refuses to kill a live link for a second knock, and a re-pair happens only when the link is truly gone · v110 · phone photo: a Photo button on the camera phone saves a still of the live feed to the phone gallery while streaming, and the pairing links now carry a third network helper so one dead helper cannot leave a link without a public path · v108 · pairing fix: the camera QR and the remote desk QR now carry the pairing code the right way after the page version tag went into the address, so a scan fills the code box instead of leaving it empty · v107 · camera hygiene: the picture ladder now counts live cameras only (a day of old camera codes no longer caps the strength of a fresh set), a camera that is truly gone clears out of the sources panel by itself and its slot waits for the next phone, and the remote desk heals itself quickly after a hotspot blip · v106 · picture quality: cameras now send their best picture (the phone page defaults to 1080p) and the phone link ceiling jumped from 700 kbps to up to 3.5 Mbps, the live stream cap from 2.5 to 4 Mbps, so the output is visibly cleaner · v105 · PC line-in: the sound-desk mixer feed enters the Audio desk as its own channel with fader and mute, riding into the master mix so the recording and the live stream carry it · v103 · AI operator page: type a command and it runs the studio through the same path the remote desk uses (take, cameras, hymn and bible boards, lower third, info ticker, slides, mute, status); nothing airs on its own and voice comes after the crossover · audio desk mixer and slide show hints kept · camera self-reconnect and network guard kept · v101 · audio desk: a real mixer page with channel faders, live meters, mute and a headphones-only solo, and a master strip; the slide show now says when a single photo cannot change; camera self-reconnect: a dropped phone comes back on its own and a stopped camera restarts itself; the link report stops counting a camera that went offline; projector sharpness kept · ROMNIFLUX: projector page now renders at the screen’s real resolution, so hymn boards, text and pictures come out sharp on a projector; animated logo and v98 fixes kept';



try { const bl = document.getElementById('build-line'); if (bl) bl.textContent = BUILD; } catch (e) {}
const studio = {
  comp: null, audio: new AudioDesk(), rec: new Recorder(),
  companions: new CompanionHub({}, { mode: LOCAL_MODE ? 'local' : 'firebase' }), display: null, sessionCode: null, nextId: 1,
  live: null, dests: []
};

/* Any crash lands in the SYSTEM LOG so a misbehaving button can be named. */
window.addEventListener('error', e => log('error: ' + e.message));
window.addEventListener('unhandledrejection', e => log('error: ' + ((e.reason && e.reason.message) || String(e.reason))));

/* localStorage can be blocked in an installed app; never let that kill wiring. */
const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };

async function boot() {
  studio.comp = new Compositor($('program-canvas'));
  studio.comp.previewCanvas = $('preview-canvas');
  studio.comp.start();
  studio.display = new DisplayFeed(studio.comp, null, displayState);
  studio.comp.onchange = st => {
    renderSources();
    refreshHymnPanel(); refreshBiblePanel(); refreshMessagePanel();
  };
  let _deferredInstall = null;
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); _deferredInstall = e; });
  window.addEventListener('appinstalled', () => { const b = $('install-app'); if (b) { b.textContent = 'ROMNIFLUX is installed'; b.disabled = true; } });
  $('install-app').onclick = async () => {
    if (!_deferredInstall) { log('Not installable this way here: use the browser menu (three dots) and choose Install app or Add to Home screen'); return; }
    _deferredInstall.prompt();
    try {
      const c = await _deferredInstall.userChoice;
      if (c && c.outcome === 'accepted') log('ROMNIFLUX installed - it now opens from your start menu or home screen as its own app');
      else log('Install dismissed - the button stays on the Studio page for any time');
    } catch (err) { log('Install did not complete - try the button again'); }
    _deferredInstall = null;
  };
  $('display-start').onclick = async () => {
    const url = `${location.origin}${location.pathname.replace(/[^/]*$/, '')}display.html?v=7`;
    /* Open first (keeps the click's permission), then if a second screen is
       attached in Extend mode, move the projector window straight onto it so
       the church display gets the feed without dragging. Chrome may ask once
       to "manage windows" — allow it and every later open lands itself. */
    let win = window.open(url, 'romniflux_display', 'width=1280,height=720');
    try {
      if (window.getScreenDetails) {
        const sd = await window.getScreenDetails();
        const ext = sd.screens.find(s => !s.isPrimary);
        if (ext && win && !win.closed) {
          try { win.moveTo(ext.left + 4, ext.top + 4); win.resizeTo(ext.width - 8, ext.height - 8); } catch (e) {}
          log('projector window placed on second screen');
        }
      }
    } catch (e) {}
    studio.display.start(24);
    log('projector feed on');
  };
  studio.companions.onStream = (code, stream, label) => {
    const prev = studio.comp.state().sources.find(s => s.sessionCode === code);
    if (prev) { studio.audio.detach(prev.id); studio.comp.removeSource(prev.id); }
    const slot = (studio.slots || []).find(s => s.code === code);
    if (slot) { slotState(slot, 'connected', '#34d399'); toggleSlotBody(slot, false); }
    const nice = slot ? `Camera ${slot.n}` : label;
    addSourceStream(studio.companions.toSource(code, stream, nice, studio.companions.getOrient(code)));
  };
  studio.companions.onError = s => log('companion: ' + s);
  studio.companions.onAudio = code => {
    const src = studio.comp.state().sources.find(s => s.sessionCode === code);
    if (src) studio.audio.attach(src.id, studio.companions.peers.get(code).mix);
    if (src && studio.audio.channels && studio.audio.channels.size >= 2 && !window.__ROMNIFLUX_ECHO_HINT) {
      window.__ROMNIFLUX_ECHO_HINT = true;
      log(studio.audio.channels.size + ' live audio feeds at once - if you hear echo, mute the feeds you do not need with the M button');
    }
  };
  /* Link health: turn the squeeze story into numbers the operator can act on. */
  const linkHealth = new Map();
  studio.companions.onFreeze = (code, frozen) => {
    const src = studio.comp.state().sources.find(s => s.sessionCode === code);
    if (src) studio.comp.setFreeze(src.id, frozen);
    const slot = (studio.slots || []).find(s => s.code === code);
    const name = slot ? `camera ${slot.n}` : `camera ${code}`;
    log(frozen ? `${name}: signal squeeze - holding last frame` : `${name}: signal recovered`);
    if (!linkHealth.has(code)) linkHealth.set(code, { started: null, events: [] });
    const st = linkHealth.get(code);
    if (frozen) st.started = Date.now();
    else if (st.started) { st.events.push({ t: Date.now(), ms: Date.now() - st.started }); st.started = null; }
  };
  /* v107: a camera that is truly gone leaves the sources panel on its own;
     the slot goes back to waiting and the phone rejoin brings it in fresh. */
  studio.companions.onGone = (code) => {
    const st = studio.comp.state();
    const src = st.sources.find(s => s.sessionCode === code);
    const wasOn = src && (st.program === src.id || st.preview === src.id);
    if (src) { studio.audio.detach(src.id); studio.comp.removeSource(src.id); }
    const slot = (studio.slots || []).find(s => s.code === code);
    if (slot) { slotState(slot, 'waiting'); toggleSlotBody(slot, true); }
    const name = slot ? `camera ${slot.n}` : `camera ${code}`;
    log(wasOn ? `${name}: left the link and was on air - the program slot is open now, take another camera`
              : `${name}: left the link - its slot is free for the next phone`);
  };
  /* Every 5 minutes, print how the camera links really behaved over the
     last 10: how many squeezes each camera rode through and the longest. */
  setInterval(() => {
    const now = Date.now(); const parts = [];
    linkHealth.forEach((st, code) => {
      /* v100: a camera that left the link is offline, not squeezing forever;
         drop its stale counter so the report shows the truth. */
      if (!studio.companions.peers.has(code)) { linkHealth.delete(code); return; }
      st.events = st.events.filter(e => now - e.t <= 10 * 60 * 1000);
      let n = st.events.length, longest = st.events.reduce((m, e) => Math.max(m, e.ms), 0);
      if (st.started) { n++; longest = Math.max(longest, now - st.started); }
      if (!n) return;
      const slot = (studio.slots || []).find(sl => sl.code === code);
      const nm = slot ? `camera ${slot.n}` : `camera ${code}`;
      parts.push(`${nm}: ${n} squeeze${n > 1 ? 's' : ''}${longest ? `, longest ${(longest / 1000).toFixed(1)}s` : ''}`);
    });
    if (parts.length) log(`link health, last 10 min: ${parts.join(' | ')}`);
  }, 5 * 60 * 1000);
  studio.companions.onStatus = s => {
    $('companion-status').textContent = s;
    const m = s.match(/camera (\S+): (lost|failed)/);
    if (m) { const slot = (studio.slots || []).find(x => x.code === m[1]); if (slot) { slotState(slot, 'waiting'); toggleSlotBody(slot, true); } }
  };
  (async () => {
    let url = `${location.origin}${location.pathname.replace(/[^/]*$/, '')}companion.html?v=7`;
    if (LOCAL_MODE) {
      try {
        const j = await (await fetch('/lanips')).json();
        if (j.ips && j.ips.length) url = `https://${j.ips[0]}:8443/companion.html?v=7`;   // phones need https for the camera
      } catch (e) {}
    }
    $('companion-url').textContent = url;
  })();
  /* the remote desk QR points the tab at this same app */
  (async () => {
    let rurl = `${location.origin}${location.pathname.replace(/[^/]*$/, '')}remote.html`;
    if (LOCAL_MODE) {
      try {
        const j = await (await fetch('/lanips')).json();
        if (j.ips && j.ips.length) rurl = `https://${j.ips[0]}:8443/remote.html`;
      } catch (e) {}
    }
    $('remote-url').textContent = rurl;
  })();
  await refreshCameras();
  fillColorPalette();
  refreshLineIns();
  meterLoop();
  applySeason();
  restoreLocks();
  log(`studio ready · build ${BUILD} · format ${LOCAL_MODE ? 'local' : 'web'}`);
}
boot().catch(e => log('startup failed: ' + e.message));

function addSourceStream(src) {
  const id = studio.nextId++;
  src.id = id;
  studio.comp.addSource(src);
  if (src.stream && src.stream.getAudioTracks && src.stream.getAudioTracks().length) studio.audio.attach(id, src.stream);
  renderSources();
  return id;
}

/* PC line-in (v105): dropdown + add button on the Audio desk. The feed rides
   into the master mix on its own fader, so the recording and the stream carry
   the sound department's line together with the phone mics. */
async function refreshLineIns() {
  try {
    const ins = await listLineIns();
    const sel = $('line-in-select');
    if (!sel) return;
    sel.innerHTML = ins.map(d => `<option value="${d.deviceId}">${d.label}</option>`).join('')
      || '<option value="">no input device found</option>';
  } catch (e) { /* device list can fail before permission; the Add button still works on default */ }
}
async function addPcLineIn() {
  const sel = $('line-in-select');
  const id = sel ? sel.value : '';
  if (!id) { log('PC line-in: no audio input device found on this PC'); return; }
  try {
    const src = await addLineIn('PC line-in', id);
    addSourceStream(src);
    log('PC line-in added: it rides into the master mix on its own fader in the Audio desk');
    refreshLineIns(); /* device labels only appear once the browser granted access */
  } catch (e) {
    log('PC line-in: could not open the input (' + ((e && e.name) || '') + ') - allow microphone access and check the jack');
  }
}
$('line-in-add').onclick = addPcLineIn;
try { navigator.mediaDevices.addEventListener('devicechange', refreshLineIns); } catch (e) {}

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

/* Text style (font, size, alignment) shared by the hymn, bible and message
   boards; each kind keeps its own setting and it survives a reload. */
function boardStyle(kind) {
  const d = { font: 'Segoe UI', scale: 100, align: kind === 'message' ? 'center' : 'left' };
  try { return Object.assign(d, JSON.parse(lsGet('rx_style_' + kind) || '{}')); } catch (e) { return d; }
}
function applyStyle(kind, patch) {
  const st = Object.assign(boardStyle(kind), patch || {});
  lsSet('rx_style_' + kind, JSON.stringify(st));
  const map = kind === 'hymn' ? studio.hymnBoards : kind === 'bible' ? studio.bibleBoards : studio.messageBoards;
  for (const e of map.values()) e.board.style(st);
  return st;
}
function wireStyle(kind, fontId, sizeId, valId, attr, panelId) {
  const sel = $(fontId), rng = $(sizeId), val = $(valId);
  const st = boardStyle(kind);
  sel.value = st.font; rng.value = st.scale; val.textContent = st.scale;
  const btns = [...document.querySelectorAll('#' + panelId + ' [data-' + attr + 'align]')];
  const mark = a => btns.forEach(b => b.classList.toggle('sel', b.dataset[attr + 'align'] === a));
  mark(st.align);
  btns.forEach(b => b.onclick = () => mark(applyStyle(kind, { align: b.dataset[attr + 'align'] }).align));
  sel.onchange = () => { applyStyle(kind, { font: sel.value }); refreshCanvasFonts(sel.value); };
  rng.oninput = () => { val.textContent = rng.value; applyStyle(kind, { scale: Number(rng.value) }); };
}

/* Board background (colour / transparency) shared wiring, like wireStyle. */
function wireBoardBg(kind, selId, colId, rngId, valId) {
  const sel = $(selId), col = $(colId), rng = $(rngId), val = $(valId);
  const st = boardStyle(kind);
  const mode = st.bg === 'none' ? 'none' : st.bg === 'faded' ? 'faded' : (st.bg && st.bg !== 'brand' ? 'solid' : 'brand');
  sel.value = mode;
  col.value = (st.bg && st.bg !== 'brand' && st.bg !== 'none') ? st.bg : (st.bgColor || '#1e1b4b');
  rng.value = st.bgAlpha != null ? st.bgAlpha : 100; val.textContent = rng.value;
  const apply = () => {
    const patch = { bgColor: col.value, bgAlpha: Number(rng.value) };
    patch.bg = sel.value === 'brand' ? 'brand' : sel.value === 'none' ? 'none' : sel.value === 'faded' ? 'faded' : col.value;
    val.textContent = rng.value;
    applyStyle(kind, patch);
  };
  sel.onchange = apply; col.oninput = apply; rng.oninput = apply;
}

function renderSources() {
  const st = studio.comp.state();
  $('source-list').innerHTML = st.sources.map(s => `
    <div class="source-row ${s.id === st.program ? 'on-program' : ''} ${s.id === st.overlay ? 'on-overlay' : ''}" data-id="${s.id}">
      <canvas class="src-thumb" width="96" height="54" data-thumb="${s.id}"></canvas>
      <span class="src-label">${s.label}</span>
      <span class="src-actions">
        ${(s.type === 'camera' || s.type === 'companion' || s.type === 'media' || s.type === 'file' || s.type === 'slideshow') ? `<select data-frame="${s.id}" title="How the picture fills the screen"><option value="fill"${(s.fill || (s.type === 'camera' || s.type === 'companion' ? 'fill' : 'fit')) === 'fill' ? ' selected' : ''}>Fill screen</option><option value="fit"${(s.fill || (s.type === 'camera' || s.type === 'companion' ? 'fill' : 'fit')) === 'fit' ? ' selected' : ''}>Fit inside</option><option value="stretch"${s.fill === 'stretch' ? ' selected' : ''}>Stretch</option></select><select data-zoom="${s.id}" title="Zoom in on the picture (digital zoom)"><option value="1">1&times;</option><option value="1.2">1.2&times;</option><option value="1.5">1.5&times;</option><option value="2">2&times;</option><option value="3">3&times;</option></select>` : ''}
        <button data-act="pgm" data-id="${s.id}">PGM</button>
        <button data-act="prv" data-id="${s.id}">PRV</button>
        <button data-act="over" data-id="${s.id}" title="Float this source over the program picture">OVER</button>
        ${s.type === 'companion' ? `<button data-act="rot" data-id="${s.id}" title="Turn the phone picture upright">ROT</button>` : ''}
        ${(s.type === 'file' || s.type === 'media') ? `<button data-act="pause" data-id="${s.id}" title="Freeze or resume this video">${(studio.comp.sources.get(s.id) && studio.comp.sources.get(s.id).el && studio.comp.sources.get(s.id).el.paused) ? 'PLAY' : 'PAUSE'}</button><button data-act="rot" data-id="${s.id}" title="Turn the picture upright when it sits wrong on the program">ROT</button>` : ''}
        ${s.type === 'slideshow' ? `<button data-act="rot" data-id="${s.id}" title="Turn the picture upright">ROT</button>` : ''}
        <button data-act="mute" data-id="${s.id}" class="${studio.audio.isMuted(s.id) ? 'muted-on' : ''}" title="Mute this source">M</button>
        <button data-act="del" data-id="${s.id}">✕</button>
      </span>
      <input type="range" data-gain="1" min="0" max="100" value="${Math.round(((studio.audio.volOf && studio.audio.volOf(s.id)) || 1) * 100)}" style="width:70px"/>
      <span class="meter" data-meter="${s.id}"><b data-peak="${s.id}"></b><i></i></span>
    </div>`).join('') || '<div class="muted">No sources yet. Add a camera, colour mat or file.</div>';
  document.querySelectorAll('#source-list select[data-zoom]').forEach(sel => {
    const s = st.sources.find(x => x.id === Number(sel.dataset.zoom));
    if (s && s.zoom > 1) sel.value = String(s.zoom);
  });
  document.querySelectorAll('#source-list select[data-frame]').forEach(sel => {
    const s = st.sources.find(x => x.id === Number(sel.dataset.frame));
    if (s && s.fill) sel.value = s.fill;
  });
  renderMultiview(st);
  afRender();
}

/* Multiview strip: every connected source as a live tile under the preview. */
function renderMultiview(st) {
  const box = $('multiview'); if (!box) return;
  box.innerHTML = st.sources.map(s => `
    <div class="mv-tile ${s.id === st.program ? 'on-program' : ''} ${s.id === st.preview ? 'on-preview' : ''}" data-mv="${s.id}" title="Tap to send to program">
      <canvas width="160" height="90" data-thumb="${s.id}"></canvas>
      ${s.id === st.program ? '<span class="mv-badge" style="color:#f87171">PGM</span>' : (s.id === st.preview ? '<span class="mv-badge" style="color:#67e8f9">PVW</span>' : '')}
      <span class="mv-name">${s.label}</span>
    </div>`).join('') || '<div class="muted" style="font-size:12px;">Connect a camera, file or board and it shows here.</div>';
}
/* One camera mode: when the operator sends a board (hymn, Bible, message,
   countdown, lower third, stinger) to program while a live camera sits on
   program, float the board OVER the camera instead of cutting the camera
   away. The classic full-screen cut stays available via the dropdown. */
const BOARD_TYPES = ['hymn', 'bible', 'message', 'countdown', 'lowerthird', 'stinger'];
const OVER_MODE_KEY = 'romniflux.overmode';
function boardOverMode() { try { return lsGet(OVER_MODE_KEY) || 'float'; } catch (e) { return 'float'; } }
/* Split view (v78): the reading shares the screen with the live picture,
   side by side or stacked, then the full picture returns on its own. */
const SPLIT_KEY = 'romniflux.split';
const SPLIT_RETURN_KEY = 'romniflux.splitreturn';
function splitLayout() {
  let v = 'v-right';
  try { v = lsGet(SPLIT_KEY) || 'v-right'; } catch (e) {}
  const p = String(v).split('-');
  return { dir: p[0] === 'h' ? 'h' : 'v', side: ['left', 'right', 'above', 'below'].includes(p[1]) ? p[1] : 'right' };
}
function splitReturnSecs() { let v = 0; try { v = Number(lsGet(SPLIT_RETURN_KEY)); } catch (e) {} return isFinite(v) && v > 0 ? v : 0; }
let splitTimer = null;
function armSplitReturn() {
  clearTimeout(splitTimer);
  const secs = splitReturnSecs();
  if (!secs) return;
  splitTimer = setTimeout(() => {
    if (studio.comp.overlay != null) { studio.comp.setOverlay(null); renderSources(); log('split view: reading done, full picture back'); }
  }, secs * 1000);
}
const ONAIR_KEY = 'romniflux.onair.';
const ONAIR_MODES = ['float', 'replace', 'v-right', 'v-left', 'h-below', 'h-above'];
function onAirModeFor(type) {
  let v = '';
  try { v = String(lsGet(ONAIR_KEY + type) || ''); } catch (e) {}
  if (ONAIR_MODES.includes(v)) return v;
  const g = boardOverMode();
  if (g === 'split') { const s = splitLayout(); return s.dir + '-' + s.side; }
  if (g === 'cut') return 'replace';
  return 'float';
}
function splitFromMode(mode) {
  const p = String(mode).split('-');
  return { dir: p[0] === 'h' ? 'h' : 'v', side: ['left', 'right', 'above', 'below'].includes(p[1]) ? p[1] : 'right' };
}
function picOnProgram() {
  const pg = studio.comp.sources.get(studio.comp.program);
  return !!pg && ['camera', 'companion', 'desktop', 'color', 'file', 'media', 'slideshow'].includes(pg.type);
}
function applyBoardOnAir(id, src, mode, fresh) {
  if (mode === 'replace') {
    studio.comp.setOverlay(null);
    studio.comp.setProgram(id); studio.comp.setSplit(null);
    renderSources();
    if (fresh) log((src.label || 'board') + ' on air: replaces the picture');
    return;
  }
  if (mode === 'float') {
    studio.comp.setOverlay(id); studio.comp.setSplit(null); renderSources();
    if (fresh) log('one camera: ' + (src.label || 'board') + ' floated over the camera');
    return;
  }
  studio.comp.setOverlay(id);
  studio.comp.setSplit(splitFromMode(mode));
  renderSources();
  if (fresh) {
    const names = { 'v-right': 'to the right of the picture', 'v-left': 'to the left of the picture', 'h-below': 'below the picture', 'h-above': 'above the picture' };
    log('split view: ' + (src.label || 'board') + ' ' + (names[mode] || 'shares the screen') + (splitReturnSecs() ? ', full picture back in ' + splitReturnSecs() + 's' : ''));
    armSplitReturn();
  }
}
function takeToProgram(id) {
  const src = studio.comp.sources.get(id);
  const camUp = picOnProgram();
  if (src && BOARD_TYPES.includes(src.type) && camUp && studio.comp.overlay !== id) {
    applyBoardOnAir(id, src, onAirModeFor(src.type), true);
    return;
  }
  studio.comp.setProgram(id); studio.comp.setSplit(null);
  log('program: ' + (studio.comp.sources.get(id)?.label || id));
}
$('board-over-mode').onchange = () => { try { lsSet(OVER_MODE_KEY, $('board-over-mode').value); } catch (e) {} log($('board-over-mode').value === 'float' ? 'one camera mode: boards float over the camera' : ($('board-over-mode').value === 'split' ? 'one camera mode: split view, the picture and the board share the screen' : 'boards replace the picture')); };
$('split-layout').onchange = () => { try { lsSet(SPLIT_KEY, $('split-layout').value); } catch (e) {} if (studio.comp.overlay != null && boardOverMode() === 'split') studio.comp.setSplit(splitLayout()); const o = $('split-layout').selectedOptions[0]; log('split layout: ' + String(o ? o.text : '').toLowerCase()); };
$('split-return').onchange = () => { try { lsSet(SPLIT_RETURN_KEY, $('split-return').value); } catch (e) {} const s = splitReturnSecs(); log(s ? 'split auto-return: full picture comes back after ' + s + ' seconds' : 'split auto-return off: the reading stays until you take it off'); if (s && studio.comp.overlay != null && boardOverMode() === 'split') armSplitReturn(); };

const ONAIR_SLOTS = [['onair-hymn', 'hymn'], ['onair-bible', 'bible'], ['onair-message', 'message']];
const ONAIR_OPTS = [['', 'On air: follow the Sources page'], ['float', 'On air: float over the camera'], ['replace', 'On air: replace the picture'], ['v-right', 'On air: split, reading right of the picture'], ['v-left', 'On air: split, reading left of the picture'], ['h-below', 'On air: split, reading below the picture'], ['h-above', 'On air: split, reading above the picture']];
for (const [selId, btype] of ONAIR_SLOTS) {
  const sel = $(selId); if (!sel) continue;
  sel.innerHTML = ONAIR_OPTS.map(o => '<option value="' + o[0] + '">' + o[1] + '</option>').join('');
  try { sel.value = String(lsGet(ONAIR_KEY + btype) || ''); } catch (e) {}
  sel.onchange = () => {
    try { lsSet(ONAIR_KEY + btype, sel.value); } catch (e) {}
    const opt = sel.selectedOptions[0] ? String(sel.selectedOptions[0].text).replace(/^On air: /, '') : '';
    log((btype === 'hymn' ? 'hymn board' : btype + ' board') + ' on air: ' + (sel.value ? opt.toLowerCase() : 'follows the Sources page'));
    const live = studio.comp.sources.get(studio.comp.overlay || -1);
    if (live && live.type === btype && picOnProgram()) {
      applyBoardOnAir(live.id, live, onAirModeFor(btype), false);
    }
  };
}

$('multiview').addEventListener('click', e => {
  const t = e.target.closest('.mv-tile'); if (!t) return;
  const id = Number(t.dataset.mv); if (!id) return;
  takeToProgram(id);
});
/* Zoom on a camera/phone/media row: digital zoom applied where the picture
   is drawn, so it lands on air no matter what the phone can do. */
$('source-list').addEventListener('change', e => {
  const selF = e.target.closest('select[data-frame]');
  if (selF) { const id = Number(selF.dataset.frame); studio.comp.setFrame(id, selF.value); const s0 = studio.comp.sources.get(id); log('frame: ' + ((s0 && s0.label) || id) + ' now ' + (selF.selectedOptions[0] ? selF.selectedOptions[0].text : selF.value)); return; }
  const sel = e.target.closest('select[data-zoom]'); if (!sel) return;
  const id = Number(sel.dataset.zoom);
  studio.comp.setZoom(id, Number(sel.value));
  if (autoFrame.isEnabled(id)) { autoFrame.toggle(id, false); const s0 = studio.comp.sources.get(id); log('auto-frame off on ' + ((s0 && s0.label) || id) + ': manual zoom takes over'); }
  log('zoom ' + sel.value + 'x: ' + ((studio.comp.sources.get(id) || {}).label || id));
});
$('source-list').addEventListener('click', e => {
  if (!e.target.closest('button')) {          // clicking the row/thumbnail = preview it
    const row = e.target.closest('.source-row');
    if (row) { const id = Number(row.dataset.id); if (id) { studio.comp.setPreview(id); log('preview: ' + (studio.comp.sources.get(id)?.label || id)); } }
    return;
  }
  const b = e.target.closest('button'); if (!b) return;
  const id = Number(b.dataset.id);
  if (b.dataset.act === 'pgm') takeToProgram(id);
  if (b.dataset.act === 'prv') studio.comp.setPreview(id);
  if (b.dataset.act === 'over') { const cur = studio.comp.overlay; studio.comp.setOverlay(cur === id ? null : id); renderSources(); log(cur === id ? 'overlay off' : 'overlay: ' + (studio.comp.sources.get(id)?.label || id)); }
  if (b.dataset.act === 'mute') { const m = !studio.audio.isMuted(id); studio.audio.setMuted(id, m); b.classList.toggle('muted-on', m); log((m ? 'muted: ' : 'unmuted: ') + (studio.comp.sources.get(id)?.label || id)); }
  if (b.dataset.act === 'rot') studio.comp.rotate(id);
  if (b.dataset.act === 'pause') { const en = studio.comp.sources.get(id); const v = en && en.el; if (v && v.tagName === 'VIDEO') { if (v.paused) { v.play(); log('playing: ' + en.label); } else { v.pause(); log('paused: ' + en.label); } renderSources(); } }
  if (b.dataset.act === 'del') { studio.audio.detach(id); studio.comp.removeSource(id); if (studio.countBoards && studio.countBoards.has(id)) { studio.countBoards.get(id).board.stop(); studio.countBoards.delete(id); if (countActiveId === id) countActiveId = [...studio.countBoards.keys()][0] || null; }
    if (studio.thirdBoards && studio.thirdBoards.has(id)) { const tb = studio.thirdBoards.get(id); if (tb && tb.board && tb.board.stop) tb.board.stop(); studio.thirdBoards.delete(id); if (thirdActiveId === id) thirdActiveId = [...studio.thirdBoards.keys()][0] || null; }
    if (studio.stingerBoards && studio.stingerBoards.has(id)) { studio.stingerBoards.get(id).board.stop(); studio.stingerBoards.delete(id); if (stingerActiveId === id) stingerActiveId = [...studio.stingerBoards.keys()][0] || null; }
    studio.hymnBoards.delete(id); studio.bibleBoards.delete(id); studio.messageBoards.delete(id); renderSources(); refreshHymnPanel(); refreshMessagePanel(); refreshCountdownPanel(); refreshThirdPanel(); refreshStingerPanel(); }
});

$('add-camera').onclick = async () => { try { addSourceStream(await addCamera($('camera-select').selectedOptions[0]?.label)); } catch (e) { log('camera failed: ' + e.message); } };
$('add-screen').onclick = async () => { try { addSourceStream(await addDesktop()); } catch (e) { log('screen share failed: ' + e.message); } };
$('add-file').onchange = async e => { const f = e.target.files[0]; if (f) { try { addSourceStream(await addFile(f.name, f)); } catch (err) { log('media failed: ' + err.message); } } };

/* chooseFile: opens a working file window even when the app runs as
   administrator, where the built-in dialog silently refuses to appear. In the
   app it goes through the real Windows dialog; in the browser it falls back
   to the normal picker. */
async function chooseFile(psFilter, accept, multiple) {
  if (typeof window.pickFile === 'function') {
    try {
      const raw = await window.pickFile(psFilter);
      const r = typeof raw === 'string' ? JSON.parse(raw) : raw;
      const out = [];
      for (const it of (r && r.files) || []) {
        try {
          const b = await (await fetch(it.url)).blob();
          out.push(new File([b], it.name, { type: b.type || '' }));
        } catch (x) {}
      }
      if (out.length) return out;
      if (r && r.error) log('the file window failed (' + r.error + '), trying the normal picker');
      if (!out.length && r && !r.error) return null;   // dialog closed without a pick
    } catch (e) { log('the file window failed, trying the normal picker'); }
  }
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file'; if (accept) inp.accept = accept; inp.multiple = !!multiple;
    inp.style.display = 'none';
    inp.onchange = () => { const fs = Array.from(inp.files || []); inp.remove(); resolve(fs.length ? fs : null); };
    inp.oncancel = () => { inp.remove(); resolve(null); };
    document.body.appendChild(inp);
    inp.click();
  });
}

$('add-media').onclick = async () => {
  const fs = await chooseFile('Media|*.mp4;*.webm;*.mkv;*.mov;*.mp3;*.wav;*.m4a;*.aac;*.ogg;*.flv|All files|*.*', 'video/*,audio/*', false);
  if (fs && fs[0]) { try { addSourceStream(await addFile(fs[0].name, fs[0])); } catch (err) { log('media failed: ' + err.message); } }
};

/* Slides page (v85): a photo slideshow and other presentations as one source.
   Photos paint onto a canvas the compositor draws like any screen; PREV and
   NEXT move the show, the dropdown auto-advances it, and the source row
   carries Fill, Zoom and ROT like any camera. */
let slides = null;
function ensureSlides() {
  if (slides) return slides;
  slides = addSlideshow('Slideshow', { onChange: () => renderSlides() });
  slides.srcId = addSourceStream(slides);
  return slides;
}
const addSlideFiles = async (files) => {
  if (!files || !files.length) return;
  const n = await ensureSlides().api.addFiles(files);
  renderSlides(); log('photos on the show: ' + n);
  studio.comp.setPreview(slides.srcId);
};
$('slides-add').onclick = async () => {
  const fs = await chooseFile('Photos|*.jpg;*.jpeg;*.png;*.webp;*.gif;*.bmp|All files|*.*', 'image/*', true);
  if (fs) addSlideFiles(fs);
};
$('slides-file').onchange = async (e) => { const files = [...e.target.files]; e.target.value = ''; await addSlideFiles(files); };
function renderSlides() {
  const strip = $('slides-strip'); if (!strip) return;
  if (!slides || !slides.api.count()) { strip.innerHTML = '<div class="muted" style="font-size:11px;">No photos yet. Add photos and they appear here as slide tiles.</div>'; return; }
  const cur = slides.api.current();
  strip.innerHTML = slides.api.urls().map((u, i) => `<span style="position:relative; display:inline-block; margin:0 6px 6px 0;"><img src="${u}" data-slide="${i}" style="width:84px; height:48px; object-fit:cover; border:2px solid ${i === cur ? '#f5c542' : '#1e293b'}; border-radius:4px; cursor:pointer; display:block;" title="Slide ${i + 1}"/><button data-delslide="${i}" title="Remove this photo" style="position:absolute; top:-7px; right:-7px; width:18px; height:18px; padding:0; font-size:10px; line-height:15px; border-radius:50%; background:#7f1d1d; color:#fff; border:1px solid #b91c1c; cursor:pointer;">&times;</button></span>`).join('');
}
$('slides-strip').addEventListener('click', (e) => {
  if (!slides) return;
  const del = e.target.closest('[data-delslide]');
  if (del) { slides.api.remove(Number(del.dataset.delslide)); log('photo removed, ' + slides.api.count() + ' left'); return; }
  const img = e.target.closest('img[data-slide]'); if (!img) return;
  slides.api.show(Number(img.dataset.slide)); renderSlides();
});
$('slides-prev').onclick = () => { if (!slides) return; slides.api.prev(); renderSlides(); };
$('slides-next').onclick = () => { if (!slides) return; slides.api.next(); renderSlides(); };
$('slides-onair').onclick = () => { if (!slides) return; takeToProgram(slides.srcId); };
$('slides-auto').onchange = (e) => { if (!slides) return; slides.api.startAuto(Number(e.target.value)); log('slide show: ' + (Number(e.target.value) ? 'every ' + e.target.value + ' seconds' : 'manual'));
  if (Number(e.target.value) && slides.api.count() < 2) log('slide show: with ' + slides.api.count() + ' photo on the show there is nothing to change yet; add a second photo and it starts moving'); };
renderSlides();

/* Transitions */
$('trans-style').onchange = e => studio.comp.setTransitionMode(e.target.value, Number($('trans-dur').value));
$('trans-style').value = studio.comp.state().transition.mode || 'cut';
$('trans-dur').oninput = e => studio.comp.setTransitionMode($('trans-style').value, Number(e.target.value));
$('take-btn').onclick = () => studio.comp.take();
$('tbar').oninput = e => studio.comp.setTbar(1 - Number(e.target.value) / 1000);

/* Audio desk UI */
function meterLoop() {
  setInterval(() => {
    const st = studio.comp.state();
    st.sources.forEach(s => {
      const lv = studio.audio.level(s.id);
      if (lv == null) return;
      document.querySelectorAll(`[data-meter="${s.id}"]`).forEach(bar => {
        const pk = bar.querySelector('b');
        if (bar.classList.contains('aud-meter')) {
          bar.querySelector('i').style.height = `${100 - Math.round(lv * 100)}%`;
          if (pk) pk.style.top = `${100 - Math.round(studio.audio.peak(s.id) * 100)}%`;
        } else {
          bar.querySelector('i').style.width = `${100 - Math.round(lv * 100)}%`;
          if (pk) pk.style.left = `${Math.round(studio.audio.peak(s.id) * 100)}%`;
        }
      });
    });
    const ml = studio.audio.masterLevel();
    document.querySelectorAll('[data-meter="master"]').forEach(mbar => {
      if (ml == null) return;
      const pk = mbar.querySelector('b');
      if (mbar.classList.contains('aud-meter')) {
        mbar.querySelector('i').style.height = `${100 - Math.round(ml * 100)}%`;
        if (pk) pk.style.top = `${100 - Math.round(studio.audio.masterPeakLevel() * 100)}%`;
      } else {
        mbar.querySelector('i').style.width = `${100 - Math.round(ml * 100)}%`;
        if (pk) pk.style.left = `${Math.round(studio.audio.masterPeakLevel() * 100)}%`;
      }
    });
    const sig = st.sources.map((s) => s.id + ':' + ((studio.audio.volOf && studio.audio.volOf(s.id)) != null ? 1 : 0)).join('|');
    if (sig !== audioSig) { audioSig = sig; if (curPage === 'audio') renderAudioDesk(); }
  }, 150);
  statsLoop();
}

/* Audio desk page (v101): a real mixer, vMix style. Same mix, same desk,
   just laid out the way an operator reads it: one strip per sound source
   with a fader, a live meter, M and S, and a master strip. */
let audioSig = '';
function renderAudioDesk() {
  const el = document.getElementById('audio-strips'); if (!el) return;
  const st = studio.comp.state();
  const rows = st.sources.filter((s) => ['camera', 'companion', 'media', 'file', 'mic', 'screen'].includes(s.type) || (studio.audio.volOf && studio.audio.volOf(s.id) != null));
  el.innerHTML = rows.map((s) => {
    const vol = Math.round(((studio.audio.volOf && studio.audio.volOf(s.id)) || 1) * 100);
    const muted = studio.audio.isMuted(s.id);
    const solo = studio.audio.soloOf && studio.audio.soloOf(s.id);
    return `<div class="aud-strip">
      <span class="aud-name" title="${s.label}">${s.label}</span>
      <div class="aud-meter" data-meter="${s.id}"><i></i><b data-peak="${s.id}"></b></div>
      <input type="range" class="aud-fader" data-afader="${s.id}" min="0" max="100" value="${vol}"/>
      <div class="aud-btns">
        <button data-amute="${s.id}" class="${muted ? 'on' : ''}" title="Mute: takes this channel off air">M</button>
        <button data-asolo="${s.id}" class="${solo ? 'on' : ''}" title="Solo in your speakers only; what goes on air never changes">S</button>
      </div>
    </div>`;
  }).join('') || '<div class="muted" style="font-size:11px;">No sound sources yet. Add a camera, phone or media and they appear here.</div>';
  const mb = document.getElementById('aud-monitor');
  if (mb) mb.textContent = studio.audio.monitorOn ? 'Speakers: on' : 'Speakers: off';
}
(function wireAudioDesk() {
  const panel = document.getElementById('audio-panel'); if (!panel) return;
  panel.addEventListener('click', (e) => {
    const m = e.target.closest('[data-amute]');
    if (m) {
      const id = Number(m.dataset.amute);
      studio.audio.setMuted(id, !studio.audio.isMuted(id));
      const lab = (studio.comp.state().sources.find((x) => x.id === id) || {}).label || 'channel';
      renderAudioDesk(); renderSources();
      log('audio desk: ' + lab + (studio.audio.isMuted(id) ? ' muted, it is off air' : ' unmuted, it is back on'));
      return;
    }
    const so = e.target.closest('[data-asolo]');
    if (so) {
      const id = Number(so.dataset.asolo);
      studio.audio.setSolo(studio.audio.soloOf(id) ? null : id);
      renderAudioDesk();
      log(studio.audio.soloOf(id) ? 'audio desk: solo on - your speakers hear only that channel, on air nothing changed' : 'audio desk: solo off - your speakers hear the full mix again');
      return;
    }
  });
  panel.addEventListener('input', (e) => {
    if (!e.target.dataset || e.target.dataset.afader == null) return;
    const id = Number(e.target.dataset.afader);
    studio.audio.setGain(id, Number(e.target.value) / 100);
    const row = document.querySelector(`#source-list .source-row[data-id="${id}"] input[data-gain]`);
    if (row) row.value = e.target.value;
  });
  const mf = document.getElementById('aud-master-fader');
  if (mf) mf.addEventListener('input', () => {
    studio.audio.setMaster(Number(mf.value) / 100);
    const mv = document.getElementById('master-v'); if (mv) mv.textContent = mf.value;
    const sf = document.getElementById('master-fader'); if (sf) sf.value = mf.value;
  });
  const mon = document.getElementById('aud-monitor');
  if (mon) mon.addEventListener('click', () => {
    const on = !studio.audio.monitorOn;
    studio.audio.setMonitor(on);
    try { lsSet(MONITOR_KEY, JSON.stringify({ on })); } catch (err) {}
    const dd = document.getElementById('monitor-mode'); if (dd) dd.value = on ? 'on' : 'off';
    mon.textContent = on ? 'Speakers: on' : 'Speakers: off';
    log(on ? 'speaker monitor on - use headphones while a microphone is live' : 'speaker monitor off - the laptop stays silent, the stream keeps its audio');
  });
})();

/* Graphs: program fps and outgoing send rate, one sample a second, 90 s of history */
const statsSamples = [];
let statsLast = null;
function statsLoop() {
  statsLast = { frames: studio.comp.frames, bytes: 0, t: performance.now() };
  setInterval(async () => {
    if (statsLast == null) return;
    const now = performance.now();
    const dt = (now - statsLast.t) / 1000;
    if (dt <= 0) return;
    let bytes = 0;
    try {
      if (studio.live && studio.live.pc) {
        const rep = await studio.live.pc.getStats();
        rep.forEach(r => { if (r.type === 'outbound-rtp' && r.bytesSent != null) bytes += r.bytesSent; });
      }
    } catch (e) {}
    const fps = Math.max(0, (studio.comp.frames - statsLast.frames) / dt);
    const kbps = Math.max(0, ((bytes - statsLast.bytes) * 8) / dt / 1000);
    statsSamples.push({ fps, kbps }); if (statsSamples.length > 90) statsSamples.shift();
    statsLast = { frames: studio.comp.frames, bytes, t: now };
    drawStats();
  }, 1000);
}
function drawStats() {
  const cv = $('stats-graph'); if (!cv) return;
  const g = cv.getContext('2d'), W = cv.width, H = cv.height;
  g.clearRect(0, 0, W, H);
  const pad = 4;
  const top = (arr) => arr.length ? Math.max(...arr) : 0;
  const fpsMax = Math.max(45, Math.ceil(top(statsSamples.map(s => s.fps)) / 10) * 10);
  const kMax = Math.max(1200, Math.ceil(top(statsSamples.map(s => s.kbps)) * 1.2 / 500) * 500);
  g.strokeStyle = 'rgba(255,255,255,0.08)'; g.lineWidth = 1;
  for (let i = 1; i < 4; i++) { const y = (H - pad * 2) * i / 4 + pad; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
  const line = (key, max, colour) => {
    if (statsSamples.length < 2) return;
    g.strokeStyle = colour; g.lineWidth = 2; g.beginPath();
    statsSamples.forEach((s, i) => {
      const x = pad + (W - pad * 2) * i / (statsSamples.length - 1);
      const y = H - pad - (H - pad * 2) * Math.min(1, s[key] / max);
      if (i) g.lineTo(x, y); else g.moveTo(x, y);
    });
    g.stroke();
  };
  line('fps', fpsMax, '#22d3ee');
  line('kbps', kMax, '#a78bfa');
  const last = statsSamples[statsSamples.length - 1];
  const el = $('stats-line');
  if (el) el.textContent = `fps ${last.fps.toFixed(0)} · send ${last.kbps >= 1000 ? (last.kbps / 1000).toFixed(1) + ' Mbps' : Math.round(last.kbps) + ' kbps'}`;
}
$('source-list').addEventListener('input', e => {
  const row = e.target.closest('.source-row'); if (!row || e.target.dataset.gain == null) return;
  studio.audio.setGain(Number(row.dataset.id), Number(e.target.value) / 100);
});
$('master-fader').oninput = e => { studio.audio.setMaster(Number(e.target.value) / 100); $('master-v').textContent = e.target.value; };
const MONITOR_KEY = 'romniflux.monitor';
if ($('monitor-mode')) $('monitor-mode').addEventListener('change', () => {
  const on = $('monitor-mode').value === 'on';
  studio.audio.setMonitor(on);
  const ab = document.getElementById('aud-monitor'); if (ab) ab.textContent = on ? 'Speakers: on' : 'Speakers: off';
  try { lsSet(MONITOR_KEY, JSON.stringify({ on })); } catch (e) {}
  log(on ? 'speaker monitor on - use headphones while a microphone is live' : 'speaker monitor off - the laptop stays silent, the stream keeps its audio');
});

/* Companion slots: one code (and one QR) per phone camera, up to 4 */
const SLOT_KEY = 'romniflux.slots';
studio.slots = [];
const $slots = $('companion-slots');
function slotUrl(code) { const b = $('companion-url').textContent; return `${b}${b.includes('?') ? '&' : '?'}code=${code}`; }
function addSlotRow(n, code) {
  const row = document.createElement('div');
  row.style.cssText = 'border:1px solid #1e293b; border-radius:8px; padding:8px; margin-top:8px;';
  row.innerHTML = `
    <div data-slothead="${n}" style="display:flex; justify-content:space-between; align-items:center; cursor:pointer;" title="Tap to show or hide the QR code">
      <span style="font-size:12px; color:#7dd3fc; font-weight:700;">CAMERA ${n} <span data-slotstate="${n}" style="color:#94a3b8; font-weight:600;"></span></span>
      <button data-slotbtn="${n}" style="font-size:11px; padding:4px 8px;">New code</button>
    </div>
    <div data-slotbody="${n}">
      <div style="margin-top:4px;"><span class="code-big" data-slotcode="${n}">— — — — — —</span></div>
      <canvas data-slotqr="${n}" width="140" height="140" style="display:none; border-radius:8px; background:#fff; margin-top:6px;"></canvas>
      <div class="muted" style="font-size:11px; margin-top:4px; word-break:break-all;" data-sloturl="${n}"></div>
    </div>`;
  $slots.appendChild(row);
  const s = { n, code: null, row };
  studio.slots.push(s);
  row.querySelector(`[data-slotbtn="${n}"]`).onclick = (e) => { e.stopPropagation(); genSlotCode(s); };
  row.querySelector(`[data-slothead="${n}"]`).onclick = () => toggleSlotBody(s);
  if (code) showSlotCode(s, code);
  return s;
}
function toggleSlotBody(s, force) {
  const body = s.row.querySelector(`[data-slotbody="${s.n}"]`); if (!body) return;
  const show = force == null ? body.style.display === 'none' : force;
  body.style.display = show ? '' : 'none';
}
function slotState(s, text, color) {
  const st = s.row.querySelector(`[data-slotstate="${s.n}"]`);
  if (st) { st.textContent = text ? '· ' + text : ''; st.style.color = color || '#94a3b8'; }
}
async function showSlotCode(s, code, open = false) {
  s.code = code;
  /* the QR body stays folded shut (the tab is enough) unless the operator
     just generated a fresh code to scan; a camera connecting closes it too */
  slotState(s, 'waiting'); toggleSlotBody(s, open);
  s.row.querySelector(`[data-slotcode="${s.n}"]`).textContent = code.split('').join(' ');
  const qr = s.row.querySelector(`[data-slotqr="${s.n}"]`);
  qr.style.display = 'inline-block';
  drawQr(qr, slotUrl(code));
  s.row.querySelector(`[data-sloturl="${s.n}"]`).textContent = slotUrl(code);
  try { lsSet(SLOT_KEY, JSON.stringify(studio.slots.filter(x => x.code).map(x => ({ n: x.n, code: x.code })))); } catch (e) {}
}
async function genSlotCode(s) {
  try {
    const code = studio.companions.newCode();
    await studio.companions.openSession(code);
    await showSlotCode(s, code, true);
    log(`camera slot ${s.n} ready on code ${code}`);
  } catch (e) {
    log('companion pairing failed: ' + e.message);
    $('companion-status').textContent = 'pairing failed: ' + e.message;
  }
}
$('companion-addslot').onclick = () => {
  if (studio.slots.length >= 4) { log('up to 4 camera slots'); return; }
  addSlotRow(studio.slots.length + 1, null);
};
/* restore saved slots so a refresh keeps the codes the phones already joined */
try {
  const saved = JSON.parse(lsGet(SLOT_KEY) || '[]');
  saved.slice(0, 4).forEach(sv => {
    const s = addSlotRow(sv.n, null);
    studio.companions.openSession(sv.code).then(() => showSlotCode(s, sv.code)).catch(() => {});
  });
} catch (e) {}


/* Remote desk (v86): a tab or phone pairs by code and drives the show while
   this PC keeps carrying the mixing and the stream. The remote watches the
   program and preview pictures and sends take, prv, pgm, over, mute, rotate,
   pause and slide moves over one control link. Firebase pairs it, exactly the
   way the camera phones pair. */
studio.remote = new RemoteHub({
  onCmd: applyRemoteCmd,
  onStatus: (t) => log('remote: ' + t),
  onLink: (s) => { const el = $('remote-status'); if (el) el.textContent = s === 'connected' ? 'tab connected' : (s === 'closed' ? 'tab closed' : 'tab: ' + s); }
});
const REMOTE_KEY = 'romniflux.remoteCode';
function remoteUrl(code) { const b = $('remote-url').textContent; return `${b}${b.includes('?') ? '&' : '?'}code=${code}`; }
function drawRemoteDesk(code) {
  $('remote-code').textContent = code.split('').join(' ');
  const qr = $('remote-qr'); qr.style.display = 'inline-block';
  drawQr(qr, remoteUrl(code));
  $('remote-url-line').textContent = remoteUrl(code);
}
async function remoteDeskOpen() {
  try {
    const code = studio.remote.newCode();
    await studio.remote.openSession(code);
    drawRemoteDesk(code);
    lsSet(REMOTE_KEY, code);
    log('remote desk ready on code ' + code);
  } catch (e) {
    log('remote pairing failed: ' + e.message);
    $('remote-status').textContent = 'pairing failed: ' + e.message;
  }
}
async function remoteDeskClose() {
  try { const code = ($('remote-code').textContent || '').split(' ').join(''); if (code && code.length === 6) await studio.remote.closeSession(code); } catch (e) {}
  $('remote-code').textContent = '— — — — — —';
  $('remote-qr').style.display = 'none';
  $('remote-url-line').textContent = '';
  $('remote-status').textContent = '';
  try { localStorage.removeItem(REMOTE_KEY); } catch (e) {}
  log('remote desk closed');
}
$('remote-open').onclick = remoteDeskOpen;
$('remote-close').onclick = remoteDeskClose;
/* restore the saved code so a refresh keeps the tab the operator already joined */
(async () => {
  try {
    const rc = lsGet(REMOTE_KEY);
    if (rc && rc.length === 6) { await studio.remote.openSession(rc); drawRemoteDesk(rc); }
  } catch (e) {}
})();
function applyRemoteCmd(m) {
  const id = m.id;
  if (m.cmd === 'take') { studio.comp.take(); renderSources(); log('TAKE (remote)'); }
  else if (m.cmd === 'prv' && id) { studio.comp.setPreview(id); renderSources(); }
  else if (m.cmd === 'pgm' && id) { takeToProgram(id); log('PGM (remote): ' + (studio.comp.sources.get(id)?.label || id)); }
  else if (m.cmd === 'over' && id) { const cur = studio.comp.overlay; studio.comp.setOverlay(cur === id ? null : id); renderSources(); log(cur === id ? 'overlay off (remote)' : 'overlay (remote): ' + (studio.comp.sources.get(id)?.label || id)); }
  else if (m.cmd === 'mute' && id) { const mm = !studio.audio.isMuted(id); studio.audio.setMuted(id, mm); renderSources(); log((mm ? 'muted (remote): ' : 'unmuted (remote): ') + (studio.comp.sources.get(id)?.label || id)); }
  else if (m.cmd === 'rot' && id) { studio.comp.rotate(id); }
  else if (m.cmd === 'pause' && id) { const en = studio.comp.sources.get(id); const v = en && en.el; if (v && v.tagName === 'VIDEO') { if (v.paused) { v.play(); log('playing (remote): ' + en.label); } else { v.pause(); log('paused (remote): ' + en.label); } renderSources(); } }
  else if (m.cmd === 'slides') { try { if (slides && slides.api) { if (m.dir === 'next') slides.api.next(); else slides.api.prev(); } } catch (e) {} }
}
/* AI operator (v103): text commands drive the studio through the remote desk
   command path, plus the lower third and the info ticker. */
function aiEnv() {
  return {
    apply: (m) => applyRemoteCmd(m),
    sources: () => { try { return [...studio.comp.sources.values()].map((s) => ({ id: s.id, label: s.label, type: s.type })); } catch (e) { return []; } },
    state: () => { try { const st = studio.comp.state(); const nm = (id) => (studio.comp.sources.get(id) || {}).label || ''; return { program: nm(st.program), preview: nm(st.preview) }; } catch (e) { return {}; } },
    lt: (name, title) => { const a = $('lt-name'); const b = $('lt-title'); if (a) a.value = name || ''; if (b) b.value = title || ''; },
    ltShow: () => { const b = $('lt-show'); if (b) b.click(); },
    ltHide: () => { const b = $('lt-hide'); if (b) b.click(); },
    tickerOn: (text) => { const i = $('ticker-text'); if (text) i.value = text; applyTicker(true); },
    tickerOff: () => applyTicker(false),
    isMuted: (id) => { try { return !!studio.audio.isMuted(id); } catch (e) { return null; } },
    verseOnAir: (t) => pewbeamCommand(t),
    openHymn: (n) => operatorOpenHymn(n),
    log: (line) => log(line)
  };
}
$('ai-send').onclick = () => { const v = $('ai-input').value.trim(); if (!v) return; $('ai-input').value = ''; $('ai-reply').textContent = aiRun(v, aiEnv()); };
$('ai-ideas').onchange = (e) => { const v = e.target.value; if (v) { $('ai-input').value = v; e.target.selectedIndex = 0; $('ai-input').focus(); } };
$('ai-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); $('ai-send').click(); } });

/* PewBeam: the preacher calls a verse, the studio catches it while captions
   listen, prepares the passage on the Bible board and waits for one tap (or
   airs itself when the dropdown says so). */
const PEW_KEY = 'romniflux.pewbeam.auto';
const pewbeamItems = [];
function pewbeamAuto() { try { return lsGet(PEW_KEY) === 'air' ? 'air' : 'wait'; } catch (e) { return 'wait'; } }
function renderPewbeam() {
  const box = $('pewbeam-list'); if (!box) return;
  box.innerHTML = pewbeamItems.length ? pewbeamItems.map((r, i) =>
    `<div class="pb-row"><div class="pb-ref">${r.label}</div><div class="pb-tx muted" id="pb-tx-${i}"></div><button class="pb-air" data-i="${i}">Put on air</button></div>`
  ).join('') : '<div class="muted" style="font-size:11px;">Nothing spotted yet.</div>';
  fillPewText();
}
function fillPewText() {
  try {
    if (!bibleData.kjv) return;
    pewbeamItems.forEach((r, i) => {
      const el = $('pb-tx-' + i); if (!el) return;
      const ch = Math.min(r.chap, bibleData.kjv[r.bi].chapters.length - 1);
      const vs = bibleChunkVerses(bibleData.kjv[r.bi], bibleData.yor && bibleData.yor[r.bi], ch, r.from, r.to);
      const tx = vs.map(x => x.e).join(' ');
      el.textContent = tx ? (tx.length > 120 ? tx.slice(0, 117) + '…' : tx) : '';
    });
  } catch (e) { /* the Bible files are not ready yet; previews fill when a verse is spotted */ }
}
function pewbeamSpot(ref) {
  pewbeamItems.unshift(ref); if (pewbeamItems.length > 4) pewbeamItems.length = 4;
  renderPewbeam();
  log('pewbeam: ' + ref.label + ' spotted');
  loadBibles().then(fillPewText).catch(() => {});
  if (pewbeamAuto() === 'air') pewbeamOnAir(ref);
}
async function pewbeamOnAir(ref) {
  try { await loadBibles(); } catch (e) { log('pewbeam: could not load the Bible files, check your internet once'); return; }
  const totalC = bibleData.kjv[ref.bi].chapters.length;
  const chap = Math.min(ref.chap, totalC - 1);
  let from = ref.from, to = ref.to;
  if (from != null) {
    const totalV = bibleData.kjv[ref.bi].chapters[chap].length;
    if (from > totalV) { from = to = null; }
  }
  const existing = studio.bibleBoards.get(bibleActiveId);
  if (existing) {
    existing.bi = ref.bi; existing.chap = chap; existing.from = from; existing.to = to;
    existing.board.setPassage(bibleData.kjv, bibleData.yor, ref.bi, chap, from, to, existing.lang || 'both');
    existing.ref = existing.board.ref;
    refreshBiblePanel();
    takeToProgram(bibleActiveId);
  } else {
    addBibleSource(ref.bi, chap, from, to, 'both', false);
    takeToProgram(bibleActiveId);
  }
  log('pewbeam on air: ' + ref.label);
}
function pewbeamCommand(raw) {
  const ref = parseRef(raw) || pewbeam.last();
  if (!ref) return 'I did not catch a verse in that. Try: verse john 3:16 on air.';
  pewbeamOnAir(ref);
  return ref.label + ' is going on air, following the choice on the Bible board panel';
}
function operatorOpenHymn(n) {
  const h = HYMNS.find(x => String(x.n) === String(n));
  if (!h) return 'I could not find Hymn ' + n + ' in the hymn book.';
  let hit = null;
  for (const [id, e] of studio.hymnBoards) if (e.hymn && String(e.hymn.n) === String(n)) { hit = id; break; }
  const id = hit || addHymnSource(h, 'both', false);
  takeToProgram(id);
  return hit ? 'Hymn ' + n + ' is on air' : 'opened Hymn ' + n + ' and put it on air';
}
$('pewbeam-list').onclick = (e) => {
  const b = e.target.closest('.pb-air'); if (!b) return;
  const r = pewbeamItems[Number(b.dataset.i)]; if (r) pewbeamOnAir(r);
};
$('pewbeam-auto').onchange = (e) => { try { lsSet(PEW_KEY, e.target.value); } catch (err) {} log('pewbeam: ' + (e.target.value === 'air' ? 'spotted verses go on air by themselves' : 'waiting for you before a verse goes on air')); };
try { $('pewbeam-auto').value = pewbeamAuto(); } catch (e) {}
renderPewbeam();

/* state + picture push for the remote desk: one small update every second */
setInterval(() => {
  if (!studio.remote || !studio.remote.connected()) return;
  try {
    const st = studio.comp.state();
    const sources = st.sources.map(s => ({ id: s.id, label: s.label, type: s.type, muted: studio.audio.isMuted(s.id) }));
    studio.remote.send({ kind: 'state', sources, program: st.program, preview: st.preview, pgmJpeg: snapJpeg(studio.comp.canvas), prvJpeg: studio.comp.previewCanvas ? snapJpeg(studio.comp.previewCanvas) : null });
  } catch (e) {}
}, 2000);
function snapJpeg(srcCanvas) {
  const c = document.createElement('canvas'); c.width = 320; c.height = 180;
  const g = c.getContext('2d');
  try { g.drawImage(srcCanvas, 0, 0, 320, 180); } catch (e) { return null; }
  try { return c.toDataURL('image/jpeg', 0.42); } catch (e) { return null; }
}

/* A phone that paired onto a code no camera slot here listens on: surface it
   and adopt it with one click, instead of the phone hanging on "Reaching the
   studio…" forever. */
studio.strayRows = {};
studio.strayDismissed = new Set();
studio.companions.watchStrays((strays) => {
  const live = new Set();
  for (const { code, device } of strays) {
    live.add(code);
    if (studio.strayDismissed.has(code) || studio.strayRows[code]) continue;
    if (studio.slots.some(s => s.code === code)) continue;
    studio.strayRows[code] = buildStrayRow(code, device);
  }
  for (const code of Object.keys(studio.strayRows)) {
    if (!live.has(code)) { studio.strayRows[code].remove(); delete studio.strayRows[code]; }
  }
});

function buildStrayRow(code, device) {
  const wrap = document.createElement('div');
  wrap.style.cssText = 'border:1px dashed #f59e0b; border-radius:8px; padding:8px 10px; margin-top:8px; font-size:12px; display:flex; justify-content:space-between; align-items:center; gap:8px;';
  const label = document.createElement('span');
  label.style.cssText = 'color:#fbbf24;';
  label.textContent = `${device} joined on code ${code}, but no camera slot here is listening on it.`;
  const btns = document.createElement('span');
  btns.style.cssText = 'white-space:nowrap; display:flex; gap:6px;';
  const adopt = document.createElement('button');
  adopt.textContent = 'Adopt it';
  adopt.onclick = async () => {
    if (studio.slots.length >= 4) { log('up to 4 camera slots — clear one first'); return; }
    clearStray(code);
    const s = addSlotRow(studio.slots.length + 1, null);
    try {
      await studio.companions.openSession(code);
      await showSlotCode(s, code);
      log(`adopted phone on code ${code} (camera slot ${s.n})`);
    } catch (e) {
      log('adopt failed: ' + e.message);
      s.row.remove();
      studio.slots = studio.slots.filter((x) => x !== s);
    }
  };
  const dismiss = document.createElement('button');
  dismiss.textContent = 'Dismiss';
  dismiss.onclick = () => clearStray(code);
  btns.append(adopt, dismiss);
  wrap.append(label, btns);
  $slots.appendChild(wrap);
  return wrap;
}
function clearStray(code) {
  studio.strayDismissed.add(code);
  const r = studio.strayRows[code];
  if (r) r.remove();
  delete studio.strayRows[code];
}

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
    studio.comp.onframe = () => studio.rec.tick();
    const ok = studio.rec.start(studio.comp.canvas, studio.audio.outputStream(), 30, () => studio.comp.frames,
      msg => log(msg));
    if (!ok) { log(`recording could not start — ${studio.rec.stats ? studio.rec.stats.error : 'unknown reason'}`); return; }
    $('rec-btn').textContent = 'STOP REC'; $('rec-btn').classList.add('rec-on');
    log(`recording started (${studio.rec.mime}, capture ${studio.rec.manual ? 'manual' : 'auto'})`);
  } else {
    const blob = await studio.rec.stop();
    if (blob && blob.size) {
      studio.rec.download(blob);
      log(`recording saved (${(blob.size / 1048576).toFixed(1)} MB)`);
    } else {
      log(`recording came back EMPTY — ${blob ? blob.diag : 'recorder was not active'}`);
    }
    $('rec-btn').textContent = 'REC'; $('rec-btn').classList.remove('rec-on');
  }
};

function log(msg) { const el = $('log'); el.textContent = `[${new Date().toLocaleTimeString()}] ${msg}\n` + el.textContent; }

/* Title & on-air text */
const OT_KEY = 'romniflux.ot';
function otState() {
  return { title: $('ot-title').value, sub: $('ot-sub').value, mode: $('ot-mode').value, bugPos: $('ot-bugpos').value, live: $('ot-live').checked };
}
function otApply() {
  const s = otState(); const has = s.title.trim() || s.sub.trim() || s.live;
  studio.comp.setText(has ? s : null);
  $('ot-bugpos').style.display = (s.mode === 'bug') ? 'block' : 'none';
  lsSet(OT_KEY, JSON.stringify(s));
}
function otLoad() {
  try {
    const s = JSON.parse(lsGet(OT_KEY) || 'null');
    if (s) {
      $('ot-title').value = s.title || ''; $('ot-sub').value = s.sub || '';
      if (s.mode) $('ot-mode').value = s.mode; $('ot-live').checked = !!s.live;
      if (s.bugPos) $('ot-bugpos').value = s.bugPos;
    }
  } catch (e) {}
}
otLoad();
['ot-title', 'ot-sub'].forEach(id => { $(id).oninput = otApply; });
$('ot-mode').onchange = otApply; $('ot-bugpos').onchange = otApply; $('ot-live').onchange = otApply;
$('ot-toggle').onclick = () => {
  const show = $('ot-toggle').textContent.startsWith('Show');
  if (show) { otApply(); $('ot-toggle').textContent = 'Hide from air'; log('on-air text shown'); }
  else { studio.comp.setText(null); $('ot-toggle').textContent = 'Show on air'; log('on-air text hidden'); }
};

/* Up Next: announces the next item of the service on a gold chip card */
$('upnext-show').onclick = () => {
  if (studio.comp.upnext) {
    studio.comp.setUpNext(null);
    $('upnext-show').textContent = 'Show Up Next';
    log('Up Next hidden');
    return;
  }
  const t = $('upnext-text').value.trim();
  if (!t) { log('Type what is next first'); return; }
  const hold = Number($('upnext-hold').value);
  studio.comp.setUpNext({ text: t, until: hold ? performance.now() + hold : Infinity });
  if (!hold) $('upnext-show').textContent = 'Hide Up Next';
  log(hold ? `Up Next on air for ${hold / 1000}s` : 'Up Next on air until hidden');
};

/* Broadcast: destinations + GO LIVE over the laptop relay */
const DEST_KEY = 'romniflux.destinations', RELAY_KEY = 'romniflux.relayUrl';
function renderDests() {
  try { renderDestsInner(); } catch (e) { try { $('dest-list').innerHTML = '<div class="muted" style="font-size:12px;">Destination list failed to draw (' + (e && e.message ? e.message : e) + ').</div>'; } catch (e2) {} }
}
function renderDestsInner() {
  $('dest-list').innerHTML = studio.dests.map(d => `
    <div class="source-row" data-id="${d.id}">
      <span class="src-label">${d.name}</span>
      <button data-act="del-dest" data-id="${d.id}" title="Remove">✕</button>
    </div>`).join('') || '<div class="muted" style="font-size:12px;">No destinations yet.</div>';
}
/* What the projector page should show. Text boards are described as data
   (lastPaint from the board itself) so the projector page renders text
   locally: verse and message changes reach it instantly, with no video
   latency. Cameras still travel as JPEG frames. */
function displayState() {
  const comp = studio.comp;
  if (!comp) return { mode: 'none' };
  const pgId = comp.program;
  const src = comp.sources.get(pgId);
  const meta = studio.hymnBoards.get(pgId) || studio.bibleBoards.get(pgId) || studio.messageBoards.get(pgId);
  const ticker = tickerState();
  const ls = logoState();
  return {
    mode: !src ? 'none' : (meta && meta.board && meta.board.lastPaint ? 'board' : 'video'),
    board: meta && meta.board ? meta.board.lastPaint : null,
    pgLabel: src && src.label ? String(src.label) : '',
    overlay: comp.text ? { title: comp.text.title || '', sub: comp.text.sub || '', mode: comp.text.mode || 'lower', live: !!comp.text.live } : null,
    ticker: ticker.on ? { on: true, text: ticker.text, speed: ticker.speed, label: ticker.label } : null,
    logo: (ls.on && logoMeta.img) ? { pos: ls.pos, size: ls.size, data: ls.data || null } : null,
    topbar: (newsState().top && newsState().topName) ? { name: newsState().topName, sub: newsState().topSub || '' } : null,
    greet: (newsState().greet && newsState().greetText) ? { text: newsState().greetText } : null,
    site: (newsState().site && newsState().siteText) ? { text: newsState().siteText } : null,
    plate: !!newsState().plate,
    ts: Date.now()
  };
}

/* Info ticker: live scrolling announcements on the program output */
const TICKER_KEY = 'romniflux.ticker';
function tickerState() {
  let s = { text: '', speed: 110, on: false, label: 'INFO' };
  try { s = { ...s, ...(JSON.parse(lsGet(TICKER_KEY) || 'null') || {}) }; } catch (e) {}
  return s;
}
function applyTicker(show) {
  const s = tickerState();
  if (show !== undefined) s.on = show;
  s.text = $('ticker-text').value;
  s.speed = Number($('ticker-speed').value);
  s.label = $('ticker-label') && $('ticker-label').value ? $('ticker-label').value : (s.label || 'INFO');
  try { lsSet(TICKER_KEY, JSON.stringify(s)); } catch (e) {}
  studio.comp.setTicker(s.on ? s : null);
  $('ticker-toggle').textContent = s.on ? 'Hide ticker' : 'Show ticker';
  log(s.on ? `info ticker on (${s.text.split('\n').filter(x => x.trim()).length} items)` : 'info ticker off');
}
$('ticker-text').addEventListener('input', () => { if (tickerState().on) applyTicker(true); });
$('ticker-speed').addEventListener('change', () => { if (tickerState().on) applyTicker(true); });
$('ticker-toggle').onclick = () => applyTicker(!tickerState().on);

/* Channel bars (news style): the stacked broadcast dress around the ticker —
   top channel bar, name-plate style, greetings strip, website bar. */
const NEWS_KEY = 'romniflux.news';
function newsState() {
  let s = { top: false, topName: '', topSub: '', plate: false, greet: false, greetText: 'Season\u2019s Greetings', site: false, siteText: '', label: 'INFO' };
  try { s = { ...s, ...(JSON.parse(lsGet(NEWS_KEY) || 'null') || {}) }; } catch (e) {}
  return s;
}
function applyNews() {
  const s = newsState();
  s.top = $('news-topbar').value === 'show'; s.topName = $('news-topbar-name').value; s.topSub = $('news-topbar-sub').value;
  s.plate = $('news-plate').value === 'plate';
  s.greet = $('news-greet').value === 'show'; s.greetText = $('news-greet-text').value;
  s.site = $('news-site').value === 'show'; s.siteText = $('news-site-text').value;
  s.label = $('ticker-label').value;
  try { lsSet(NEWS_KEY, JSON.stringify(s)); } catch (e) {}
  const c = studio.comp;
  c.setTopBar(s.top ? { on: true, name: s.topName, sub: s.topSub } : null);
  c.setGreet(s.greet ? { on: true, text: s.greetText } : null);
  c.setSite(s.site ? { on: true, text: s.siteText } : null);
  c.setPlate(s.plate);
  applyTicker();
}
function newsLoad() {
  const s = newsState();
  $('news-topbar').value = s.top ? 'show' : 'off';
  $('news-topbar-name').value = s.topName || '';
  $('news-topbar-sub').value = s.topSub || '';
  $('news-plate').value = s.plate ? 'plate' : 'flat';
  $('news-greet').value = s.greet ? 'show' : 'off';
  $('news-greet-text').value = s.greetText || '';
  $('news-site').value = s.site ? 'show' : 'off';
  $('news-site-text').value = s.siteText || '';
  $('ticker-label').value = s.label || 'INFO';
}
['news-topbar', 'news-topbar-name', 'news-topbar-sub', 'news-plate', 'news-greet', 'news-greet-text', 'news-site', 'news-site-text', 'ticker-label'].forEach((id) => {
  const el = $(id);
  el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', applyNews);
});
function newsBoot() { newsLoad(); applyNews(); }

/* Board backdrops (v87): a design dropdown for each on-air surface.
   Season look (auto) keeps the calendar dressing; a named look takes
   over that surface only. */
function bgBoot() {
  if (!window.Backdrops) return;
  const opts = [['auto', 'Season look (auto)']].concat(Backdrops.list().map((s) => [s.id, s.name]));
  const slots = [['bg-bible', 'bible', 'Bible board'], ['bg-msg', 'msg', 'message board'], ['bg-ticker', 'ticker', 'info ticker'], ['bg-lower', 'lower', 'lower third']];
  for (const [id, slot, label] of slots) {
    const el = $(id); if (!el) continue;
    el.innerHTML = opts.map(([v, n]) => `<option value="${v}">${n}</option>`).join('');
    el.value = Backdrops.get(slot) || 'auto';
    el.onchange = () => { Backdrops.set(slot, el.value); repaintBoards(); studio.comp.render(); log('design: ' + label + ' now ' + el.selectedOptions[0].text); };
  }
}

/* Season look: the whole app and everything on air dresses for the season
   (Yuletide, New Year, Easter). Auto follows the calendar; the header picker
   pins any look. Boards, ticker, title bar and the studio chrome all follow. */
function repaintBoards() {
  const repaint = (map) => { if (map) for (const [, e] of map) { if (e.board && e.board._paint) e.board._paint(); } };
  repaint(studio.hymnBoards); repaint(studio.bibleBoards); repaint(studio.messageBoards); repaint(studio.countBoards); repaint(studio.thirdBoards); repaint(studio.stingerBoards);
}
function applySeason(quiet) {
  const c = Season.cur();
  document.body.classList.remove('season-yule', 'season-newyear', 'season-easter');
  if (c.ui) document.body.classList.add(c.ui);
  $('season-pick').value = Season.pick();
  repaintBoards();
  if (!quiet) log('season look: ' + c.label + (Season.pick() === 'auto' ? ' (auto)' : ' (pinned)'));
}
$('season-pick').onchange = () => { Season.setPick($('season-pick').value); applySeason(); };

/* Festive decor on air: animated Christmas dressing over the graphics.
   gentle = twinkling lights, snow and sprigs on the titles, ticker and
   stickers; full = that plus a soft snowfall across the whole picture. */
const DECOR_KEY = 'romniflux.decor';
function decorLevel() { try { return lsGet(DECOR_KEY) || 'gentle'; } catch (e) { return 'gentle'; } }
function applyDecor(quiet) {
  const lv = $('season-decor').value;
  try { lsSet(DECOR_KEY, lv); } catch (e) {}
  if (studio.comp && studio.comp.setDecor) studio.comp.setDecor({ level: lv });
  if (!quiet) log('festive decor: ' + (lv === 'off' ? 'off' : lv === 'full' ? 'titles + snowfall' : 'titles only'));
}
$('season-decor').onchange = () => applyDecor();


/* Church logo: uploaded once, sits on the program output in a chosen corner.
   Stored locally in the browser, so it survives reloads and works offline. */
const LOGO_KEY = 'romniflux.logo';
const logoMeta = { img: null, anim: null };
/* Animated church logo: an uploaded GIF or WebP with more than one frame is
   decoded once into ImageBitmaps (capped: 120 frames, 512px long edge, ~48MB
   budget) and the compositor redraws the right frame each pass, so the logo
   plays on air. A browser without ImageDecoder keeps the still first frame. */
async function decodeLogoFrames(dataUrl) {
  if (!('ImageDecoder' in window)) return null;
  try {
    /* ImageDecoder wants raw bytes, not a Blob: hand it the ArrayBuffer. */
    const buf = await (await fetch(dataUrl)).arrayBuffer();
    const type = /^data:image\/webp/.test(dataUrl) ? 'image/webp' : 'image/gif';
    const dec = new ImageDecoder({ data: buf, type: type, preferAnimation: true });
    await dec.tracks.ready;
    const track = dec.tracks.selectedTrack;
    if (!track || (track.frameCount || 0) < 2) return null;
    const n = Math.min(track.frameCount || 1, 120);
    const frames = [], durations = [];
    let budget = 0;
    for (let i = 0; i < n; i++) {
      const r = await dec.decode({ frameIndex: i });
      const img = r.image;
      const w = img.displayWidth || img.codedWidth, h = img.displayHeight || img.codedHeight;
      const long = Math.max(w, h), cap = 512;
      let rw = w, rh = h;
      if (long > cap) { const k = cap / long; rw = Math.round(w * k); rh = Math.round(h * k); }
      const bmp = await createImageBitmap(img, { resizeWidth: rw, resizeHeight: rh });
      const d = Math.max(20, Math.round((img.duration || 100000) / 1000));
      img.close();
      frames.push(bmp); durations.push(d); budget += rw * rh * 4;
      if (budget > 48 * 1024 * 1024) break;
    }
    if (frames.length < 2) { frames.forEach(f => f.close()); return null; }
    const total = durations.reduce((a, b) => a + b, 0);
    return { frames, durations, total };
  } catch (e) { try { log('animated logo could not decode: ' + (e && e.message || e)); } catch (x) {} return null; }
}
function logoState() {
  let s = { data: '', pos: 'bottom-right', size: 10, spin: 0, on: false };
  try { s = { ...s, ...(JSON.parse(lsGet(LOGO_KEY) || 'null') || {}) }; } catch (e) {}
  return s;
}
function logoKeyParams() {
  const tol = { gentle: 28, normal: 46, strong: 70 }[$('logo-key-tol') ? String($('logo-key-tol').value) : 'normal'] || 46;
  return { on: $('logo-bg') ? $('logo-bg').value === 'remove' : false, tol };
}
function applyLogoPaint() {
  const s = logoState();
  if (!s.on || !logoMeta) return;
  const L = { pos: s.pos, size: s.size, spin: s.spin, key: logoKeyParams() };
  if (logoMeta.video) { L.video = logoMeta.video; }
  else if (logoMeta.img) { L.img = logoMeta.img; L.anim = logoMeta.anim; }
  else { return; }
  studio.comp.setLogo(L);
}
function handleLogoFile(f) {
  $('logo-name').textContent = f.name;
  { const st0 = logoState(); if (!st0.on) { st0.on = true; try { lsSet(LOGO_KEY, JSON.stringify(st0)); } catch (e) {} $('logo-toggle').textContent = 'Hide logo'; log('logo turned on with this pick'); } }
  if (/^video\//.test(f.type || '') || /\.(mp4|webm|mov)$/i.test(f.name || '')) {
    if (logoMeta.video) { try { logoMeta.video.pause(); } catch (x) {} }
    const v = document.createElement('video');
    v.muted = true; v.loop = true; v.playsInline = true;
    v.src = URL.createObjectURL(f);
    v.onloadeddata = () => {
      logoMeta.video = v; logoMeta.img = null; logoMeta.anim = null;
      const st = logoState(); st.videoName = f.name; delete st.data;
      try { lsSet(LOGO_KEY, JSON.stringify(st)); } catch (e) { log('logo name saved for this session'); }
      v.play().catch(() => {});
      applyLogoPaint();
      log('animated video logo playing (' + Math.round(f.size / 1024) + ' KB). It plays this session; after a refresh, pick it again');
    };
    v.onerror = () => log('that video will not play as a logo; use MP4 or WebM');
    v.load();
    return;
  }
  logoMeta.video = null; logoMeta.anim = null;
  const r = new FileReader();
  r.onload = () => {
    const st = logoState(); st.data = String(r.result || ''); delete st.videoName;
    try { lsSet(LOGO_KEY, JSON.stringify(st)); } catch (err) { log('logo is large; it plays this session but may not survive a refresh'); }
    const im = new Image();
    im.onload = () => {
      logoMeta.img = im;
      applyLogoPaint();
      log('church logo loaded (' + Math.round(f.size / 1024) + ' KB)');
      decodeLogoFrames(st.data).then((a) => { if (a) { logoMeta.anim = a; applyLogoPaint(); log('animated logo: ' + a.frames.length + ' frames playing'); } });
    };
    im.onerror = () => log('that file is not a readable image');
    im.src = st.data;
  };
  r.readAsDataURL(f);
}
function applyLogo(show) {
  const s = logoState();
  if (show !== undefined) s.on = show;
  s.pos = $('logo-pos').value;
  s.size = Number($('logo-size').value);
  s.spin = Number($('logo-spin').value) || 0;
  try { lsSet(LOGO_KEY, JSON.stringify(s)); } catch (e) {}
  const paint = () => {
    if (!s.on) { if (logoMeta.video) { try { logoMeta.video.pause(); } catch (x) {} } logoMeta.video = null; studio.comp.setLogo(null); return; }
    if (s.data && !logoMeta.img && !logoMeta.video) return;   // image still loading; its onload paints
    applyLogoPaint();
  };
  if (s.on && s.data && !logoMeta.img && !logoMeta.video) {
    const im = new Image();
    im.onload = () => { logoMeta.img = im; logoMeta.video = null; paint(); };
    im.onerror = () => log('logo file could not be read');
    im.src = s.data;
  } else paint();
  $('logo-toggle').textContent = s.on ? 'Hide logo' : 'Show logo';
  log(s.on ? 'church logo on' : 'church logo off');
}
$('logo-pick').onclick = async () => {
  const fs = await chooseFile('Church logo|*.png;*.jpg;*.jpeg;*.webp;*.gif;*.svg;*.mp4;*.webm|All files|*.*', 'image/png,image/jpeg,image/webp,image/gif,image/svg+xml,video/mp4,video/webm', false);
  if (fs && fs[0]) handleLogoFile(fs[0]);
};
$('logo-file').addEventListener('change', (e) => {
  const f = e.target.files && e.target.files[0];
  try { e.target.value = ''; } catch (x) {}   // picking the SAME file again still fires
  if (f) handleLogoFile(f);
});
$('logo-pos').addEventListener('change', () => { if (logoState().on) applyLogo(true); });
$('logo-size').addEventListener('input', () => { if (logoState().on) applyLogo(true); });
$('logo-spin').addEventListener('change', () => { if (logoState().on) applyLogo(true); });
$('logo-bg').addEventListener('change', () => {
  const st = logoState(); st.bg = $('logo-bg').value;
  try { lsSet(LOGO_KEY, JSON.stringify(st)); } catch (e) {}
  applyLogo(true);
  if (st.bg === 'remove') log('logo background removal on: works best when the logo sits on a plain background');
});
$('logo-key-tol').addEventListener('change', () => {
  const st = logoState(); st.ktol = $('logo-key-tol').value;
  try { lsSet(LOGO_KEY, JSON.stringify(st)); } catch (e) {}
  applyLogo(true);
});
$('logo-toggle').onclick = () => applyLogo(!logoState().on);
{
  const s = tickerState();
  $('ticker-text').value = s.text || '';
  $('ticker-speed').value = String(s.speed || 110);
  $('ticker-toggle').textContent = s.on ? 'Hide ticker' : 'Show ticker';
  if (s.on) studio.comp.setTicker(s);
  try { newsBoot(); } catch (e) { try { log('channel bars: ' + (e && e.message ? e.message : e)); } catch (e2) {} }
  try { bgBoot(); } catch (e) { try { log('backdrops: ' + (e && e.message ? e.message : e)); } catch (e2) {} }
  try {
    const mon = JSON.parse(lsGet(MONITOR_KEY) || 'null');
    if ($('monitor-mode')) $('monitor-mode').value = mon && mon.on ? 'on' : 'off';
    if (mon && mon.on) studio.audio.setMonitor(true);
  } catch (e) {}
  try { $('season-decor').value = decorLevel(); } catch (e) {}
  try { if (studio.comp.setDecor) studio.comp.setDecor({ level: decorLevel() }); } catch (e) {}
  try { $('board-over-mode').value = boardOverMode(); } catch (e) {}
  try { $('split-layout').value = lsGet(SPLIT_KEY) || 'v-right'; } catch (e) {}
  try { $('split-return').value = String(splitReturnSecs() || 0); } catch (e) {}
}
{
  const s = logoState();
  $('logo-pos').value = s.pos || 'bottom-right';
  $('logo-size').value = String(s.size || 10);
  $('logo-spin').value = String(s.spin || 0);
  if ($('logo-bg')) $('logo-bg').value = s.bg || 'keep';
  if ($('logo-key-tol')) $('logo-key-tol').value = s.ktol || 'normal';
  $('logo-toggle').textContent = s.on ? 'Hide logo' : 'Show logo';
  if (s.data) $('logo-name').textContent = 'Logo saved';
  else if (s.videoName) $('logo-name').textContent = 'Animated logo saved: pick the file again';
  if (s.on && s.data) {
    const im = new Image();
    im.onload = () => {
      logoMeta.img = im;
      studio.comp.setLogo({ img: im, pos: s.pos, size: s.size, key: logoKeyParams() });
      decodeLogoFrames(s.data).then((a) => { if (a) { logoMeta.anim = a; applyLogoPaint(); log('animated logo: ' + a.frames.length + ' frames playing'); } });
    };
    im.src = s.data;
  }
}

/* Live captions (AI): the CaptionDesk listens and turns speech into text;
   the compositor paints the caption bars on the program output. Settings
   (engine, language, key) live in this browser only. */
const CAPT_KEY = 'romniflux.captions';
const pewbeam = new PewBeam({
  log,
  onDetect: (ref) => { try { pewbeamSpot(ref); } catch (e) {} }
});
const captionDesk = new CaptionDesk({
  log,
  listen: 'mic',
  getMixStream: () => { try { return studio.audio.mixTap(); } catch (e) { return null; } },
  onSpoken: (t) => { try { pewbeam.feed(t); } catch (e) {} },
  onStatus: (t) => { try { $('cap-status').textContent = t; } catch (e) {} },
  onChange: () => { try { studio.comp.setCaptions(captionDesk.on ? withLook(captionDesk.view()) : null); } catch (e) {} }
});
const CAPLOOK_KEY = 'romniflux.caplook';
function captionLook() {
  try { const v = lsGet(CAPLOOK_KEY); if (v === 'capcut' || v === 'bar') return v; } catch (e) {}
  return 'bar';
}
function withLook(v) { return v ? { ...v, look: captionLook() } : v; }
function captionCfg() {
  let s = { engine: 'gemini', lang: 'yo', key: '', model: 'gemini-3.5-flash-lite', listen: 'mic' };
  try { s = { ...s, ...(JSON.parse(lsGet(CAPT_KEY) || 'null') || {}) }; } catch (e) {}
  return s;
}
function saveCaptionCfg() {
  try { lsSet(CAPT_KEY, JSON.stringify({ engine: $('cap-engine').value, lang: $('cap-lang').value, key: $('cap-key').value, model: $('cap-model').value, listen: $('cap-listen').value })); } catch (e) {}
}
$('cap-toggle').onclick = async () => {
  if (captionDesk.on) {
    captionDesk.stop();
    $('cap-toggle').textContent = 'Start captions';
    $('cap-status').textContent = 'Off';
    if ($('cap-look')) $('cap-look').value = captionLook();
    $('cap-look').onchange = () => {
      try { lsSet(CAPLOOK_KEY, $('cap-look').value); } catch (e) {}
      if (captionDesk.on) { try { studio.comp.setCaptions(withLook(captionDesk.view())); } catch (e) {} }
      log($('cap-look').value === 'capcut' ? 'caption look: CapCut bold' : 'caption look: classic bars');
    };
    log('captions off');
    return;
  }
  const s = captionCfg();
  captionDesk.engine = s.engine;
  captionDesk.lang = s.lang;
  captionDesk.key = (s.key || '').trim();
  captionDesk.model = s.model || 'gemini-3.5-flash-lite';
  captionDesk.listen = s.listen || 'mic';
  if (s.engine === 'gemini' && !captionDesk.key) { log('paste your free Gemini API key in the Captions panel first (aistudio.google.com)'); return; }
  if (captionDesk.listen === 'mix') {
    /* The audio desk sleeps until a source attaches or you go live. Wake it
       here so the program-mix tap exists before captions open it. */
    try { await studio.audio.init(); } catch (e) {}
    if (!studio.audio.channels || !studio.audio.channels.size) {
      log('captions: the program mix is empty right now. Attach the mixer line-in or a phone camera (phone mics ride into the mix), then restart captions; until then it would hear silence.');
    } else {
      const names = [];
      studio.audio.channels.forEach((ch, id) => {
        const src = studio.comp.sources.get(id);
        names.push((src && src.label ? src.label : id) + (studio.audio.isMuted(id) ? ' (MUTED)' : ''));
      });
      log('captions program mix inputs: ' + names.join(', '));
      /* Two seconds later, sample the desk: which inputs actually carry
         sound, and is anything reaching the master mix at all. */
      setTimeout(async () => {
        if (!captionDesk.on || captionDesk.listen !== 'mix') return;
        const live = [];
        for (let i = 0; i < 5; i++) {
          studio.audio.channels.forEach((ch, id) => {
            const lv = studio.audio.level(id);
            if (lv && lv > 0.03 && !live.includes(id)) live.push(id);
          });
          await new Promise((r2) => setTimeout(r2, 400));
        }
        if (!live.length) {
          log('captions: the program mix is SILENT - the inputs above carry no sound. After a page reload every phone must re-pair before its mic returns to the mix, and check the M buttons and the mic gain slider on each phone.');
        } else {
          const who = live.map((id) => { const s2 = studio.comp.sources.get(id); return (s2 && s2.label) || id; });
          log('captions: sound is reaching the mix from ' + who.join(', '));
        }
      }, 2000);
    }
  }
  captionDesk.start();
  $('cap-toggle').textContent = 'Stop captions';
  $('cap-status').textContent = s.engine === 'gemini' ? 'Listening · Gemini engine' : 'Listening · browser engine';
  log('captions on');
};
/* A half-second quiet test tone, for the one-click Gemini health check. */
const CAPT_TEST_WAV = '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';
$('cap-test').onclick = () => { try { studio.comp.setCaptions(withLook(captionDesk.view())); } catch (e) {} };
['cap-engine', 'cap-lang'].forEach((id) => $(id).addEventListener('change', () => {
  saveCaptionCfg();
  $('cap-key-row').style.display = $('cap-engine').value === 'gemini' ? '' : 'none';
  if (captionDesk.on) log('engine/language change takes effect from the next Start');
}));
$('cap-key').addEventListener('change', saveCaptionCfg);
if ($('cap-listen')) $('cap-listen').addEventListener('change', async () => {
  saveCaptionCfg();
  captionDesk.listen = $('cap-listen').value;
  if (captionDesk.listen === 'mix') { try { await studio.audio.init(); } catch (e) {} }
  if (captionDesk.on) { captionDesk.stop(); captionDesk.start(); }
  log('captions listen to ' + ($('cap-listen').value === 'mix' ? 'the program mix (what airs)' : 'the laptop microphone'));
});

/* Camera desk (v62): drives any VISCA-over-IP PTZ camera (Canon CR-N,
   PTZOptics, AVer, Lumens...) through the tiny bridge beside the relay. */
const ptz = new PtzDesk();
function ptzStatus(t) { $('ptz-status').textContent = t; }
function ptzRenderCams() {
  const sel = $('ptz-cam');
  sel.innerHTML = '';
  if (!ptz.cams.length) { const o = document.createElement('option'); o.textContent = 'No camera saved yet'; sel.appendChild(o); }
  for (const c of ptz.cams) {
    const o = document.createElement('option');
    o.value = c.id; o.textContent = c.name + ' (' + c.host + ':' + c.port + ')';
    if (c.id === ptz.sel) o.selected = true;
    sel.appendChild(o);
  }
  const o = document.createElement('option'); o.value = '__add'; o.textContent = 'Add a camera…';
  sel.appendChild(o);
}
async function ptzDo(p) {
  if (!ptz.cur()) { ptzStatus('Save a camera first'); return; }
  const r = await p;
  ptzStatus(r.ok ? ptz.cur().name + ' answered' : r.error);
  if (!r.ok) log('ptz: ' + r.error);
}
$('ptz-cam').onchange = (e) => {
  if (e.target.value === '__add') { $('ptz-add').style.display = ''; e.target.value = ptz.sel || ''; return; }
  ptz.setSel(e.target.value);
};
$('ptz-add-btn').onclick = () => { $('ptz-add').style.display = ''; };
$('ptz-cancel-cam').onclick = () => { $('ptz-add').style.display = 'none'; };
$('ptz-save-cam').onclick = () => {
  if (!$('ptz-host').value.trim()) { ptzStatus('Type the camera IP first'); return; }
  ptz.add($('ptz-name').value, $('ptz-host').value, $('ptz-port').value);
  $('ptz-name').value = $('ptz-host').value = $('ptz-port').value = '';
  $('ptz-add').style.display = 'none';
  ptzRenderCams();
  const c = ptz.cur();
  log('camera saved: ' + c.name + ' ' + c.host + ':' + c.port);
  ptzStatus('Saved ' + c.name);
};
$('ptz-del').onclick = () => {
  if (!ptz.cur()) return;
  const gone = ptz.cur().name;
  ptz.remove(ptz.sel); ptzRenderCams(); ptzStatus('Removed ' + gone);
};
$('ptz-speed').value = String(ptz.speed);
$('ptz-speed').onchange = (e) => ptz.setSpeed(parseInt(e.target.value, 10) || 8);
document.querySelectorAll('#ptz-panel [data-ptz]').forEach((b) => {
  const dir = b.dataset.ptz;
  if (dir === 'stop') { b.onclick = () => ptzDo(ptz.move('stop')); return; }
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); ptzDo(ptz.move(dir)); });
  ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => b.addEventListener(ev, () => ptzDo(ptz.move('stop'))));
  b.addEventListener('contextmenu', (e) => e.preventDefault());
});
document.querySelectorAll('#ptz-panel [data-ptzzoom]').forEach((b) => {
  const z = b.dataset.ptzzoom;
  if (z === 'stop') b.onclick = () => ptzDo(ptz.zoom('stop'));
  else {
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); ptzDo(ptz.zoom(z)); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach((ev) => b.addEventListener(ev, () => ptzDo(ptz.zoom('stop'))));
  }
});
$('ptz-preset-save').onclick = () => ptzDo(ptz.preset(parseInt($('ptz-preset').value, 10), true));
$('ptz-preset-go').onclick = () => ptzDo(ptz.preset(parseInt($('ptz-preset').value, 10), false));
$('ptz-home').onclick = () => ptzDo(ptz.home());
$('ptz-bridge').value = ptz.bridge;
$('ptz-bridge').addEventListener('change', (e) => { ptz.setBridge(e.target.value.trim() || 'http://localhost:8091'); ptzPing(); });
function ptzPing() {
  fetch(ptz.bridge.replace(/\/+$/, '') + '/health').then((r) => r.json()).then(() => ptzStatus('Bridge running')).catch(() => ptzStatus('Bridge not running — start ptz-bridge.cmd on this laptop'));
}
ptzRenderCams();
ptzPing();

/* Page tabs (v63): the right rail splits into calm pages instead of one
   long scroll. The choice is remembered on this laptop. */
const PAGES = [
  { id: 'onair', label: 'On air' },
  { id: 'cams', label: 'Cameras' },
  { id: 'caps', label: 'Captions' },
  { id: 'audio', label: 'Audio' },
  { id: 'slides', label: 'Slides' },
  { id: 'ai', label: 'AI' },
  { id: 'stream', label: 'Stream' },
  { id: 'studio', label: 'Studio' }
];
let curPage = 'onair';
try { curPage = localStorage.getItem('romniflux.page') || 'onair'; } catch (e) {}
function setPage(p, save = true) {
  curPage = p;
  if (save) { try { localStorage.setItem('romniflux.page', p); } catch (e) {} }
  document.querySelectorAll('.col .panel-h[data-page]').forEach((h) => {
    const show = h.dataset.page === p;
    h.style.display = show ? '' : 'none';
    h.classList.toggle('pg-hidden', !show);
    let el = h.nextElementSibling;
    while (el && !(el.classList.contains('panel-h') && el.dataset.page)) {
      el.style.display = show ? '' : 'none';
      el.classList.toggle('pg-hidden', !show);   // the class wins even when other code later sets an inline display
      el = el.nextElementSibling;
    }
  });
  document.querySelectorAll('#pagebar button').forEach((b) => b.classList.toggle('on', b.dataset.page === p));
  if (p === 'audio') renderAudioDesk();
}
(function initPages() {
  const bar = document.getElementById('pagebar');
  for (const p of PAGES) {
    const b = document.createElement('button');
    b.textContent = p.label; b.dataset.page = p.id;
    b.onclick = () => setPage(p.id);
    bar.appendChild(b);
  }
  setPage(PAGES.some((p) => p.id === curPage) ? curPage : 'onair', false);
})();

/* Auto-frame (v64): the AI watches a phone or fixed camera and glides the
   zoom to keep the main person framed. Lives on the Cameras page, inside
   the camera desk. */
const autoFrame = new AutoFrame({
  comp: studio.comp,
  keyOf: () => captionCfg().key,
  log
});
function afRender() {
  try {
    const sel = $('af-cam'); if (!sel) return;
    const cams = studio.comp.state().sources.filter((s) => s.type === 'camera' || s.type === 'companion');
    const keep = sel.value;
    sel.innerHTML = cams.map((s) => `<option value="${s.id}">${s.label}</option>`).join('') || '<option value="">No camera connected</option>';
    if (keep && cams.some((s) => String(s.id) === keep)) sel.value = keep;
    $('af-mode').value = autoFrame.isEnabled(Number(sel.value)) ? '1' : '0';
  } catch (e) {}
}
$('af-cam').onchange = () => { $('af-mode').value = autoFrame.isEnabled(Number($('af-cam').value)) ? '1' : '0'; };
$('af-mode').onchange = (e) => {
  const id = Number($('af-cam').value);
  if (!id) { e.target.value = '0'; return; }
  const want = e.target.value === '1';
  if (want && !captionCfg().key) { e.target.value = '0'; log('auto-frame needs your free Gemini key — paste it in the Captions panel first'); return; }
  autoFrame.toggle(id, want);
  const src = studio.comp.sources.get(id) || {};
  log('auto-frame ' + (want ? 'on' : 'off') + ': ' + (src.label || id));
};

{
  const s = captionCfg();
  $('cap-engine').value = s.engine || 'gemini';
  $('cap-lang').value = s.lang || 'yo';
  $('cap-key').value = s.key || '';
  $('cap-model').value = s.model || 'gemini-3.5-flash-lite';
  $('cap-key-row').style.display = s.engine === 'gemini' ? '' : 'none';
}

function saveDests() { lsSet(DEST_KEY, JSON.stringify(studio.dests)); lsSet('romniflux.destsChangedAt', String(Date.now())); renderDests(); }

/* Platform-guided destination setup, the OBS way adapted for the web:
   pick the platform in a dropdown, the server URL fills itself, the
   Get stream key button opens the exact platform page where the key
   lives, paste the key, Add builds the full RTMP(S) URL. */
const PLATFORMS = {
  youtube:  { label: 'YouTube',       server: 'rtmp://a.rtmp.youtube.com/live2/',  keypage: 'https://www.youtube.com/live_dashboard' },
  facebook: { label: 'Facebook Live', server: 'rtmps://live-api-s.facebook.com:443/rtmp/', keypage: 'https://www.facebook.com/live/producer' },
  twitch:   { label: 'Twitch',        server: 'rtmp://live.twitch.tv/app/',        keypage: 'https://dashboard.twitch.tv/settings/stream' },
  tiktok:   { label: 'TikTok',        server: '',                                  keypage: 'https://livecenter.tiktok.com/producer' },
};
function destPlatformSync() {
  const p = $('dest-platform').value;
  const guided = p !== 'custom';
  $('dest-manual').style.display = guided ? 'none' : 'block';
  $('dest-guided').style.display = guided ? 'block' : 'none';
  if (guided) {
    const d = PLATFORMS[p];
    $('dest-server').value = d.server;
    $('dest-server').placeholder = d.server ? 'Server URL' : 'Paste the server URL the TikTok page shows';
    if (!$('dest-name').value.trim()) $('dest-name').value = d.label;
    $('dest-keypage').dataset.url = d.keypage;
    $('dest-keypage').textContent = 'Get stream key ↗ (' + d.label + ')';
  }
}
$('dest-platform').onchange = destPlatformSync;
$('dest-keypage').onclick = () => { if ($('dest-keypage').dataset.url) window.open($('dest-keypage').dataset.url, '_blank'); };
destPlatformSync();

$('dest-add').onclick = () => {
  const p = $('dest-platform').value;
  const name = $('dest-name').value.trim();
  let url;
  if (p === 'custom') {
    url = $('dest-url').value.trim();
  } else {
    const s = $('dest-server').value.trim(), k = $('dest-key').value.trim();
    if (!s || !k) { log('destination needs the server URL and the stream key'); return; }
    url = (s.endsWith('/') ? s : s + '/') + k;
  }
  if (!url) { log('destination needs an rtmp URL'); return; }
  studio.dests.push({ id: Date.now(), name: name || 'Destination', url });
  saveDests();
  $('dest-name').value = ''; $('dest-url').value = ''; $('dest-key').value = '';
  if (p !== 'custom') destPlatformSync();
  log('destination added: ' + (name || 'Destination'));
};
$('dest-list').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b || b.dataset.act !== 'del-dest') return;
  studio.dests = studio.dests.filter(d => String(d.id) !== b.dataset.id);
  saveDests();
});
$('stream-quality').value = lsGet('romniflux.streamQ') || 'high';
$('stream-quality').onchange = e => lsSet('romniflux.streamQ', e.target.value);
$('net-guard').value = lsGet('romniflux.netguard') || 'auto';
$('net-guard').onchange = e => lsSet('romniflux.netguard', e.target.value);

/* ROMNIFLUX Bond (multi-network): the desktop app watches every internet
   line the laptop has (Wi-Fi hotspot, USB tether, cellular), probes each
   one, and when the line the traffic rides dies it moves all traffic to a
   healthy line so the stream keeps going. In the plain browser the panel
   just explains itself; in the exe it shows live line health. */
const bond = {
  mode: lsGet('romniflux.bond.mode') || 'failover',
  pin: lsGet('romniflux.bond.pin') || '',
  seen: false,
  posted: false,
};
function bondPost() {
  try {
    fetch('/api/bond/mode', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mode: bond.mode === 'single' ? 'single' : bond.mode, ifIndex: Number(bond.pin) || 0 }) }).catch(() => {});
  } catch (e) {}
}
function bondRender(s) {
  const box = $('bond-links'), ev = $('bond-events');
  if (!box) return;
  box.innerHTML = (s.links || []).map(l =>
    `<div><span style="color:${l.ok ? '#2dd4a7' : '#f06060'}">●</span> ${l.name} (${l.kind}) · ${l.ok ? l.ms + ' ms' : 'no internet'}${l.active ? ' · in use' : ''}</div>`
  ).join('') || '<div style="color:#94a3b8">watching for internet lines…</div>';
  let evs = (s.events || []).map(t => `<div>${t}</div>`).join('');
  if (!s.elevated) evs = '<div style="color:#f0b460">Tip: run the app as administrator so Bond can switch lines on its own</div>' + evs;
  else if (s.switched) evs = '<div style="color:#2dd4a7">Bond moved the stream to a healthy line</div>' + evs;
  ev.innerHTML = evs;
  if (bond.mode === 'single' && s.links && s.links.length) {
    const opts = s.links.map(l => `<option value="${l.ifIndex}"${String(l.ifIndex) === String(bond.pin) ? ' selected' : ''}>${l.name} (${l.kind})</option>`).join('');
    if ($('bond-pin').innerHTML !== opts) {
      $('bond-pin').innerHTML = opts;
      if (!bond.pin) bond.pin = String(s.links[0].ifIndex);
    }
    $('bond-pin-row').style.display = 'block';
  }
}
async function bondTick() {
  try {
    const r = await fetch('/api/bond/status', { cache: 'no-store' });
    if (!r.ok) throw new Error('no bond here');
    const s = await r.json();
    if (!bond.posted && (bond.mode !== 'failover' || bond.pin)) { bond.posted = true; bondPost(); }
    bond.seen = true;
    bondRender(s);
    if (bond.mode !== 'single') $('bond-pin-row').style.display = 'none';
  } catch (e) {
    if (!bond.seen) {
      $('bond-links').innerHTML = '<div style="color:#94a3b8">Bond works inside the ROMNIFLUX desktop app (ROMNIFLUX-App.exe). In the browser the studio rides one line.</div>';
      $('bond-events').innerHTML = '';
    }
  }
}
$('bond-mode').value = bond.mode;
$('bond-mode').onchange = e => {
  bond.mode = e.target.value;
  lsSet('romniflux.bond.mode', bond.mode);
  $('bond-pin-row').style.display = bond.mode === 'single' ? 'block' : 'none';
  bondPost();
};
$('bond-pin').onchange = e => { bond.pin = e.target.value; lsSet('romniflux.bond.pin', bond.pin); bondPost(); };
setInterval(bondTick, 5000);
bondTick();
$('relay-url').value = lsGet(RELAY_KEY) || 'http://localhost:8889/omniflux/whip';
$('relay-url').onchange = e => lsSet(RELAY_KEY, e.target.value.trim());
$('relay-pack').onclick = () => {
  const txt = studio.dests.map(d => `${d.name}|${d.url}`).join('\n') + '\n';
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([txt], { type: 'text/plain' }));
  a.download = 'destinations.txt';
  a.click();
  lsSet('romniflux.listSavedAt', String(Date.now()));
  log('relay list downloaded — save it over destinations.txt in the relay folder');
};
function setLiveState(s) {
  const el = $('live-state'), btn = $('go-live');
  el.textContent = s.toUpperCase();
  el.style.borderColor = s === 'live' ? 'var(--live)' : 'var(--rim)';
  el.style.color = s === 'live' ? 'var(--live)' : 'var(--t3)';
  btn.textContent = s === 'live' ? 'END STREAM' : 'GO LIVE';
  btn.classList.toggle('rec-on', s === 'live');
  try { if (window.setAwake) window.setAwake(s === 'live'); } catch (e) {}
}
$('go-live').onclick = async () => {
  if (!studio.live) { log('broadcast panel is down, reload the studio'); return; }
  if (studio.live.active) { studio.live.stop(); log('stream ended'); return; }
  if (!studio.dests.length) log('tip: add a destination first, or GO LIVE to test the relay only');
  if (Number(lsGet('romniflux.destsChangedAt') || 0) > Number(lsGet('romniflux.listSavedAt') || 0)) log('heads up: destinations changed after your last relay list download, re-download it and save over destinations.txt or the relay will not push to them');
  try {
    await studio.audio.init();
    await studio.live.start({ canvas: $('program-canvas'), audioStream: studio.audio.outputStream(), endpoint: $('relay-url').value.trim(), quality: lsGet('romniflux.streamQ') || 'high', guard: (lsGet('romniflux.netguard') || 'auto') !== 'off' });
    log(`ON AIR — pushing ${studio.dests.length} destination(s)`);
  } catch (e) { setLiveState('offline'); log('go live failed: ' + e.message); }
};
try {
  studio.dests = (() => {
    let raw = [];
    try { raw = JSON.parse(lsGet(DEST_KEY)) || []; } catch (e) { raw = []; }
    if (!Array.isArray(raw)) return [];
    /* Old-format entries (missing url / name) are dropped, not repaired: the
       new guided flow re-adds them properly in one click. */
    const clean = raw.filter(d => d && typeof d === 'object' && typeof d.url === 'string' && d.url.trim())
                     .map(d => ({ id: d.id || Date.now() + Math.random(), name: (typeof d.name === 'string' && d.name.trim()) || 'Destination', url: d.url.trim() }));
    if (clean.length !== raw.length) { log(`dropped ${raw.length - clean.length} old-format destination(s) — re-add them in the guided panel`); lsSet(DEST_KEY, JSON.stringify(clean)); }
    return clean;
  })();
  renderDests();
  studio.live = new WhipPublisher({ onStatus: s => { setLiveState(s); if (s === 'live') log('relay has the feed — destinations are pushing'); }, onNote: m => log(m) });
} catch (e) {
  log('broadcast panel failed: ' + e.message);
  studio.live = { active: false, start: async () => { throw new Error('broadcast panel failed to load'); }, stop() {} };
}

/* Installable desktop app (PWA) */
if (!LOCAL_MODE) if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').catch(() => {});

/* Hymn display: the CCC hymn book (Yoruba + English) as a canvas source.
   Search by number or words, pick a hymn, it lands as a source you can TAKE. */
studio.hymnBoards = new Map();   // source id -> { board, hymn, lang }
let hymnActiveId = null;

/* The text-board panels follow the source the operator is actually working on:
   the previewed board, else the one on program. Without this, loading several
   hymns left the panel aimed at whichever was added last, so the Verse buttons
   stepped a board that was not on air and the projector looked stuck. */
function boardFollow(map) {
  try {
    const st = studio.comp.state();
    if (map.has(st.preview)) return st.preview;
    if (map.has(st.program)) return st.program;
  } catch (e) {}
  return null;
}

/* Per-source control tabs: every source type gets its own tab in the left
   tray, so all of its actions and controls live in one place instead of one
   long pile. A tab appears when a source of that type exists; adding a
   source jumps straight to its tab. */
const SRC_TABS = [['hymn','Hymn'],['bible','Bible'],['msg','Message'],['st','Stinger'],['lt','Third'],['cd','Count']];
let srcTabActive = null;
function tabSync() {
  const bar = $('src-tabs'); if (!bar) return;
  bar.innerHTML = '';
  SRC_TABS.forEach(([k, label]) => {
    const pane = $('pane-' + k);
    if (!pane || pane.dataset.avail !== '1') return;
    const b = document.createElement('button');
    b.textContent = label;
    if (srcTabActive === k) b.className = 'on';
    b.onclick = () => { srcTabActive = k; tabSync(); };
    bar.appendChild(b);
  });
  SRC_TABS.forEach(([k]) => {
    const pane = $('pane-' + k);
    if (pane) pane.style.display = (srcTabActive === k) ? 'block' : 'none';
  });
}
function tabSetAvail(k, avail) {
  const pane = $('pane-' + k); if (!pane) return;
  const was = pane.dataset.avail === '1';
  pane.dataset.avail = avail ? '1' : '0';
  if (avail && !was) srcTabActive = k;
  if (!avail && srcTabActive === k) srcTabActive = null;
  tabSync();
}

function refreshHymnPanel() {
  if (!studio.hymnBoards) return;
  const has = studio.hymnBoards.size > 0;
  tabSetAvail('hymn', has);
  if (!has) return;
  const f = boardFollow(studio.hymnBoards); if (f) hymnActiveId = f;
  if (!studio.hymnBoards.has(hymnActiveId)) hymnActiveId = [...studio.hymnBoards.keys()][0];
  const e = studio.hymnBoards.get(hymnActiveId);
  const info = e.board.info();
  const langName = e.lang === 'yo' ? 'Yoruba' : e.lang === 'en' ? 'English' : 'Yoruba + English';
  $('hymn-now').textContent = `Hymn ${info.n} · ${langName}` + (info.sub ? ` · ${info.sub}` : '');
  $('hymn-page').textContent = `${info.page} / ${info.of}`;
  document.querySelectorAll('#hymn-panel [data-hlang]').forEach(b => b.classList.toggle('sel', b.dataset.hlang === e.lang));
}

function addHymnSource(h, lang, fromUser = false) {
  const canvas = document.createElement('canvas');
  const board = new HymnBoard(canvas);
  board.style(boardStyle('hymn'));
  board.set(h, lang || 'both');
  const id = addSourceStream({ label: `Hymn ${h.n}`, type: 'hymn', el: canvas, stream: null });
  studio.hymnBoards.set(id, { board, hymn: h, lang: lang || 'both' });
  hymnActiveId = id;
  refreshHymnPanel();
  if (fromUser) openTray('hymn-panel-h');
  return id;
}

function renderHymnResults(q) {
  const hits = searchHymns(q);
  const box = $('hymn-results');
  if (!hits.length) {
    const num = (q || '').trim();
    const why = num && /^\d+b?$/.test(num) && isReserved(num.replace('b',''))
      ? `Hymn ${num} is reserved in the printed book, so it has no words here.`
      : 'Nothing matches that search.';
    box.innerHTML = `<div class="muted" style="padding:10px">${why}</div>`;
    return;
  }
  box.innerHTML = hits.map(({ h }) => `
    <div class="hymn-row" data-n="${h.n}">
      <span class="hn">Hymn ${h.n}</span>
      <span class="muted">${h.se || ''}</span>
      <div class="hymn-first">${hymnTitle(h)}</div>
    </div>`).join('');
}

$('add-hymn').onclick = () => {
  $('hymn-overlay').classList.add('open');
  renderHymnResults($('hymn-search').value || '');
  $('hymn-search').focus();
};
$('hymn-search').oninput = e => renderHymnResults(e.target.value);
$('hymn-results').onclick = e => {
  const row = e.target.closest('.hymn-row'); if (!row) return;
  const h = HYMNS.find(x => String(x.n) === row.dataset.n); if (!h) return;
  addHymnSource(h, 'both', true);
  $('hymn-overlay').classList.remove('open');
  log(`hymn ${h.n} added`);
};
$('hymn-close').onclick = () => $('hymn-overlay').classList.remove('open');
$('hymn-overlay').onclick = e => { if (e.target.id === 'hymn-overlay') $('hymn-overlay').classList.remove('open'); };

document.querySelectorAll('#hymn-panel [data-hlang]').forEach(b => b.onclick = () => {
  const e = studio.hymnBoards.get(hymnActiveId); if (!e) return;
  e.lang = b.dataset.hlang; e.board.setLang(e.lang); refreshHymnPanel();
});
$('hymn-prev').onclick = () => { const e = studio.hymnBoards.get(hymnActiveId); if (e) { e.board.step(-1); refreshHymnPanel(); setHymnAuto(); } };
$('hymn-next').onclick = () => { const e = studio.hymnBoards.get(hymnActiveId); if (e) { e.board.step(1); refreshHymnPanel(); setHymnAuto(); } };
$('hymn-pick').onclick = () => { if ($('add-hymn').onclick) $('add-hymn').onclick(); };

/* Special message: type an announcement, put it on the board as a source.
   Editing the text here updates the message live, even while it is on program. */
studio.messageBoards = new Map();
let msgActiveId = null;
let msgPanelOpen = false;

function refreshMessagePanel() {
  const has = studio.messageBoards.size > 0;
  tabSetAvail('msg', msgPanelOpen || has);
  if (has) {
    const fm = boardFollow(studio.messageBoards); if (fm) msgActiveId = fm;
    if (!studio.messageBoards.has(msgActiveId)) msgActiveId = [...studio.messageBoards.keys()][0];
    const e = studio.messageBoards.get(msgActiveId);
    if (document.activeElement !== $('msg-text')) $('msg-text').value = e.text;
    $('msg-add').textContent = 'Update message on board';
  } else {
    $('msg-add').textContent = 'Put on board';
  }
}

function createMessageSource(text) {
  const canvas = document.createElement('canvas');
  const board = new MessageBoard(canvas);
  board.style(boardStyle('message'));
  board.set(text);
  const id = addSourceStream({ label: 'Message', type: 'message', el: canvas, stream: null });
  studio.messageBoards.set(id, { board, text });
  msgActiveId = id;
  openTray('msg-panel-h');
  return id;
}

$('add-message').onclick = () => { msgPanelOpen = true; refreshMessagePanel(); $('msg-text').focus(); };
$('msg-add').onclick = () => {
  const text = $('msg-text').value;
  if (!text.trim()) { log('type a message first'); return; }
  if (!studio.messageBoards.size) {
    createMessageSource(text);
    log('message on board');
  } else {
    const e = studio.messageBoards.get(msgActiveId);
    e.text = text; e.board.set(text);
    log('message updated');
  }
  refreshMessagePanel();
};
wireStyle('hymn', 'hymn-font', 'hymn-size', 'hymn-size-val', 'h', 'hymn-panel');
wireStyle('bible', 'bible-font', 'bible-size', 'bible-size-val', 'b', 'bible-panel');
wireStyle('message', 'msg-font', 'msg-size', 'msg-size-val', 'm', 'msg-panel');

/* Web fonts (Poppins, Oswald, Dancing Script...) can land after a canvas has
   already painted with the fallback; refresh the boards once fonts settle. */
function refreshCanvasFonts(font) {
  if (!document.fonts) return;
  const go = () => repaintBoards();
  if (font) document.fonts.load(`600 46px "${font}"`).then(go, go);
  else document.fonts.ready.then(go, go);
}
refreshCanvasFonts();

/* Verse style: full panel, or the subtitle-bars look. In bars mode the Verse
   buttons walk the verse line by line and roll verse to verse. Entering bars
   while the panel is on the default purple floats it transparent so the
   karaoke look lands first; from then on the Background dropdown governs
   what sits behind the bars (Transparent = pure float, Faded = see-through
   panel, Brand/Solid = full backdrop), and it is restored on the way back. */
{
  const vs = $('hymn-vstyle'), sl = $('hymn-sublines');
  let bgAutoed = false;
  const applyVS = () => {
    if (vs.value === 'bars') {
      const cur = boardStyle('hymn');
      if (!bgAutoed && (!cur.bg || cur.bg === 'brand')) {
        bgAutoed = true; $('hymn-bg').value = 'none'; applyStyle('hymn', { bg: 'none' });
      }
      applyStyle('hymn', { subtitle: true, subLines: Number(sl.value) });
    } else {
      if (bgAutoed) { bgAutoed = false; $('hymn-bg').value = 'brand'; applyStyle('hymn', { bg: 'brand' }); }
      applyStyle('hymn', { subtitle: false, subLines: Number(sl.value) });
    }
  };
  vs.onchange = applyVS; sl.onchange = applyVS;
  const st0 = boardStyle('hymn');
  vs.value = st0.subtitle ? 'bars' : 'full';
  sl.value = String(st0.subLines || 2);
}
/* Page-move style: how the hymn animates from one verse to the next. */
{
  const fx = $('hymn-pagefx');
  const stf = boardStyle('hymn');
  fx.value = stf.pageFx != null ? stf.pageFx : 'fade';
  fx.onchange = () => applyStyle('hymn', { pageFx: fx.value });
}

/* Auto read: the active hymn walks itself, verse by verse in full panel or
   line by line in bars, so the operator does not tap through the service.
   A manual Verse tap restarts the countdown. */
let hymnAutoTimer = null;
function setHymnAuto() {
  if (hymnAutoTimer) { clearInterval(hymnAutoTimer); hymnAutoTimer = null; }
  const ms = Number(boardStyle('hymn').autoMs || 0);
  if (ms) hymnAutoTimer = setInterval(() => {
    const e = studio.hymnBoards.get(hymnActiveId);
    if (e) { e.board.step(1); refreshHymnPanel(); }
  }, ms);
}
{
  const as = $('hymn-auto');
  as.value = String(boardStyle('hymn').autoMs || 0);
  as.onchange = () => { applyStyle('hymn', { autoMs: Number(as.value) }); setHymnAuto(); };
  setHymnAuto();
}

/* Countdown board: a ticking time to service start, dressed in the season
   look like every other board. Length is picked from dropdowns. */
studio.countBoards = new Map();
let countActiveId = null;
function addCountdownSource() {
  const canvas = document.createElement('canvas');
  const board = new CountdownBoard(canvas);
  const id = addSourceStream({ label: 'Countdown', type: 'countdown', el: canvas, stream: null });
  studio.countBoards.set(id, { board });
  countActiveId = id;
  refreshCountdownPanel();
  openTray('cd-panel-h');
  log('countdown board added');
  return id;
}
function refreshCountdownPanel() {
  const has = studio.countBoards && studio.countBoards.size > 0;
  tabSetAvail('cd', has);
}
(function fillCountdownSelects() {
  const h = $('cd-hour'), m = $('cd-min');
  for (let i = 0; i <= 5; i++) h.insertAdjacentHTML('beforeend', `<option value="${i}">${i} hr</option>`);
  for (let i = 0; i <= 59; i++) m.insertAdjacentHTML('beforeend', `<option value="${i}">${i} min</option>`);
  m.value = '5';
})();

/* Lower third: broadcast name plate with a slide-in animation, floating
   transparent over camera video. Position, size and font are dropdowns. */
studio.thirdBoards = new Map();
let thirdActiveId = null;
function addLowerThirdSource() {
  const canvas = document.createElement('canvas');
  const board = new LowerThirdBoard(canvas);
  const id = addSourceStream({ label: 'Lower third', type: 'lowerthird', el: canvas, stream: null });
  studio.thirdBoards.set(id, { board });
  thirdActiveId = id;
  refreshThirdPanel();
  openTray('lt-panel-h');
  log('lower third added (hidden until you press Show)');
  return id;
}
(function fillThirdPanel() {
  const f = $('lt-font');
  ['Segoe UI', 'Verdana', 'Arial', 'Georgia', 'Trebuchet MS'].forEach(x => f.insertAdjacentHTML('beforeend', `<option>${x}</option>`));
})();
function refreshThirdPanel() {
  const has = studio.thirdBoards && studio.thirdBoards.size > 0;
  tabSetAvail('lt', has);
}
function ltApply() {
  const e = studio.thirdBoards.get(thirdActiveId); if (!e) return;
  e.board.style({ pos: $('lt-pos').value, size: $('lt-size').value, font: $('lt-font').value, look: $('lt-look').value, motion: $('lt-motion').value, rollEvery: Number($('lt-roll-every').value) });
  e.board.setRoll($('lt-roll').value.split('\n'));
  e.board.set($('lt-name').value, $('lt-title').value);
  $('lt-now').textContent = e.board.visible ? 'showing: ' + e.board.st.name : 'hidden';
}
function ltWire() {
  ['lt-pos', 'lt-size', 'lt-font', 'lt-look', 'lt-motion', 'lt-roll-every', 'lt-name', 'lt-title', 'lt-roll'].forEach(k => $(k).addEventListener('input', ltApply));
  ['lt-pos', 'lt-size', 'lt-font', 'lt-look', 'lt-motion', 'lt-roll-every'].forEach(k => $(k).addEventListener('change', ltApply));
  $('lt-show').onclick = () => {
    const e = studio.thirdBoards.get(thirdActiveId); if (!e) return;
    if (!String($('lt-name').value).trim()) { log('type the name on the plate first'); return; }
    ltApply();
    if (e.board.show()) { log('lower third on air: ' + e.board.st.name); $('lt-now').textContent = 'showing: ' + e.board.st.name; }
  };
  $('lt-hide').onclick = () => {
    const e = studio.thirdBoards.get(thirdActiveId); if (!e) return;
    e.board.hide(); log('lower third hidden'); $('lt-now').textContent = 'hidden';
  };
}

/* Stinger: full-screen animated intro card that plays ONCE over the program
   picture and clears itself. Wipe / Fade / Slide, hold length, font: dropdowns. */
studio.stingerBoards = new Map();
let stingerActiveId = null;
function addStingerSource() {
  const canvas = document.createElement('canvas');
  const board = new StingerBoard(canvas);
  const id = addSourceStream({ label: 'Stinger', type: 'stinger', el: canvas, stream: null });
  studio.stingerBoards.set(id, { board });
  stingerActiveId = id;
  refreshStingerPanel();
  openTray('st-panel-h');
  log('stinger added: type the lines, put it OVER the program, then Play now');
  return id;
}
(function fillStingerPanel() {
  const f = $('st-font');
  ['Segoe UI', 'Verdana', 'Arial', 'Georgia', 'Trebuchet MS'].forEach(x => f.insertAdjacentHTML('beforeend', `<option>${x}</option>`));
})();
function refreshStingerPanel() {
  const has = studio.stingerBoards && studio.stingerBoards.size > 0;
  tabSetAvail('st', has);
}
function stApply() {
  const e = studio.stingerBoards.get(stingerActiveId); if (!e) return;
  e.board.style({ mode: $('st-mode').value, hold: $('st-hold').value, font: $('st-font').value });
  e.board.set($('st-title').value, $('st-sub').value);
  $('st-now').textContent = e.board.run ? 'playing' : 'ready (hidden)';
}
function stWire() {
  ['st-mode', 'st-hold', 'st-font', 'st-title', 'st-sub'].forEach(k => $(k).addEventListener('input', stApply));
  ['st-mode', 'st-hold', 'st-font'].forEach(k => $(k).addEventListener('change', stApply));
  $('st-play').onclick = () => {
    const e = studio.stingerBoards.get(stingerActiveId); if (!e) return;
    if (!String($('st-title').value).trim()) { log('type the big line first'); return; }
    stApply();
    if (e.board.start()) { log('stinger playing: ' + e.board.st.title); const tick = setInterval(() => { if (!e.board.run) { clearInterval(tick); stApply(); } else { $('st-now').textContent = 'playing'; } }, 400); }
  };
  $('st-stop').onclick = () => {
    const e = studio.stingerBoards.get(stingerActiveId); if (!e) return;
    e.board.stop(); stApply(); log('stinger stopped');
  };
}
$('add-stinger').onclick = addStingerSource;
stWire();

$('add-third').onclick = addLowerThirdSource;
ltWire();

function cdRefreshNow() {
  const e = studio.countBoards.get(countActiveId);
  if (!e) { $('cd-now').textContent = ''; return; }
  const b = e.board;
  $('cd-now').textContent =
    b.running === 'down' ? ('ticking · ' + b.fmt(b.leftMs()) + ' left') :
    b.running === 'up' ? ('live · ' + b.fmt(Date.now() - b.base) + ' on') :
    b.frozen === 0 ? 'finished · shows 00:00:00' :
    b.frozen != null ? ('stopped · shows ' + b.fmt(b.frozen)) : 'not started';
}
$('cd-mode').onchange = () => { $('cd-dur-row').style.display = $('cd-mode').value === 'up' ? 'none' : 'flex'; };
$('add-countdown').onclick = () => addCountdownSource();
$('cd-start').onclick = () => {
  const e = studio.countBoards.get(countActiveId); if (!e) return;
  if ($('cd-mode').value === 'up') {
    e.board.startUp($('cd-label').value);
    log('count-up timer started live · ' + e.board.st.label);
    cdRefreshNow();
    return;
  }
  const ms = (Number($('cd-hour').value) * 3600 + Number($('cd-min').value) * 60) * 1000;
  if (!ms) { log('pick a countdown length first'); return; }
  e.board.onEnd = () => { log('countdown finished'); cdRefreshNow(); };
  e.board.start(ms, $('cd-label').value);
  log('countdown started: ' + e.board.fmt(ms) + ' · ' + e.board.st.label);
  cdRefreshNow();
};
$('cd-stop').onclick = () => {
  const e = studio.countBoards.get(countActiveId); if (!e) return;
  e.board.stop(); log('countdown stopped'); cdRefreshNow();
};

wireBoardBg('hymn', 'hymn-bg', 'hymn-bgcolor', 'hymn-bgalpha', 'hymn-bgalpha-val');
/* Bars mode: the rounded bars' own colour and opacity (Bar colour / Bar
   opacity), separate from the Backdrop dropdown that governs the full screen. */
{
  const col = $('hymn-barcolor'), rng = $('hymn-baralpha'), val = $('hymn-baralpha-val');
  const st0 = boardStyle('hymn');
  col.value = st0.barColor || '#161720';
  rng.value = st0.barAlpha != null ? st0.barAlpha : 68;
  val.textContent = rng.value;
  const applyBar = () => { val.textContent = rng.value; applyStyle('hymn', { barColor: col.value, barAlpha: Number(rng.value) }); };
  col.oninput = applyBar; rng.oninput = applyBar;
}
wireBoardBg('bible', 'bible-bg', 'bible-bgcolor', 'bible-bgalpha', 'bible-bgalpha-val');
wireBoardBg('message', 'msg-bg', 'msg-bgcolor', 'msg-bgalpha', 'msg-bgalpha-val');
/* Bible display: bundled KJV (English) + Yoruba Bible as a canvas source.
   Book + chapter (optionally a verse range) lands on the purple board,
   packed into pages that fit the screen. */
studio.bibleBoards = new Map();
let bibleActiveId = null;
const bibleData = { kjv: null, yor: null, loading: null };

function loadBibles() {
  if (bibleData.loading) return bibleData.loading;
  bibleData.loading = Promise.all([
    fetch('./src/bible/kjv.json').then(r => r.json()),
    fetch('./src/bible/yor.json').then(r => r.json())
  ]).then(([kjv, yor]) => { bibleData.kjv = kjv; bibleData.yor = yor; })
    .catch(e => { bibleData.loading = null; throw e; });
  return bibleData.loading;
}

function refreshBiblePanel() {
  if (!studio.bibleBoards) return;
  const has = studio.bibleBoards.size > 0;
  tabSetAvail('bible', has);
  const fb = boardFollow(studio.bibleBoards); if (fb) bibleActiveId = fb;
  if (!studio.bibleBoards.has(bibleActiveId)) bibleActiveId = [...studio.bibleBoards.keys()][0];
  const e = studio.bibleBoards.get(bibleActiveId); if (!e) return;
  const langName = e.lang === 'en' ? 'English' : e.lang === 'yo' ? 'Yoruba' : 'Yoruba + English';
  $('bible-now').textContent = `${e.ref} · ${langName}`;
  const info = e.board.info();
  $('bible-page').textContent = `${info.page} / ${info.of}`;
  document.querySelectorAll('#bible-panel [data-blang]').forEach(b => b.classList.toggle('sel', b.dataset.blang === e.lang));
}

function addBibleSource(bi, chap, from, to, lang = 'both', fromUser = false) {
  const canvas = document.createElement('canvas');
  const board = new BibleBoard(canvas);
  board.style(boardStyle('bible'));
  board.setPassage(bibleData.kjv, bibleData.yor, bi, chap, from, to, lang);
  const id = addSourceStream({ label: `${bibleData.kjv[bi].name} ${chap + 1}`, type: 'bible', el: canvas, stream: null });
  studio.bibleBoards.set(id, { board, bi, chap, from, to, lang, ref: board.ref });
  bibleActiveId = id;
  refreshBiblePanel();
  if (fromUser) openTray('bible-panel-h');
}

function fillBookSelects() {
  const bsel = $('bible-book'); bsel.innerHTML = '';
  const mk = (label, from, to) => {
    const og = document.createElement('optgroup'); og.label = label;
    for (let i = from; i <= to; i++) {
      const o = document.createElement('option');
      o.value = i; o.textContent = `${bibleData.kjv[i].name} · ${bibleData.yor[i].name}`;
      og.appendChild(o);
    }
    bsel.appendChild(og);
  };
  mk('Old Testament', 0, 38); mk('New Testament', 39, 65);
  const fillChaps = () => {
    const bi = Number(bsel.value); const cs = $('bible-chap'); cs.innerHTML = '';
    for (let c = 0; c < bibleData.kjv[bi].chapters.length; c++) {
      const o = document.createElement('option'); o.value = c; o.textContent = c + 1; cs.appendChild(o);
    }
  };
  bsel.onchange = fillChaps; fillChaps();
}

$('add-bible').onclick = async () => {
  $('bible-overlay').classList.add('open');
  $('bible-add').disabled = true;
  $('bible-status').textContent = 'Loading the Bible files (first time only, about 10 MB)…';
  try {
    await loadBibles();
    if (!$('bible-book').options.length) fillBookSelects();
    $('bible-status').textContent = '';
    $('bible-add').disabled = false;
  } catch (e) {
    $('bible-status').textContent = 'Could not load the Bible files. Check your internet once, then try again.';
  }
};
$('bible-add').onclick = () => {
  const bi = Number($('bible-book').value), chap = Number($('bible-chap').value);
  const total = bibleData.kjv[bi].chapters[chap].length;
  const m = ($('bible-verses').value || '').trim().match(/^(\d+)\s*(?:[-\u2013]\s*(\d+))?$/);
  let from, to;
  if (m) { from = Number(m[1]); to = m[2] ? Number(m[2]) : from; }
  if (from > total) { from = to = null; }
  addBibleSource(bi, chap, from, to, 'both', true);
  $('bible-overlay').classList.remove('open');
  log(`bible ${bibleData.kjv[bi].name} ${chap + 1} added`);
};
$('bible-close').onclick = () => $('bible-overlay').classList.remove('open');
$('bible-overlay').onclick = e => { if (e.target.id === 'bible-overlay') $('bible-overlay').classList.remove('open'); };
document.querySelectorAll('#bible-panel [data-blang]').forEach(b => b.onclick = () => {
  const e = studio.bibleBoards.get(bibleActiveId); if (!e) return;
  e.lang = b.dataset.blang;
  e.board.setPassage(bibleData.kjv, bibleData.yor, e.bi, e.chap, e.from, e.to, e.lang);
  refreshBiblePanel();
});
$('bible-prev').onclick = () => { const e = studio.bibleBoards.get(bibleActiveId); if (e) { e.board.step(-1); refreshBiblePanel(); } };
$('bible-next').onclick = () => { const e = studio.bibleBoards.get(bibleActiveId); if (e) { e.board.step(1); refreshBiblePanel(); } };
$('bible-pick').onclick = () => { if ($('add-bible').onclick) $('add-bible').onclick(); };
/* Edit-before-air: touch up the words on the current page of a hymn or Bible
   board before it goes to the main screen. */
let editTarget = null;
function openEditor(kind) {
  const map = kind === 'hymn' ? studio.hymnBoards : studio.bibleBoards;
  const id = kind === 'hymn' ? hymnActiveId : bibleActiveId;
  const e = map.get(id); if (!e) return;
  editTarget = { kind, id };
  $('edit-text').value = e.board.pageText(e.board.pageIdx);
  $('edit-overlay').classList.add('open');
  $('edit-text').focus();
}
$('hymn-edit').onclick = () => openEditor('hymn');
$('bible-edit').onclick = () => openEditor('bible');
$('edit-save').onclick = () => {
  if (editTarget) {
    const map = editTarget.kind === 'hymn' ? studio.hymnBoards : studio.bibleBoards;
    const e = map.get(editTarget.id);
    if (e) e.board.editPage(e.board.pageIdx, $('edit-text').value);
  }
  $('edit-overlay').classList.remove('open');
  log('page text edited');
};
$('edit-cancel').onclick = () => $('edit-overlay').classList.remove('open');
$('edit-overlay').onclick = e => { if (e.target.id === 'edit-overlay') $('edit-overlay').classList.remove('open'); };

/* Source previews: a small live picture of every source in the list. */
setInterval(() => {
  document.querySelectorAll('canvas[data-thumb]').forEach(c => {
    studio.comp.drawThumb(c, Number(c.dataset.thumb));
  });
  updateTrayLabels();
}, 700);

/* Collapsible trays: every top-level panel folds into a tidy tab, and a click
   on the tab opens it for work. The hymn tray's tab reads the hymn number.
   Choices are remembered; Transition, Audio and Broadcast stay open. */
const TRAY_KEY = 'romniflux.trays';
const TRAY_OPEN_DEFAULT = ['Transition', 'Audio', 'Broadcast', 'Remote control (tab)'];
function trayKey(head) { return head.id || ('tray:' + (head.dataset.orig || head.textContent.trim())); }
function updateTrayLabel(head) {
  if (!head.dataset.orig) head.dataset.orig = head.textContent.trim();
  if (head.id !== 'hymn-panel-h') return;
  let n = '';
  for (const e of studio.hymnBoards.values()) { const b = e.board; if (b && b.hymn) { n = b.hymn.n; break; } }
  head.textContent = (head.classList.contains('closed') && n) ? `Hymn ${n}` : head.dataset.orig;
}
function updateTrayLabels() {
  const hh = $('hymn-panel-h'); if (hh) updateTrayLabel(hh);
}
function setTray(head, closed, save = true) {
  head.classList.toggle('closed', closed);
  let el = head.nextElementSibling;
  while (el && !el.classList.contains('panel-h')) { el.style.display = closed ? 'none' : ''; el = el.nextElementSibling; }
  if (save) { try { const m = JSON.parse(lsGet(TRAY_KEY) || '{}'); m[trayKey(head)] = closed ? 1 : 0; lsSet(TRAY_KEY, JSON.stringify(m)); } catch (e) {} }
  updateTrayLabel(head);
}
const TRAY_HEADS = [...document.querySelectorAll('.panel-h')].filter(h =>
  (h.id && /-panel-h$/.test(h.id)) || TRAY_OPEN_DEFAULT.includes(h.textContent.trim()) ||
  ['Companion phone cameras', 'System log', 'Graphs', 'Display', 'Title & on-air text', 'Info ticker', 'Up Next', 'Church logo'].includes(h.textContent.trim()));
TRAY_HEADS.forEach(head => {
  head.classList.add('trayhead');
  if (head.dataset.page) {   // page-tab section: the page logic owns it and opens it fully; tray folding stays out of its way
    head.onclick = () => setTray(head, !head.classList.contains('closed'));
    return;
  }
  let saved = null;
  try { const m = JSON.parse(lsGet(TRAY_KEY) || '{}'); if (trayKey(head) in m) saved = m[trayKey(head)] === 1; } catch (e) {}
  const closed = saved != null ? saved : !TRAY_OPEN_DEFAULT.includes(head.textContent.trim());
  setTray(head, closed, false);
  head.onclick = () => setTray(head, !head.classList.contains('closed'));
});
function openTray(headId) { const h = $(headId); if (h && h.classList.contains('trayhead')) { if (h.dataset.page) setPage(h.dataset.page, false); setTray(h, false); } }


/* Service lock: pins the hymns, Bible passages and special message the
   operator has loaded, so a page refresh (or closing and reopening the
   browser) brings the exact same boards back as sources, in the same order.
   Locked boards also come back after the operator deletes them, until the
   lock is cleared. Each board type keeps its own lock, chosen from its
   dropdown. */
const LOCK_KEYS = { hymn: 'romniflux.lock.hymn', bible: 'romniflux.lock.bible', msg: 'romniflux.lock.msg' };
function readLock(kind) { try { const v = JSON.parse(localStorage.getItem(LOCK_KEYS[kind])); return v || null; } catch (e) { return null; } }
function writeLock(kind, data) { try { localStorage.setItem(LOCK_KEYS[kind], JSON.stringify(data)); } catch (e) { log('lock could not be saved (browser storage)'); } }
function clearLock(kind) { try { localStorage.removeItem(LOCK_KEYS[kind]); } catch (e) {} }
function lockSelectId(kind) { return kind === 'hymn' ? 'hymn-lock' : kind === 'bible' ? 'bible-lock' : 'msg-lock'; }

function refreshLockSelect(kind) {
  const sel = $(lockSelectId(kind)); if (!sel) return;
  const cur = readLock(kind);
  let opts, val;
  if (cur) {
    const n = kind === 'hymn' ? cur.length + (cur.length === 1 ? ' hymn' : ' hymns')
      : kind === 'bible' ? cur.length + (cur.length === 1 ? ' passage' : ' passages')
      : 'the message';
    opts = [['locked', 'Locked \u00b7 ' + n + ' (safe from refresh)'], ['unlock', 'Unlock \u00b7 clear the lock']];
    val = 'locked';
  } else {
    opts = [['', 'Not locked'], ['lock', 'Lock in \u00b7 survives refresh']];
    val = '';
  }
  sel.innerHTML = opts.map(([v, l]) => `<option value="${v}">${l}</option>`).join('');
  sel.value = val;
}

function wireLockSelects() {
  ['hymn', 'bible', 'msg'].forEach(kind => {
    const sel = $(lockSelectId(kind)); if (!sel) return;
    refreshLockSelect(kind);
    sel.onchange = async () => {
      const v = sel.value;
      if (v === 'lock') {
        if (kind === 'hymn') {
          const items = [...studio.hymnBoards.values()].map(e => ({ n: e.hymn.n, lang: e.lang }));
          if (!items.length) { log('add the hymns first, then lock them in'); refreshLockSelect('hymn'); return; }
          writeLock('hymn', items);
          log(`service locked: ${items.length} hymn${items.length === 1 ? '' : 's'} will survive a refresh`);
        } else if (kind === 'bible') {
          const items = [...studio.bibleBoards.values()].map(e => ({ bi: e.bi, chap: e.chap, from: e.from, to: e.to, lang: e.lang }));
          if (!items.length) { log('add the Bible passages first, then lock them in'); refreshLockSelect('bible'); return; }
          writeLock('bible', items);
          log(`service locked: ${items.length} passage${items.length === 1 ? '' : 's'} will survive a refresh`);
        } else {
          const e = studio.messageBoards.get(msgActiveId);
          if (!e) { log('put a message on the board first, then lock it'); refreshLockSelect('msg'); return; }
          writeLock('msg', { text: e.text });
          log('message locked: it will survive a refresh');
        }
      } else if (v === 'unlock') {
        clearLock(kind);
        log(`${kind === 'msg' ? 'message' : kind} lock cleared; delete the boards you no longer want`);
      }
      refreshLockSelect(kind);
    };
  });
}

function restoreLocks() {
  const h = readLock('hymn');
  if (h && Array.isArray(h) && h.length) {
    let added = 0;
    for (const it of h) {
      const hy = HYMNS.find(x => String(x.n) === String(it.n));
      if (hy) { addHymnSource(hy, it.lang || 'both'); added++; }
    }
    if (added) log(`lock restored: ${added} hymn${added === 1 ? '' : 's'} back on the board`);
  }
  const m = readLock('msg');
  if (m && m.text && String(m.text).trim()) { createMessageSource(m.text); log('lock restored: message back on the board'); }
  restoreBibleLock();
}

async function restoreBibleLock() {
  const b = readLock('bible');
  if (!b || !Array.isArray(b) || !b.length) return;
  try {
    await loadBibles();
    let added = 0;
    for (const it of b) { addBibleSource(it.bi, it.chap, it.from, it.to, it.lang || 'both'); added++; }
    if (added) log(`lock restored: ${added} Bible passage${added === 1 ? '' : 's'} back on the board`);
  } catch (e) {
    log('lock: Bible files could not load yet; open the Bible tab once, they come back');
  }
}

wireLockSelects();
