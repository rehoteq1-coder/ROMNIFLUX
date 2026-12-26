# Re-cut the ROMNIFLUX-Setup.exe installer.
# Needs: Go 1.23+, the Full Package zip (named ROMNIFLUX-Full-Package-v5.zip
# beside installer/main.go), and a built ROMNIFLUX-Uninstall.exe beside it.
#   cd app/uninstall && GOOS=windows GOARCH=amd64 go build -ldflags "-s -w -H=windowsgui" -o ROMNIFLUX-Uninstall.exe .
#   cp ROMNIFLUX-Uninstall.exe ../installer/
#   cd ../installer && GOOS=windows GOARCH=amd64 go build -ldflags "-s -w -H=windowsgui" -o ROMNIFLUX-Setup.exe .
# Upload: gh release upload package-v5 ROMNIFLUX-Setup.exe -R rehoteq1-coder/ROMNIFLUX
echo "see comments above"
