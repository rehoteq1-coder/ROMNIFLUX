/* ROMNIFLUX App v1 — the standalone desktop window.
   One exe that replaces the browser for the studio:
   - serves the embedded ROMNIFLUX site locally (the same companion server as
     the package, so phone pairing on the church LAN keeps working)
   - opens the studio in a clean window with no browser chrome
   - the X parks the app in the system tray; tray menu has Open and Quit
   - keeps the system awake while the app is open, and keeps the SCREEN awake
     while ON AIR (the studio calls setAwake when the stream starts and ends;
     browsers ignore that call)
   - starts MediaMTX from its own folder or a relay folder beside it when
     present, so GO LIVE pushes to YouTube and Facebook as in the package */
//go:build windows

package main

import (
	_ "embed"
	"crypto/rand"
	"encoding/hex"
	"fmt"
	"io"
	"mime"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"unsafe"

	"github.com/getlantern/systray"
	"github.com/jchv/go-webview2"
)

//go:embed icon.ico
var iconICO []byte

const (
	esContinuous      = 0x80000000
	esSystemRequired  = 0x00000001
	esDisplayRequired = 0x00000002
	swHide            = 0
	swShow            = 5
	wmClose           = 0x0010
	gwlpWndProc       = ^uintptr(3) // -4 on 64-bit
)

var (
	user32   = syscall.NewLazyDLL("user32.dll")
	kernel32 = syscall.NewLazyDLL("kernel32.dll")

	procSetExecution  = kernel32.NewProc("SetThreadExecutionState")
	procShowWindow    = user32.NewProc("ShowWindow")
	procSetForeground = user32.NewProc("SetForegroundWindow")
	procSetWndProc    = user32.NewProc("SetWindowLongPtrW")
	procGetWndProc    = user32.NewProc("GetWindowLongPtrW")
	procCallWndProc   = user32.NewProc("CallWindowProcW")
	procCreateMutexW  = kernel32.NewProc("CreateMutexW")
	procMessageBoxW   = user32.NewProc("MessageBoxW")
)

var (
	appHwnd  uintptr
	oldProc  uintptr
	relayCmd *exec.Cmd
)

func setExecution(flags uint32) { procSetExecution.Call(uintptr(flags)) }

/* The X button parks the app in the tray instead of closing it. */
func wndProc(h, msg, wp, lp uintptr) uintptr {
	if msg == wmClose {
		procShowWindow.Call(h, swHide)
		return 0
	}
	r, _, _ := procCallWndProc.Call(oldProc, h, msg, wp, lp)
	return r
}

func startRelay() *exec.Cmd {
	exe, err := os.Executable()
	if err != nil {
		return nil
	}
	dir := filepath.Dir(exe)
	for _, c := range []string{dir, filepath.Join(dir, "relay")} {
		mm := filepath.Join(c, "mediamtx.exe")
		if _, e := os.Stat(mm); e != nil {
			continue
		}
		args := []string{}
		if _, e2 := os.Stat(filepath.Join(c, "mediamtx.yml")); e2 == nil {
			args = append(args, "mediamtx.yml")
		}
		cmd := exec.Command(mm, args...)
		cmd.Dir = c
		if err := cmd.Start(); err == nil {
			return cmd
		}
		return nil
	}
	return nil
}

func stopRelay() {
	if relayCmd != nil && relayCmd.Process != nil {
		relayCmd.Process.Kill()
		relayCmd = nil
	}
}

func onTrayReady() {
	systray.SetIcon(iconICO)
	systray.SetTooltip("ROMNIFLUX — church live production (running in the background)")
	mOpen := systray.AddMenuItem("Open ROMNIFLUX", "Show the studio window")
	systray.AddSeparator()
	mQuit := systray.AddMenuItem("Quit ROMNIFLUX", "Close the app completely")
	go func() {
		for {
			select {
			case <-mOpen.ClickedCh:
				if appHwnd != 0 {
					procShowWindow.Call(appHwnd, swShow)
					procSetForeground.Call(appHwnd)
				}
			case <-mQuit.ClickedCh:
				stopRelay()
				systray.Quit()
				return
			}
		}
	}()
}

func onTrayExit() { os.Exit(0) }

func sayBox(text string) {
	t, _ := syscall.UTF16PtrFromString(text)
	c, _ := syscall.UTF16PtrFromString("ROMNIFLUX")
	procMessageBoxW.Call(0, uintptr(unsafe.Pointer(t)), uintptr(unsafe.Pointer(c)), 0)
}

func main() {
	/* One studio at a time. A second launch used to die quietly (the browser
	   engine user-data folder is locked by the first), which looked like
	   "the app does nothing"; say so out loud instead. */
	muName, _ := syscall.UTF16PtrFromString("ROMNIFLUX_APP_SINGLE")
	if _, _, muErr := procCreateMutexW.Call(0, 0, uintptr(unsafe.Pointer(muName))); muErr == syscall.ERROR_ALREADY_EXISTS {
		sayBox("ROMNIFLUX is already running.\n\nLook for its icon near the clock (bottom-right, you may need to click the ^ arrow) and choose Open ROMNIFLUX.\n\nIf no icon is there, close the old copy in Task Manager (ROMNIFLUX-App.exe and mediamtx.exe) and start it again.")
		return
	}
	addExeRoutes = exeUploadRoutes
	go runLocalServer()
	relayCmd = startRelay()
	/* The laptop stays awake while the app is open; the screen also stays on
	   from the moment the stream starts until it ends. */
	setExecution(esContinuous | esSystemRequired)
	go systray.Run(onTrayReady, onTrayExit)

	w := webview2.NewWithOptions(webview2.WebViewOptions{
		Debug:     false,
		AutoFocus: true,
		WindowOptions: webview2.WindowOptions{
			Title:     "ROMNIFLUX",
			Center:    true,
			Width:     1280,
			Height:    800,
			IconId:    1,
		},
	})
	if w == nil {
		/* No WebView2 window: say so, then fall back to the normal browser so
		   the studio still opens, and keep the local server running. */
		fmt.Println("window engine failed, opened the browser instead")
		sayBox("ROMNIFLUX could not open its own window just now.\n\nThe studio is opening in your browser instead, at http://localhost:8080/.\n\nIf this happens every time, close other ROMNIFLUX copies in Task Manager first.")
		exec.Command("cmd", "/c", "start", "", "http://localhost:8080/").Start()
		select {}
	}
	/* Open the studio full screen, matching the browser they are used to. */
	procShowWindow.Call(uintptr(unsafe.Pointer(w.Window())), 3 /* SW_MAXIMIZE */)
	appHwnd = uintptr(unsafe.Pointer(w.Window()))
	cb := syscall.NewCallback(wndProc)
	old, _, _ := procGetWndProc.Call(appHwnd, uintptr(gwlpWndProc))
	oldProc = old
	procSetWndProc.Call(appHwnd, uintptr(gwlpWndProc), cb)
	w.Bind("pickFile", func(filter string) interface{} {
		return exePickFile(filter)
	})
	w.Bind("setAwake", func(on bool) {
		if on {
			setExecution(esContinuous | esSystemRequired | esDisplayRequired)
		} else {
			setExecution(esContinuous | esSystemRequired)
		}
	})
	w.Navigate("http://localhost:8080/")
	w.Run()
}

/* exePickFile: opens the real Windows file dialog even though this app runs as
   administrator. When a host process is elevated, the built-in WebView2 file
   dialog silently refuses to show, so every picker button looked dead. The
   dialog here runs through PowerShell (un-elevated child), the chosen files
   land in a temp folder, and the page reads them back over loopback-only
   /local-uploads/ URLs. */
func exePickFile(filter string) interface{} {
	ps := "Add-Type -AssemblyName System.Windows.Forms\n" +
		"$f = New-Object System.Windows.Forms.Form\n" +
		"$f.TopMost = $true\n$f.ShowInTaskbar = $false\n" +
		"$d = New-Object System.Windows.Forms.OpenFileDialog\n" +
		"$d.Title = 'Choose files for ROMNIFLUX'\n" +
		"$d.Filter = '" + strings.ReplaceAll(filter, "'", "''") + "'\n" +
		"$d.Multiselect = $true\n" +
		"if ($d.ShowDialog($f) -eq [System.Windows.Forms.DialogResult]::OK) { $d.FileNames }"
	out, err := exec.Command("powershell", "-NoProfile", "-STA", "-Command", ps).Output()
	if err != nil {
		return map[string]any{"error": fmt.Sprintf("file window failed: %v", err)}
	}
	root := filepath.Join(os.TempDir(), "ROMNIFLUX-uploads")
	os.RemoveAll(root)
	if mkErr := os.MkdirAll(root, 0755); mkErr != nil {
		return map[string]any{"error": "could not prepare the upload folder"}
	}
	picked := map[string]bool{}
	files := []map[string]string{}
	for _, line := range strings.Split(strings.TrimSpace(string(out)), "\n") {
		line = strings.TrimSpace(line)
		if line == "" || picked[line] {
			continue
		}
		picked[line] = true
		buf := make([]byte, 8)
		if _, e := rand.Read(buf); e != nil {
			continue
		}
		id := hex.EncodeToString(buf)
		name := filepath.Base(line)
		dir := filepath.Join(root, id)
		if mkErr := os.MkdirAll(dir, 0755); mkErr != nil {
			continue
		}
		dst := filepath.Join(dir, name)
		src, oErr := os.Open(line)
		if oErr != nil {
			continue
		}
		dstF, cErr := os.Create(dst)
		if cErr != nil {
			src.Close()
			continue
		}
		_, cErr = io.Copy(dstF, src)
		src.Close()
		dstF.Close()
		if cErr != nil {
			continue
		}
		files = append(files, map[string]string{
			"name": name,
			"url":  "/local-uploads/" + id + "/" + name,
		})
	}
	return map[string]any{"files": files}
}

/* exeUploadRoutes: loopback-only serving of the picked files. */
func exeUploadRoutes(mux *http.ServeMux) {
	mux.HandleFunc("/local-uploads/", func(w2 http.ResponseWriter, r *http.Request) {
		host := r.RemoteAddr
		if h, _, e := net.SplitHostPort(r.RemoteAddr); e == nil {
			host = h
		}
		if host != "127.0.0.1" && host != "::1" && host != "localhost" {
			http.Error(w2, "local only", http.StatusForbidden)
			return
		}
		rest := strings.TrimPrefix(r.URL.Path, "/local-uploads/")
		parts := strings.SplitN(rest, "/", 2)
		if len(parts) != 2 || len(parts[0]) != 16 || len(parts[1]) == 0 || strings.Contains(parts[1], "/") {
			http.Error(w2, "not found", http.StatusNotFound)
			return
		}
		name := filepath.Base(parts[1])
		p := filepath.Join(os.TempDir(), "ROMNIFLUX-uploads", parts[0], name)
		f, e := os.Open(p)
		if e != nil {
			http.Error(w2, "not found", http.StatusNotFound)
			return
		}
		defer f.Close()
		w2.Header().Set("Content-Type", mime.TypeByExtension(filepath.Ext(name)))
		io.Copy(w2, f)
	})
}

