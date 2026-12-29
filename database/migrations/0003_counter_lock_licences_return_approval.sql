-- PRD v1.4 (29 December 2026) and the gaps found when the screens were connected.
--   1. The server holds the counter lock (AUT-04).
--   2. A store can record further drug licence numbers (ORG-01). The logo uses store.logo_url.
--   3. The Owner holds Approve on Billing by default (DEC-40).
-- Run once, after 0002, as the schema owner (a superuser):
--   psql -v ON_ERROR_STOP=1 -d pharmacy -f database/migrations/0003_counter_lock_licences_return_approval.sql

BEGIN;

ALTER TABLE user_session ADD COLUMN locked_at timestamptz;

ALTER TABLE store ADD COLUMN other_licence_nos text;
GRANT UPDATE (other_licence_nos) ON store TO pharmacy_app;

INSERT INTO role_permission (org_id, role_id, module, can_view, can_approve)
SELECT org_id, id, 'billing', true, true FROM role WHERE template = 'owner'
ON CONFLICT (role_id, module) DO UPDATE SET can_view = true, can_approve = true;

COMMIT;
