/* ROMNIFLUX Setup - a one-click Windows installer.
   Double-click, confirm, and ROMNIFLUX lands in the user's own AppData
   folder (no admin needed to install), with a Desktop and Start Menu
   shortcut, and a working entry in Add/Remove Programs. The embedded
   package is the same Full Package zip the site downloads. */
//go:build windows

package main

import (
	"archive/zip"
	"bytes"
	_ "embed"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

//go:embed ROMNIFLUX-Full-Package-v5.zip
var pkg []byte

//go:embed ROMNIFLUX-Uninstall.exe
var uninstaller []byte

const (
	mbOKCancel       = 0x1
	mbYesNo          = 0x4
	mbIconQuestion   = 0x20
	mbIconInfo       = 0x40
	mbIconWarn       = 0x30
	idOK             = 1
	idYes            = 6
)

func msg(text, caption string, flags uint32) int {
	t, _ := windows.UTF16PtrFromString(text)
	c, _ := windows.UTF16PtrFromString(caption)
	r, _ := windows.MessageBox(0, t, c, flags)
	return int(r)
}

func shellDir(kind string) string {
	out, err := exec.Command("powershell", "-NoProfile", "-Command",
		"[Environment]::GetFolderPath('"+kind+"')").Output()
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(out))
}

func installDir() string {
	base := os.Getenv("LOCALAPPDATA")
	if base == "" {
		if home, err := os.UserHomeDir(); err == nil {
			base = filepath.Join(home, "AppData", "Local")
		} else {
			base = "."
		}
	}
	return filepath.Join(base, "ROMNIFLUX")
}

/* A running app holds its exe: extraction would fail halfway. Check by
   trying to open the exe for writing, which Windows refuses while it runs. */
func appRunning(appExe string) bool {
	if _, err := os.Stat(appExe); err != nil {
		return false // not installed here yet
	}
	f, err := os.OpenFile(appExe, os.O_RDWR, 0644)
	if err != nil {
		return true
	}
	f.Close()
	return false
}

func extract(dest string) error {
	zr, err := zip.NewReader(bytes.NewReader(pkg), int64(len(pkg)))
	if err != nil {
		return err
	}
	for _, f := range zr.File {
		name := f.Name
		parts := strings.SplitN(name, "/", 2)
		if len(parts) != 2 || parts[1] == "" {
			continue // skip the top-level ROMNIFLUX/ folder itself
		}
		rel := filepath.Clean(parts[1])
		if strings.HasPrefix(rel, "..") || filepath.IsAbs(rel) {
			continue
		}
		target := filepath.Join(dest, rel)
		if f.FileInfo().IsDir() {
			os.MkdirAll(target, 0o755)
			continue
		}
		if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
			return err
		}
		rc, err := f.Open()
		if err != nil {
			return err
		}
		out, err := os.OpenFile(target, os.O_WRONLY|os.O_CREATE|os.O_TRUNC, 0o644)
		if err != nil {
			rc.Close()
			return err
		}
		_, err = io.Copy(out, rc)
		out.Close()
		rc.Close()
		if err != nil {
			return err
		}
	}
	return nil
}

func shortcut(lnk, target, workdir, icon string) error {
	ps := fmt.Sprintf(`$ws = New-Object -ComObject WScript.Shell; $s = $ws.CreateShortcut('%s'); $s.TargetPath = '%s'; $s.WorkingDirectory = '%s'; $s.IconLocation = '%s,0'; $s.Save();`,
		lnk, target, workdir, icon)
	return exec.Command("powershell", "-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", ps).Run()
}

func registerUninstall(dest string) {
	unExe := filepath.Join(dest, "ROMNIFLUX-Uninstall.exe")
	k, _, err := registry.CreateKey(registry.CURRENT_USER,
		`Software\Microsoft\Windows\CurrentVersion\Uninstall\ROMNIFLUX`, registry.ALL_ACCESS)
	if err != nil {
		return
	}
	defer k.Close()
	k.SetStringValue("DisplayName", "ROMNIFLUX")
	k.SetStringValue("DisplayVersion", "1.0.5")
	k.SetStringValue("Publisher", "Rehoteq Technologies")
	k.SetStringValue("DisplayIcon", filepath.Join(dest, "ROMNIFLUX-App.exe"))
	k.SetStringValue("InstallLocation", dest)
	k.SetStringValue("UninstallString", `"`+unExe+`"`)
	k.SetDWordValue("NoModify", 1)
	k.SetDWordValue("NoRepair", 1)
	k.SetDWordValue("EstimatedSize", 116684)
}

func main() {
	dest := installDir()
	appExe := filepath.Join(dest, "ROMNIFLUX-App.exe")
	r := msg(fmt.Sprintf("Install ROMNIFLUX?\n\nIt will be placed in:\n%s\n\nA Desktop and Start Menu shortcut will be created.", dest),
		"ROMNIFLUX Setup", mbOKCancel|mbIconQuestion)
	if r != idOK {
		return
	}
	if appRunning(appExe) {
		msg("ROMNIFLUX is running.\n\nClose it from the tray (right-click the tray icon, Quit ROMNIFLUX), then run Setup again.",
			"ROMNIFLUX Setup", mbIconWarn)
		return
	}
	if err := extract(dest); err != nil {
		msg("Install failed:\n"+err.Error(), "ROMNIFLUX Setup", mbIconWarn)
		return
	}
	os.WriteFile(filepath.Join(dest, "ROMNIFLUX-Uninstall.exe"), uninstaller, 0o644)
	icon := appExe
	if d := shellDir("Desktop"); d != "" {
		shortcut(filepath.Join(d, "ROMNIFLUX.lnk"), appExe, dest, icon)
	}
	if p := shellDir("Programs"); p != "" {
		os.MkdirAll(filepath.Join(p, "ROMNIFLUX"), 0o755)
		shortcut(filepath.Join(p, "ROMNIFLUX", "ROMNIFLUX.lnk"), appExe, dest, icon)
	}
	registerUninstall(dest)
	if msg("ROMNIFLUX is installed.\n\nFind it on your Desktop and Start menu.\n\nOpen it now?", "ROMNIFLUX Setup", mbYesNo|mbIconInfo) == idYes {
		exec.Command("cmd", "/c", "start", "", appExe).Start()
	}
}
