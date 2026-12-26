/* ROMNIFLUX Uninstall - removes the app, its shortcuts and its
   Add/Remove Programs entry, then removes itself. */
//go:build windows

package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

const (
	mbYesNo          = 0x4
	mbIconQuestion   = 0x20
	mbIconInfo       = 0x40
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

func main() {
	if msg("Remove ROMNIFLUX from this computer?\n\nThe desktop and Start Menu shortcuts are removed too.", "ROMNIFLUX Uninstall", mbYesNo|mbIconQuestion) != idYes {
		return
	}
	exe, _ := os.Executable()
	dir := filepath.Dir(exe)

	if d := shellDir("Desktop"); d != "" {
		os.Remove(filepath.Join(d, "ROMNIFLUX.lnk"))
	}
	if p := shellDir("Programs"); p != "" {
		os.Remove(filepath.Join(p, "ROMNIFLUX", "ROMNIFLUX.lnk"))
		os.Remove(filepath.Join(p, "ROMNIFLUX"))
	}
	registry.DeleteKey(registry.CURRENT_USER, `Software\Microsoft\Windows\CurrentVersion\Uninstall\ROMNIFLUX`)

	/* The uninstaller lives inside the folder it deletes: move itself out
	   first, then remove the whole folder. */
	tmp := filepath.Join(os.TempDir(), "ROMNIFLUX-Uninstall-tmp.exe")
	os.Rename(exe, tmp)
	os.RemoveAll(dir)
	os.Remove(tmp)

	msg("ROMNIFLUX was removed.", "ROMNIFLUX Uninstall", mbIconInfo)
}
