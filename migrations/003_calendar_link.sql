-- One link for each parent of a child. When a parent is no longer linked to the child, the link stops too.
CREATE TABLE calendar_link (
  token_hash bytea PRIMARY KEY,
  child_id uuid NOT NULL,
  parent_id uuid NOT NULL,
  created_at timestamptz NOT NULL,
  UNIQUE (child_id, parent_id),
  FOREIGN KEY (child_id, parent_id) REFERENCES child_parent (child_id, parent_id) ON DELETE CASCADE
);
