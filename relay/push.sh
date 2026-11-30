#!/bin/sh
# ROMNIFLUX relay push helper. Usage: push.sh start|stop
DIR="$(cd "$(dirname "$0")" && pwd)"
FF="$DIR/ffmpeg"; command -v ffmpeg >/dev/null 2>&1 && FF=ffmpeg
[ -x "$DIR/ffmpeg" ] && FF="$DIR/ffmpeg"
case "$1" in
  start)
    rm -f "$DIR/pids"
    while IFS='|' read -r name url; do
      case "$url" in ''|\#*) continue;; esac
      safe=$(printf '%s' "$name" | tr -c 'A-Za-z0-9' '_')
      nohup "$FF" -hide_banner -loglevel warning -i rtsp://127.0.0.1:8554/omniflux \
        -c:v copy -c:a aac -b:a 128k -f flv "$url" > "$DIR/$safe.log" 2>&1 &
      echo $! >> "$DIR/pids"
    done < "$DIR/destinations.txt"
    ;;
  stop)
    [ -f "$DIR/pids" ] && { xargs -r kill < "$DIR/pids" 2>/dev/null; rm -f "$DIR/pids"; }
    ;;
esac
