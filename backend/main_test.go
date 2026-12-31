package main

import (
	"bytes"
	"context"
	"encoding/json"
	"github.com/coder/websocket"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func testHub(t *testing.T, h *hub) string {
	t.Helper()
	s := httptest.NewServer(h.routes())
	t.Cleanup(s.Close)
	return "ws" + strings.TrimPrefix(s.URL, "http") + "/v1"
}
func client(t *testing.T, url, op, id string) *websocket.Conn {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	c, _, e := websocket.Dial(ctx, url, nil)
	if e != nil {
		t.Fatal(e)
	}
	c.SetReadLimit(maxPacket)
	t.Cleanup(func() { c.CloseNow() })
	if send(c, registration{Op: op, Room: id}) != nil {
		t.Fatal("registration")
	}
	return c
}
func expect(t *testing.T, c *websocket.Conn, op, reason string) {
	t.Helper()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	typ, b, e := c.Read(ctx)
	var m struct{ Op, Reason string }
	if e != nil || typ != websocket.MessageText || json.Unmarshal(b, &m) != nil || m.Op != op || m.Reason != reason {
		t.Fatalf("want %s/%s received %s/%s err=%v", op, reason, m.Op, m.Reason, e)
	}
}
func TestPairAndRevoke(t *testing.T) {
	h := newHub()
	url := testHub(t, h)
	id := strings.Repeat("a", 64)
	expect(t, client(t, url, "join", "bad"), "error", "invalid")
	expect(t, client(t, url, "join", id), "error", "unavailable")
	a := client(t, url, "create", id)
	expect(t, a, "ready", "")
	expect(t, client(t, url, "create", id), "error", "busy")
	b := client(t, url, "join", id)
	expect(t, a, "paired", "")
	expect(t, b, "paired", "")
	expect(t, client(t, url, "join", id), "error", "unavailable")
	for _, pair := range [][2]*websocket.Conn{{a, b}, {b, a}} {
		data := bytes.Repeat([]byte{2}, 65536)
		if e := write(pair[0], websocket.MessageBinary, data); e != nil {
			t.Fatal(e)
		}
		ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		kind, got, e := pair[1].Read(ctx)
		cancel()
		if e != nil || kind != websocket.MessageBinary || !bytes.Equal(data, got) {
			t.Fatalf("relay mismatch %v", e)
		}
	}
	a.CloseNow()
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_, _, err := b.Read(ctx)
	if err == nil || ctx.Err() != nil {
		t.Fatal("peer stayed open")
	}
	expect(t, client(t, url, "join", id), "error", "unavailable")
}
func TestExpiry(t *testing.T) {
	h := newHub()
	h.wait = 100 * time.Millisecond
	c := client(t, testHub(t, h), "create", strings.Repeat("0", 64))
	expect(t, c, "ready", "")
	expect(t, c, "error", "expired")
}
func TestTurn(t *testing.T) {
	h := newHub()
	h.turn = []string{"turns:relay.example:443?transport=tcp"}
	h.secret = strings.Repeat("x", 32)
	a, b := h.iceServers(), h.iceServers()
	if a[0]["credential"] == b[0]["credential"] || a[0]["credential"] == h.secret {
		t.Fatal("expected distinct ephemeral credentials")
	}
}
