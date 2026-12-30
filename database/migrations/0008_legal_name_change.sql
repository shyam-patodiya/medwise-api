-- BR-38, AW-12: a change of the statutory name counts only after its evidence was checked.
BEGIN;
CREATE TABLE legal_name_change (
  id                 uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id             uuid NOT NULL REFERENCES organisation,
  legal_entity_id    uuid NOT NULL REFERENCES legal_entity,
  from_name          text NOT NULL,
  to_name            text NOT NULL,
  effective_from     date NOT NULL,
  evidence           jsonb NOT NULL,
  note               text NOT NULL DEFAULT '',
  submitted_at       timestamptz NOT NULL DEFAULT now(),
  submitted_by_name  text NOT NULL,
  checked_at         timestamptz,
  checked_by_name    text,
  check_ok           boolean,
  check_note         text,
  verification       jsonb,
  withdrawn_at       timestamptz,
  withdrawn_by_name  text,
  used_from          date,                     -- first day the new name is used on new entries
  CHECK (check_ok IS NULL OR withdrawn_at IS NULL)
);
CREATE UNIQUE INDEX legal_name_change_one_waiting ON legal_name_change (legal_entity_id)
  WHERE check_ok IS NULL AND withdrawn_at IS NULL;

ALTER TABLE legal_name_change ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON legal_name_change TO pharmacy_app
  USING (org_id = (SELECT app_org_id())) WITH CHECK (org_id = (SELECT app_org_id()));
CREATE POLICY console ON legal_name_change TO pharmacy_platform USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE ON legal_name_change TO pharmacy_app;
GRANT SELECT, UPDATE ON legal_name_change TO pharmacy_platform;
GRANT INSERT ON legal_entity_name TO pharmacy_platform;
COMMIT;
