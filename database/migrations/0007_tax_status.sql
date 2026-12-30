-- ORG-06, BR-31, BR-36: the legal entity, its GST registrations and the dated tax status of each store.
BEGIN;
CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE legal_entity (
  id           uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id       uuid NOT NULL REFERENCES organisation,
  pan          char(10),                       -- taken from the first GSTIN
  status       text NOT NULL DEFAULT 'active' CHECK (status IN ('active','closed')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  created_by   uuid,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  updated_by   uuid,
  row_version  integer NOT NULL DEFAULT 1
);
-- The MVP allows one active legal entity for an account.
CREATE UNIQUE INDEX legal_entity_one_active ON legal_entity (org_id) WHERE status = 'active';

-- The statutory name, with the day each name starts. Earlier names are never changed (BR-38).
CREATE TABLE legal_entity_name (
  id               uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id           uuid NOT NULL REFERENCES organisation,
  legal_entity_id  uuid NOT NULL REFERENCES legal_entity,
  name             text NOT NULL,
  used_from        date,                       -- empty = from the start
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON legal_entity_name (legal_entity_id);

-- Closed, never deleted. The GSTIN is never edited.
CREATE TABLE gst_registration (
  id               uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id           uuid NOT NULL REFERENCES organisation,
  legal_entity_id  uuid NOT NULL REFERENCES legal_entity,
  gstin            char(15) NOT NULL CHECK (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$'),
  trade_name       text NOT NULL DEFAULT '',
  state_code       char(2) NOT NULL,
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active','closed')),
  closed_on        date,
  close_reason     text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  created_by       uuid,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  updated_by       uuid,
  row_version      integer NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX gst_registration_in_use ON gst_registration (gstin) WHERE status = 'active';

-- One period of a store's tax status. It counts only once check_ok is true; no such period today means Pending.
CREATE TABLE store_tax_profile (
  id                   uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id               uuid NOT NULL REFERENCES organisation,
  store_id             uuid NOT NULL REFERENCES store,
  legal_entity_id      uuid NOT NULL REFERENCES legal_entity,
  status               text NOT NULL CHECK (status IN ('registered','unregistered')),
  gst_registration_id  uuid REFERENCES gst_registration,
  from_date            date NOT NULL,
  to_date              date,
  evidence             jsonb NOT NULL,
  adviser              jsonb,
  note                 text NOT NULL DEFAULT '',
  submitted_at         timestamptz NOT NULL DEFAULT now(),
  submitted_by_name    text NOT NULL,
  checked_at           timestamptz,
  checked_by_name      text,
  check_ok             boolean,
  check_note           text,
  verification         jsonb,
  withdrawn_at         timestamptz,
  withdrawn_by_name    text,
  CHECK ((status = 'registered') = (gst_registration_id IS NOT NULL)),
  CHECK (check_ok IS NULL OR withdrawn_at IS NULL),
  EXCLUDE USING gist (store_id WITH =, daterange(from_date, to_date, '[]') WITH &&) WHERE (check_ok)
);
CREATE UNIQUE INDEX store_tax_profile_one_waiting ON store_tax_profile (store_id)
  WHERE check_ok IS NULL AND withdrawn_at IS NULL;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['legal_entity','legal_entity_name','gst_registration','store_tax_profile'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant ON %I TO pharmacy_app USING (org_id = (SELECT app_org_id())) WITH CHECK (org_id = (SELECT app_org_id()))', t);
    -- Logicwise checks the evidence of every account. These tables hold no customer data.
    EXECUTE format('CREATE POLICY console ON %I TO pharmacy_platform USING (true) WITH CHECK (true)', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['legal_entity','gst_registration'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION stamp_row()', t || '_stamp', t);
  END LOOP;
END $$;

GRANT SELECT, INSERT, UPDATE ON legal_entity, gst_registration, store_tax_profile TO pharmacy_app;
GRANT SELECT, INSERT ON legal_entity_name TO pharmacy_app;
GRANT SELECT, UPDATE ON legal_entity, gst_registration, store_tax_profile TO pharmacy_platform;
GRANT SELECT ON legal_entity_name TO pharmacy_platform;

-- Audit entries of this module have the type "tax".
ALTER TABLE audit_log DROP CONSTRAINT audit_log_event_type_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_event_type_check CHECK (event_type IN
  ('signin','user','role','price','schedule','gst','stock','purchase','bill','bill_cancel','approval','blocked',
   'store','settings','catalogue','master','customer','import','export','console','opd','portal','tax'));
COMMIT;
