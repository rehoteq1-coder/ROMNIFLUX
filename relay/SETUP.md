# ROMNIFLUX relay (GO LIVE) — one-time setup on the studio laptop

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
