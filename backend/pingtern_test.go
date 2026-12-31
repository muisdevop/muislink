package main

import (
	"bytes"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync/atomic"
	"testing"
	"testing/synctest"
	"time"
)

const mockID = "11111111-2222-4333-8444-555555555555"
const mockPing = "https://pingtern.com/ping/" + mockID

type pingStub func(*http.Request) (*http.Response, error)

func (f pingStub) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestPingternValidation(t *testing.T) {
	for _, bad := range []string{"", "http://pingtern.com/ping/" + mockID, "https://user@pingtern.com/ping/" + mockID, "https://pingtern.com.evil.example/ping/" + mockID, "https://pingtern.com:444/ping/" + mockID, mockPing + "?", mockPing + "#", mockPing + "/fail", mockPing + "%2f", mockPing + "\n", "https://pingtern.com/ping/demo"} {
		if (pingConfig{bad, true, 5}).valid() {
			t.Fatal("unsafe target")
		}
	}
	if (pingConfig{mockPing, true, 2}).valid() || !(pingConfig{mockPing, true, 5}).valid() {
		t.Fatal("interval")
	}
}
func TestPingternSchedule(t *testing.T) {
	synctest.Test(t, func(t *testing.T) {
		var calls atomic.Int32
		m := pingMonitor{transport: pingStub(func(r *http.Request) (*http.Response, error) {
			call := calls.Add(1)
			if r.Method != "GET" || r.URL.String() != mockPing || r.Body != nil || len(r.Header) != 1 || r.Header.Get("User-Agent") != "" {
				t.Error("unexpected outbound data")
			}
			switch call {
			case 1:
				return &http.Response{StatusCode: 204, Body: http.NoBody}, nil
			case 2:
				return &http.Response{StatusCode: 302, Header: http.Header{"Location": {"https://example.org/"}}, Body: http.NoBody}, nil
			case 3:
				return nil, errors.New(mockPing)
			default:
				<-r.Context().Done()
				return nil, r.Context().Err()
			}
		})}
		p := pingConfig{mockPing, false, 1}
		m.configure(p)
		time.Sleep(time.Hour)
		synctest.Wait()
		if calls.Load() != 0 {
			t.Fatal("disabled request")
		}
		if !m.test(p) {
			t.Fatal("explicit test")
		}
		synctest.Wait()
		if calls.Load() != 1 || m.public(p)["success"] == "" {
			t.Fatal("success")
		}
		p.Enabled = true
		m.configure(p)
		time.Sleep(time.Minute)
		synctest.Wait()
		if calls.Load() != 2 || m.public(p)["failure"] == "" {
			t.Fatal("redirect followed or accepted")
		}
		first := m.public(p)["failure"]
		time.Sleep(time.Minute)
		synctest.Wait()
		if calls.Load() != 3 || m.public(p)["failure"] == first {
			t.Fatal("transport error")
		}
		raw, _ := json.Marshal(m.public(p))
		if bytes.Contains(raw, []byte(mockID)) {
			t.Fatal("error disclosure")
		}
		time.Sleep(time.Minute)
		synctest.Wait()
		if m.test(p) {
			t.Fatal("overlap")
		}
		time.Sleep(9 * time.Second)
		synctest.Wait()
		if m.public(p)["running"] == true {
			t.Fatal("timeout")
		}
		m.test(p)
		synctest.Wait()
		p.Enabled = false
		m.configure(p)
		synctest.Wait()
		time.Sleep(time.Hour)
		synctest.Wait()
		m.mu.Lock()
		active := m.cancel != nil || m.timer != nil
		m.mu.Unlock()
		if calls.Load() != 5 || active {
			t.Fatal("disable cleanup")
		}
	})
}
func TestPingternAdmin(t *testing.T) {
	dir := t.TempDir()
	if os.Chmod(dir, 0700) != nil {
		t.Fatal("private directory")
	}
	h := newHub()
	if _, err := h.openAdmin(dir, true, false); err != nil {
		t.Fatal(err)
	}
	s := h.admin.store
	s.cfg.Hash = randomID()
	s.cfg.Salt = randomID()
	s.session = randomID()
	s.csrf = randomID()
	s.deadline = time.Now().Add(time.Hour)
	done := make(chan struct{}, 1)
	s.monitor.transport = pingStub(func(*http.Request) (*http.Response, error) {
		done <- struct{}{}
		return &http.Response{StatusCode: 200, Body: http.NoBody}, nil
	})
	defer s.monitor.configure(pingConfig{})
	p := pingConfig{mockPing, false, 5}
	post := func(action, session, csrf string, want int) {
		t.Helper()
		b, _ := json.Marshal(managementRequest{Action: action, Ping: &p})
		r := httptest.NewRequest("POST", "https://example.org/admin", bytes.NewReader(b))
		r.Header.Set("Origin", "https://example.org")
		r.Header.Set("Content-Type", "application/json")
		r.Header.Set("X-MUISLink", "admin")
		r.Header.Set("X-CSRF", csrf)
		r.AddCookie(&http.Cookie{Name: adminCookie, Value: session})
		w := httptest.NewRecorder()
		h.routes().ServeHTTP(w, r)
		if w.Code != want || strings.Contains(w.Body.String(), mockID) {
			t.Fatalf("status %d wanted %d or secret exposed", w.Code, want)
		}
	}
	for _, action := range []string{"pingSave", "pingTest"} {
		post(action, "wrong", s.csrf, 401)
		post(action, s.session, "wrong", 403)
	}
	post("pingTest", s.session, s.csrf, 422)
	post("pingSave", s.session, s.csrf, 200)
	if len(done) != 0 {
		t.Fatal("implicit request")
	}
	post("pingTest", s.session, s.csrf, 200)
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("no test")
	}
	p.URL = ""
	p.Enabled = true
	post("pingSave", s.session, s.csrf, 200)
	p.URL = mockPing + "/fail"
	post("pingSave", s.session, s.csrf, 422)
	post("state", s.session, s.csrf, 200)
	restored := newHub()
	if _, err := restored.openAdmin(dir, true, false); err != nil || restored.admin.store.cfg.Ping != (pingConfig{mockPing, true, 5}) {
		t.Fatal("persistence")
	}
	p.URL = ""
	p.Enabled = false
	post("pingSave", s.session, s.csrf, 200)
	if s.cfg.Ping.Enabled {
		t.Fatal("disable")
	}
}
