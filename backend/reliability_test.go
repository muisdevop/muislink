package main

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func TestHealthProbe(t *testing.T) {
	h := newHub()
	w := httptest.NewRecorder()
	h.routes().ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/healthz", nil))
	if w.Code != http.StatusOK || w.Header().Get("Cache-Control") != "no-store" ||
		w.Header().Get("Content-Type") != "application/json" ||
		strings.TrimSpace(w.Body.String()) != `{"ok":true,"protocol":1}` {
		t.Fatal("unexpected health response")
	}
}

// Reserve a host without a writer so no TCP buffer or scheduler can drain its queue.
func TestStalledRelay(t *testing.T) {
	h := newHub()
	url := testHub(t, h)
	id := strings.Repeat("9", 64)
	r, _, reason := h.reserve(registration{"create", id})
	if reason != "" {
		t.Fatal("fixture failed")
	}
	c := client(t, url, "join", id)
	expect(t, c, "paired", "")
	q := r.queue[0]
	for i := 0; i <= cap(q); i++ {
		packet := make([]byte, 33)
		packet[0], packet[1] = 1, byte(i)
		if write(c, websocket.MessageBinary, packet) != nil {
			t.Fatal("send failed")
		}
	}
	select {
	case <-r.done:
		t.Fatal("transient pressure immediately revoked the room")
	case <-time.After(100 * time.Millisecond):
	}
	select {
	case <-r.done:
	case <-time.After(11 * time.Second):
		t.Fatal("stalled relay exceeded queue deadline")
	}
	if len(q) != cap(q) {
		t.Fatal("queue did not retain its bounded prefix")
	}
	for i := 0; i < cap(q); i++ {
		if (<-q)[1] != byte(i) {
			t.Fatal("queued packets reordered or replaced")
		}
	}
	expect(t, client(t, url, "join", id), "error", "unavailable")
}

func TestPairedExpiry(t *testing.T) {
	h := newHub()
	h.lifetime = 350 * time.Millisecond
	h.pingInterval = 50 * time.Millisecond
	url := testHub(t, h)
	id := strings.Repeat("f", 64)
	a := client(t, url, "create", id)
	expect(t, a, "ready", "")
	b := client(t, url, "join", id)
	expect(t, a, "paired", "")
	expect(t, b, "paired", "")
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	for _, c := range []*websocket.Conn{a, b} {
		for {
			_, data, err := c.Read(ctx)
			if err != nil {
				if ctx.Err() != nil {
					t.Fatal("paired socket stayed open")
				}
				break
			}
			if !strings.Contains(string(data), `"reason":"expired"`) {
				t.Fatal("unexpected message at expiry")
			}
		}
	}
	expect(t, client(t, url, "join", id), "error", "unavailable")
}

func TestWaitingHeartbeat(t *testing.T) {
	for _, reply := range []bool{true, false} {
		name := "missing_pong"
		if reply {
			name = "expiry"
		}
		t.Run(name, func(t *testing.T) {
			h := newHub()
			h.pingInterval = 50 * time.Millisecond
			h.pongTimeout = 300 * time.Millisecond
			h.wait = time.Second
			url := testHub(t, h)
			id := strings.Repeat("e", 64)
			ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
			defer cancel()
			var pings atomic.Int32
			c, _, err := websocket.Dial(ctx, url, &websocket.DialOptions{
				OnPingReceived: func(context.Context, []byte) bool {
					pings.Add(1)
					return reply
				},
			})
			if err != nil {
				t.Fatal("dial failed")
			}
			defer c.CloseNow()
			if send(c, registration{"create", id}) != nil {
				t.Fatal("registration failed")
			}
			expect(t, c, "ready", "")
			if reply {
				expect(t, c, "error", "expired")
				if pings.Load() < 2 {
					t.Fatal("waiting invite lacked recurring pings")
				}
			}
			if _, _, err := c.Read(ctx); err == nil || ctx.Err() != nil || pings.Load() == 0 {
				t.Fatal("expected heartbeat and prompt closure")
			}
			expect(t, client(t, url, "join", id), "error", "unavailable")
		})
	}
}
