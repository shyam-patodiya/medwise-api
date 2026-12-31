-- Run on a throwaway database that holds migrations 0001 to 0008. Checks what 0009 does to existing people.
\set ON_ERROR_STOP 1
\i database/seed-dev.sql
INSERT INTO app_user (org_id, name, mobile, email, pin_hash, pin_own)
  SELECT org_id, 'Old staff', '9800000002', 'old@example.test', 'x', true FROM app_user WHERE mobile = '9800000001';
UPDATE app_user SET pin_hash = 'x' WHERE mobile = '9800000001';
INSERT INTO app_user (org_id, name, mobile, status)
  SELECT org_id, 'Left staff', '9800000003', 'disabled' FROM app_user WHERE mobile = '9800000001';
\i database/migrations/0009_account_security.sql
\i database/migrations/0010_invitation_approval.sql
SELECT CASE WHEN
  (SELECT count(*) FROM app_user WHERE pin_hash IS NOT NULL) = 0
  AND (SELECT status = 'active' AND mobile_confirmed_at IS NOT NULL FROM app_user WHERE mobile = '9800000001')
  AND (SELECT status = 'pending_approval' AND mobile_confirmed_at IS NULL AND email_confirmed_at IS NULL
         AND invited_until > now() FROM app_user WHERE mobile = '9800000002')
  AND (SELECT status = 'disabled' AND mobile_confirmed_at IS NULL FROM app_user WHERE mobile = '9800000003')
  AND contact_holder('mobile', '9800000002') IS NOT NULL AND contact_holder('email', 'O.L.D+x@example.test') IS NULL
  AND contact_holder('email', 'old+x@example.test') IS NOT NULL
  AND contact_key('email', 'A.b+c@googlemail.com') = 'ab@gmail.com' AND contact_key('email', 'A.b+c@work.test') = 'a.b@work.test'
THEN 'migrations 0009 and 0010: passed' ELSE 'migrations 0009 and 0010: FAIL' END;
