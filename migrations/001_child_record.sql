-- Sign-in details come later. The record needs only to know who may see a child.
CREATE TABLE parent (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE child (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label text NOT NULL,
  birth_date date NOT NULL,
  sex text CHECK (sex IN ('girl', 'boy')),
  regional_series text[] NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE child_parent (
  child_id uuid NOT NULL REFERENCES child ON DELETE CASCADE,
  parent_id uuid NOT NULL REFERENCES parent ON DELETE CASCADE,
  PRIMARY KEY (child_id, parent_id)
);
CREATE INDEX child_parent_by_parent ON child_parent (parent_id);

-- dose_id names a dose in the schedule data, which is a file and not a table.
CREATE TABLE given_dose (
  child_id uuid NOT NULL REFERENCES child ON DELETE CASCADE,
  dose_id text NOT NULL,
  given_on date NOT NULL,
  place text,
  batch_number text,
  recorded_by uuid REFERENCES parent ON DELETE SET NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (child_id, dose_id)
);
