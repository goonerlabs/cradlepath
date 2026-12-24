-- email is saved in small letters, so that one address has one account.
ALTER TABLE parent
  ADD COLUMN email text NOT NULL UNIQUE CHECK (email = lower(email)),
  ADD COLUMN password_hash text NOT NULL,
  ADD COLUMN consent_version text NOT NULL,
  ADD COLUMN consented_at timestamptz NOT NULL;

-- Only a hash of the token is here. A person who reads this table cannot use a session.
CREATE TABLE session (
  token_hash bytea PRIMARY KEY,
  parent_id uuid NOT NULL REFERENCES parent ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX session_by_parent ON session (parent_id);
CREATE INDEX session_by_expiry ON session (expires_at);

-- Also for an address that has no account, so that the limit does not show which addresses have one.
CREATE TABLE sign_in_attempt (
  email_hash bytea NOT NULL,
  attempted_at timestamptz NOT NULL
);
CREATE INDEX sign_in_attempt_by_email ON sign_in_attempt (email_hash);
CREATE INDEX sign_in_attempt_by_time ON sign_in_attempt (attempted_at);
