-- A parent has one open invitation for each child. It stops when that parent is no longer linked to the child.
CREATE TABLE invitation (
  token_hash bytea PRIMARY KEY,
  child_id uuid NOT NULL,
  invited_by uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  UNIQUE (child_id, invited_by),
  FOREIGN KEY (child_id, invited_by) REFERENCES child_parent (child_id, parent_id) ON DELETE CASCADE
);
