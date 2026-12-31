package main

import (
	"bytes"
	"context"
	"strings"
	"testing"
	"time"

	"github.com/coder/websocket"
)

func TestForwardDuringPing(t *testing.T) {
	h := newHub()
	h.pingInterval = 500 * time.Millisecond
	h.pongTimeout = 3 * time.Second
	url := testHub(t, h)
	id := strings.Repeat("d", 64)
	a := client(t, url, "create", id)
	expect(t, a, "ready", "")
	ctx, cancel := context.WithTimeout(context.Background(), 40*time.Second)
	defer cancel()
	ping := make(chan struct{}, 1)
	b, _, err := websocket.Dial(ctx, url, &websocket.DialOptions{
		OnPingReceived: func(context.Context, []byte) bool {
			ping <- struct{}{}
			return false
		},
	})
	if err != nil {
		t.Fatal(err)
	}
	defer b.CloseNow()
	if err := send(b, registration{"join", id}); err != nil {
		t.Fatal(err)
	}
	expect(t, a, "paired", "")
	expect(t, b, "paired", "")
	// Keep the sender reading so it answers its own server pings.
	closed := a.CloseRead(ctx)
	packet := bytes.Repeat([]byte{2}, 64)
	if err := write(a, websocket.MessageBinary, packet); err != nil {
		t.Fatal(err)
	}
	if _, got, err := b.Read(ctx); err != nil || !bytes.Equal(got, packet) {
		t.Fatal("baseline relay failed")
	}
	delivered := make(chan bool, 1)
	go func() {
		_, got, err := b.Read(ctx)
		delivered <- err == nil && bytes.Equal(got, packet)
	}()
	select {
	case <-ping:
	case <-ctx.Done():
		t.Fatal("missing ping")
	}
	if err := write(a, websocket.MessageBinary, packet); err != nil {
		t.Fatal(err)
	}
	select {
	case ok := <-delivered:
		if !ok {
			t.Fatal("relay failed during ping")
		}
	case <-time.After(2 * time.Second):
		t.Fatal("pending pong blocked relay")
	}
	select {
	case <-closed.Done():
		if ctx.Err() != nil {
			t.Fatal("missing pong did not revoke peer")
		}
	case <-time.After(10 * time.Second):
		t.Fatal("missing pong did not revoke peer")
	}
	expect(t, client(t, url, "join", id), "error", "unavailable")
}
