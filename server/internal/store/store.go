// Package store wraps SQLite access for lauklab user state.
package store

import (
	"database/sql"
	"embed"
	"fmt"

	_ "modernc.org/sqlite" // pure-Go SQLite driver
)

//go:embed migrations/*.sql
var migrationsFS embed.FS

// Store holds the database handle.
type Store struct {
	DB *sql.DB
}

// Open opens the SQLite database at path, enables WAL, and runs migrations.
func Open(path string) (*Store, error) {
	db, err := sql.Open("sqlite", path+"?_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)&_pragma=foreign_keys(1)")
	if err != nil {
		return nil, fmt.Errorf("open db: %w", err)
	}
	// modernc/sqlite serialises writes; a single connection avoids lock churn.
	db.SetMaxOpenConns(1)

	if err := migrate(db); err != nil {
		db.Close()
		return nil, err
	}
	return &Store{DB: db}, nil
}

// migrate applies each embedded migration file in filename order, once.
// Applied files are recorded in schema_migrations.
func migrate(db *sql.DB) error {
	if _, err := db.Exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
		name TEXT PRIMARY KEY,
		applied_at TEXT NOT NULL DEFAULT (datetime('now'))
	)`); err != nil {
		return fmt.Errorf("create schema_migrations: %w", err)
	}

	entries, err := migrationsFS.ReadDir("migrations")
	if err != nil {
		return fmt.Errorf("read migrations: %w", err)
	}
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		name := e.Name()
		var exists int
		if err := db.QueryRow(`SELECT 1 FROM schema_migrations WHERE name = ?`, name).Scan(&exists); err == nil {
			continue // already applied
		}
		body, err := migrationsFS.ReadFile("migrations/" + name)
		if err != nil {
			return fmt.Errorf("read migration %s: %w", name, err)
		}
		tx, err := db.Begin()
		if err != nil {
			return fmt.Errorf("begin %s: %w", name, err)
		}
		if _, err := tx.Exec(string(body)); err != nil {
			tx.Rollback()
			return fmt.Errorf("apply %s: %w", name, err)
		}
		if _, err := tx.Exec(`INSERT INTO schema_migrations (name) VALUES (?)`, name); err != nil {
			tx.Rollback()
			return fmt.Errorf("record %s: %w", name, err)
		}
		if err := tx.Commit(); err != nil {
			return fmt.Errorf("commit %s: %w", name, err)
		}
	}
	return nil
}

// Close closes the database.
func (s *Store) Close() error { return s.DB.Close() }

// User is an account row.
type User struct {
	ID           int64
	Email        string // empty for guests
	PasswordHash string
	IsGuest      bool
}

// CreateUser inserts a user and returns its id.
func (s *Store) CreateUser(email, passwordHash string, isGuest bool) (int64, error) {
	g := 0
	if isGuest {
		g = 1
	}
	res, err := s.DB.Exec(
		`INSERT INTO users (email, password_hash, is_guest) VALUES (?, ?, ?)`,
		sql.NullString{String: email, Valid: email != ""},
		sql.NullString{String: passwordHash, Valid: passwordHash != ""},
		g,
	)
	if err != nil {
		return 0, err
	}
	return res.LastInsertId()
}

// UserByEmail returns the user with the given email, or sql.ErrNoRows.
func (s *Store) UserByEmail(email string) (User, error) {
	var u User
	var hash sql.NullString
	err := s.DB.QueryRow(
		`SELECT id, COALESCE(email, ''), COALESCE(password_hash, ''), is_guest FROM users WHERE email = ?`,
		email,
	).Scan(&u.ID, &u.Email, &hash, &u.IsGuest)
	if err != nil {
		return User{}, err
	}
	u.PasswordHash = hash.String
	return u, nil
}

// CreateSession stores a session token for a user with the given expiry (RFC3339).
func (s *Store) CreateSession(token string, userID int64, expiresAt string) error {
	_, err := s.DB.Exec(
		`INSERT INTO sessions (token, user_id, expires_at) VALUES (?, ?, ?)`,
		token, userID, expiresAt,
	)
	return err
}

// UserBySession returns the user for a valid, unexpired session token,
// or sql.ErrNoRows if the token is unknown or expired.
func (s *Store) UserBySession(token string) (User, error) {
	var u User
	err := s.DB.QueryRow(
		`SELECT u.id, COALESCE(u.email, ''), u.is_guest
		   FROM sessions s JOIN users u ON u.id = s.user_id
		  WHERE s.token = ? AND s.expires_at > datetime('now')`,
		token,
	).Scan(&u.ID, &u.Email, &u.IsGuest)
	if err != nil {
		return User{}, err
	}
	return u, nil
}

// GetState returns the JSON blob for a column (pantry|favourites|shopping_list).
// Returns sql.ErrNoRows if the user has no state row yet.
func (s *Store) GetState(userID int64, column string) (string, error) {
	if !validColumn(column) {
		return "", fmt.Errorf("invalid column %q", column)
	}
	// column is validated against a fixed allow-list above, never raw user input.
	var blob string
	err := s.DB.QueryRow(
		`SELECT `+column+` FROM user_state WHERE user_id = ?`, userID,
	).Scan(&blob)
	return blob, err
}

// PutState replaces the JSON blob for a column, creating the row if needed.
func (s *Store) PutState(userID int64, column, blob string) error {
	if !validColumn(column) {
		return fmt.Errorf("invalid column %q", column)
	}
	if _, err := s.DB.Exec(`INSERT OR IGNORE INTO user_state (user_id) VALUES (?)`, userID); err != nil {
		return err
	}
	_, err := s.DB.Exec(`UPDATE user_state SET `+column+` = ? WHERE user_id = ?`, blob, userID)
	return err
}

func validColumn(c string) bool {
	switch c {
	case "pantry", "favourites", "shopping_list":
		return true
	}
	return false
}
