package main

import (
	"context"
	"net/http"
	"regexp"
	"sync"
	"time"
)

var pingURL = regexp.MustCompile(`^https://pingtern\.com(:443)?/ping/[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$`)

type pingConfig struct {
	URL     string `json:"url"`
	Enabled bool   `json:"enabled"`
	Minutes int    `json:"minutes"`
}

func (p pingConfig) valid() bool {
	if p == (pingConfig{}) {
		return true
	} // older admin files
	switch p.Minutes {
	case 1, 5, 15, 60:
	default:
		return false
	}
	return p.URL == "" && !p.Enabled || pingURL.MatchString(p.URL)
}

type pingMonitor struct {
	mu               sync.Mutex
	transport        http.RoundTripper
	cfg              pingConfig
	generation       uint64
	timer            *time.Timer
	cancel           context.CancelFunc
	success, failure string
}

func (m *pingMonitor) public(p pingConfig) map[string]any {
	m.mu.Lock()
	defer m.mu.Unlock()
	return map[string]any{"enabled": p.Enabled, "urlSet": p.URL != "", "minutes": p.Minutes, "running": m.cancel != nil, "success": m.success, "failure": m.failure}
}
func (m *pingMonitor) configure(p pingConfig) {
	m.mu.Lock()
	defer m.mu.Unlock()
	if m.cfg == p {
		return
	}
	if m.timer != nil {
		m.timer.Stop()
		m.timer = nil
	}
	if m.cancel != nil {
		m.cancel()
	}
	if m.cfg.URL != p.URL {
		m.success = ""
		m.failure = ""
	}
	m.cfg = p
	m.generation++
	if p.Enabled && p.valid() {
		m.schedule(m.generation)
	}
}

// Caller holds mu. A stale callback cannot restart a disabled schedule.
func (m *pingMonitor) schedule(g uint64) {
	m.timer = time.AfterFunc(time.Duration(m.cfg.Minutes)*time.Minute, func() {
		m.mu.Lock()
		defer m.mu.Unlock()
		if g != m.generation {
			return
		}
		m.start()
		m.schedule(g)
	})
}
func (m *pingMonitor) test(p pingConfig) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	return p == m.cfg && m.start()
}
func (m *pingMonitor) start() bool {
	if m.cancel != nil || !pingURL.MatchString(m.cfg.URL) {
		return false
	}
	ctx, cancel := context.WithTimeout(context.Background(), 8*time.Second)
	m.cancel = cancel
	g, target := m.generation, m.cfg.URL
	if m.transport == nil {
		m.transport = &http.Transport{DisableKeepAlives: true, DisableCompression: true, MaxResponseHeaderBytes: 16384}
	}
	client := http.Client{Transport: m.transport, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	go func() {
		defer cancel()
		req, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
		ok := false
		if err == nil {
			req.Header.Set("User-Agent", "")
			res, e := client.Do(req)
			if e == nil {
				ok = res.StatusCode >= 200 && res.StatusCode < 300
				res.Body.Close()
			}
		}
		m.mu.Lock()
		defer m.mu.Unlock()
		m.cancel = nil
		if g != m.generation {
			return
		}
		stamp := time.Now().UTC().Format(time.RFC3339)
		if ok {
			m.success = stamp
		} else {
			m.failure = stamp
		}
	}()
	return true
}
