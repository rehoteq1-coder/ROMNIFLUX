# ROMNIFLUX version history

The studio screen shows only the short build line. Full details of what each version changed live here.

## v121
_Jan 2 2027 3:40 PM WAT_

Full-HD program output: the program canvas now renders 1920x1080 (was 1280x720) while every painter keeps working in its 1280x720 design coordinates, so phone feeds land on air at their native 1080p and all text, tickers, lower thirds and straps draw at 1.5x crispness instead of being upscaled. Recordings and the replay buffer move to 8 Mbps to hold the detail; the broadcast keeps the network guard's own ladder. Per-camera link readout: each camera row shows its live send rate and round-trip (kb/s and ms) straight from the phone connection, so a starving feed is visible before it blurs.

## v120
_Dec 30 2026 2:21 PM WAT_

Sharper camera picture: the phone's own send cap was the real squeeze (1080p was encoded at only 2.5 Mbps before it ever reached the studio); phones now send up to 4 Mbps at 1080p, 2.5 at 720p, 1.2 at 480p, and the on-air top step moved 4.0 to 4.5 Mbps so the re-broadcast does not re-squeeze a stronger feed. The network guard still eases everything down on its own when the hotspot gets thin.

## v119
_Dec 30 2026 2:15 PM WAT_

Fresh reference for the slide-style engine file so every copy of it picks up the new styles; no behaviour change over v117/v118.

## v118
_Dec 30 2026 2:12 PM WAT_

Version-bump pass over v117 (replay + slow motion + slide styles) so every file reference is fresh; no behaviour change.

## v117
_Dec 30 2026 2:10 PM WAT_

Instant replay, mixer style: the last seconds of the program picture stay in a rolling buffer; REPLAY throws them back on air and REPLAY SLOW replays at half speed, with a length dropdown (5 to 30 seconds). The replay is silent so the live mix keeps playing underneath. Photo slideshow changes now have styles: cut (instant, the old way), fade (cross dissolve), slide (pushes across) or zoom (grows in); the choice is remembered between sessions.

## v115
_Dec 30 2026 7:29 AM WAT_

PewBeam: while captions are listening, a verse the preacher calls out (John chapter 3 verse 16, Romans 8:28) is spotted, the passage is prepared on the Bible board, and it waits for one tap on air, or airs itself if the PewBeam dropdown says so; the AI operator now opens a named hymn by itself (hymn 426 on air works even when no hymn is open yet) and takes verse commands (verse john 3:16 on air)

## v114

 the on-air behaviour now works over any picture on program, a running video included, not only live cameras, so the split you set on a board panel also splits beside a playing video

## v113

caption screen tamed: only the current caption block paints on the picture (no more stacked entries flooding it), the translation is capped to about one breath of text, and the interpreter is told to give short natural meaning instead of word-for-word repetition

## v112

on-air behaviour per board: the split and float choice moved onto the hymn, Bible and special message panels, so each reading carries its own on-air choice (below, side by side, float or replace), and the AI operator and the remote desk now follow the choice set on each board

## v111

remote desk churn fix: the tab used to re-pair on a one-second network blip even after the link had recovered, killing the live desk every few seconds; the desk now holds through blips, the studio refuses to kill a live link for a second knock, and a re-pair happens only when the link is truly gone

## v110

phone photo: a Photo button on the camera phone saves a still of the live feed to the phone gallery while streaming, and the pairing links now carry a third network helper so one dead helper cannot leave a link without a public path

## v108

pairing fix: the camera QR and the remote desk QR now carry the pairing code the right way after the page version tag went into the address, so a scan fills the code box instead of leaving it empty

## v107

camera hygiene: the picture ladder now counts live cameras only (a day of old camera codes no longer caps the strength of a fresh set), a camera that is truly gone clears out of the sources panel by itself and its slot waits for the next phone, and the remote desk heals itself quickly after a hotspot blip

## v106

picture quality: cameras now send their best picture (the phone page defaults to 1080p) and the phone link ceiling jumped from 700 kbps to up to 3.5 Mbps, the live stream cap from 2.5 to 4 Mbps, so the output is visibly cleaner

## v105

PC line-in: the sound-desk mixer feed enters the Audio desk as its own channel with fader and mute, riding into the master mix so the recording and the live stream carry it

## v103

AI operator page: type a command and it runs the studio through the same path the remote desk uses (take, cameras, hymn and bible boards, lower third, info ticker, slides, mute, status); nothing airs on its own and voice comes after the crossover · audio desk mixer and slide show hints kept · camera self-reconnect and network guard kept

## v101

audio desk: a real mixer page with channel faders, live meters, mute and a headphones-only solo, and a master strip; the slide show now says when a single photo cannot change; camera self-reconnect: a dropped phone comes back on its own and a stopped camera restarts itself; the link report stops counting a camera that went offline; projector sharpness kept · ROMNIFLUX: projector page now renders at the screen’s real resolution, so hymn boards, text and pictures come out sharp on a projector; animated logo and v98 fixes kept
