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

func TestUpdatesWizardSettings(t *testing.T) {
	h := newHub()
	s := &adminStore{path: filepath.Join(t.TempDir(), "admin.json"), session: "fixture-session", csrf: "fixture-csrf", deadline: time.Now().Add(time.Minute)}
	h.admin = &dashboard{store: s, disconnects: make(map[string]uint64)}
	save := func(cdn platforms, want int) {
		t.Helper()
		body, err := json.Marshal(map[string]any{"action": "save", "appcdn": cdn})
		if err != nil {
			t.Fatal(err)
		}
		r := httptest.NewRequest("POST", "https://example.invalid/admin", bytes.NewReader(body))
		r.Header.Set("Origin", "https://example.invalid")
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("X-MUISLink", "admin")
		r.Header.Set("X-CSRF", s.csrf)
		r.AddCookie(&http.Cookie{Name: adminCookie, Value: s.session})
		w := httptest.NewRecorder()
		h.manage(w, r)
		if w.Code != want {
			t.Fatalf("save returned %d, want %d", w.Code, want)
		}
	}
	want := platforms{Android: cdnSettings{"android.key", "fixture-a", "beta"}, Windows: cdnSettings{"windows_key", "fixture-w", "stable"}}
	save(want, 200)
	for _, key := range []string{"../app", ".hidden", "a/b", "a?b", "a%2Fb", strings.Repeat("a", 1001)} {
		save(platforms{Android: cdnSettings{Key: key}}, 422)
	}
	save(platforms{Windows: cdnSettings{Key: "wrong#key"}}, 422)
	for _, channel := range []string{"bad/channel", strings.Repeat("b", 65)} {
		save(platforms{Windows: cdnSettings{Channel: channel}}, 422)
	}
	if s.cfg.CDN != want {
		t.Fatal("rejected update changed settings")
	}
	want.Android.Channel = strings.Repeat("b", 64)
	save(platforms{Android: cdnSettings{Channel: want.Android.Channel}}, 200)
	data, err := os.ReadFile(s.path)
	var stored adminConfig
	if err != nil || json.Unmarshal(data, &stored) != nil || stored.CDN != want || s.cfg.CDN != want {
		t.Fatal("blank credentials or channel overwrote stored settings")
	}
}
