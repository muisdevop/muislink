package main

import (
	"bytes"
	"context"
	"github.com/coder/websocket"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

func TestTLSAndOrigin(t *testing.T) {
	s := httptest.NewTLSServer(newHub().routes())
	defer s.Close()
	url := "wss" + strings.TrimPrefix(s.URL, "https") + "/v1"
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	opt := &websocket.DialOptions{HTTPClient: s.Client(), HTTPHeader: http.Header{"Origin": []string{"https://untrusted.invalid"}}}
	bad, resp, err := websocket.Dial(ctx, url, opt)
	if bad != nil {
		bad.CloseNow()
	}
	if err == nil || resp == nil || resp.StatusCode != http.StatusForbidden {
		t.Fatal("unexpected origin admitted")
	}
	opt.HTTPHeader.Set("Origin", "https://reach.invalid")
	a, _, err := websocket.Dial(ctx, url, opt)
	if err != nil {
		t.Fatal(err)
	}
	defer a.CloseNow()
	room := strings.Repeat("b", 64)
	if err = send(a, registration{"create", room}); err != nil {
		t.Fatal(err)
	}
	expect(t, a, "ready", "")
	opt.HTTPHeader.Set("Origin", "https://muislink.invalid")
	b, _, err := websocket.Dial(ctx, url, opt)
	if err != nil {
		t.Fatal(err)
	}
	defer b.CloseNow()
	if err = send(b, registration{"join", room}); err != nil {
		t.Fatal(err)
	}
	expect(t, a, "paired", "")
	expect(t, b, "paired", "")
	packet := bytes.Repeat([]byte{1}, 80)
	if err = write(b, websocket.MessageBinary, packet); err != nil {
		t.Fatal(err)
	}
	kind, got, err := a.Read(ctx)
	if err != nil || kind != websocket.MessageBinary || !bytes.Equal(got, packet) {
		t.Fatal("TLS socket transport failed")
	}
}

func TestPacketBoundaries(t *testing.T) {
	for _, size := range []int{32, maxPacket + 1} {
		h := newHub()
		url := testHub(t, h)
		id := strings.Repeat("c", 64)
		a := client(t, url, "create", id)
		expect(t, a, "ready", "")
		b := client(t, url, "join", id)
		expect(t, a, "paired", "")
		expect(t, b, "paired", "")
		_ = write(a, websocket.MessageBinary, bytes.Repeat([]byte{1}, size))
		ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
		_, _, err := b.Read(ctx)
		expired := ctx.Err() != nil
		cancel()
		if err == nil || expired {
			t.Fatalf("invalid packet of %d bytes was not rejected promptly", size)
		}
	}
}
