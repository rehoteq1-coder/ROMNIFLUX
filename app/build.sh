#!/usr/bin/env bash
# Rebuild ROMNIFLUX-App.exe: the standalone desktop wrapper (window, tray,
# keep-awake) around the embedded ROMNIFLUX site and companion server.
set -e
cd "$(dirname "$0")"
rm -rf build && mkdir -p build/site
cp -r ../index.html ../companion.html ../display.html ../remote.html ../sw.js ../manifest.webmanifest ../icons ../src ../vendor build/site/
cp ../relay/local-server/main.go build/server.go
sed -i 's/^func main() {/func runLocalServer() {/' build/server.go
cp main.go bond.go icon.ico app.manifest build/
cd build
export PATH=/tmp/gobin:/tmp/go/bin:$PATH
rsrc -ico icon.ico -manifest app.manifest -o rsrc_windows_amd64.syso
go mod init romniflux-app 2>/dev/null || true
go get github.com/jchv/go-webview2 github.com/getlantern/systray 2>&1 | tail -2
GOOS=windows GOARCH=amd64 go build -ldflags "-H=windowsgui" -o ../ROMNIFLUX-App.exe .
echo "built: ROMNIFLUX-App.exe"
