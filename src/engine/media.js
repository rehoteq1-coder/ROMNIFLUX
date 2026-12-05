/* ROMNIFLUX v3 — Media sources
   Camera, desktop, file playback, colour mats. Each returns a source object
   the compositor and audio desk can both consume. */
export function makeVideoEl(stream) {
  const v = document.createElement('video');
  v.srcObject = stream; v.muted = true; v.playsInline = true; v.autoplay = true;
  return v;
}

export async function addCamera(label) {
  const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 1280, height: 720 }, audio: false });
  return { label: label || 'Camera', type: 'camera', stream, el: makeVideoEl(stream) };
}

export async function addDesktop() {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 30 }, audio: false });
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
  return { label: label || 'Media', type: 'file', el: v, stream };
}

export async function listCameras() {
  const devs = await navigator.mediaDevices.enumerateDevices();
  return devs.filter(d => d.kind === 'videoinput').map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Camera ${i + 1}` }));
}
