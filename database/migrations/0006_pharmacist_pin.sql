-- DEC-51: a pharmacist's PIN is set by the pharmacist alone, and licence numbers keep their history.
BEGIN;

-- pin_own: the person set this PIN themself. A PIN set by someone else never serves an approver.
ALTER TABLE app_user ADD COLUMN pin_own boolean NOT NULL DEFAULT false;
-- Approvers who already have a PIN keep it. The Owner can reset any of them.
UPDATE app_user u SET pin_own = true
WHERE u.pin_hash IS NOT NULL AND EXISTS (
  SELECT 1 FROM user_store_role a
  JOIN role_permission p ON p.role_id = a.role_id AND p.module = 'compliance' AND p.can_approve
  WHERE a.user_id = u.id AND a.revoked_at IS NULL);

-- Whether the session began with a one-time code. Only such a session may set the person's own PIN.
ALTER TABLE user_session ADD COLUMN by_code boolean NOT NULL DEFAULT false;

CREATE TABLE user_licence_history (
  id            uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id        uuid NOT NULL REFERENCES organisation,
  user_id       uuid NOT NULL REFERENCES app_user,
  from_licence  text,
  to_licence    text,
  changed_by    uuid NOT NULL REFERENCES app_user,
  changed_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON user_licence_history (user_id, changed_at);
INSERT INTO user_licence_history (org_id, user_id, to_licence, changed_by, changed_at)
SELECT org_id, id, pharmacist_licence_no, coalesce(created_by, id), created_at
FROM app_user WHERE pharmacist_licence_no IS NOT NULL AND org_id IS NOT NULL;

CREATE TRIGGER user_licence_history_append_only BEFORE UPDATE OR DELETE ON user_licence_history
  FOR EACH ROW EXECUTE FUNCTION refuse_change();
ALTER TABLE user_licence_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant ON user_licence_history TO pharmacy_app
  USING (org_id = (SELECT app_org_id())) WITH CHECK (org_id = (SELECT app_org_id()));
GRANT SELECT, INSERT ON user_licence_history TO pharmacy_app;

COMMIT;
