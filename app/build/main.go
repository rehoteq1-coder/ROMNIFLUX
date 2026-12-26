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
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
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

func main() {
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
	/* Open the studio full screen, matching the browser they are used to. */
	procShowWindow.Call(uintptr(unsafe.Pointer(w.Window())), 3 /* SW_MAXIMIZE */)
	if w == nil {
		/* No WebView2 runtime: fall back to the normal browser so the studio
		   still opens, and keep the local server running until Quit. */
		exec.Command("cmd", "/c", "start", "", "http://localhost:8080/").Start()
		fmt.Println("window engine failed, opened the browser instead")
		select {}
	}
	appHwnd = uintptr(unsafe.Pointer(w.Window()))
	cb := syscall.NewCallback(wndProc)
	old, _, _ := procGetWndProc.Call(appHwnd, uintptr(gwlpWndProc))
	oldProc = old
	procSetWndProc.Call(appHwnd, uintptr(gwlpWndProc), cb)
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
