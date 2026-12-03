// Command lauklab-api is the backend for the lauklab recipe app.
// It serves a small JSON API backed by SQLite and manages per-user state
// (pantry, favourites, shopping list) as JSON blobs.
package main

import (
	"context"
	"crypto/rand"
	"database/sql"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
	"os"
	"os/signal"
	"strings"
	"syscall"
	"time"

	"golang.org/x/crypto/bcrypt"

	"lauklab-api/internal/store"
)

// config holds runtime settings read from the environment.
type config struct {
	addr   string
	dbPath string
}

func loadConfig() config {
	return config{
		addr:   envOr("LAUKLAB_ADDR", "127.0.0.1:8080"),
		dbPath: envOr("LAUKLAB_DB", "/var/lib/lauklab/lauklab.db"),
	}
}

func envOr(key, def string) string {
	if v := os.Getenv(key); v != "" {
		return v
	}
	return def
}

const (
	sessionTTL   = 30 * 24 * time.Hour
	bcryptCost   = 12
	maxBodyBytes = 1 << 20
)

// server carries shared dependencies for handlers.
type server struct {
	store *store.Store
}

func main() {
	cfg := loadConfig()

	st, err := store.Open(cfg.dbPath)
	if err != nil {
		log.Fatalf("open store: %v", err)
	}
	defer st.Close()

	srv := &server{store: st}

	mux := http.NewServeMux()
	mux.HandleFunc("GET /api/health", srv.handleHealth)

	// Auth routes are open: no session required.
	mux.HandleFunc("POST /api/auth/guest", srv.handleGuest)
	mux.HandleFunc("POST /api/auth/register", srv.handleRegister)
	mux.HandleFunc("POST /api/auth/login", srv.handleLogin)

	// State routes require a valid Bearer token.
	mux.Handle("GET /api/pantry", srv.auth(srv.getHandler("pantry")))
	mux.Handle("PUT /api/pantry", srv.auth(srv.putHandler("pantry")))
	mux.Handle("GET /api/favourites", srv.auth(srv.getHandler("favourites")))
	mux.Handle("PUT /api/favourites", srv.auth(srv.putHandler("favourites")))
	mux.Handle("GET /api/shopping-list", srv.auth(srv.getHandler("shopping_list")))
	mux.Handle("PUT /api/shopping-list", srv.auth(srv.putHandler("shopping_list")))

	httpServer := &http.Server{
		Addr:              cfg.addr,
		Handler:           mux,
		ReadHeaderTimeout: 10 * time.Second,
	}

	go func() {
		log.Printf("lauklab-api listening on %s (db=%s)", cfg.addr, cfg.dbPath)
		if err := httpServer.ListenAndServe(); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Fatalf("listen: %v", err)
		}
	}()

	// Graceful shutdown on SIGTERM/SIGINT.
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, syscall.SIGTERM, syscall.SIGINT)
	<-stop
	log.Println("shutting down")

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if err := httpServer.Shutdown(ctx); err != nil {
		log.Printf("shutdown: %v", err)
	}
}

// --- handlers ---

func (s *server) handleHealth(w http.ResponseWriter, _ *http.Request) {
	writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
}

// handleGuest creates an anonymous user and returns a session token.
func (s *server) handleGuest(w http.ResponseWriter, _ *http.Request) {
	userID, err := s.store.CreateUser("", "", true)
	if err != nil {
		serverError(w, "create guest: %v", err)
		return
	}
	s.issueSession(w, userID)
}

type credentials struct {
	Email    string `json:"email"`
	Password string `json:"password"`
}

// handleRegister creates an email/password account.
func (s *server) handleRegister(w http.ResponseWriter, r *http.Request) {
	var creds credentials
	if err := decodeJSON(r, &creds); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	if !validEmail(creds.Email) || len(creds.Password) < 8 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "valid email and password (>=8 chars) required"})
		return
	}

	hash, err := bcrypt.GenerateFromPassword([]byte(creds.Password), bcryptCost)
	if err != nil {
		serverError(w, "hash password: %v", err)
		return
	}

	userID, err := s.store.CreateUser(creds.Email, string(hash), false)
	if err != nil {
		// SQLite UNIQUE violation surfaces as a generic constraint error.
		if strings.Contains(err.Error(), "UNIQUE constraint failed") {
			writeJSON(w, http.StatusConflict, map[string]string{"error": "email already registered"})
			return
		}
		serverError(w, "create user: %v", err)
		return
	}
	s.issueSession(w, userID)
}

// handleLogin verifies credentials and returns a session token.
func (s *server) handleLogin(w http.ResponseWriter, r *http.Request) {
	var creds credentials
	if err := decodeJSON(r, &creds); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}

	user, err := s.store.UserByEmail(creds.Email)
	if err != nil {
		if errors.Is(err, sql.ErrNoRows) {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid email or password"})
			return
		}
		serverError(w, "lookup user: %v", err)
		return
	}

	if user.PasswordHash == "" || bcrypt.CompareHashAndPassword([]byte(user.PasswordHash), []byte(creds.Password)) != nil {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid email or password"})
		return
	}

	s.issueSession(w, user.ID)
}

// getHandler returns a handler that reads the named state column for the user.
func (s *server) getHandler(column string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		blob, err := s.store.GetState(userID(r), column)
		if errors.Is(err, sql.ErrNoRows) {
			// No state row yet: return an empty JSON array.
			writeJSON(w, http.StatusOK, json.RawMessage("[]"))
			return
		}
		if err != nil {
			serverError(w, "get %s: %v", column, err)
			return
		}
		writeJSON(w, http.StatusOK, json.RawMessage(blob))
	}
}

// putHandler returns a handler that replaces the named state column for the user.
func (s *server) putHandler(column string) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		var blob json.RawMessage
		if err := decodeJSON(r, &blob); err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "body must be valid JSON"})
			return
		}
		if !json.Valid(blob) {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "body must be valid JSON"})
			return
		}
		if err := s.store.PutState(userID(r), column, string(blob)); err != nil {
			serverError(w, "put %s: %v", column, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	}
}

// issueSession mints a random token, persists it, and returns it in the response.
func (s *server) issueSession(w http.ResponseWriter, userID int64) {
	token, err := newToken()
	if err != nil {
		serverError(w, "generate token: %v", err)
		return
	}
	expiresAt := time.Now().UTC().Add(sessionTTL).Format(time.RFC3339)
	if err := s.store.CreateSession(token, userID, expiresAt); err != nil {
		serverError(w, "create session: %v", err)
		return
	}
	writeJSON(w, http.StatusOK, map[string]string{"token": token, "expires_at": expiresAt})
}

// --- middleware ---

type ctxKey string

const userKey ctxKey = "user"

// auth wraps a handler, resolving the Bearer token to a user and rejecting
// unauthenticated requests with 401.
func (s *server) auth(next http.HandlerFunc) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		token, ok := bearerToken(r)
		if !ok {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "missing or invalid Authorization header"})
			return
		}
		user, err := s.store.UserBySession(token)
		if err != nil {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid or expired session"})
			return
		}
		next(w, r.WithContext(context.WithValue(r.Context(), userKey, user)))
	})
}

func userID(r *http.Request) int64 {
	u, _ := r.Context().Value(userKey).(store.User)
	return u.ID
}

func bearerToken(r *http.Request) (string, bool) {
	const prefix = "Bearer "
	h := r.Header.Get("Authorization")
	if len(h) <= len(prefix) || !strings.EqualFold(h[:len(prefix)], prefix) {
		return "", false
	}
	return h[len(prefix):], true
}

// --- helpers ---

// newToken returns a 256-bit URL-safe random token.
func newToken() (string, error) {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	return base64.RawURLEncoding.EncodeToString(b), nil
}

func validEmail(e string) bool {
	at := strings.Index(e, "@")
	return at > 0 && at < len(e)-1 && strings.Contains(e[at:], ".")
}

// decodeJSON decodes a JSON request body into v. An empty body decodes as EOF.
func decodeJSON(r *http.Request, v any) error {
	defer r.Body.Close()
	// io.LimitReader caps body size without needing a ResponseWriter.
	dec := json.NewDecoder(io.LimitReader(r.Body, maxBodyBytes))
	return dec.Decode(v)
}

// writeJSON writes v as JSON. Encoding errors are logged, not masked.
func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if err := json.NewEncoder(w).Encode(v); err != nil {
		log.Printf("write json: %v", err)
	}
}

// serverError logs the real cause and returns a generic 500 (no internals leaked).
func serverError(w http.ResponseWriter, format string, args ...any) {
	log.Printf(format, args...)
	writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "internal server error"})
}
