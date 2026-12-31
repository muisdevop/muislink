package main

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestAdminWizard(t *testing.T) {
	dir := t.TempDir()
	if err := os.Chmod(dir, 0700); err != nil {
		t.Fatal(err)
	}
	h := newHub()
	h.stun = []string{"stun:old.example"}
	code, err := h.openAdmin(dir, true, false)
	if err != nil || len(code) != 64 {
		t.Fatal("bootstrap unavailable")
	}
	const password = "fixture administrator passphrase"
	const next = "replacement administrator passphrase"
	const secret = "fixture-private-turn-secret-123"
	id := strings.Repeat("e", 64)
	room, _, _ := h.reserve(registration{"create", id})
	defer h.remove(id, room, "canceled")
	var cookie *http.Cookie
	var csrf string
	origin := "https://example.org"
	post := func(input any, want int) string {
		t.Helper()
		body, _ := json.Marshal(input)
		r := httptest.NewRequest("POST", "https://example.org/admin", bytes.NewReader(body))
		r.Header.Set("Origin", origin)
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("X-MUISLink", "admin")
		r.Header.Set("X-CSRF", csrf)
		if cookie != nil {
			r.AddCookie(cookie)
		}
		w := httptest.NewRecorder()
		h.routes().ServeHTTP(w, r)
		if w.Code != want || w.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("got %d want %d or unsafe cache", w.Code, want)
		}
		for _, v := range []string{code, password, next, secret, "fixture-key", "fixture-token", id, r.RemoteAddr, "private-payload"} {
			if strings.Contains(w.Body.String(), v) {
				t.Fatal("private value reflected")
			}
		}
		for _, item := range w.Result().Cookies() {
			if !item.Secure || !item.HttpOnly || item.SameSite != http.SameSiteStrictMode || item.Path != "/" || item.Name != adminCookie {
				t.Fatal("cookie attributes")
			}
			cookie = item
		}
		var result struct{ CSRF string }
		if json.Unmarshal(w.Body.Bytes(), &result) == nil && result.CSRF != "" {
			csrf = result.CSRF
		}
		return w.Body.String()
	}
	state := map[string]string{"action": "state"}
	if got := post(state, 200); !strings.Contains(got, `"setup":true`) || strings.Contains(got, "metrics") {
		t.Fatal("unsafe setup state")
	}
	setup := map[string]string{"action": "setup", "code": "wrong", "newPassword": password}
	post(setup, 401)
	setup["code"] = code
	origin = "https://different.example"
	post(setup, 403)
	origin = "https://example.org"
	s := h.admin.store
	deadline := s.deadline
	s.deadline = time.Now().Add(-time.Second)
	post(setup, 401)
	s.deadline = deadline
	post(map[string]string{"action": "save"}, 401)
	if _, err := os.Stat(s.path); !os.IsNotExist(err) {
		t.Fatal("premature write")
	}
	if !strings.Contains(post(setup, 200), `"waiting":1`) || cookie == nil || csrf == "" || s.bootstrap != "" {
		t.Fatal("setup session")
	}
	post(setup, 401)
	valid := csrf
	csrf = "bad"
	post(map[string]string{"action": "save"}, 403)
	post(map[string]string{"action": "logout"}, 403)
	csrf = valid
	post(map[string]string{"action": "save", "unknown": "private-payload"}, 400)
	for _, bad := range []string{"http://example.org", "turn:user@host", "turn:host:99999", "turn:host?secret=private-payload", "turn:"} {
		post(map[string]string{"action": "save", "turn": bad, "turnSecret": secret}, 422)
	}
	post(map[string]string{"action": "save", "turn": "turn:host", "turnSecret": "short"}, 422)
	post(map[string]string{"action": "save", "turnSecret": strings.Repeat("x", 17000)}, 413)
	cdn := platforms{Android: cdnSettings{"fixture-key-a", "fixture-token-a", "stable"}, Windows: cdnSettings{"fixture-key-w", "fixture-token-w", "beta"}}
	got := post(map[string]any{"action": "save", "stun": "stun:new.example", "turn": "turns:relay.example:443?transport=tcp", "turnSecret": secret, "appcdn": cdn}, 200)
	if !strings.Contains(got, `"turnSecretSet":true`) || strings.Count(got, `"clientTokenSet":true`) != 2 {
		t.Fatal("missing secret flags")
	}
	post(map[string]string{"action": "save", "turnSecret": ""}, 200)
	if room.ice.stun[0] != "stun:old.example" || len(room.ice.turn) != 0 {
		t.Fatal("existing room changed")
	}
	otherID := strings.Repeat("d", 64)
	other, _, _ := h.reserve(registration{"create", otherID})
	if other.ice.stun[0] != "stun:new.example" || len(other.ice.iceServers()) != 2 {
		t.Fatal("new room stale")
	}
	h.remove(otherID, other, "canceled")
	old := cookie
	post(map[string]string{"action": "rotate", "password": password, "newPassword": next}, 200)
	fresh := cookie
	cookie = old
	post(map[string]string{"action": "save"}, 401)
	cookie = fresh
	post(map[string]string{"action": "logout"}, 200)
	if cookie.MaxAge >= 0 {
		t.Fatal("logout cookie")
	}
	cookie = fresh
	post(map[string]string{"action": "save"}, 401)
	raw, err := os.ReadFile(s.path)
	if err != nil || bytes.Contains(raw, []byte(next)) || bytes.Contains(raw, []byte(code)) {
		t.Fatal("credential persisted in clear")
	}
	h = newHub()
	again, err := h.openAdmin(dir, true, false)
	if err != nil || again != "" || h.secret != secret || h.admin.store.cfg.CDN != cdn {
		t.Fatal("restart settings")
	}
	post(setup, 401)
	post(map[string]string{"action": "save"}, 401)
	login := map[string]string{"action": "login", "password": password}
	post(login, 401)
	login["password"] = next
	post(login, 200)
	h.admin.store.deadline = time.Now().Add(-time.Second)
	post(map[string]string{"action": "save"}, 401)
	for i := 0; i < 5; i++ {
		post(setup, 401)
	}
	post(login, 429)
	if err = os.WriteFile(filepath.Join(dir, "admin.json"), []byte(`{"hash":"broken"}`), 0600); err != nil {
		t.Fatal(err)
	}
	if c, e := newHub().openAdmin(dir, true, false); e == nil || c != "" {
		t.Fatal("damaged file reopened setup")
	}
}
