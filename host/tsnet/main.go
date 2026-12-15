// SmartReminder's private network adapter. Credentials arrive on stdin only.
package main

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httputil"
	"net/netip"
	"os"
	"path/filepath"
	"strconv"
	"time"

	"github.com/coder/websocket"
	"tailscale.com/ipn/store/mem"
	"tailscale.com/tsnet"
)

const hubURL = "https://hub.teneva.ai"
const protocol = "tailscale-control-protocol"

type settings struct{ Token, Directory string }
type enrollment struct{ AuthKey, Hostname string }
type snapshot struct {
	Listen string   `json:"listen"`
	Peers  []string `json:"peers"`
}

var client = &http.Client{Timeout: 15 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}

func (s settings) api(ctx context.Context, method, path string, result any) error {
	req, err := http.NewRequestWithContext(ctx, method, hubURL+path, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+s.Token)
	res, err := client.Do(req)
	if err != nil {
		return errors.New("hub unavailable")
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return fmt.Errorf("hub status %d", res.StatusCode)
	}
	return json.NewDecoder(io.LimitReader(res.Body, 8192)).Decode(result)
}

// The edge accepts standard WebSockets. Keep the original Noise handshake intact.
func (s settings) control(w http.ResponseWriter, r *http.Request) {
	if r.Method == "GET" && r.URL.Path == "/key" {
		version, err := strconv.Atoi(r.URL.Query().Get("v"))
		var key json.RawMessage
		if err != nil || s.api(r.Context(), "GET", "/v1/key?v="+strconv.Itoa(version), &key) != nil {
			http.Error(w, "key unavailable", 502)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write(key)
		return
	}
	if r.Method != "POST" || r.URL.Path != "/ts2021" || r.Header.Get("Upgrade") != protocol || r.Header.Get("Origin") != "" {
		http.NotFound(w, r)
		return
	}
	headers := http.Header{}
	headers.Set("Authorization", "Bearer "+s.Token)
	headers.Set("X-Tailscale-Handshake", r.Header.Get("X-Tailscale-Handshake"))
	ctx, cancel := context.WithTimeout(r.Context(), 15*time.Second)
	defer cancel()
	ws, _, err := websocket.Dial(ctx, "wss://hub.teneva.ai/v1/control", &websocket.DialOptions{HTTPHeader: headers, HTTPClient: client})
	if err != nil {
		http.Error(w, "control unavailable", 502)
		return
	}
	defer ws.CloseNow()
	upstream := websocket.NetConn(r.Context(), ws, websocket.MessageBinary)

	local, buf, err := w.(http.Hijacker).Hijack()
	if err != nil {
		return
	}
	defer local.Close()
	fmt.Fprintf(buf, "HTTP/1.1 101 Switching Protocols\r\nConnection: Upgrade\r\nUpgrade: %s\r\n\r\n", protocol)
	if buf.Flush() != nil {
		return
	}
	go func() {
		defer ws.CloseNow()
		io.Copy(upstream, buf)
	}()
	io.Copy(local, upstream)
}

func proxy(dial func(context.Context, string, string) (net.Conn, error), incoming bool) http.Handler {
	transport := &http.Transport{DialContext: dial, DisableKeepAlives: true}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != "POST" || (r.URL.Path != "/v1/peer" && r.URL.Path != "/v1/card") || r.Header.Get("Upgrade") != "" || r.Header.Get("Origin") != "" {
			http.NotFound(w, r)
			return
		}
		target := "localhost:47323"
		if !incoming {
			addr, err := netip.ParseAddr(r.Header.Get("X-Teneva-To"))
			if err != nil || !netip.MustParsePrefix("100.64.0.0/10").Contains(addr) {
				http.Error(w, "invalid peer", 400)
				return
			}
			target = addr.String() + ":47323"
		}
		bridge := httputil.ReverseProxy{Transport: transport, Rewrite: func(p *httputil.ProxyRequest) {
			p.Out.URL.Scheme = "http"
			p.Out.URL.Host = target
			p.Out.Host = target
			p.Out.Header.Del("X-Teneva-To")
			p.Out.Header.Del("X-Teneva-From")
			if incoming {
				host, _, _ := net.SplitHostPort(r.RemoteAddr)
				p.Out.Header.Set("X-Teneva-From", host)
			}
		}}
		bridge.ServeHTTP(w, r)
	})
}

func serve(listener net.Listener, handler http.Handler) {
	server := &http.Server{Handler: handler, ReadHeaderTimeout: 10 * time.Second, MaxHeaderBytes: 8192}
	server.Serve(listener)
}

func (s settings) run(ctx context.Context) error {
	var grant enrollment
	if err := s.api(ctx, "POST", "/v1/network", &grant); err != nil {
		return err
	}
	if grant.AuthKey == "" || grant.Hostname == "" {
		return errors.New("invalid grant")
	}
	control, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		return err
	}
	defer control.Close()
	go serve(control, http.HandlerFunc(s.control))
	node := &tsnet.Server{
		Dir:        s.Directory,
		Store:      new(mem.Store),
		Ephemeral:  true,
		Hostname:   grant.Hostname,
		AuthKey:    grant.AuthKey,
		ControlURL: "http://" + control.Addr().String(),
		UserLogf:   func(string, ...any) {},
	}
	defer node.Close()
	deadline, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	if _, err = node.Up(deadline); err != nil {
		return errors.New("network join failed")
	}
	local, err := node.LocalClient()
	if err != nil {
		return err
	}
	inbound, err := node.Listen("tcp4", ":47323")
	if err != nil {
		return err
	}
	defer inbound.Close()
	outbound, err := net.Listen("unix", filepath.Join(s.Directory, "out"))
	if err != nil {
		return err
	}
	defer outbound.Close()
	go serve(inbound, proxy(func(ctx context.Context, _, _ string) (net.Conn, error) {
		return (&net.Dialer{}).DialContext(ctx, "unix", filepath.Join(s.Directory, "in"))
	}, true))
	go serve(outbound, proxy(node.Dial, false))
	ticker := time.NewTicker(5 * time.Second)
	defer ticker.Stop()
	for i := 0; ; i++ {
		st, err := local.Status(ctx)
		if err != nil || st.BackendState != "Running" || st.Self == nil {
			return errors.New("node disconnected")
		}
		next := snapshot{Peers: []string{}}
		for _, ip := range st.TailscaleIPs {
			if ip.Is4() {
				next.Listen = ip.String()
			}
		}
		for _, peer := range st.Peer {
			if peer.Online && peer.UserID == st.Self.UserID {
				for _, ip := range peer.TailscaleIPs {
					if ip.Is4() {
						next.Peers = append(next.Peers, ip.String())
					}
				}
			}
		}
		if i%3 == 0 {
			var ack struct{ OK bool }
			if err := s.api(ctx, "POST", "/v1/heartbeat", &ack); err != nil {
				return err
			}
			if !ack.OK {
				return errors.New("invalid session")
			}
		}
		if err = json.NewEncoder(os.Stdout).Encode(next); err != nil {
			return err
		}
		select {
		case <-ctx.Done():
			return nil
		case <-ticker.C:
		}
	}
}

func main() {
	var config settings
	if json.NewDecoder(os.Stdin).Decode(&config) != nil {
		os.Exit(1)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	go func() { io.Copy(io.Discard, os.Stdin); cancel() }()
	if err := config.run(ctx); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
