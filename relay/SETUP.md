# ROMNIFLUX relay

## Camera desk (PTZ) — v62
1. Keep ptz-bridge.py and ptz-bridge.cmd in this folder. Double-click ptz-bridge.cmd (first time only: install Python free from python.org and tick "Add python.exe to PATH").
2. On each camera, switch on VISCA over IP in its own network menu (Canon CR-N: camera menu, Network section), and note its IP on the church network.
3. In the studio, open the Camera desk (PTZ) panel, Add camera, name it and type its IP. Port 5678 is the default.
4. Hold the arrows to pan/tilt, use Zoom +/-, and save up to 9 presets per camera (Save stores where the camera is pointing now, Show returns to it).
5. The bridge only needs to run while you use the desk; leave its black window open. (GO LIVE) — one-time setup on the studio laptop

GO LIVE sends the program feed from the studio page to MediaMTX running on the
same laptop, and MediaMTX pushes it out to every destination you added
(YouTube, Facebook, and any other RTMP endpoint). No cloud, no subscription.

## One-time setup (about 10 minutes)
1. Download MediaMTX: https://github.com/bluenviron/mediamtx/releases
   Pick `mediamtx_v..._windows_amd64.zip` (or `linux_amd64tar.gz` on Linux).
   Unzip it into its own folder, e.g. `C:\romniflux-relay`.
2. Download FFmpeg: https://www.gyan.dev/ffmpeg/builds/ (Windows "release essentials").
   Put `ffmpeg.exe` in the same relay folder (or anywhere on PATH).
3. From the repo's `relay/` folder, copy into the relay folder:
   `mediamtx.yml`, `push-start.cmd`, `push-stop.cmd`, `push.ps1` (Windows)
   or `push.sh` (Linux/macOS, then run `chmod +x push.sh` and swap the two
   commented lines in `mediamtx.yml`), and `destinations.txt`.
4. In the studio page, add your destinations (Broadcast panel):
   - YouTube: name `YouTube`, URL `rtmp://a.rtmp.youtube.com/live2/<stream key>`
     (YouTube Studio > Go live > Stream key).
   - Facebook: name `Facebook`, URL `rtmp://rtmp-api.facebook.com:443/rtmp/<persistent key>`
     (Meta Business Suite > Live producer > Stream key).
5. Click "Download relay list" in the studio and save it over `destinations.txt`
   in the relay folder. Re-do this any time you change destinations.

## Every service
1. Start the relay: double-click `mediamtx.exe` (or `./mediamtx` on Linux).
2. Open the studio, add sources, then click GO LIVE. The badge turns LIVE when
   the relay is receiving your feed; YouTube/Facebook go live seconds later.
3. END STREAM stops the broadcast and the pushes cleanly.

## Notes
- Stream keys are stored only in this browser on this laptop. They are never
  sent anywhere except to the platform you are streaming to.
- If the badge stays at CONNECTING, the relay isn't running yet or the relay
  URL is wrong (default http://localhost:8889/omniflux/whip).
- Do a private/unlisted test stream before a real service.


## No-internet WiFi mode: romniflux-local.exe

Phones pair and send video straight to the studio laptop over the church WiFi. No internet at all.

1. Copy `local-server/romniflux-local.exe` to the studio laptop (anywhere, e.g. `C:\romniflux-relay`) and double-click it. First run creates `romniflux-ca.crt`, `romniflux-server.crt`, `romniflux-server.key`, `romniflux-ca.key` next to it. Let it through the Windows firewall when asked (Private networks).
2. Studio: open `http://localhost:8080` in Chrome. Same app, same hymns, same bible, same recording. Companion URL points phones at the laptop automatically.
3. Each phone, once ever: connect to the church WiFi, open `http://<laptop-ip>:8080/ca.crt` in the browser (the laptop's IP is shown in the server window and in the studio's companion panel), download, then Settings > Security > More security settings > Install a certificate > CA certificate > install `romniflux-ca.crt`.
4. Studio: Companion panel > New camera slot > scan the QR with the phone (it opens `https://<laptop-ip>:8443/companion.html?code=...`), allow camera, GO.

Notes:
- Pairing, video, audio, recording, hymns and bible all stay on the LAN. Only GO LIVE to YouTube/Facebook uses the internet (that is the outgoing stream; the no-key test loop stays fully offline).
- If the phone can't open the https link, the church WiFi is blocking device-to-device traffic (common on guest WiFi): use the phone's hotspot (laptop + phones join it) or a small travel router instead.
- To rebuild the exe from source: `cd relay/local-server && bash build.sh` (needs Go 1.22+). Or in the browser version of the app (github.io), pairing still goes through Firebase and needs internet.
