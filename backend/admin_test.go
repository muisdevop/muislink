package main

import (
	"context"
	"encoding/json"
	"github.com/coder/websocket"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

const fixtureToken = "000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f"

func adminHub(t *testing.T) *hub {
	t.Helper()
	h := newHub()
	var err error
	h.admin, err = newDashboard(fixtureToken, true, false)
	if err != nil {
		t.Fatal(err)
	}
	return h
}
func TestAdminAccess(t *testing.T) {
	if d, e := newDashboard("", false, false); d != nil || e != nil {
		t.Fatal("default enabled")
	}
	for _, bad := range []string{"short", strings.Repeat("a", 64), strings.Repeat("z", 64)} {
		if _, e := newDashboard(bad, true, false); e == nil || strings.Contains(e.Error(), bad) {
			t.Fatal("weak or disclosed token")
		}
	}
	if _, e := newDashboard(fixtureToken, false, false); e == nil {
		t.Fatal("plaintext enabled")
	}
	h := adminHub(t)
	h.secret = "private-turn-secret"
	id := strings.Repeat("b", 64)
	r, _, _ := h.reserve(registration{"create", id})
	defer h.remove(id, r, "canceled")
	const auth = "Bearer " + fixtureToken
	for _, tc := range []struct {
		method, path, key, body string
		status                  int
	}{
		{"GET", "/admin", "", "", 401}, {"GET", "/admin", "Bearer wrong", "", 401}, {"GET", "/admin", auth, "", 200}, {"GET", "/admin?token=x", auth, "", 400}, {"POST", "/admin", auth, "", 405}, {"GET", "/admin", auth, "x", 400}, {"GET", "/admin", strings.Repeat("x", 500), "", 401},
	} {
		req := httptest.NewRequest(tc.method, "https://example.org"+tc.path, strings.NewReader(tc.body))
		req.Header.Set("Accept", "application/json")
		if tc.key != "" {
			req.Header.Set("Authorization", tc.key)
		}
		w := httptest.NewRecorder()
		h.routes().ServeHTTP(w, req)
		if w.Code != tc.status || w.Header().Get("Cache-Control") != "no-store" || w.Header().Get("Set-Cookie") != "" {
			t.Fatalf("status %d want %d or unsafe headers", w.Code, tc.status)
		}
		if w.Code == 200 {
			if strings.TrimSpace(w.Body.String()) != `{"healthy":true,"active":0,"waiting":1,"packets":0,"bytes":0,"disconnects":{}}` {
				t.Fatal("unexpected metrics or disclosure")
			}
		} else if w.Body.Len() != 0 {
			t.Fatal("error reflected data")
		}
	}
	req := httptest.NewRequest("GET", "https://example.org/admin", nil)
	w := httptest.NewRecorder()
	newHub().routes().ServeHTTP(w, req)
	if w.Code != 404 {
		t.Fatal("disabled route")
	}
	w = httptest.NewRecorder()
	h.routes().ServeHTTP(w, req)
	if w.Code != 200 || !strings.Contains(w.Body.String(), "Operator token") {
		t.Fatal("login missing")
	}
	for _, secret := range []string{fixtureToken, id, h.secret, req.RemoteAddr, "localStorage", "sessionStorage"} {
		if strings.Contains(w.Body.String(), secret) {
			t.Fatal("unsafe login page")
		}
	}
}
func TestAdminProxyAndLimits(t *testing.T) {
	h := adminHub(t)
	req := httptest.NewRequest("GET", "http://example.org/admin", nil)
	req.Header.Set("Authorization", "Bearer "+fixtureToken)
	check := func(status int) {
		t.Helper()
		w := httptest.NewRecorder()
		h.routes().ServeHTTP(w, req)
		if w.Code != status {
			t.Fatalf("got %d want %d", w.Code, status)
		}
	}
	req.Header.Set("X-Forwarded-Proto", "https")
	check(403)
	h.admin, _ = newDashboard(fixtureToken, false, true)
	req.Header.Del("X-Forwarded-Proto")
	check(403)
	req.Header.Add("X-Forwarded-Proto", "https")
	req.Header.Add("X-Forwarded-Proto", "http")
	check(403)
	req.Header.Set("X-Forwarded-Proto", "https")
	req.Header.Add("Authorization", "Bearer wrong")
	check(401)
	req.Header.Set("Authorization", "Bearer "+fixtureToken)
	for i := 1; i < 60; i++ {
		check(200)
	}
	check(429)
	if !h.admin.allow(h.admin.reset) {
		t.Fatal("budget never resets")
	}
	w := httptest.NewRecorder()
	h.routes().ServeHTTP(w, httptest.NewRequest("GET", "/healthz", nil))
	if w.Code != 200 {
		t.Fatal("public health blocked")
	}
}
func TestAdminSession(t *testing.T) {
	h := adminHub(t)
	url := testHub(t, h)
	id := strings.Repeat("c", 64)
	a := client(t, url, "create", id)
	expect(t, a, "ready", "")
	if s := h.overview(); s.Waiting != 1 || s.Active != 0 {
		t.Fatal("waiting count")
	}
	h.mu.Lock()
	r := h.rooms[id]
	h.mu.Unlock()
	b := client(t, url, "join", id)
	expect(t, a, "paired", "")
	expect(t, b, "paired", "")
	if s := h.overview(); s.Active != 1 || s.Waiting != 0 {
		t.Fatal("paired count")
	}
	packet := []byte("\x01" + strings.Repeat("private-payload", 3))
	if err := write(a, websocket.MessageBinary, packet); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	if _, _, e := b.Read(ctx); e != nil {
		t.Fatal(e)
	}
	for h.overview().Packets == 0 || h.overview().Bytes == 0 {
		select {
		case <-ctx.Done():
			t.Fatal("traffic missing")
		case <-time.After(time.Millisecond):
		}
	}
	a.CloseNow()
	select {
	case <-r.done:
	case <-ctx.Done():
		t.Fatal("room leaked")
	}
	h.remove(id, r, "normal_close")
	s := h.overview()
	if s.Active != 0 || s.Waiting != 0 || s.Packets != 1 || s.Bytes != uint64(len(packet)) || len(s.Disconnects) != 1 || s.Disconnects["read_failed"] != 1 {
		t.Fatal("cleanup or traffic counters")
	}
	r, _, _ = h.reserve(registration{"create", id})
	h.remove(id, r, "private-payload")
	s = h.overview()
	raw, _ := json.Marshal(s)
	if s.Disconnects["other"] != 1 || strings.Contains(string(raw), "private-payload") || strings.Contains(string(raw), id) {
		t.Fatal("unbounded category or leaked data")
	}
}
