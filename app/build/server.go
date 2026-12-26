/* ROMNIFLUX v3 - Local companion server.
   Runs on the studio laptop. Serves the studio and the companion page from the
   laptop itself and carries the phone pairing on the church LAN, so the phones
   and the studio need ZERO internet. Two ports:
     :8080 plain HTTP  - laptop opens http://localhost:8080 (cameras on the
        laptop itself work; phone cameras do NOT on plain http)
     :8443 TLS         - phones open https://<laptop-ip>:8443/companion.html
        A CA + certificate are generated on first run into this folder;
        install romniflux-ca.crt on each phone once (Android: Settings >
        Security > Install a certificate > CA certificate), then the camera
        works over the church WiFi with no internet at all. */
package main

import (
	"crypto/ecdsa"
	"crypto/elliptic"
	"crypto/rand"
	"crypto/tls"
	"crypto/x509"
	"crypto/x509/pkix"
	"embed"
	"encoding/json"
	"encoding/pem"
	"fmt"
	"io/fs"
	"log"
	"math/big"
	"net"
	"net/http"
	"os"
	"strconv"
	"path/filepath"
	"sync"
	"time"
)

//go:embed all:site
var siteFS embed.FS

type sess struct {
	mu     sync.Mutex
	offer  json.RawMessage
	answer json.RawMessage
	cice   []json.RawMessage // companion -> studio
	sice   []json.RawMessage // studio -> companion
	orient string
}

var (
	smu      sync.Mutex
	sessions = map[string]*sess{}
)

func getS(code string) *sess {
	smu.Lock()
	defer smu.Unlock()
	s := sessions[code]
	if s == nil {
		s = &sess{}
		sessions[code] = s
	}
	return s
}

func body(r *http.Request) json.RawMessage {
	defer r.Body.Close()
	b, err := ioReadAll(r)
	if err != nil || len(b) == 0 {
		return nil
	}
	return b
}

func ioReadAll(r *http.Request) ([]byte, error) {
	buf := make([]byte, 0, 64*1024)
	tmp := make([]byte, 32*1024)
	for {
		n, err := r.Body.Read(tmp)
		buf = append(buf, tmp[:n]...)
		if err != nil {
			if len(buf) > 0 {
				return buf, nil
			}
			return nil, err
		}
	}
}

// ---- Projector display bridge ----
// The studio pushes JPEG frames here (CORS open) and any display page - the
// projector window on this laptop or a second device on the church LAN -
// pulls them back. This is the path that works when the studio and the
// display page are NOT on the same address, which BroadcastChannel cannot
// cover (studio on github.io + display from the exe, or a separate box).
var (
	dmu      sync.Mutex
	dFrame   []byte
	dStreamN int
	dSeq     int64
	dWake    = make(chan struct{}, 1)
)

// storeFrame keeps only the newest frame: a late-arriving older frame must
// never overwrite a newer one, or the picture stutters backwards.
func storeFrame(b []byte, seq int64) {
	dmu.Lock()
	if seq != 0 && dSeq != 0 && seq < dSeq {
		dmu.Unlock()
		return
	}
	dFrame = b
	dStreamN++
	if seq != 0 {
		dSeq = seq
	}
	dmu.Unlock()
	select { case dWake <- struct{}{}: default: }
}

func corsOpen(w http.ResponseWriter) {
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", "POST, GET, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
}

var (
	sst    sync.Mutex
	dState []byte
)

func storeState(b []byte) {
	sst.Lock()
	dState = b
	sst.Unlock()
}

func latestState() []byte {
	sst.Lock()
	defer sst.Unlock()
	return dState
}

func addDisplayStateRoutes(mux *http.ServeMux) {
	mux.HandleFunc("OPTIONS /display/state", func(w http.ResponseWriter, r *http.Request) {
		corsOpen(w)
		w.WriteHeader(204)
	})
	mux.HandleFunc("POST /display/state", func(w http.ResponseWriter, r *http.Request) {
		corsOpen(w)
		b := body(r)
		if len(b) == 0 || len(b) > 512*1024 {
			http.Error(w, "bad body", 400)
			return
		}
		storeState(b)
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]bool{"ok": true})
	})
	mux.HandleFunc("GET /display/state", func(w http.ResponseWriter, r *http.Request) {
		corsOpen(w)
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		w.Write(latestState())
	})
}

func latestFrame() []byte {
	dmu.Lock()
	defer dmu.Unlock()
	return dFrame
}

func addDisplayRoutes(mux *http.ServeMux) {
	mux.HandleFunc("OPTIONS /display/frame", func(w http.ResponseWriter, r *http.Request) {
		corsOpen(w)
		w.WriteHeader(204)
	})
	mux.HandleFunc("POST /display/frame", func(w http.ResponseWriter, r *http.Request) {
		corsOpen(w)
		b := body(r)
		if len(b) == 0 {
			http.Error(w, "bad body", 400)
			return
		}
		seq, _ := strconv.ParseInt(r.Header.Get("X-Frame-Seq"), 10, 64)
		storeFrame(b, seq)
		w.WriteHeader(204)
	})
	// GET /display/frame?seq=N long-polls: it holds the request (up to 1s)
	// until a frame newer than N arrives, then returns it with its seq in
	// X-Frame-Seq. The display page loops this, so a new frame reaches it
	// the moment the studio posts one instead of waiting for the next poll.
	mux.HandleFunc("GET /display/frame", func(w http.ResponseWriter, r *http.Request) {
		corsOpen(w)
		w.Header().Set("Content-Type", "image/jpeg")
		w.Header().Set("Cache-Control", "no-store")
		if since, err := strconv.ParseInt(r.URL.Query().Get("seq"), 10, 64); err == nil && since > 0 {
			deadline := time.Now().Add(1000 * time.Millisecond)
			for time.Now().Before(deadline) {
				dmu.Lock()
				n := dSeq
				dmu.Unlock()
				if n > since {
					break
				}
				select {
				case <-dWake:
				case <-time.After(40 * time.Millisecond):
				}
			}
		}
		dmu.Lock()
		b, seq := dFrame, dSeq
		dmu.Unlock()
		if seq != 0 {
			w.Header().Set("X-Frame-Seq", strconv.FormatInt(seq, 10))
		}
		w.Write(b)
	})
}


// addBondRoutes is set by the desktop app build (app/bond.go) to expose the
// multi-network bond endpoints; the plain local-server build leaves it nil.
var addBondRoutes func(mux *http.ServeMux)

// addExeRoutes is set by the desktop app build (app/main.go) to serve the files
// the operator picks in the elevated app window (see exePickFile there).
var addExeRoutes func(mux *http.ServeMux)

func sigMux() http.Handler {
	mux := http.NewServeMux()

	if addBondRoutes != nil {
		addBondRoutes(mux)
	}
	if addExeRoutes != nil {
		addExeRoutes(mux)
	}
	addDisplayRoutes(mux)
	addDisplayStateRoutes(mux)
	mux.HandleFunc("POST /signal/{code}/offer", func(w http.ResponseWriter, r *http.Request) {
		b := body(r)
		if b == nil {
			http.Error(w, "bad body", 400)
			return
		}
		getS(r.PathValue("code")).mu.Lock()
		getS(r.PathValue("code")).offer = b
		getS(r.PathValue("code")).mu.Unlock()
		w.WriteHeader(204)
	})
	mux.HandleFunc("GET /signal/{code}/offer", func(w http.ResponseWriter, r *http.Request) {
		s := getS(r.PathValue("code"))
		s.mu.Lock()
		b := s.offer
		s.mu.Unlock()
		if b == nil {
			w.WriteHeader(204)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write(b)
	})
	mux.HandleFunc("POST /signal/{code}/answer", func(w http.ResponseWriter, r *http.Request) {
		b := body(r)
		if b == nil {
			http.Error(w, "bad body", 400)
			return
		}
		getS(r.PathValue("code")).mu.Lock()
		getS(r.PathValue("code")).answer = b
		getS(r.PathValue("code")).mu.Unlock()
		w.WriteHeader(204)
	})
	mux.HandleFunc("GET /signal/{code}/answer", func(w http.ResponseWriter, r *http.Request) {
		s := getS(r.PathValue("code"))
		s.mu.Lock()
		b := s.answer
		s.mu.Unlock()
		if b == nil {
			w.WriteHeader(204)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write(b)
	})
	mux.HandleFunc("POST /signal/{code}/companion_ice", func(w http.ResponseWriter, r *http.Request) {
		b := body(r)
		if b == nil {
			http.Error(w, "bad body", 400)
			return
		}
		s := getS(r.PathValue("code"))
		s.mu.Lock()
		s.cice = append(s.cice, b)
		s.mu.Unlock()
		w.WriteHeader(204)
	})
	mux.HandleFunc("POST /signal/{code}/studio_ice", func(w http.ResponseWriter, r *http.Request) {
		b := body(r)
		if b == nil {
			http.Error(w, "bad body", 400)
			return
		}
		s := getS(r.PathValue("code"))
		s.mu.Lock()
		s.sice = append(s.sice, b)
		s.mu.Unlock()
		w.WriteHeader(204)
	})
	mux.HandleFunc("GET /signal/{code}/studio_ice", func(w http.ResponseWriter, r *http.Request) {
		after := 0
		fmt.Sscanf(r.URL.Query().Get("after"), "%d", &after)
		s := getS(r.PathValue("code"))
		s.mu.Lock()
		items := []json.RawMessage{}
		if after < len(s.sice) {
			items = append(items, s.sice[after:]...)
		}
		next := len(s.sice)
		s.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"items": items, "next": next})
	})
	mux.HandleFunc("GET /signal/{code}/companion_ice", func(w http.ResponseWriter, r *http.Request) {
		after := 0
		fmt.Sscanf(r.URL.Query().Get("after"), "%d", &after)
		s := getS(r.PathValue("code"))
		s.mu.Lock()
		items := []json.RawMessage{}
		if after < len(s.cice) {
			items = append(items, s.cice[after:]...)
		}
		next := len(s.cice)
		s.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"items": items, "next": next})
	})
	mux.HandleFunc("POST /signal/{code}/orient", func(w http.ResponseWriter, r *http.Request) {
		var m map[string]string
		if err := json.Unmarshal(body(r), &m); err != nil || m["orient"] == "" {
			http.Error(w, "bad body", 400)
			return
		}
		getS(r.PathValue("code")).mu.Lock()
		getS(r.PathValue("code")).orient = m["orient"]
		getS(r.PathValue("code")).mu.Unlock()
		w.WriteHeader(204)
	})
	mux.HandleFunc("GET /signal/{code}/orient", func(w http.ResponseWriter, r *http.Request) {
		s := getS(r.PathValue("code"))
		s.mu.Lock()
		o := s.orient
		s.mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]string{"orient": o})
	})
	mux.HandleFunc("GET /lanips", func(w http.ResponseWriter, r *http.Request) {
		ips := []string{}
		ifaces, _ := net.Interfaces()
		for _, i := range ifaces {
			if i.Flags&net.FlagUp == 0 || i.Flags&net.FlagLoopback != 0 {
				continue
			}
			addrs, _ := i.Addrs()
			for _, a := range addrs {
				if ipn, ok := a.(*net.IPNet); ok && ipn.IP.To4() != nil {
					ips = append(ips, ipn.IP.String())
				}
			}
		}
		w.Header().Set("Content-Type", "application/json")
		json.NewEncoder(w).Encode(map[string]any{"ips": ips})
	})
	mux.HandleFunc("GET /ca.crt", func(w http.ResponseWriter, r *http.Request) {
		b, err := os.ReadFile("romniflux-ca.crt")
		if err != nil {
			http.Error(w, "no CA file", 404)
			return
		}
		w.Header().Set("Content-Type", "application/x-x509-ca-cert")
		w.Write(b)
	})
	sub, _ := fs.Sub(siteFS, "site")
	mux.Handle("GET /", http.FileServer(http.FS(sub)))
	return mux
}

func genCert(dir string) (tls.Certificate, error) {
	keyPath := filepath.Join(dir, "romniflux-server.key")
	crtPath := filepath.Join(dir, "romniflux-server.crt")
	caKeyPath := filepath.Join(dir, "romniflux-ca.key")
	caCrtPath := filepath.Join(dir, "romniflux-ca.crt")
	if _, err := os.Stat(crtPath); err == nil {
		return tls.LoadX509KeyPair(crtPath, keyPath)
	}
	caKey, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	caTmpl := &x509.Certificate{
		SerialNumber:          big.NewInt(1),
		Subject:               pkix.Name{CommonName: "ROMNIFLUX Local CA"},
		NotBefore:             time.Now().Add(-time.Hour),
		NotAfter:              time.Now().AddDate(10, 0, 0),
		IsCA:                  true,
		KeyUsage:              x509.KeyUsageCertSign | x509.KeyUsageDigitalSignature,
		BasicConstraintsValid: true,
	}
	caDER, err := x509.CreateCertificate(rand.Reader, caTmpl, caTmpl, &caKey.PublicKey, caKey)
	if err != nil {
		return tls.Certificate{}, err
	}
	ips := []net.IP{net.ParseIP("127.0.0.1")}
	ifaces, _ := net.Interfaces()
	for _, i := range ifaces {
		addrs, _ := i.Addrs()
		for _, a := range addrs {
			if ipn, ok := a.(*net.IPNet); ok && ipn.IP.To4() != nil {
				ips = append(ips, ipn.IP)
			}
		}
	}
	leafKey, _ := ecdsa.GenerateKey(elliptic.P256(), rand.Reader)
	leafTmpl := &x509.Certificate{
		SerialNumber: big.NewInt(2),
		Subject:      pkix.Name{CommonName: "ROMNIFLUX Studio"},
		NotBefore:    time.Now().Add(-time.Hour),
		NotAfter:     time.Now().AddDate(10, 0, 0),
		KeyUsage:     x509.KeyUsageDigitalSignature | x509.KeyUsageKeyEncipherment,
		ExtKeyUsage:  []x509.ExtKeyUsage{x509.ExtKeyUsageServerAuth},
		DNSNames:     []string{"localhost"},
		IPAddresses:  ips,
	}
	leafDER, err := x509.CreateCertificate(rand.Reader, leafTmpl, &x509.Certificate{Raw: caDER}, &leafKey.PublicKey, caKey)
	if err != nil {
		return tls.Certificate{}, err
	}
	caKeyDER, _ := x509.MarshalECPrivateKey(caKey)
	leafKeyDER, _ := x509.MarshalECPrivateKey(leafKey)
	os.WriteFile(caCrtPath, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: caDER}), 0644)
	os.WriteFile(caKeyPath, pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: caKeyDER}), 0600)
	os.WriteFile(crtPath, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: leafDER}), 0644)
	os.WriteFile(keyPath, pem.EncodeToMemory(&pem.Block{Type: "EC PRIVATE KEY", Bytes: leafKeyDER}), 0600)
	cert, err := x509.ParseCertificate(leafDER)
	if err != nil {
		return tls.Certificate{}, err
	}
	return tls.Certificate{
		Certificate: [][]byte{leafDER, caDER},
		PrivateKey:  leafKey,
		Leaf:        cert,
	}, nil
}

func runLocalServer() {
	httpAddr, tlsAddr := ":8080", ":8443"
	if len(os.Args) > 1 {
		httpAddr = os.Args[1]
	}
	if len(os.Args) > 2 {
		tlsAddr = os.Args[2]
	}
	cert, err := genCert(".")
	if err != nil {
		log.Println("certificate generation failed, phones will need the flag route:", err)
	}
	h := sigMux()
	go func() {
		srv := &http.Server{Addr: httpAddr, Handler: h}
		log.Println("ROMNIFLUX local server: studio opens http://localhost" + httpAddr)
		log.Println("phones (after installing romniflux-ca.crt) open https://<this-pc-ip>" + tlsAddr + "/companion.html")
		log.Fatal(srv.ListenAndServe())
	}()
	srv := &http.Server{Addr: tlsAddr, Handler: h, TLSConfig: &tls.Config{Certificates: []tls.Certificate{cert}}}
	log.Println("TLS listening on " + tlsAddr)
	log.Fatal(srv.ListenAndServeTLS("", ""))
}
