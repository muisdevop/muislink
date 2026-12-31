package main

import (
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

type dashboard struct {
	store          *adminStore
	digest         [32]byte
	proxy          bool
	packets, bytes atomic.Uint64
	disconnects    map[string]uint64 // guarded by hub.mu
	limitMu        sync.Mutex
	reset          time.Time
	requests       int
}

func newDashboard(token string, tls, proxy bool) (*dashboard, error) {
	if token == "" {
		return nil, nil
	}
	if !tls && !proxy {
		return nil, errors.New("dashboard requires TLS or an isolated MUISLINK_PRIVATE_PROXY=1 listener")
	}
	raw, err := hex.DecodeString(token)
	var seen [256]bool
	distinct := 0
	for _, b := range raw {
		if !seen[b] {
			seen[b] = true
			distinct++
		}
	}
	if err != nil || len(raw) != 32 || distinct < 16 {
		return nil, errors.New("MUISLINK_ADMIN_TOKEN must encode 32 random bytes as 64 hex characters")
	}
	return &dashboard{digest: sha256.Sum256([]byte(token)), proxy: proxy && !tls, disconnects: make(map[string]uint64)}, nil
}

func disconnectCategory(reason string) string {
	switch reason {
	case "normal_close", "write_failed", "read_failed", "invalid_packet", "premature_packet", "queue_timeout", "ping_failed", "invite_expired", "session_expired", "canceled":
		return reason
	default:
		return "other"
	}
}

type overview struct {
	Healthy     bool              `json:"healthy"`
	Active      int               `json:"active"`
	Waiting     int               `json:"waiting"`
	Packets     uint64            `json:"packets"`
	Bytes       uint64            `json:"bytes"`
	Disconnects map[string]uint64 `json:"disconnects"`
}

func (h *hub) overview() overview {
	h.mu.Lock()
	defer h.mu.Unlock()
	d := h.admin
	s := overview{Healthy: true, Packets: d.packets.Load(), Bytes: d.bytes.Load(), Disconnects: make(map[string]uint64)}
	for _, r := range h.rooms {
		if r.joined {
			s.Active++
		} else {
			s.Waiting++
		}
	}
	for k, v := range d.disconnects {
		s.Disconnects[k] = v
	}
	return s
}

// A fixed process-wide budget avoids retaining client addresses.
func (d *dashboard) allow(now time.Time) bool {
	d.limitMu.Lock()
	defer d.limitMu.Unlock()
	if !now.Before(d.reset) {
		d.requests = 0
		d.reset = now.Add(time.Minute)
	}
	if d.requests >= 60 {
		return false
	}
	d.requests++
	return true
}

func (h *hub) serveAdmin(w http.ResponseWriter, r *http.Request) {
	d := h.admin
	hdr := w.Header()
	hdr.Set("Cache-Control", "no-store")
	hdr.Set("Referrer-Policy", "no-referrer")
	hdr.Set("X-Content-Type-Options", "nosniff")
	hdr.Set("Content-Security-Policy", "default-src 'none'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
	proto := r.Header.Values("X-Forwarded-Proto")
	if r.TLS == nil && !(d.proxy && len(proto) == 1 && proto[0] == "https") {
		w.WriteHeader(403)
		return
	}
	if d.store != nil && (r.Method == "POST" || (r.Method == "GET" && len(r.Header.Values("Authorization")) == 0 && r.Header.Get("Accept") != "application/json")) {
		h.manage(w, r)
		return
	}
	if r.URL.RawQuery != "" || r.URL.ForceQuery || r.ContentLength != 0 || len(r.TransferEncoding) > 0 {
		hdr.Set("Connection", "close")
		w.WriteHeader(400)
		return
	}
	if r.Method != "GET" {
		hdr.Set("Allow", "GET")
		w.WriteHeader(405)
		return
	}
	if !d.allow(time.Now()) {
		hdr.Set("Retry-After", "60")
		w.WriteHeader(429)
		return
	}
	auth := r.Header.Values("Authorization")
	if len(auth) == 0 && r.Header.Get("Accept") != "application/json" {
		hdr.Set("Content-Type", "text/html; charset=utf-8")
		io.WriteString(w, adminPage)
		return
	}
	digest := sha256.Sum256([]byte(strings.TrimPrefix(r.Header.Get("Authorization"), "Bearer ")))
	if len(auth) != 1 || !strings.HasPrefix(auth[0], "Bearer ") || subtle.ConstantTimeCompare(digest[:], d.digest[:]) != 1 {
		hdr.Set("WWW-Authenticate", "Bearer")
		w.WriteHeader(401)
		return
	}
	hdr.Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(h.overview())
}
