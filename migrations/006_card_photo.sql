-- Photos of the paper card. The server refuses a file that has a position or other hidden data in it.
CREATE TABLE card_photo (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  child_id uuid NOT NULL REFERENCES child ON DELETE CASCADE,
  content bytea NOT NULL,
  added_at timestamptz NOT NULL
);
CREATE INDEX card_photo_by_child ON card_photo (child_id);
