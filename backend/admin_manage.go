package main

import (
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"time"
)

const adminCookie = "__Host-muislink"

type managementRequest struct {
	Ping        *pingConfig `json:"pingtern"`
	Action      string      `json:"action"`
	Password    string      `json:"password"`
	Code        string      `json:"code"`
	NewPassword string      `json:"newPassword"`
	STUN        *string     `json:"stun"`
	TURN        *string     `json:"turn"`
	Secret      string      `json:"turnSecret"`
	CDN         platforms   `json:"appcdn"`
}

func (p cdnSettings) public() any {
	return map[string]any{"channel": p.Channel, "keySet": p.Key != "", "clientTokenSet": p.ClientToken != ""}
}
func (p *cdnSettings) merge(update cdnSettings) {
	if update.Key != "" {
		p.Key = update.Key
	}
	if update.ClientToken != "" {
		p.ClientToken = update.ClientToken
	}
	if update.Channel != "" {
		p.Channel = update.Channel
	}
}
func (s *adminStore) cookie(w http.ResponseWriter, login bool) {
	age := -1
	s.session = ""
	s.csrf = ""
	if login {
		age = 1800
		s.session = randomID()
		s.csrf = randomID()
		s.deadline = time.Now().Add(30 * time.Minute)
	}
	http.SetCookie(w, &http.Cookie{Name: adminCookie, Value: s.session, Path: "/", MaxAge: age, Secure: true, HttpOnly: true, SameSite: http.SameSiteStrictMode})
}
func (s *adminStore) attempt(now time.Time) bool {
	if !now.Before(s.reset) {
		s.reset = now.Add(time.Minute)
		s.attempts = 0
	}
	s.attempts++
	return s.attempts <= 5
}
func (h *hub) manage(w http.ResponseWriter, r *http.Request) {
	d := h.admin
	s := d.store
	if r.URL.RawQuery != "" || r.URL.ForceQuery || r.Method == "GET" && (r.ContentLength != 0 || len(r.TransferEncoding) > 0) {
		w.Header().Set("Connection", "close")
		w.WriteHeader(400)
		return
	}
	if !d.allow(time.Now()) {
		w.Header().Set("Retry-After", "60")
		w.WriteHeader(429)
		return
	}
	if r.Method == "GET" {
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		io.WriteString(w, setupPage)
		return
	}
	if len(r.Header.Values("Origin")) != 1 || r.Header.Get("Origin") != "https://"+r.Host || r.Header.Get("Content-Type") != "application/json" || r.Header.Get("X-MUISLink") != "admin" {
		w.WriteHeader(403)
		return
	}
	if r.ContentLength > 16384 {
		w.Header().Set("Connection", "close")
		w.WriteHeader(413)
		return
	}
	ctl := http.NewResponseController(w)
	_ = ctl.SetReadDeadline(time.Now().Add(5 * time.Second))
	defer ctl.SetReadDeadline(time.Time{})
	var in managementRequest
	if strictJSON(http.MaxBytesReader(w, r.Body, 16384), &in) != nil {
		w.WriteHeader(400)
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	c := s.cfg
	cookie, e := r.Cookie(adminCookie)
	signed := e == nil && same(s.session, cookie.Value) && now.Before(s.deadline)
	w.Header().Set("Content-Type", "application/json")
	respond := func(v any) { _ = json.NewEncoder(w).Encode(v) }
	if in.Action == "state" && !signed {
		respond(map[string]bool{"setup": c.Hash == "", "signed": false})
		return
	}
	if in.Action == "login" || in.Action == "setup" || in.Action == "rotate" {
		if in.Action == "rotate" && (!signed || !same(s.csrf, r.Header.Get("X-CSRF"))) {
			w.WriteHeader(403)
			return
		}
		if !s.attempt(now) {
			w.Header().Set("Retry-After", "60")
			w.WriteHeader(429)
			return
		}
		if in.Action == "setup" {
			if c.Hash != "" || !now.Before(s.deadline) || !same(s.bootstrap, in.Code) {
				w.WriteHeader(401)
				return
			}
		} else if c.Hash == "" || len(in.Password) > 256 || !same(c.Hash, derive(in.Password, c.Salt)) {
			w.WriteHeader(401)
			return
		}
		if in.Action != "login" {
			if len(strings.TrimSpace(in.NewPassword)) < 16 || len(in.NewPassword) > 256 || in.NewPassword == in.Password || in.NewPassword == in.Code {
				w.WriteHeader(422)
				return
			}
			c.Salt = randomID()
			c.Hash = derive(in.NewPassword, c.Salt)
			if c.Hash == "" || s.save(c) != nil {
				w.WriteHeader(500)
				return
			}
			s.bootstrap = ""
		}
		s.attempts = 0
		s.cookie(w, true)
	} else {
		if !signed {
			w.WriteHeader(401)
			return
		}
		if in.Action != "state" && !same(s.csrf, r.Header.Get("X-CSRF")) {
			w.WriteHeader(403)
			return
		}
		switch in.Action {
		case "logout":
			s.cookie(w, false)
			respond(map[string]bool{"signed": false})
			return
		case "pingSave":
			if in.Ping == nil {
				w.WriteHeader(400)
				return
			}
			p := *in.Ping
			if p.URL == "" {
				p.URL = c.Ping.URL
			}
			if !p.valid() {
				w.WriteHeader(422)
				return
			}
			c.Ping = p
			if s.save(c) != nil {
				w.WriteHeader(500)
				return
			}
			s.monitor.configure(p)
		case "pingTest":
			if c.Ping.URL == "" {
				w.WriteHeader(422)
				return
			}
			if !s.monitor.test(c.Ping) {
				w.WriteHeader(409)
				return
			}
		case "save":
			if in.STUN != nil {
				c.STUN = *in.STUN
			}
			if in.TURN != nil {
				c.TURN = *in.TURN
			}
			if in.Secret != "" {
				c.Secret = in.Secret
			}
			c.CDN.Android.merge(in.CDN.Android)
			c.CDN.Windows.merge(in.CDN.Windows)
			if !c.valid() {
				w.WriteHeader(422)
				return
			}
			if s.save(c) != nil {
				w.WriteHeader(500)
				return
			}
			h.applyICE(c)
		case "state":
		default:
			w.WriteHeader(400)
			return
		}
	}
	respond(map[string]any{"signed": true, "csrf": s.csrf, "metrics": h.overview(), "pingtern": s.monitor.public(c.Ping), "stun": c.STUN, "turn": c.TURN, "turnSecretSet": c.Secret != "", "appcdn": map[string]any{"android": c.CDN.Android.public(), "windows": c.CDN.Windows.public()}})
}
