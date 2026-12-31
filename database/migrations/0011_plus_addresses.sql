-- ADR 0020: name+word@ is an address of its own, at every provider, while the product is tested.
-- Dots are still ignored for Gmail. Before real customers: decide whether +word is ignored for Gmail again.
BEGIN;

CREATE OR REPLACE FUNCTION contact_key(p_type text, p_value text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN p_type = 'mobile' THEN p_value ELSE (
    SELECT CASE WHEN domain IN ('gmail.com','googlemail.com')
                THEN replace(split_part(name, '+', 1), '.', '')
                     || CASE WHEN position('+' IN name) > 0 THEN substr(name, position('+' IN name)) ELSE '' END
                     || '@gmail.com'
                ELSE name || '@' || domain END
    FROM (SELECT split_part(lower(p_value), '@', 1) AS name,
                 split_part(lower(p_value), '@', 2) AS domain) parts) END $$;

-- The new form tells more addresses apart than the old one, so no two holders can meet here.
UPDATE contact_reservation r SET contact = contact_key('email', u.email)
FROM app_user u WHERE u.id = r.user_id AND r.type = 'email';

COMMIT;
