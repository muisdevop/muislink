package main

import (
	"crypto/pbkdf2"
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"net"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

type cdnSettings struct {
	Key         string `json:"key"`
	ClientToken string `json:"clientToken"`
	Channel     string `json:"channel"`
}
type platforms struct {
	Android cdnSettings `json:"android"`
	Windows cdnSettings `json:"windows"`
}
type adminConfig struct {
	Ping   pingConfig `json:"pingtern"`
	Salt   string     `json:"salt"`
	Hash   string     `json:"hash"`
	STUN   string     `json:"stun"`
	TURN   string     `json:"turn"`
	Secret string     `json:"turnSecret"`
	CDN    platforms  `json:"appcdn"`
}
type adminStore struct {
	monitor                  pingMonitor
	mu                       sync.Mutex
	path                     string
	cfg                      adminConfig
	bootstrap, session, csrf string
	deadline, reset          time.Time
	attempts                 int
}

var invalidConfig = errors.New("invalid private configuration")

func randomID() string      { var b [32]byte; rand.Read(b[:]); return hex.EncodeToString(b[:]) }
func same(a, b string) bool { return a != "" && subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }
func derive(password, salt string) string {
	key, err := pbkdf2.Key(sha256.New, password, []byte(salt), 600000, 32)
	if err != nil {
		return ""
	}
	return hex.EncodeToString(key)
}
func strictJSON(r io.Reader, v any) error {
	dec := json.NewDecoder(r)
	dec.DisallowUnknownFields()
	if dec.Decode(v) != nil || dec.Decode(new(any)) != io.EOF {
		return invalidConfig
	}
	return nil
}
func private(info os.FileInfo) bool { return runtime.GOOS == "windows" || info.Mode().Perm()&0077 == 0 }
func (h *hub) openAdmin(dir string, tls, proxy bool) (string, error) {
	if !filepath.IsAbs(dir) || (!tls && !proxy) {
		return "", invalidConfig
	}
	info, e := os.Lstat(dir)
	if e != nil || !info.IsDir() || !private(info) {
		return "", invalidConfig
	}
	probe, e := os.CreateTemp(dir, ".probe-")
	if e != nil {
		return "", e
	}
	probe.Close()
	if e = os.Remove(probe.Name()); e != nil {
		return "", e
	}
	s := &adminStore{path: filepath.Join(dir, "admin.json")}
	info, e = os.Lstat(s.path)
	if errors.Is(e, os.ErrNotExist) {
		s.cfg = adminConfig{STUN: strings.Join(h.stun, ","), TURN: strings.Join(h.turn, ","), Secret: h.secret}
		if !s.cfg.valid() {
			return "", invalidConfig
		}
		s.bootstrap = randomID()
		s.deadline = time.Now().Add(15 * time.Minute)
	} else {
		if e != nil || !info.Mode().IsRegular() || !private(info) || info.Size() > 65536 {
			return "", invalidConfig
		}
		f, e := os.Open(s.path)
		if e != nil {
			return "", e
		}
		defer f.Close()
		if strictJSON(f, &s.cfg) != nil || !roomID.MatchString(s.cfg.Salt) || !roomID.MatchString(s.cfg.Hash) || !s.cfg.valid() {
			return "", invalidConfig
		}
		h.applyICE(s.cfg)
	}
	if h.admin == nil {
		h.admin = &dashboard{proxy: proxy && !tls, disconnects: make(map[string]uint64)}
	}
	h.admin.store = s
	return s.bootstrap, nil
}
func (s *adminStore) save(c adminConfig) error {
	f, e := os.CreateTemp(filepath.Dir(s.path), ".admin-")
	if e != nil {
		return e
	}
	defer os.Remove(f.Name())
	e = json.NewEncoder(f).Encode(c)
	if e == nil {
		e = f.Sync()
	}
	closeErr := f.Close()
	if e != nil {
		return e
	}
	if closeErr != nil {
		return closeErr
	}
	if e = os.Rename(f.Name(), s.path); e != nil {
		return e
	}
	s.cfg = c
	return nil
}

var dnsLabel = regexp.MustCompile(`^[a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$`)
var channelName = regexp.MustCompile(`^[A-Za-z0-9._-]{0,64}$`)
var printableSecret = regexp.MustCompile(`^[!-~]{0,1000}$`)

func iceList(raw string) []string {
	if raw == "" {
		return nil
	}
	return strings.Split(raw, ",")
}
func validICE(raw string, turn bool) bool {
	if len(raw) > 2048 || len(iceList(raw)) > 12 {
		return false
	}
	for _, item := range iceList(raw) {
		scheme, addr, ok := strings.Cut(item, ":")
		if !ok || turn && (scheme != "turn" && scheme != "turns") || !turn && scheme != "stun" {
			return false
		}
		host, q, has := strings.Cut(addr, "?")
		if has && (!turn || (q != "transport=udp" && q != "transport=tcp")) {
			return false
		}
		if strings.Contains(host, ":") && !strings.HasSuffix(host, "]") {
			var port string
			var err error
			host, port, err = net.SplitHostPort(host)
			n, e := strconv.ParseUint(port, 10, 16)
			if err != nil || e != nil || n == 0 {
				return false
			}
		} else if strings.HasPrefix(host, "[") && strings.HasSuffix(host, "]") {
			host = host[1 : len(host)-1]
			if net.ParseIP(host) == nil {
				return false
			}
		}
		if net.ParseIP(host) == nil {
			if len(host) > 253 {
				return false
			}
			for _, label := range strings.Split(host, ".") {
				if !dnsLabel.MatchString(label) {
					return false
				}
			}
		}
	}
	return true
}
func (c adminConfig) valid() bool {
	if !c.Ping.valid() {
		return false
	}
	if !validICE(c.STUN, false) || !validICE(c.TURN, true) || !printableSecret.MatchString(c.Secret) || ((c.TURN != "" || c.Secret != "") && len(c.Secret) < 24) {
		return false
	}
	for _, p := range []cdnSettings{c.CDN.Android, c.CDN.Windows} {
		if !p.valid() {
			return false
		}
	}
	return true
}
func (h *hub) applyICE(c adminConfig) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.stun = iceList(c.STUN)
	h.turn = iceList(c.TURN)
	h.secret = c.Secret
}
