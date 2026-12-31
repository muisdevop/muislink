// MUISLink is a transient rendezvous and encrypted packet relay. It never stores payloads.
package main

import (
	"context"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha1"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"flag"
	"fmt"
	"github.com/coder/websocket"
	"log"
	"net"
	"net/http"
	"os"
	"regexp"
	"strings"
	"sync"
	"time"
)

const maxPacket = 2 << 20

var roomID = regexp.MustCompile(`^[0-9a-f]{64}$`)

type registration struct {
	Op   string `json:"op"`
	Room string `json:"room"`
}
type room struct {
	paired, done chan struct{}
	queue        [2]chan []byte
	joined       bool // guarded by hub.mu
}
type hub struct {
	mu                        sync.Mutex
	rooms                     map[string]*room
	wait, lifetime            time.Duration
	pingInterval, pongTimeout time.Duration
	slots                     chan struct{}
	stun, turn                []string
	secret                    string
}

func newHub() *hub {
	return &hub{
		rooms: make(map[string]*room), slots: make(chan struct{}, 128),
		wait: 5 * time.Minute, lifetime: 2 * time.Hour,
		pingInterval: 25 * time.Second, pongTimeout: 8 * time.Second,
	}
}
func (h *hub) reserve(reg registration) (*room, int, string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if !roomID.MatchString(reg.Room) {
		return nil, 0, "invalid"
	}
	r := h.rooms[reg.Room]
	switch reg.Op {
	case "create":
		if r != nil {
			return nil, 0, "busy"
		}
		if len(h.rooms) >= cap(h.slots)/2 {
			return nil, 0, "capacity"
		}
		r = &room{paired: make(chan struct{}), done: make(chan struct{}), queue: [2]chan []byte{make(chan []byte, 3), make(chan []byte, 3)}}
		h.rooms[reg.Room] = r
		return r, 0, ""
	case "join":
		if r == nil || r.joined {
			return nil, 0, "unavailable"
		}
		r.joined = true
		close(r.paired)
		return r, 1, ""
	default:
		return nil, 0, "invalid"
	}
}
func (h *hub) remove(id string, r *room) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.rooms[id] == r {
		delete(h.rooms, id)
		close(r.done)
	}
}
func (h *hub) iceServers() []map[string]any {
	out := make([]map[string]any, 0, 2)
	if len(h.stun) > 0 {
		out = append(out, map[string]any{"urls": h.stun})
	}
	if len(h.turn) > 0 && h.secret != "" {
		var salt [12]byte
		rand.Read(salt[:])
		user := fmt.Sprintf("%d:%s", time.Now().Add(h.lifetime+5*time.Minute).Unix(), hex.EncodeToString(salt[:]))
		// The coturn REST credential convention uses HMAC-SHA1.
		mac := hmac.New(sha1.New, []byte(h.secret))
		mac.Write([]byte(user))
		out = append(out, map[string]any{"urls": h.turn, "username": user, "credential": base64.StdEncoding.EncodeToString(mac.Sum(nil))})
	}
	return out
}
func write(c *websocket.Conn, typ websocket.MessageType, b []byte) error {
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	defer cancel()
	return c.Write(ctx, typ, b)
}
func send(c *websocket.Conn, v any) error {
	b, _ := json.Marshal(v)
	return write(c, websocket.MessageText, b)
}
func fail(c *websocket.Conn, reason string) {
	_ = send(c, map[string]string{"op": "error", "reason": reason})
}
func (h *hub) socket(w http.ResponseWriter, req *http.Request) {
	origins := req.Header.Values("Origin")
	if len(origins) > 1 || (len(origins) == 1 && origins[0] != "https://muislink.invalid" && origins[0] != "https://reach.invalid") {
		http.Error(w, "origin denied", 403)
		return
	}
	select {
	case h.slots <- struct{}{}:
		defer func() { <-h.slots }()
	default:
		http.Error(w, "capacity", 503)
		return
	}
	c, err := websocket.Accept(w, req, &websocket.AcceptOptions{OriginPatterns: []string{"muislink.invalid", "reach.invalid"}})
	if err != nil {
		return
	}
	defer c.CloseNow()
	c.SetReadLimit(512)
	ctx, cancel := context.WithTimeout(req.Context(), 8*time.Second)
	typ, b, err := c.Read(ctx)
	cancel()
	var reg registration
	if err != nil {
		return
	}
	if typ != websocket.MessageText || json.Unmarshal(b, &reg) != nil {
		fail(c, "invalid")
		return
	}
	r, side, reason := h.reserve(reg)
	if r == nil {
		fail(c, reason)
		return
	}
	defer h.remove(reg.Room, r)
	if side == 0 && send(c, map[string]string{"op": "ready"}) != nil {
		return
	}
	c.SetReadLimit(maxPacket)
	life, stop := context.WithCancel(req.Context())
	defer stop()
	disconnected := make(chan struct{})
	go func() {
		defer close(disconnected)
		for {
			t, data, e := c.Read(life)
			if e != nil || t != websocket.MessageBinary || len(data) < 33 || data[0] < 1 || data[0] > 4 {
				return
			}
			select {
			case <-r.paired:
			default:
				return
			}
			select {
			case r.queue[1-side] <- data:
			case <-life.Done():
				return
			case <-r.done:
				return
			case <-time.After(8 * time.Second):
				return
			}
		}
	}()
	select {
	case <-r.paired:
	case <-r.done:
		return
	case <-disconnected:
		return
	case <-time.After(h.wait):
		fail(c, "expired")
		return
	}
	if send(c, map[string]any{"op": "paired", "ice": h.iceServers()}) != nil {
		return
	}
	expiry := time.NewTimer(h.lifetime)
	defer expiry.Stop()
	// Ping waits for Read to process a pong. Keep draining the bounded
	// relay queue during that round trip, with only one ping in flight.
	go func() {
		ping := time.NewTicker(h.pingInterval)
		defer ping.Stop()
		for {
			select {
			case <-life.Done():
				return
			case <-ping.C:
				ctx, cancel := context.WithTimeout(life, h.pongTimeout)
				err := c.Ping(ctx)
				cancel()
				if err != nil {
					stop()
					return
				}
			}
		}
	}()
	for {
		select {
		case data := <-r.queue[side]:
			if write(c, websocket.MessageBinary, data) != nil {
				return
			}
		case <-expiry.C:
			fail(c, "expired")
			return
		case <-disconnected:
			return
		case <-r.done:
			return
		case <-life.Done():
			return
		}
	}
}
func (h *hub) routes() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1", h.socket)
	mux.HandleFunc("GET /healthz", func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		w.Header().Set("Cache-Control", "no-store")
		fmt.Fprintln(w, `{"ok":true,"protocol":1}`)
	})
	return mux
}
func setting(suffix string) string {
	if value, present := os.LookupEnv("MUISLINK_" + suffix); present {
		return value
	}
	return os.Getenv("REACH_" + suffix)
}

func urls(name string, allowed ...string) []string {
	var out []string
	for _, v := range strings.Split(setting(name), ",") {
		v = strings.TrimSpace(v)
		if v == "" {
			continue
		}
		ok := false
		for _, prefix := range allowed {
			if strings.HasPrefix(v, prefix) {
				ok = true
			}
		}
		if !ok || strings.ContainsAny(v, "@ \r\n") {
			log.Fatal("Invalid ICE server setting: ", name)
		}
		out = append(out, v)
	}
	return out
}
func main() {
	addr := flag.String("listen", "127.0.0.1:8787", "IP:port to listen on")
	cert := flag.String("cert", "", "TLS certificate chain")
	key := flag.String("key", "", "TLS private key file")
	flag.Parse()
	host, _, err := net.SplitHostPort(*addr)
	if err != nil {
		log.Fatal("Expected IP:port")
	}
	if (*cert == "") != (*key == "") {
		log.Fatal("Provide both -cert and -key")
	}
	if *cert == "" && !net.ParseIP(host).IsLoopback() {
		if setting("PRIVATE_PROXY") != "1" {
			log.Fatal("A non-loopback listener requires -cert and -key unless MUISLINK_PRIVATE_PROXY=1 behind a trusted TLS proxy")
		}
		log.Print("Private proxy mode: restrict cleartext listener access to the trusted TLS proxy")
	}
	h := newHub()
	h.stun = urls("STUN", "stun:")
	h.turn = urls("TURN", "turn:", "turns:")
	h.secret = setting("TURN_SECRET")
	if len(h.turn) > 0 && len(h.secret) < 24 {
		log.Fatal("Configure MUISLINK_TURN_SECRET with at least 24 characters")
	}
	srv := &http.Server{Addr: *addr, Handler: h.routes(), ReadHeaderTimeout: 5 * time.Second, IdleTimeout: 45 * time.Second, MaxHeaderBytes: 8192, ErrorLog: log.New(os.Stderr, "HTTP: ", 0)}
	log.Printf("MUISLink backend ready on port %s (TLS=%t, TURN=%t)", strings.Split(*addr, ":")[len(strings.Split(*addr, ":"))-1], *cert != "", len(h.turn) > 0)
	if *cert != "" {
		err = srv.ListenAndServeTLS(*cert, *key)
	} else {
		err = srv.ListenAndServe()
	}
	if err != nil {
		log.Fatal("Listener stopped. Check port availability and TLS files.")
	}
}
