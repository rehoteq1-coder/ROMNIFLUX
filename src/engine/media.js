/* ROMNIFLUX v3 — Media sources
   Camera, desktop, file playback, colour mats. Each returns a source object
   the compositor and audio desk can both consume. */
export function makeVideoEl(stream) {
  const v = document.createElement('video');
  v.srcObject = stream; v.muted = true; v.playsInline = true; v.autoplay = true;
  return v;
}

export async function addCamera(label) {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 }, audio: true });
  return { label: label || 'Camera', type: 'camera', stream, el: makeVideoEl(stream) };
}

export async function addDesktop() {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: true });
  stream.getVideoTracks()[0].addEventListener('ended', () => stream.dispatchEvent(new Event('stopped')));
  return { label: 'Screen Share', type: 'desktop', stream, el: makeVideoEl(stream) };
}

export function addColor(label, cssColor) {
  const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
  const g = c.getContext('2d'); g.fillStyle = cssColor; g.fillRect(0, 0, c.width, c.height);
  return { label, type: 'color', el: c, stream: null };
}

export async function addFile(label, fileOrUrl) {
  const v = document.createElement('video');
  v.src = fileOrUrl instanceof File ? URL.createObjectURL(fileOrUrl) : fileOrUrl;
  v.muted = true; v.playsInline = true; v.loop = true;
  await new Promise((res, rej) => { v.oncanplay = res; v.onerror = rej; });
  try { await v.play(); } catch (err) { /* autoplay refused; first frame still draws */ }
  const stream = v.captureStream(30);
  /* File audio into the mix without playing over the speakers: the element's
     sound is rerouted through Web Audio to a capture-only stream. A muted
     element feeds SILENCE into that graph, so unmute the instant before the
     reroute takes over the element's output; after it, the element's own
     speakers path is disconnected, so nothing plays over the room. */
  try {
    const actx = new (window.AudioContext || window.webkitAudioContext)();
    if (actx.state === 'suspended') await actx.resume();
    v.muted = false;
    const srcNode = actx.createMediaElementSource(v);
    const dest = actx.createMediaStreamDestination();
    srcNode.connect(dest);
    /* The browser can silently suspend this context mid-playback; revive it. */
    const keepAlive = () => { if (actx.state === 'suspended') actx.resume().catch(() => {}); };
    actx.onstatechange = keepAlive;
    document.addEventListener('visibilitychange', keepAlive);
    const merged = new MediaStream([...stream.getVideoTracks(), ...dest.stream.getAudioTracks()]);
    return { label: label || 'Media', type: 'file', el: v, stream: merged };
  } catch (err) { v.muted = true; return { label: label || 'Media', type: 'file', el: v, stream }; }
}

export async function listCameras() {
  const devs = await navigator.mediaDevices.enumerateDevices();
  return devs.filter(d => d.kind === 'videoinput').map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Camera ${i + 1}` }));
}
