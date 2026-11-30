/* ROMNIFLUX v3 — Local recorder
   Records the mixed program (video from the compositor, audio from the desk)
   to a downloadable WebM. Independent of every network. */
export class Recorder {
  constructor() { this.rec = null; this.chunks = []; this.active = false; }

  start(canvasStream, audioStream, fps = 30) {
    if (this.active) return false;
    const tracks = [...canvasStream.getVideoTracks(), ...(audioStream ? audioStream.getAudioTracks() : [])];
    const stream = new MediaStream(tracks);
    const candidates = ['video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm', 'video/mp4'];
    const mime = candidates.find(c => MediaRecorder.isTypeSupported(c)) || '';
    this.mime = mime || 'video/webm';
    this.chunks = [];
    this.rec = new MediaRecorder(stream, mime ? { mimeType: mime, videoBitsPerSecond: 6_000_000 } : undefined);
    this.rec.ondataavailable = e => { if (e.data && e.data.size) this.chunks.push(e.data); };
    this.rec.start(1000);
    this.active = true;
    return true;
  }

  stop() {
    if (!this.active) return null;
    return new Promise(res => {
      this.rec.onstop = () => {
        this.active = false;
        const blob = new Blob(this.chunks, { type: this.mime });
        res(blob);
      };
      this.rec.stop();
    });
  }

  download(blob, name = `romniflux_${new Date().toISOString().replace(/[:.]/g, '-')}.webm`) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = name; a.click();
  }
}
