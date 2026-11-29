# ROMNIFLUX v3

Browser-based church live production suite: mix and switch cameras, phone
companion cameras, screen share, media files and colour mats; broadcast one
program feed to a relay that simulcasts to every platform.

## Structure (one concern per file)

- `src/engine/compositor.js` — canvas frame engine: program/preview buses,
  cut / dissolve / wipe transitions, T-bar, never-black hold frames.
- `src/engine/audio-desk.js` — Web Audio channel strips, master fader, meters.
- `src/engine/media.js` — camera / screen / file / colour sources.
- `src/engine/recorder.js` — local WebM recording, independent of the network.
- `src/net/companion.js` — phone cameras over WebRTC; pairing via Firebase
  RTDB on a 6-character session code, video rides the church LAN/hotspot.
- `src/net/display.js` — projector display feed (BroadcastChannel + Firebase).
- `src/main.js` — studio wiring.

## Run locally

Any static server works; a module-served page needs http(s):

    python3 -m http.server 8080

Open `index.html` (studio), `companion.html?code=XXXXXX` on phones,
`display.html` on the projector machine (same browser profile for
BroadcastChannel, or serve over the LAN).

## Phase 2 (next)

- Relay: MediaMTX/SRS on a small VPS. Mixer pushes ONE WebRTC/WHIP feed;
  relay fans out RTMP to YouTube, Facebook and more, one entry per platform
  with stream keys editable in the Destinations panel.
- Hotspot mode: the studio machine shares its own Wi-Fi so phone cameras
  never touch the internet.
