#!/usr/bin/env bash
# Rebuild romniflux-local.exe from the repo. Needs Go 1.22+ on the PATH.
set -e
cd "$(dirname "$0")"
rm -rf build/site && mkdir -p build/site
cp -r ../../index.html ../../companion.html ../../display.html ../../sw.js ../../manifest.webmanifest ../../icons ../../src ../../vendor build/site/
cp main.go build/
cd build && go mod init romniflux-local 2>/dev/null || true
go build -o ../romniflux-local .
GOOS=windows GOARCH=amd64 go build -o ../romniflux-local.exe .
echo "built: romniflux-local (linux) and romniflux-local.exe (windows)"
