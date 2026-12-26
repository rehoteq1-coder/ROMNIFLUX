/* ROMNIFLUX Bond v1 — multi-network switching inside the desktop app.
   Watches every internet line the laptop has (Wi-Fi hotspot, USB tether,
   cellular modem), probes each one every few seconds, and when the line the
   traffic rides dies, flips Windows interface metrics with netsh so ALL
   traffic (MediaMTX push to YouTube included) moves to the healthy line.
   The studio sees live link health on the Broadcast panel via /api/bond/*.
   True bandwidth combining (splitting one stream across two lines) needs a
   cloud-side re-combiner and comes later; this stage is monitoring + failover,
   which is what keeps a church stream alive when the hotspot drops. */
//go:build windows

package main

import (
	"encoding/json"
	"net"
	"net/http"
	"os/exec"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/sys/windows"
)

const (
	bondProbeTimeout = 4 * time.Second
	bondTick         = 4 * time.Second
	bondFailSwitch   = 3 // consecutive failed rounds before we switch away
)

type bondLink struct {
	Name    string `json:"name"`
	Kind    string `json:"kind"`
	IP      string `json:"ip"`
	IfIndex int    `json:"ifIndex"`
	OK      bool   `json:"ok"`
	MS      int    `json:"ms"`
	Active  bool   `json:"active"`
	Fails   int    `json:"-"`
}

var (
	bondMu        sync.Mutex
	evMu          sync.Mutex
	bondMode      = "failover" // failover | off | single:<ifIndex>
	bondLinks     []bondLink
	bondEvents    []string
	bondElevated  bool
	bondSwitched  bool
	bondBaseMet   = map[int]int{}
	bondLastSwTo  int
	bondLastChurn time.Time
	bondDeadIdx   int
	bondDeadOK    int
)

func bondEvent(s string) {
	evMu.Lock()
	defer evMu.Unlock()
	stamp := time.Now().Format("3:04 PM")
	bondEvents = append(bondEvents, stamp+" "+s)
	if len(bondEvents) > 12 {
		bondEvents = bondEvents[len(bondEvents)-12:]
	}
}

/* Which line Windows is actually sending internet traffic out of right now. */
func bondDefaultIP() string {
	c, err := net.DialTimeout("udp", "8.8.8.8:80", 2*time.Second)
	if err != nil {
		return ""
	}
	defer c.Close()
	if la, ok := c.LocalAddr().(*net.UDPAddr); ok {
		return la.IP.String()
	}
	return ""
}

/* Classify an adapter by its Windows friendly name, skipping the virtual and
   dead-end ones (Hyper-V, VMware, Bluetooth, loopback, TUN). */
func bondClassify(name string) (kind string, ok bool) {
	l := strings.ToLower(name)
	for _, bad := range []string{"loopback", "virtual", "vmware", "virtualbox", "hyper-v", "vethernet", "bluetooth", "wsl", "tap-", "tun-", "km-test"} {
		if strings.Contains(l, bad) {
			return "", false
		}
	}
	switch {
	case strings.Contains(l, "wi-fi"), strings.Contains(l, "wlan"):
		return "Wi-Fi", true
	case strings.Contains(l, "cellular"), strings.Contains(l, "mobile broadband"), strings.Contains(l, "wwan"):
		return "Mobile data", true
	case strings.Contains(l, "ethernet"), strings.Contains(l, "local area"):
		return "Ethernet / USB", true
	}
	return "Other", true
}

/* Probe one line by binding the request to that line's own IP. */
func bondProbe(ip string) (int, bool) {
	dialer := &net.Dialer{
		Timeout:   bondProbeTimeout,
		LocalAddr: &net.TCPAddr{IP: net.ParseIP(ip)},
	}
	client := &http.Client{Timeout: bondProbeTimeout + time.Second, Transport: &http.Transport{DialContext: dialer.DialContext}}
	for _, url := range []string{"http://www.gstatic.com/generate_204", "http://detectportal.firefox.com/success.txt"} {
		t0 := time.Now()
		resp, err := client.Get(url)
		if err == nil {
			resp.Body.Close()
			return int(time.Since(t0).Milliseconds()), true
		}
	}
	return 0, false
}

/* netsh helpers: read every interface's IPv4 route metric, then set one. */
func bondReadMetrics() map[int]int {
	out, err := exec.Command("netsh", "interface", "ipv4", "show", "interfaces").CombinedOutput()
	m := map[int]int{}
	if err != nil {
		return m
	}
	for _, line := range strings.Split(string(out), "\n") {
		f := strings.Fields(line)
		if len(f) >= 2 {
			idx, e1 := strconv.Atoi(f[0])
			met, e2 := strconv.Atoi(f[1])
			if e1 == nil && e2 == nil {
				m[idx] = met
			}
		}
	}
	return m
}

func bondSetMetric(idx, met int) error {
	return exec.Command("netsh", "interface", "ipv4", "set", "interface", strconv.Itoa(idx), "metric="+strconv.Itoa(met)).Run()
}

func bondIsElevated() bool {
	tok, err := windows.OpenCurrentProcessToken()
	if err != nil {
		return false
	}
	defer tok.Close()
	return tok.IsElevated()
}

func bondRefresh() {
	type cand struct {
		name, kind, ip string
		idx            int
	}
	cands := []cand{}
	ifaces, _ := net.Interfaces()
	for _, i := range ifaces {
		if i.Flags&net.FlagUp == 0 || i.Flags&net.FlagLoopback != 0 {
			continue
		}
		kind, ok := bondClassify(i.Name)
		if !ok {
			continue
		}
		addrs, _ := i.Addrs()
		for _, a := range addrs {
			if ipn, is := a.(*net.IPNet); is && ipn.IP.To4() != nil {
				cands = append(cands, cand{i.Name, kind, ipn.IP.String(), i.Index})
			}
		}
	}
	active := bondDefaultIP()
	links := []bondLink{}
	var wg sync.WaitGroup
	results := make([]bondLink, len(cands))
	for k, c := range cands {
		wg.Add(1)
		go func(k int, c cand) {
			defer wg.Done()
			ms, ok := bondProbe(c.ip)
			results[k] = bondLink{Name: c.name, Kind: c.kind, IP: c.ip, IfIndex: c.idx, OK: ok, MS: ms}
		}(k, c)
	}
	wg.Wait()
	for _, r := range results {
		if r.Active = (r.IP == active && r.IP != ""); r.Active {
			if !r.OK {
				r.Fails++
			} else {
				r.Fails = 0
			}
		}
		links = append(links, r)
	}
	sort.Slice(links, func(i, j int) bool { return links[i].Name < links[j].Name })

	bondMu.Lock()
	defer bondMu.Unlock()
	bondLinks = links

	mode := bondMode
	if mode == "off" {
		if bondSwitched {
			bondRestore()
		}
		return
	}
	if !bondElevated {
		return // probing and display still work; switching needs administrator
	}

	if strings.HasPrefix(mode, "single:") {
		want, _ := strconv.Atoi(strings.TrimPrefix(mode, "single:"))
		bondPinTo(want, links)
		return
	}

	/* Auto failover: only act when the line in use has been dead for
	   bondFailSwitch rounds in a row and another line is healthy. */
	var dead, best *bondLink
	for k := range links {
		l := links[k]
		if l.Active && !l.OK {
			dead = &links[k]
		}
		if l.OK {
			if best == nil || l.MS < best.MS {
				best = &links[k]
			}
		}
	}
	if dead != nil && dead.Fails >= bondFailSwitch && best != nil && best.IfIndex != dead.IfIndex {
		bondSwitchTo(dead.IfIndex, best.IfIndex, dead.Name, best.Name)
	}

	/* The line we fled from came back and stayed healthy: hand the network
	   back to Windows' own preferred route. */
	if bondSwitched && bondDeadIdx != 0 && mode == "failover" {
		for k := range links {
			l := links[k]
			if l.IfIndex == bondDeadIdx {
				if l.OK {
					bondDeadOK++
					if bondDeadOK >= 3 {
						bondRestore()
					}
				} else {
					bondDeadOK = 0
				}
			}
		}
	}
}

/* Flip route metrics: the dead line sinks, the healthy line rises. */
func bondSwitchTo(deadIdx, goodIdx int, deadName, goodName string) {
	if time.Since(bondLastChurn) < 6*time.Second {
		return
	}
	bondLastChurn = time.Now()
	if !bondSwitched {
		bondBaseMet = bondReadMetrics()
	}
	_ = bondSetMetric(deadIdx, 200)
	_ = bondSetMetric(goodIdx, 5)
	bondSwitched = true
	bondLastSwTo = goodIdx
	bondDeadIdx = deadIdx
	bondDeadOK = 0
	bondEvent("network " + deadName + " died → switched traffic to " + goodName)
}

func bondPinTo(want int, links []bondLink) {
	if want <= 0 {
		return
	}
	if bondLastSwTo == want && bondSwitched {
		return
	}
	if !bondSwitched {
		bondBaseMet = bondReadMetrics()
	}
	for _, l := range links {
		if l.IfIndex == want {
			_ = bondSetMetric(want, 5)
		} else {
			_ = bondSetMetric(l.IfIndex, 200)
		}
	}
	bondSwitched = true
	bondLastSwTo = want
	for _, l := range links {
		if l.IfIndex == want {
			bondEvent("traffic pinned to " + l.Name)
		}
	}
}

/* Put every metric back the way Windows had it before we touched anything. */
func bondRestore() {
	if !bondSwitched {
		return
	}
	for idx, met := range bondBaseMet {
		_ = bondSetMetric(idx, met)
	}
	bondSwitched = false
	bondLastSwTo = 0
	bondDeadIdx = 0
	bondDeadOK = 0
	bondEvent("networks restored to Windows defaults")
}

func bondLoop() {
	bondMu.Lock()
	bondElevated = bondIsElevated()
	bondMu.Unlock()
	for {
		bondRefresh()
		time.Sleep(bondTick)
	}
}

func bondStatusJSON() []byte {
	bondMu.Lock()
	defer bondMu.Unlock()
	evMu.Lock()
	events := append([]string{}, bondEvents...)
	evMu.Unlock()
	for i, j := 0, len(events)-1; i < j; i, j = i+1, j-1 {
		events[i], events[j] = events[j], events[i]
	}
	out, _ := json.Marshal(map[string]any{
		"mode":     bondMode,
		"elevated": bondElevated,
		"switched": bondSwitched,
		"links":    bondLinks,
		"events":   events,
		"ts":       time.Now().Unix(),
	})
	return out
}

func bondRegister(mux *http.ServeMux) {
	mux.HandleFunc("GET /api/bond/status", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		w.Write(bondStatusJSON())
	})
	mux.HandleFunc("POST /api/bond/mode", func(w http.ResponseWriter, r *http.Request) {
		var m struct {
			Mode    string `json:"mode"`
			IfIndex int    `json:"ifIndex"`
		}
		if err := json.NewDecoder(r.Body).Decode(&m); err != nil || m.Mode == "" {
			http.Error(w, "bad body", 400)
			return
		}
		bondMu.Lock()
		switch m.Mode {
		case "failover", "off":
			bondMode = m.Mode
		case "single":
			bondMode = "single:" + strconv.Itoa(m.IfIndex)
		default:
			http.Error(w, "bad mode", 400)
			bondMu.Unlock()
			return
		}
		bondMu.Unlock()
		bondEvent("bond mode set to " + m.Mode)
		bondRefresh()
		w.WriteHeader(204)
	})
}

func init() { addBondRoutes = bondRegister }
