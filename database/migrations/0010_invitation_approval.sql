-- DEC-56: the Owner approves a person that someone else invites. DEC-55 (d): one holder for each sign-in contact.
BEGIN;

ALTER TABLE app_user
  ADD COLUMN invitation_id   uuid NOT NULL DEFAULT uuid_v7(),  -- changes with every change; codes and approvals belong to one
  ADD COLUMN invited_by      uuid,
  ADD COLUMN approved_by     uuid REFERENCES app_user,
  ADD COLUMN approved_at     timestamptz,
  ADD COLUMN approval_note   text;
ALTER TABLE app_user DROP CONSTRAINT app_user_status_check;
ALTER TABLE app_user ADD CONSTRAINT app_user_status_check
  CHECK (status IN ('pending_approval','invited','active','disabled'));

-- An invitation that was not made by an Owner waits for one.
UPDATE app_user u SET invited_by = u.created_by WHERE u.status = 'invited';
UPDATE app_user u SET status = 'pending_approval'
WHERE u.status = 'invited' AND NOT EXISTS (
  SELECT 1 FROM user_store_role a JOIN role r ON r.id = a.role_id AND r.template = 'owner'
  WHERE a.user_id = u.invited_by AND a.revoked_at IS NULL);

-- The form of a contact that may be held only once: +word is ignored, and dots for Gmail only.
CREATE FUNCTION contact_key(p_type text, p_value text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p_type = 'mobile' THEN p_value ELSE (
    SELECT CASE WHEN domain IN ('gmail.com','googlemail.com')
                THEN replace(name, '.', '') || '@gmail.com' ELSE name || '@' || domain END
    FROM (SELECT split_part(split_part(lower(p_value), '@', 1), '+', 1) AS name,
                 split_part(lower(p_value), '@', 2) AS domain) parts) END $$;

-- Who holds a contact. expires_at is empty for an account, and the end of an open invitation.
CREATE TABLE contact_reservation (
  type        text NOT NULL CHECK (type IN ('mobile','email')),
  contact     text NOT NULL,
  user_id     uuid NOT NULL REFERENCES app_user,
  expires_at  timestamptz,
  PRIMARY KEY (type, contact)
);
CREATE INDEX ON contact_reservation (user_id);

-- The table keeps itself: every path that writes app_user reserves and releases in the same transaction.
CREATE FUNCTION reserve_contacts() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE until timestamptz;
BEGIN
  DELETE FROM contact_reservation WHERE user_id = NEW.id;
  IF NEW.status IN ('pending_approval','invited') THEN
    IF NEW.invited_until IS NULL OR NEW.invited_until <= now() THEN RETURN NULL; END IF;
    until := NEW.invited_until;
  ELSIF NEW.status = 'disabled' AND NEW.activated_at IS NULL THEN
    RETURN NULL;   -- a cancelled invitation holds nothing
  END IF;
  DELETE FROM contact_reservation
  WHERE expires_at <= now()
    AND ((type = 'mobile' AND contact = NEW.mobile)
      OR (type = 'email' AND contact = contact_key('email', NEW.email)));
  INSERT INTO contact_reservation VALUES ('mobile', NEW.mobile, NEW.id, until);
  IF NEW.email IS NOT NULL THEN
    INSERT INTO contact_reservation VALUES ('email', contact_key('email', NEW.email), NEW.id, until);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER app_user_contacts AFTER INSERT OR UPDATE OF mobile, email, status, invited_until, activated_at
  ON app_user FOR EACH ROW EXECUTE FUNCTION reserve_contacts();

-- The account or open invitation that holds a contact, for signing in.
CREATE FUNCTION contact_holder(p_type text, p_value text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT user_id FROM contact_reservation
  WHERE type = p_type AND contact = contact_key(p_type, p_value)
    AND (expires_at IS NULL OR expires_at > now()) $$;
REVOKE ALL ON FUNCTION contact_holder(text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION contact_holder(text, text) TO pharmacy_app, pharmacy_auth, pharmacy_platform;
REVOKE ALL ON contact_reservation FROM pharmacy_app;

-- Fill it for the people who exist. Two holders of one contact stop the migration.
INSERT INTO contact_reservation
SELECT c.type, contact_key(c.type, c.value), u.id,
       CASE WHEN u.status IN ('pending_approval','invited') THEN u.invited_until END
FROM app_user u
CROSS JOIN LATERAL (VALUES ('mobile', u.mobile::text), ('email', u.email)) AS c(type, value)
WHERE c.value IS NOT NULL
  AND CASE WHEN u.status IN ('pending_approval','invited') THEN u.invited_until > now()
           ELSE u.status = 'active' OR u.activated_at IS NOT NULL END;

-- The reservation replaces the two "once for ever" rules.
ALTER TABLE app_user DROP CONSTRAINT app_user_mobile_key;
DROP INDEX app_user_email_once;
CREATE INDEX ON app_user (mobile);
CREATE INDEX ON app_user (lower(email));
COMMIT;
