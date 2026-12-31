package main

import (
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
)

func TestSettingPrecedence(t *testing.T) {
	for _, suffix := range []string{"PRIVATE_PROXY", "STUN", "TURN", "TURN_SECRET"} {
		t.Run(suffix, func(t *testing.T) {
			key := "MUISLINK_" + suffix
			t.Setenv("REACH_"+suffix, "1")
			t.Setenv(key, "0")
			if setting(suffix) != "0" {
				t.Fatal("new value must win")
			}
			t.Setenv(key, "")
			if setting(suffix) != "" {
				t.Fatal("explicit empty must suppress fallback")
			}
			if err := os.Unsetenv(key); err != nil {
				t.Fatal(err)
			}
			if setting(suffix) != "1" {
				t.Fatal("missing key must use legacy value")
			}
		})
	}
}

func TestRejectNonExactOrigins(t *testing.T) {
	h := newHub().routes()
	for _, origins := range [][]string{
		{""}, {"null"}, {"http://muislink.invalid"}, {"http://reach.invalid"},
		{"https://muislink.invalid:443"}, {"https://reach.invalid/"},
		{"https://muislink.invalid.example"}, {"https://MUISLINK.invalid"},
		{"https://reach.invalid", "https://untrusted.invalid"},
	} {
		r := httptest.NewRequest(http.MethodGet, "/v1", nil)
		r.Header["Origin"] = origins
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != http.StatusForbidden {
			t.Errorf("Origin %q returned %d, want 403", origins, w.Code)
		}
	}
}
