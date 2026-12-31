package main

import (
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

type updateFake func(*http.Request) (*http.Response, error)

func (f updateFake) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestUpdates(t *testing.T) {
	h := newHub()
	h.admin = &dashboard{store: &adminStore{}}
	u := newUpdateService(h)
	id := strings.Repeat("a", 32)
	check := func(origin, platform string, code int) *httptest.ResponseRecorder {
		r := httptest.NewRequest("POST", "https://example.invalid/v1/updates", strings.NewReader(`{"platform":"`+platform+`","deviceId":"`+id+`","versionCode":5}`))
		r.Header.Set("Origin", origin)
		r.Header.Set("Content-Type", "text/plain;charset=UTF-8")
		w := httptest.NewRecorder()
		u.ServeHTTP(w, r)
		if w.Code != code {
			t.Fatalf("got %d want %d", w.Code, code)
		}
		return w
	}
	check(updateOrigin, "android", 404)
	check("null", "android", 403)
	check(updateOrigin, "mac", 400)
	var calls atomic.Int32
	release := `{"versionCode":6,"versionName":"0.3.1","mandatory":true,"sizeBytes":100,"sha256":"` + strings.Repeat("a", 64) + `","platform":"android","format":"apk","downloadUrl":"/private","changelog":"token-test"}`
	upstream := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.Method != "GET" || r.URL.Path != "/api/v1/key-test/version" || r.Header.Get("Authorization") != "Bearer token-test" || r.URL.Query().Get("deviceId") != id || r.URL.Query().Get("versionCode") != "5" {
			t.Error("wrong request")
		}
		switch r.URL.Query().Get("channel") {
		case "beta":
			io.WriteString(w, release)
		case "wrong-android":
			io.WriteString(w, strings.Replace(release, "apk", "exe", 1))
		case "exe", "msi", "zip", "apk":
			windows := strings.Replace(release, "android", "windows", 1)
			io.WriteString(w, strings.Replace(windows, "apk", r.URL.Query().Get("channel"), 1))
		case "old":
			io.WriteString(w, strings.Replace(release, ":6,", ":5,", 1))
		case "large":
			io.WriteString(w, release+strings.Repeat(" ", 65537))
		case "redirect":
			w.Header().Set("Location", "/private")
			w.WriteHeader(302)
		case "busy":
			w.Header().Set("Retry-After", "30")
			w.WriteHeader(429)
		case "missing":
			w.WriteHeader(404)
		default:
			w.WriteHeader(204)
		}
	}))
	defer upstream.Close()
	u.client.Transport = updateFake(func(r *http.Request) (*http.Response, error) {
		if r.URL.Scheme != "https" || r.URL.Host != "appcdn.muiscloud.com" {
			t.Fatal("unexpected destination")
		}
		r = r.Clone(r.Context())
		r.URL.Host = strings.TrimPrefix(upstream.URL, "https://")
		return upstream.Client().Transport.RoundTrip(r)
	})
	for _, tc := range []struct {
		channel string
		code    int
	}{{"beta", 200}, {"wrong-android", 502}, {"stable", 204}, {"missing", 404}, {"old", 502}, {"large", 502}, {"redirect", 502}, {"busy", 429}} {
		h.admin.store.cfg.CDN.Android = cdnSettings{"key-test", "token-test", tc.channel}
		w := check(updateOrigin, "android", tc.code)
		if tc.code == 200 && w.Body.String() != `{"versionCode":6,"versionName":"0.3.1","mandatory":true,"sizeBytes":100}`+"\n" {
			t.Fatal("unsafe projection")
		}
		if tc.code == 429 && w.Header().Get("Retry-After") != "30" {
			t.Fatal("retry")
		}
	}
	check(updateOrigin, "android", 429)
	check(updateOrigin, "windows", 404)
	for _, tc := range []struct {
		format string
		status int
	}{{"exe", 200}, {"msi", 200}, {"zip", 502}, {"apk", 502}} {
		h.admin.store.cfg.CDN.Windows = cdnSettings{"key-test", "token-test", tc.format}
		check(updateOrigin, "windows", tc.status)
	}
	for _, bad := range []cdnSettings{{"bad/key", "token-test", "beta"}, {"key-test", "token-test", "bad/channel"}} {
		h.admin.store.cfg.CDN.Windows = bad
		check(updateOrigin, "windows", 404)
	}
	if calls.Load() != 12 || len(u.slots) != 0 {
		t.Fatal("unexpected upstream call or leaked slot")
	}
}
