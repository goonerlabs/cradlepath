-- Reminders go only to an address that the parent confirmed with a link.
ALTER TABLE parent
  ADD COLUMN email_confirmed_at timestamptz,
  ADD COLUMN reminder_emails boolean NOT NULL DEFAULT true;

-- The secret of a link in an email. A new link stops the old one of the same purpose.
CREATE TABLE email_link (
  token_hash bytea PRIMARY KEY,
  parent_id uuid NOT NULL REFERENCES parent ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('confirm', 'reset')),
  created_at timestamptz NOT NULL,
  UNIQUE (parent_id, purpose)
);

-- One row for each reminder that went out, so that it never goes out again.
CREATE TABLE reminder (
  parent_id uuid NOT NULL,
  child_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('soon', 'due', 'late')),
  visit_date date NOT NULL,
  sent_at timestamptz NOT NULL,
  PRIMARY KEY (parent_id, child_id, kind, visit_date),
  FOREIGN KEY (child_id, parent_id) REFERENCES child_parent (child_id, parent_id) ON DELETE CASCADE
);
