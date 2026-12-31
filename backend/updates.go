package main

import (
	"encoding/json"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"
)

const updateOrigin = "https://muislink.invalid"

var updateKey = regexp.MustCompile(`^[a-zA-Z0-9_-][a-zA-Z0-9._-]{0,999}$`)
var updateName = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9._+ -]{0,63}$`)
var updateDevice = regexp.MustCompile(`^[0-9a-f]{32}$`)

func (p cdnSettings) valid() bool {
	return (p.Key == "" || updateKey.MatchString(p.Key)) &&
		channelName.MatchString(p.Channel) && printableSecret.MatchString(p.ClientToken)
}

type updateInput struct {
	Platform    string `json:"platform"`
	VersionCode int32  `json:"versionCode"`
	DeviceID    string `json:"deviceId"`
}

// Only this projection may cross the client boundary. Never forward CDN links or free text.
type updateSummary struct {
	VersionCode int32  `json:"versionCode"`
	VersionName string `json:"versionName"`
	Mandatory   *bool  `json:"mandatory"`
	SizeBytes   int64  `json:"sizeBytes"`
}
type updateService struct {
	hub    *hub
	client http.Client
	slots  chan struct{}
	mu     sync.Mutex
	reset  time.Time
	count  int
	paused map[string]time.Time
}

func newUpdateService(h *hub) *updateService {
	return &updateService{hub: h, slots: make(chan struct{}, 8), paused: make(map[string]time.Time), client: http.Client{
		Timeout: 7 * time.Second, Transport: &http.Transport{MaxResponseHeaderBytes: 16384, DisableCompression: true, IdleConnTimeout: 30 * time.Second},
		CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
	}}
}
func (h *hub) registerUpdates(mux *http.ServeMux) { mux.Handle("/v1/updates", newUpdateService(h)) }
func (u *updateService) allow(platform string) int {
	u.mu.Lock()
	defer u.mu.Unlock()
	now := time.Now()
	if until := u.paused[platform]; now.Before(until) {
		return 1 + int(until.Sub(now)/time.Second)
	}
	if !now.Before(u.reset) {
		u.reset = now.Add(time.Minute)
		u.count = 0
	}
	if u.count >= 60 {
		return 1 + int(u.reset.Sub(now)/time.Second)
	}
	u.count++
	return 0
}
func (u *updateService) pause(platform, raw string) int {
	n, err := strconv.Atoi(raw)
	if err != nil {
		n = 60
		if d, e := http.ParseTime(raw); e == nil {
			n = int(time.Until(d)/time.Second) + 1
		}
	}
	n = min(86400, max(1, n))
	u.mu.Lock()
	defer u.mu.Unlock()
	if until := time.Now().Add(time.Duration(n) * time.Second); until.After(u.paused[platform]) {
		u.paused[platform] = until
	}
	return n
}
func (u *updateService) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("Vary", "Origin")
	if len(r.Header.Values("Origin")) != 1 || r.Header.Get("Origin") != updateOrigin {
		w.WriteHeader(403)
		return
	}
	w.Header().Set("Access-Control-Allow-Origin", updateOrigin)
	w.Header().Set("Access-Control-Expose-Headers", "Retry-After")
	if r.Method != "POST" || r.URL.RawQuery != "" || r.URL.ForceQuery || r.Header.Get("Content-Type") != "text/plain;charset=UTF-8" {
		w.WriteHeader(400)
		return
	}
	busy := func(seconds int) { w.Header().Set("Retry-After", strconv.Itoa(seconds)); w.WriteHeader(429) }
	select {
	case u.slots <- struct{}{}:
		defer func() { <-u.slots }()
	default:
		busy(5)
		return
	}
	ctl := http.NewResponseController(w)
	_ = ctl.SetReadDeadline(time.Now().Add(4 * time.Second))
	defer ctl.SetReadDeadline(time.Time{})
	var in updateInput
	if strictJSON(http.MaxBytesReader(w, r.Body, 512), &in) != nil || in.VersionCode < 1 || !updateDevice.MatchString(in.DeviceID) || (in.Platform != "windows" && in.Platform != "android") {
		w.WriteHeader(400)
		return
	}
	_ = ctl.SetReadDeadline(time.Time{})
	if delay := u.allow(in.Platform); delay > 0 {
		busy(delay)
		return
	}
	d := u.hub.admin
	if d == nil || d.store == nil {
		w.WriteHeader(404)
		return
	}
	s := d.store
	s.mu.Lock()
	cfg := s.cfg.CDN.Windows
	if in.Platform == "android" {
		cfg = s.cfg.CDN.Android
	}
	s.mu.Unlock()
	if cfg.Key == "" || cfg.ClientToken == "" || !cfg.valid() {
		w.WriteHeader(404)
		return
	}
	q := url.Values{"versionCode": {strconv.Itoa(int(in.VersionCode))}, "deviceId": {in.DeviceID}}
	if cfg.Channel != "" {
		q.Set("channel", cfg.Channel)
	}
	req, err := http.NewRequestWithContext(r.Context(), "GET", "https://appcdn.muiscloud.com/api/v1/"+cfg.Key+"/version?"+q.Encode(), nil)
	if err != nil {
		w.WriteHeader(502)
		return
	}
	req.Header.Set("Authorization", "Bearer "+cfg.ClientToken)
	res, err := u.client.Do(req)
	if err != nil {
		w.WriteHeader(502)
		return
	}
	defer res.Body.Close()
	switch res.StatusCode {
	case 204, 404:
		w.WriteHeader(res.StatusCode)
		return
	case 429:
		busy(u.pause(in.Platform, res.Header.Get("Retry-After")))
		return
	case 200:
	default:
		w.WriteHeader(502)
		return
	}
	var out struct {
		updateSummary
		Platform, Format, SHA256 string
	}
	data, err := io.ReadAll(io.LimitReader(res.Body, 65537))
	if err != nil || len(data) > 65536 || json.Unmarshal(data, &out) != nil || !strings.EqualFold(in.Platform, out.Platform) || out.Mandatory == nil || out.VersionCode <= in.VersionCode || !updateName.MatchString(out.VersionName) || strings.Contains(out.VersionName, cfg.Key) || strings.Contains(out.VersionName, cfg.ClientToken) || out.SizeBytes <= 0 || out.SizeBytes > 1<<40 || !roomID.MatchString(strings.ToLower(out.SHA256)) {
		w.WriteHeader(502)
		return
	}
	format := strings.ToLower(out.Format)
	if in.Platform == "android" && format != "apk" || in.Platform == "windows" && format != "exe" && format != "msi" {
		w.WriteHeader(502)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	_ = json.NewEncoder(w).Encode(out.updateSummary)
}
