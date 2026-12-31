-- DEC-53, DEC-54: a person alone controls their sign-in contacts and PIN.
BEGIN;

-- contact_phone is the "phone" of USR-06. mobile and email are the sign-in contacts.
-- The confirmed columns default to now() for accounts that Logicwise or a setup script creates.
ALTER TABLE app_user
  ADD COLUMN contact_phone          text,
  ADD COLUMN mobile_confirmed_at    timestamptz DEFAULT now(),
  ADD COLUMN email_confirmed_at     timestamptz DEFAULT now(),
  ADD COLUMN activated_at           timestamptz DEFAULT now(),
  ADD COLUMN invited_until          timestamptz,
  ADD COLUMN recovery_failed_count  integer NOT NULL DEFAULT 0,
  ADD COLUMN recovery_wait_until    timestamptz;
UPDATE app_user SET activated_at = created_at;
ALTER TABLE app_user DROP CONSTRAINT app_user_status_check;
ALTER TABLE app_user ADD CONSTRAINT app_user_status_check CHECK (status IN ('invited','active','disabled'));

-- A code serves one purpose, and a code of a change or recovery serves one request.
ALTER TABLE otp_code
  ADD COLUMN purpose    text NOT NULL DEFAULT 'signin' CHECK (purpose IN ('signin','change','recovery','invitation')),
  ADD COLUMN request_id uuid;

CREATE TABLE account_request (
  id                    uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id                uuid REFERENCES organisation,
  user_id               uuid NOT NULL REFERENCES app_user,
  kind                  text NOT NULL CHECK (kind IN ('change','recovery')),
  reference_hash        text UNIQUE,
  contact_type          text CHECK (contact_type IN ('mobile','email')),
  new_value             text,
  current_type          text CHECK (current_type IN ('mobile','email')),
  current_confirmed_at  timestamptz,
  new_confirmed_at      timestamptz,   -- recovery without a PIN: waits for the second approver
  started_by            uuid NOT NULL REFERENCES app_user,
  started_at            timestamptz NOT NULL DEFAULT now(),
  expires_at            timestamptz NOT NULL,
  approved_by           uuid REFERENCES app_user,
  approved_at           timestamptz,
  how_checked           text,
  completed_at          timestamptz,
  cancelled_at          timestamptz
);
CREATE UNIQUE INDEX account_request_one_open ON account_request (user_id, kind)
  WHERE completed_at IS NULL AND cancelled_at IS NULL;

ALTER TABLE account_request ENABLE ROW LEVEL SECURITY;
ALTER TABLE account_request FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant ON account_request TO pharmacy_app
  USING (org_id = (SELECT app_org_id())) WITH CHECK (org_id = (SELECT app_org_id()));
CREATE POLICY signin ON account_request TO pharmacy_auth USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE ON account_request TO pharmacy_app, pharmacy_auth;
GRANT UPDATE (mobile, email, mobile_confirmed_at, email_confirmed_at, activated_at, invited_until, status,
              pin_hash, pin_own, recovery_failed_count, recovery_wait_until) ON app_user TO pharmacy_auth;

-- Before real accounts: no PIN that someone else may have chosen, and no older session or code.
UPDATE app_user SET pin_hash = NULL, pin_own = false, pin_failed_count = 0, pin_locked_until = NULL;
UPDATE user_session SET revoked_at = now() WHERE revoked_at IS NULL;
UPDATE otp_code SET consumed_at = now() WHERE consumed_at IS NULL;

-- Staff contacts were typed by an administrator, so staff confirm them again as invited people.
-- Only email codes can be sent: stop, instead of locking out someone who has no email.
DO $$
DECLARE missing text;
BEGIN
  SELECT string_agg(u.name, ', ') INTO missing FROM app_user u
  WHERE NOT u.is_platform AND u.status = 'active' AND u.email IS NULL AND NOT EXISTS (
    SELECT 1 FROM user_store_role a JOIN role r ON r.id = a.role_id AND r.template = 'owner'
    WHERE a.user_id = u.id AND a.revoked_at IS NULL);
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'Add an email address for these people first: %', missing;
  END IF;
END $$;

-- Disabled staff lose the confirmation too, so enabling one later only invites them.
UPDATE app_user u SET mobile_confirmed_at = NULL, email_confirmed_at = NULL, activated_at = NULL,
       status = CASE WHEN u.status = 'active' THEN 'invited' ELSE u.status END,
       invited_until = CASE WHEN u.status = 'active' THEN now() + interval '7 days' END
WHERE NOT u.is_platform AND NOT EXISTS (
  SELECT 1 FROM user_store_role a JOIN role r ON r.id = a.role_id AND r.template = 'owner'
  WHERE a.user_id = u.id AND a.revoked_at IS NULL);
COMMIT;
