-- Pharmacy Operations: database schema, version 3 (PostgreSQL 16 or newer)
-- Run once on an empty database, as the schema owner:  psql -v ON_ERROR_STOP=1 -d pharmacy -f schema.sql
-- Money is whole paise (bigint). Stock is whole smallest units (integer). Expiry is the last day of the month.

BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;      -- spelling-tolerant search
CREATE EXTENSION IF NOT EXISTS btree_gin;    -- lets a search index start with org_id

-- Login roles get these as group roles; the application never connects as the schema owner.
DO $$
DECLARE r text;
BEGIN
  FOREACH r IN ARRAY ARRAY['pharmacy_app','pharmacy_auth','pharmacy_platform','pharmacy_jobs','pharmacy_search','pharmacy_portal','pharmacy_support'] LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r) THEN EXECUTE format('CREATE ROLE %I NOLOGIN', r); END IF;
  END LOOP;
END $$;

-- ---------------------------------------------------------------- helpers
CREATE FUNCTION app_org_id() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.org_id', true), '')::uuid $$;

-- Set by the API at the start of each transaction, from the signed-in session.
CREATE FUNCTION app_user_id() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;

-- Set by the API for the patient portal, from the signed-in portal session.
CREATE FUNCTION app_portal_account_id() RETURNS uuid LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('app.portal_account_id', true), '')::uuid $$;

CREATE FUNCTION app_store_ids() RETURNS uuid[] LANGUAGE sql STABLE AS      -- '{id,id}'
$$ SELECT nullif(current_setting('app.store_ids', true), '')::uuid[] $$;

-- Time-ordered ids: new rows land at the end of the index instead of at random places.
-- On PostgreSQL 18 or newer the body can be replaced by uuidv7().
CREATE FUNCTION uuid_v7() RETURNS uuid LANGUAGE sql VOLATILE AS
$$ SELECT encode(set_bit(set_bit(
     overlay(uuid_send(gen_random_uuid())
             PLACING substring(int8send(floor(extract(epoch FROM clock_timestamp()) * 1000)::bigint) FROM 3)
             FROM 1 FOR 6), 52, 1), 53, 1), 'hex')::uuid $$;

CREATE FUNCTION app_today() RETURNS date LANGUAGE sql STABLE AS
$$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;

-- Indian financial year, April to March: 2026-27 -> '2627'
CREATE FUNCTION fin_year(d date) RETURNS text LANGUAGE sql IMMUTABLE AS
$$ SELECT lpad(((extract(year FROM d)::int - CASE WHEN extract(month FROM d) < 4 THEN 1 ELSE 0 END) % 100)::text, 2, '0')
       || lpad(((extract(year FROM d)::int - CASE WHEN extract(month FROM d) < 4 THEN 1 ELSE 0 END + 1) % 100)::text, 2, '0') $$;

CREATE FUNCTION touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS
$$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;

-- Master records: who and when, plus a version number so two editors cannot overwrite each other.
CREATE FUNCTION stamp_row() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := coalesce(app_user_id(), NEW.created_by);
    NEW.updated_by := NEW.created_by;
    NEW.row_version := 1;
  ELSE
    NEW.created_at := OLD.created_at;
    NEW.created_by := OLD.created_by;
    NEW.updated_at := now();
    NEW.updated_by := app_user_id();
    NEW.row_version := OLD.row_version + 1;
  END IF;
  RETURN NEW;
END $$;

CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS
$$ BEGIN RAISE EXCEPTION '% is append-only: % is not allowed', TG_TABLE_NAME, TG_OP; END $$;

-- ---------------------------------------------------------------- organisation and store
CREATE SEQUENCE account_no_seq;
CREATE TABLE organisation (
  id            uuid PRIMARY KEY DEFAULT uuid_v7(),
  account_no    text NOT NULL UNIQUE DEFAULT ('LW-' || lpad(nextval('account_no_seq')::text, 4, '0')),
  name          text NOT NULL,
  address       text NOT NULL,
  state_code    char(2) NOT NULL,
  gstin         char(15) CHECK (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$'),
  plan_name     text NOT NULL CHECK (plan_name IN ('Starter','Professional','Enterprise')),
  store_limit   integer CHECK (store_limit > 0),          -- empty = no limit, Enterprise only
  renewal_date  date NOT NULL,
  labels        jsonb NOT NULL DEFAULT '{}',
  returns_enabled       boolean NOT NULL DEFAULT true,    -- off stops returns and bill cancellations
  loose_sale_default    boolean NOT NULL DEFAULT true,
  support_access_until  timestamptz,                      -- the Owner's consent for Logicwise to see patients
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  created_by   uuid,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  updated_by   uuid,
  row_version  integer NOT NULL DEFAULT 1,
  CHECK (store_limit IS NOT NULL OR plan_name = 'Enterprise')
);

CREATE TABLE store (
  id               uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id           uuid NOT NULL REFERENCES organisation,
  name             text NOT NULL,
  company_name     text NOT NULL,
  store_type       char(1) NOT NULL DEFAULT 'R' CHECK (store_type IN ('R','C','H')),   -- retail, clinic, hospital
  code             text NOT NULL UNIQUE CHECK (code ~ '^[A-Z]{2}-[A-Z]{3}-[RCH]-[0-9]{3,}$'),
  bill_prefix      varchar(4) NOT NULL CHECK (bill_prefix ~ '^[A-Z0-9]{1,4}$'),
  address          text NOT NULL,
  city             text NOT NULL,
  district         text,
  state_code       char(2) NOT NULL,
  phone            text,
  logo_url         text,
  drug_licence_no  text,
  gstin            char(15) CHECK (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$'),
  opened_on        date,
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at      timestamptz NOT NULL DEFAULT now(),
  created_by      uuid,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  updated_by      uuid,
  row_version     integer NOT NULL DEFAULT 1,
  UNIQUE (org_id, id),
  UNIQUE (org_id, bill_prefix)
);

-- Running number inside each store ID, such as MH-PUN-R-001.
CREATE TABLE store_code_series (
  prefix   text PRIMARY KEY,
  last_no  integer NOT NULL
);

-- City codes are the first three letters until the official list is supplied (DEC-26).
CREATE FUNCTION next_store_code(p_state text, p_city text, p_type text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_prefix text; v_no integer;
BEGIN
  v_prefix := upper(btrim(p_state)) || '-' || upper(left(regexp_replace(p_city, '[^A-Za-z]', '', 'g'), 3)) || '-' || upper(p_type);
  IF v_prefix !~ '^[A-Z]{2}-[A-Z]{3}-[RCH]$' OR v_prefix IS NULL THEN
    RAISE EXCEPTION 'A store ID needs a two-letter state, a city and a store type of R, C or H';
  END IF;
  INSERT INTO store_code_series AS s (prefix, last_no) VALUES (v_prefix, 1)
  ON CONFLICT (prefix) DO UPDATE SET last_no = s.last_no + 1
  RETURNING last_no INTO v_no;
  RETURN v_prefix || '-' || lpad(v_no::text, greatest(3, length(v_no::text)), '0');
END $$;

CREATE TABLE store_setting (
  store_id                uuid PRIMARY KEY,
  org_id                  uuid NOT NULL,
  expiry_warning_days     integer NOT NULL DEFAULT 30 CHECK (expiry_warning_days BETWEEN 1 AND 365),
  session_timeout_min     integer NOT NULL DEFAULT 30 CHECK (session_timeout_min BETWEEN 5 AND 480),
  pin_length              integer NOT NULL DEFAULT 4 CHECK (pin_length BETWEEN 4 AND 8),
  negative_stock_allowed  boolean NOT NULL DEFAULT false,
  discount_limit_pct      numeric(5,2) NOT NULL DEFAULT 10 CHECK (discount_limit_pct BETWEEN 0 AND 100),
  h1_retention_years      integer NOT NULL DEFAULT 3 CHECK (h1_retention_years >= 1),
  print_format            text NOT NULL DEFAULT 'thermal' CHECK (print_format IN ('thermal','a4','a5')),
  thermal_width_mm        integer NOT NULL DEFAULT 80 CHECK (thermal_width_mm BETWEEN 48 AND 120),
  created_at             timestamptz NOT NULL DEFAULT now(),
  created_by             uuid,
  updated_at             timestamptz NOT NULL DEFAULT now(),
  updated_by             uuid,
  row_version            integer NOT NULL DEFAULT 1,
  FOREIGN KEY (org_id, store_id) REFERENCES store (org_id, id)
);

-- ---------------------------------------------------------------- users, roles, sign-in
CREATE TABLE app_user (
  id                     uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id                 uuid REFERENCES organisation,
  name                   text NOT NULL,
  mobile                 char(10) NOT NULL UNIQUE CHECK (mobile ~ '^[6-9][0-9]{9}$'),
  email                  text,
  pin_hash               text,
  pharmacist_licence_no  text,
  is_platform            boolean NOT NULL DEFAULT false,
  status                 text NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  pin_failed_count       integer NOT NULL DEFAULT 0,
  pin_locked_until       timestamptz,
  last_sign_in_at        timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  created_by            uuid,
  updated_at            timestamptz NOT NULL DEFAULT now(),
  updated_by            uuid,
  row_version           integer NOT NULL DEFAULT 1,
  UNIQUE (org_id, id),
  CHECK (is_platform = (org_id IS NULL))
);

CREATE TABLE role (
  id             uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id         uuid NOT NULL REFERENCES organisation,
  name           text NOT NULL,
  template       text NOT NULL CHECK (template IN ('owner','admin','pharmacist','custom')),
  is_system      boolean NOT NULL DEFAULT false,
  is_active      boolean NOT NULL DEFAULT true,
  change_reason  varchar(100),
  created_at    timestamptz NOT NULL DEFAULT now(),
  created_by    uuid,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  updated_by    uuid,
  row_version   integer NOT NULL DEFAULT 1,
  UNIQUE (org_id, id),
  UNIQUE (org_id, name)
);

CREATE TABLE role_permission (
  org_id          uuid NOT NULL,
  role_id         uuid NOT NULL,
  module          text NOT NULL CHECK (module IN ('inventory','catalogue','purchase','billing','compliance','opd','report','users','permission')),
  can_view        boolean NOT NULL DEFAULT false,
  can_create      boolean NOT NULL DEFAULT false,
  can_edit        boolean NOT NULL DEFAULT false,
  can_deactivate  boolean NOT NULL DEFAULT false,
  can_approve     boolean NOT NULL DEFAULT false,
  can_export      boolean NOT NULL DEFAULT false,
  created_at     timestamptz NOT NULL DEFAULT now(),
  created_by     uuid,
  updated_at     timestamptz NOT NULL DEFAULT now(),
  updated_by     uuid,
  row_version    integer NOT NULL DEFAULT 1,
  PRIMARY KEY (role_id, module),
  FOREIGN KEY (org_id, role_id) REFERENCES role (org_id, id)
);

CREATE TABLE user_store_role (
  id          uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id      uuid NOT NULL,
  user_id     uuid NOT NULL,
  store_id    uuid,                       -- NULL = every store of the owner
  role_id     uuid NOT NULL,
  created_by  uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at  timestamptz,
  FOREIGN KEY (org_id, user_id)  REFERENCES app_user (org_id, id),
  FOREIGN KEY (org_id, store_id) REFERENCES store (org_id, id),
  FOREIGN KEY (org_id, role_id)  REFERENCES role (org_id, id)
);
CREATE UNIQUE INDEX user_store_role_live ON user_store_role (user_id, store_id, role_id) NULLS NOT DISTINCT WHERE revoked_at IS NULL;

CREATE TABLE otp_code (
  id           uuid PRIMARY KEY DEFAULT uuid_v7(),
  channel      text NOT NULL CHECK (channel IN ('sms','email')),
  destination  text NOT NULL,
  code_hash    text NOT NULL,
  attempts     integer NOT NULL DEFAULT 0 CHECK (attempts <= 5),
  expires_at   timestamptz NOT NULL,
  consumed_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON otp_code (destination, created_at DESC);

CREATE TABLE user_session (
  id            uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id        uuid,
  user_id       uuid NOT NULL REFERENCES app_user,
  store_id      uuid REFERENCES store,
  token_hash    text NOT NULL UNIQUE,
  device_label  text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at    timestamptz
);
CREATE INDEX ON user_session (user_id) WHERE revoked_at IS NULL;

-- ---------------------------------------------------------------- masters (owner level)
CREATE TABLE doctor (
  id               uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id           uuid NOT NULL REFERENCES organisation,
  name             text NOT NULL,
  registration_no  text NOT NULL,
  work_days        smallint[] CHECK (work_days <@ ARRAY[0,1,2,3,4,5,6]::smallint[] AND cardinality(work_days) > 0),   -- 0 is Sunday
  slot_from        time,
  slot_to          time,
  slot_minutes     integer CHECK (slot_minutes BETWEEN 20 AND 30),
  is_active        boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  created_by      uuid,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  updated_by      uuid,
  row_version     integer NOT NULL DEFAULT 1,
  UNIQUE (org_id, id),
  UNIQUE (org_id, registration_no),
  CHECK (slot_to > slot_from),
  CHECK (num_nonnulls(work_days, slot_from, slot_to, slot_minutes) IN (0, 4))
);

-- Medicines, other products, lab tests and doctor consultations. Lab tests and consultations have no batch or stock.
CREATE TABLE medicine (
  id                 uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id             uuid NOT NULL REFERENCES organisation,
  item_type          text NOT NULL DEFAULT 'medicine' CHECK (item_type IN ('medicine','other','lab','consult')),
  brand_name         text NOT NULL,               -- also the name of a test or consultation
  generic_name       text,
  strength           text,
  dosage_form        text,
  pack_label         text,
  units_per_pack     integer NOT NULL DEFAULT 1 CHECK (units_per_pack > 0),
  unit_name          text,
  manufacturer       text CHECK (btrim(manufacturer) <> ''),
  doctor_id          uuid,                        -- only for a consultation
  hsn_code           text NOT NULL,
  gst_rate           numeric(5,2) NOT NULL CHECK (gst_rate BETWEEN 0 AND 100),
  schedule           text NOT NULL CHECK (schedule IN ('OTC','H','H1','X','NDPS')),
  min_age            integer CHECK (min_age BETWEEN 0 AND 120),
  max_age            integer CHECK (max_age BETWEEN 0 AND 120),
  default_mrp_paise  bigint NOT NULL CHECK (default_mrp_paise >= 0),
  loose_sale         text NOT NULL DEFAULT 'default' CHECK (loose_sale IN ('yes','no','default')),
  low_mode           text NOT NULL DEFAULT 'units' CHECK (low_mode IN ('units','pct')),
  low_value          integer NOT NULL DEFAULT 0 CHECK (low_value >= 0),
  target_units       integer CHECK (target_units >= 0),
  low_level_units    integer GENERATED ALWAYS AS (
                       CASE low_mode WHEN 'units' THEN low_value ELSE ceil(target_units::numeric * low_value / 100)::integer END) STORED,
  remarks            text,
  is_active          boolean NOT NULL DEFAULT true,
  created_at        timestamptz NOT NULL DEFAULT now(),
  created_by        uuid,
  updated_at        timestamptz NOT NULL DEFAULT now(),
  updated_by        uuid,
  row_version       integer NOT NULL DEFAULT 1,
  UNIQUE (org_id, id),
  FOREIGN KEY (org_id, doctor_id) REFERENCES doctor (org_id, id),
  CHECK (item_type IN ('lab','consult') OR num_nulls(generic_name, dosage_form, pack_label, unit_name, manufacturer) = 0),
  CHECK (item_type NOT IN ('lab','consult') OR (schedule = 'OTC' AND units_per_pack = 1)),
  CHECK ((item_type = 'consult') = (doctor_id IS NOT NULL)),
  CHECK (low_mode = 'units' OR (target_units IS NOT NULL AND low_value <= 100)),
  CHECK (min_age <= max_age)
);
CREATE INDEX medicine_search ON medicine USING gin (org_id, brand_name gin_trgm_ops, generic_name gin_trgm_ops);
CREATE INDEX medicine_list   ON medicine (org_id, brand_name, id);

CREATE TABLE medicine_barcode (
  org_id       uuid NOT NULL,
  barcode      text NOT NULL,
  medicine_id  uuid NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (org_id, barcode),
  FOREIGN KEY (org_id, medicine_id) REFERENCES medicine (org_id, id)
);

CREATE TABLE supplier (
  id             uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id         uuid NOT NULL REFERENCES organisation,
  name           text NOT NULL,
  gstin          char(15) CHECK (gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z]$'),
  address        text,
  contact_phone  text,
  is_active      boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  created_by    uuid,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  updated_by    uuid,
  row_version   integer NOT NULL DEFAULT 1,
  UNIQUE (org_id, id)
);

CREATE TABLE customer (
  id             uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id         uuid NOT NULL REFERENCES organisation,
  phone          char(10) NOT NULL CHECK (phone ~ '^[6-9][0-9]{9}$'),
  name           text,
  address        text,
  date_of_birth  date,
  consent_at     timestamptz,
  consent_by     uuid,
  is_active      boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  created_by    uuid,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  updated_by    uuid,
  row_version   integer NOT NULL DEFAULT 1,
  UNIQUE (org_id, id),
  UNIQUE (org_id, phone),
  FOREIGN KEY (org_id, consent_by) REFERENCES app_user (org_id, id),
  -- A phone number alone needs no consent; any other personal detail does.
  CHECK (num_nonnulls(name, address, date_of_birth) = 0 OR (consent_at IS NOT NULL AND consent_by IS NOT NULL))
);

-- ---------------------------------------------------------------- OPD and patient portal
CREATE TABLE appointment (
  id             uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id         uuid NOT NULL,
  store_id       uuid NOT NULL,
  doctor_id      uuid NOT NULL,
  customer_id    uuid NOT NULL,
  appt_date      date NOT NULL,
  slot_time      time NOT NULL,
  slot_no        integer NOT NULL DEFAULT 0,     -- set by a trigger
  status         text NOT NULL DEFAULT 'booked' CHECK (status IN ('booked','billed','cancelled')),
  cancel_reason  text,
  request_id     uuid,
  booked_by      uuid NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, store_id, id),
  UNIQUE (store_id, request_id),
  FOREIGN KEY (org_id, store_id)    REFERENCES store (org_id, id),
  FOREIGN KEY (org_id, doctor_id)   REFERENCES doctor (org_id, id),
  FOREIGN KEY (org_id, customer_id) REFERENCES customer (org_id, id),
  FOREIGN KEY (org_id, booked_by)   REFERENCES app_user (org_id, id),
  CHECK (status <> 'cancelled' OR btrim(coalesce(cancel_reason, '')) <> '')
);
CREATE UNIQUE INDEX appointment_slot_once ON appointment (doctor_id, appt_date, slot_time) WHERE status <> 'cancelled';
CREATE INDEX appointment_day ON appointment (org_id, store_id, appt_date);

CREATE TABLE portal_account (
  id             uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id         uuid NOT NULL REFERENCES organisation,
  login          text NOT NULL,                  -- the mobile or email used to sign in
  mobile         char(10) CHECK (mobile ~ '^[6-9][0-9]{9}$'),
  email          text,
  password_hash  text NOT NULL,
  verified_at    timestamptz,
  name           text NOT NULL,
  address        text,
  date_of_birth  date,
  photo_url      text,
  failed_count   integer NOT NULL DEFAULT 0,
  locked_until   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, id),
  UNIQUE (org_id, login)
);
CREATE UNIQUE INDEX portal_account_mobile ON portal_account (org_id, mobile) WHERE verified_at IS NOT NULL;

CREATE TABLE portal_family (
  id                  uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id              uuid NOT NULL,
  account_id          uuid NOT NULL,
  name                text NOT NULL,
  relation            text NOT NULL,
  date_of_birth       date,
  mobile              char(10) CHECK (mobile ~ '^[6-9][0-9]{9}$'),
  mobile_verified_at  timestamptz,
  is_active           boolean NOT NULL DEFAULT true,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, account_id) REFERENCES portal_account (org_id, id)
);
CREATE UNIQUE INDEX portal_family_mobile ON portal_family (org_id, mobile) WHERE is_active AND mobile_verified_at IS NOT NULL;
CREATE INDEX ON portal_family (account_id);

CREATE TABLE portal_session (
  id            uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id        uuid NOT NULL,
  account_id    uuid NOT NULL,
  token_hash    text NOT NULL UNIQUE,
  created_at    timestamptz NOT NULL DEFAULT now(),
  last_seen_at  timestamptz NOT NULL DEFAULT now(),
  revoked_at    timestamptz,
  FOREIGN KEY (org_id, account_id) REFERENCES portal_account (org_id, id)
);
CREATE INDEX ON portal_session (account_id) WHERE revoked_at IS NULL;

-- ---------------------------------------------------------------- stock
CREATE TABLE batch (
  id           uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id       uuid NOT NULL,
  store_id     uuid NOT NULL,
  medicine_id  uuid NOT NULL,
  batch_no     text NOT NULL,
  expiry_date  date NOT NULL CHECK (extract(day FROM expiry_date + 1) = 1),
  cost_paise   bigint NOT NULL CHECK (cost_paise >= 0),
  mrp_paise    bigint NOT NULL CHECK (mrp_paise > 0),
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, store_id, id),
  UNIQUE (store_id, medicine_id, batch_no, expiry_date, mrp_paise),
  FOREIGN KEY (org_id, store_id)    REFERENCES store (org_id, id),
  FOREIGN KEY (org_id, medicine_id) REFERENCES medicine (org_id, id)
);
CREATE INDEX batch_fefo ON batch (store_id, medicine_id, expiry_date);

-- ---------------------------------------------------------------- purchases
CREATE TABLE purchase_order (
  id           uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id       uuid NOT NULL,
  store_id     uuid NOT NULL,
  supplier_id  uuid NOT NULL,
  order_no     text NOT NULL,
  order_date   date NOT NULL DEFAULT app_today(),
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open','received','closed')),
  created_by   uuid NOT NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, store_id, id),
  UNIQUE (store_id, order_no),
  FOREIGN KEY (org_id, store_id)    REFERENCES store (org_id, id),
  FOREIGN KEY (org_id, supplier_id) REFERENCES supplier (org_id, id),
  FOREIGN KEY (org_id, created_by)  REFERENCES app_user (org_id, id)
);

CREATE TABLE purchase_order_line (
  id                 uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id             uuid NOT NULL,
  store_id           uuid NOT NULL,
  purchase_order_id  uuid NOT NULL,
  medicine_id        uuid NOT NULL,
  ordered_packs      integer NOT NULL CHECK (ordered_packs > 0),
  received_packs     integer NOT NULL DEFAULT 0 CHECK (received_packs >= 0),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (purchase_order_id, medicine_id),
  FOREIGN KEY (org_id, store_id, purchase_order_id) REFERENCES purchase_order (org_id, store_id, id),
  FOREIGN KEY (org_id, medicine_id) REFERENCES medicine (org_id, id)
);

CREATE TABLE purchase (
  id                   uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id               uuid NOT NULL,
  store_id             uuid NOT NULL,
  supplier_id          uuid NOT NULL,
  purchase_order_id    uuid,
  supplier_invoice_no  text NOT NULL,
  invoice_date         date NOT NULL,
  total_paise          bigint NOT NULL CHECK (total_paise >= 0),
  status               text NOT NULL DEFAULT 'saved' CHECK (status IN ('saved','cancelled')),
  cancel_reason        text,
  cancelled_at         timestamptz,
  cancelled_by         uuid,
  created_by           uuid NOT NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  request_id           uuid,                     -- a repeated save cannot post the stock twice
  UNIQUE (org_id, store_id, id),
  UNIQUE (store_id, request_id),
  FOREIGN KEY (org_id, store_id)     REFERENCES store (org_id, id),
  FOREIGN KEY (org_id, supplier_id)  REFERENCES supplier (org_id, id),
  FOREIGN KEY (org_id, store_id, purchase_order_id) REFERENCES purchase_order (org_id, store_id, id),
  FOREIGN KEY (org_id, created_by)   REFERENCES app_user (org_id, id),
  FOREIGN KEY (org_id, cancelled_by) REFERENCES app_user (org_id, id),
  CHECK (status = 'saved' OR (cancel_reason IS NOT NULL AND cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL))
);
CREATE UNIQUE INDEX purchase_invoice_once ON purchase (org_id, supplier_id, supplier_invoice_no) WHERE status = 'saved';
CREATE INDEX ON purchase (org_id, store_id, invoice_date DESC, id DESC);

CREATE TABLE purchase_line (
  id              uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id          uuid NOT NULL,
  store_id        uuid NOT NULL,
  purchase_id     uuid NOT NULL,
  medicine_id     uuid NOT NULL,
  batch_id        uuid NOT NULL,
  packs           integer NOT NULL CHECK (packs > 0),
  units_per_pack  integer NOT NULL CHECK (units_per_pack > 0),
  cost_paise      bigint NOT NULL CHECK (cost_paise >= 0),
  mrp_paise       bigint NOT NULL CHECK (mrp_paise > 0),
  gst_rate        numeric(5,2) NOT NULL,
  line_total_paise bigint NOT NULL CHECK (line_total_paise >= 0),
  UNIQUE (org_id, store_id, id),
  FOREIGN KEY (org_id, store_id, purchase_id) REFERENCES purchase (org_id, store_id, id),
  FOREIGN KEY (org_id, medicine_id)           REFERENCES medicine (org_id, id),
  FOREIGN KEY (org_id, store_id, batch_id)    REFERENCES batch (org_id, store_id, id)
);
CREATE INDEX ON purchase_line (purchase_id);

-- ---------------------------------------------------------------- billing
CREATE TABLE document_series (
  org_id    uuid NOT NULL,
  store_id  uuid NOT NULL,
  doc_type  text NOT NULL CHECK (doc_type IN ('bill','credit_note','purchase_order')),
  fin_year  char(4) NOT NULL,
  last_no   integer NOT NULL DEFAULT 0,
  PRIMARY KEY (store_id, doc_type, fin_year),
  FOREIGN KEY (org_id, store_id) REFERENCES store (org_id, id)
);

-- Call inside the saving transaction: a rollback gives the number back, so the series has no gaps.
CREATE FUNCTION next_document_no(p_store uuid, p_type text) RETURNS integer LANGUAGE sql AS
$$ INSERT INTO document_series AS s (org_id, store_id, doc_type, fin_year, last_no)
   SELECT org_id, id, p_type, fin_year(app_today()), 1 FROM store WHERE id = p_store
   ON CONFLICT (store_id, doc_type, fin_year) DO UPDATE SET last_no = s.last_no + 1
   RETURNING last_no $$;

CREATE TABLE bill (
  id                 uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id             uuid NOT NULL,
  store_id           uuid NOT NULL,
  bill_no            varchar(16) NOT NULL,
  request_id         uuid NOT NULL,            -- sent by the screen; a repeat cannot create a second bill
  billed_at          timestamptz NOT NULL DEFAULT now(),
  business_date      date GENERATED ALWAYS AS ((billed_at AT TIME ZONE 'Asia/Kolkata')::date) STORED,
  customer_id        uuid,                     -- NULL = walk-in
  appointment_id     uuid,                     -- an OPD bill
  buyer_age_years    integer CHECK (buyer_age_years BETWEEN 0 AND 120),
  billed_by          uuid NOT NULL,
  bill_discount_pct  numeric(5,2) NOT NULL DEFAULT 0 CHECK (bill_discount_pct BETWEEN 0 AND 100),
  gross_paise        bigint NOT NULL,
  discount_paise     bigint NOT NULL DEFAULT 0,
  taxable_paise      bigint NOT NULL,
  cgst_paise         bigint NOT NULL,
  sgst_paise         bigint NOT NULL,
  net_paise          bigint NOT NULL CHECK (net_paise >= 0),
  status             text NOT NULL DEFAULT 'saved' CHECK (status IN ('saved','cancelled')),
  cancel_reason      text,
  cancelled_at       timestamptz,
  cancelled_by       uuid,
  UNIQUE (org_id, store_id, id),
  UNIQUE (store_id, bill_no),
  UNIQUE (store_id, request_id),
  FOREIGN KEY (org_id, store_id)     REFERENCES store (org_id, id),
  FOREIGN KEY (org_id, customer_id)  REFERENCES customer (org_id, id),
  FOREIGN KEY (org_id, store_id, appointment_id) REFERENCES appointment (org_id, store_id, id),
  FOREIGN KEY (org_id, billed_by)    REFERENCES app_user (org_id, id),
  FOREIGN KEY (org_id, cancelled_by) REFERENCES app_user (org_id, id),
  CHECK (net_paise = taxable_paise + cgst_paise + sgst_paise),
  CHECK (net_paise = gross_paise - discount_paise),
  CHECK (least(gross_paise, discount_paise, taxable_paise, cgst_paise, sgst_paise) >= 0),
  CHECK (status = 'saved' OR (cancel_reason IS NOT NULL AND cancelled_at IS NOT NULL AND cancelled_by IS NOT NULL))
);
-- List and report indexes start (org_id, store_id, ...): row-level security filters on both.
CREATE INDEX bill_store_recent ON bill (org_id, store_id, billed_at DESC, id DESC);
CREATE INDEX bill_store_day    ON bill (org_id, store_id, business_date);
CREATE INDEX bill_day_brin     ON bill USING brin (business_date);
CREATE INDEX bill_customer     ON bill (customer_id, billed_at DESC) WHERE customer_id IS NOT NULL;
CREATE UNIQUE INDEX bill_appointment_once ON bill (appointment_id) WHERE appointment_id IS NOT NULL AND status = 'saved';
CREATE INDEX bill_cancelled    ON bill (cancelled_at) WHERE status = 'cancelled';

CREATE TABLE bill_line (
  id              uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id          uuid NOT NULL,
  store_id        uuid NOT NULL,
  bill_id         uuid NOT NULL,
  line_no         integer NOT NULL,
  medicine_id     uuid NOT NULL,
  batch_id        uuid,                        -- empty only for a lab test or consultation
  item_type       text NOT NULL DEFAULT 'medicine',   -- overwritten from the catalogue by a trigger
  medicine_name   text NOT NULL,               -- copied so an old bill never changes
  batch_no        text,
  expiry_date     date,
  hsn_code        text NOT NULL,
  schedule        text NOT NULL,               -- overwritten from the catalogue by a trigger
  qty_units       integer NOT NULL CHECK (qty_units > 0),
  is_loose        boolean NOT NULL DEFAULT false,
  units_per_pack  integer NOT NULL CHECK (units_per_pack > 0),
  mrp_pack_paise  bigint NOT NULL,
  discount_pct    numeric(5,2) NOT NULL DEFAULT 0 CHECK (discount_pct BETWEEN 0 AND 100),
  gst_rate        numeric(5,2) NOT NULL,
  gross_paise     bigint NOT NULL,
  discount_paise  bigint NOT NULL DEFAULT 0,
  taxable_paise   bigint NOT NULL,
  cgst_paise      bigint NOT NULL,
  sgst_paise      bigint NOT NULL,
  net_paise       bigint NOT NULL,
  UNIQUE (org_id, store_id, id),
  UNIQUE (bill_id, line_no),
  FOREIGN KEY (org_id, store_id, bill_id)  REFERENCES bill (org_id, store_id, id),
  FOREIGN KEY (org_id, medicine_id)        REFERENCES medicine (org_id, id),
  FOREIGN KEY (org_id, store_id, batch_id) REFERENCES batch (org_id, store_id, id),
  CHECK ((item_type IN ('lab','consult')) = (batch_id IS NULL)),
  -- never above MRP; a loose unit costs MRP / pack size at most
  CHECK (gross_paise <= (mrp_pack_paise * qty_units) / units_per_pack),
  CHECK (net_paise = taxable_paise + cgst_paise + sgst_paise),
  CHECK (least(gross_paise, discount_paise, taxable_paise, cgst_paise, sgst_paise, net_paise) >= 0)
);
CREATE INDEX ON bill_line (medicine_id);
CREATE INDEX ON bill_line (batch_id);

CREATE TABLE payment (
  id            uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id        uuid NOT NULL,
  store_id      uuid NOT NULL,
  bill_id       uuid NOT NULL,
  mode          text NOT NULL CHECK (mode IN ('cash','upi','card','credit')),
  amount_paise  bigint NOT NULL CHECK (amount_paise > 0),
  reference     text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, store_id, bill_id) REFERENCES bill (org_id, store_id, id)
);
CREATE INDEX ON payment (bill_id);

CREATE TABLE parked_bill (
  id          uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id      uuid NOT NULL,
  store_id    uuid NOT NULL,
  parked_by   uuid NOT NULL,
  draft       jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (store_id, parked_by),
  FOREIGN KEY (org_id, store_id)  REFERENCES store (org_id, id),
  FOREIGN KEY (org_id, parked_by) REFERENCES app_user (org_id, id)
);

CREATE TABLE credit_note (
  id              uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id          uuid NOT NULL,
  store_id        uuid NOT NULL,
  credit_note_no  text NOT NULL,
  bill_id         uuid NOT NULL,
  reason          text NOT NULL,
  refund_mode     text NOT NULL CHECK (refund_mode IN ('cash','upi','card','credit')),
  total_paise     bigint NOT NULL CHECK (total_paise >= 0),
  inspected_by    uuid NOT NULL,               -- a licensed pharmacist
  created_by      uuid NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  request_id      uuid,
  UNIQUE (org_id, store_id, id),
  UNIQUE (store_id, credit_note_no),
  UNIQUE (store_id, request_id),
  FOREIGN KEY (org_id, inspected_by) REFERENCES app_user (org_id, id),
  FOREIGN KEY (org_id, store_id, bill_id) REFERENCES bill (org_id, store_id, id),
  FOREIGN KEY (org_id, created_by) REFERENCES app_user (org_id, id)
);

CREATE TABLE credit_note_line (
  id              uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id          uuid NOT NULL,
  store_id        uuid NOT NULL,
  credit_note_id  uuid NOT NULL,
  bill_line_id    uuid NOT NULL,
  qty_units       integer NOT NULL CHECK (qty_units > 0),
  amount_paise    bigint NOT NULL CHECK (amount_paise >= 0),
  outcome         text NOT NULL CHECK (outcome IN ('accept','reject')),
  UNIQUE (org_id, store_id, id),
  FOREIGN KEY (org_id, store_id, credit_note_id) REFERENCES credit_note (org_id, store_id, id),
  FOREIGN KEY (org_id, store_id, bill_line_id)   REFERENCES bill_line (org_id, store_id, id)
);
CREATE INDEX ON credit_note_line (bill_line_id);

-- Rejected returns: kept apart, never part of sellable stock.
CREATE TABLE quarantine_stock (
  id                   uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id               uuid NOT NULL,
  store_id             uuid NOT NULL,
  batch_id             uuid NOT NULL,
  credit_note_line_id  uuid NOT NULL UNIQUE,
  qty_units            integer NOT NULL CHECK (qty_units > 0),
  created_by           uuid NOT NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, store_id, batch_id)            REFERENCES batch (org_id, store_id, id),
  FOREIGN KEY (org_id, store_id, credit_note_line_id) REFERENCES credit_note_line (org_id, store_id, id),
  FOREIGN KEY (org_id, created_by)                    REFERENCES app_user (org_id, id)
);
CREATE INDEX ON quarantine_stock (org_id, store_id, created_at);

CREATE TABLE customer_ledger (
  id              uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id          uuid NOT NULL,
  store_id        uuid NOT NULL,
  customer_id     uuid NOT NULL,
  entry_type      text NOT NULL CHECK (entry_type IN ('sale','payment','return','reversal')),
  amount_paise    bigint NOT NULL CHECK (amount_paise <> 0),   -- + customer owes more, - owes less
  payment_mode    text CHECK (payment_mode IN ('cash','upi','card')),
  bill_id         uuid,
  credit_note_id  uuid,
  created_by      uuid NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  request_id      uuid,
  UNIQUE (store_id, request_id),
  FOREIGN KEY (org_id, store_id)    REFERENCES store (org_id, id),
  FOREIGN KEY (org_id, customer_id) REFERENCES customer (org_id, id),
  FOREIGN KEY (org_id, store_id, bill_id)        REFERENCES bill (org_id, store_id, id),
  FOREIGN KEY (org_id, store_id, credit_note_id) REFERENCES credit_note (org_id, store_id, id),
  FOREIGN KEY (org_id, created_by)  REFERENCES app_user (org_id, id)
);
CREATE INDEX ON customer_ledger (store_id, customer_id, created_at);

-- ---------------------------------------------------------------- stock ledger
CREATE SEQUENCE stock_movement_id_seq;
CREATE TABLE stock_movement (
  id                   bigint NOT NULL DEFAULT nextval('stock_movement_id_seq'),
  org_id               uuid NOT NULL,
  store_id             uuid NOT NULL,
  batch_id             uuid NOT NULL,
  movement_type        text NOT NULL CHECK (movement_type IN ('opening','purchase','purchase_cancel','sale','sale_cancel','return','adjustment','reversal')),
  qty_units            integer NOT NULL CHECK (qty_units <> 0),
  business_date        date NOT NULL DEFAULT app_today(),
  reason               text,
  purchase_line_id     uuid,
  bill_line_id         uuid,
  credit_note_line_id  uuid,
  reverses_movement_id bigint,
  created_by           uuid NOT NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, store_id, batch_id)            REFERENCES batch (org_id, store_id, id),
  FOREIGN KEY (org_id, store_id, purchase_line_id)    REFERENCES purchase_line (org_id, store_id, id),
  FOREIGN KEY (org_id, store_id, bill_line_id)        REFERENCES bill_line (org_id, store_id, id),
  FOREIGN KEY (org_id, store_id, credit_note_line_id) REFERENCES credit_note_line (org_id, store_id, id),
  FOREIGN KEY (org_id, created_by)                    REFERENCES app_user (org_id, id),
  CHECK (movement_type NOT IN ('opening','purchase','sale_cancel','return') OR qty_units > 0),
  CHECK (movement_type NOT IN ('sale','purchase_cancel') OR qty_units < 0),
  CHECK (movement_type <> 'adjustment' OR reason IN ('damage','loss','difference')),
  CHECK ((movement_type = 'reversal') = (reverses_movement_id IS NOT NULL)),
  CHECK (movement_type <> 'reversal' OR btrim(coalesce(reason, '')) <> ''),
  PRIMARY KEY (id, business_date)
) PARTITION BY RANGE (business_date);
CREATE INDEX ON stock_movement (store_id, batch_id, business_date);
CREATE INDEX ON stock_movement (org_id, store_id, business_date);
-- A reversal always takes the date of the entry it undoes, so this allows one reversal per entry.
CREATE UNIQUE INDEX stock_movement_reversed_once ON stock_movement (reverses_movement_id, business_date) WHERE reverses_movement_id IS NOT NULL;
CREATE INDEX ON stock_movement (credit_note_line_id) WHERE credit_note_line_id IS NOT NULL;
CREATE INDEX ON stock_movement (bill_line_id) WHERE bill_line_id IS NOT NULL;

-- Running total kept by trigger. The ledger above stays the truth; this can be rebuilt from it.
CREATE TABLE stock_balance (
  org_id     uuid NOT NULL,
  store_id   uuid NOT NULL,
  batch_id    uuid PRIMARY KEY,
  medicine_id uuid NOT NULL,              -- copied from the batch, which never changes
  expiry_date date NOT NULL,              -- copied from the batch
  qty_units  integer NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, store_id, batch_id) REFERENCES batch (org_id, store_id, id)
);
-- Only batches that hold stock are indexed, so years of sold-out batches cost nothing.
CREATE INDEX stock_sellable ON stock_balance (store_id, medicine_id, expiry_date) WHERE qty_units <> 0;
CREATE INDEX stock_expiry   ON stock_balance (store_id, expiry_date) WHERE qty_units <> 0;
ALTER TABLE stock_balance SET (autovacuum_vacuum_scale_factor = 0.02);

CREATE FUNCTION apply_stock_movement() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_qty integer;
BEGIN
  INSERT INTO stock_balance AS b (org_id, store_id, batch_id, medicine_id, expiry_date, qty_units)
  SELECT NEW.org_id, NEW.store_id, NEW.batch_id, medicine_id, expiry_date, NEW.qty_units FROM batch WHERE id = NEW.batch_id
  ON CONFLICT (batch_id) DO UPDATE SET qty_units = b.qty_units + EXCLUDED.qty_units, updated_at = now()
  RETURNING qty_units INTO v_qty;          -- the row stays locked until commit: two counters cannot oversell
  IF v_qty < 0 AND NEW.qty_units < 0 AND NOT coalesce(
       (SELECT negative_stock_allowed FROM store_setting WHERE store_id = NEW.store_id), false) THEN
    RAISE EXCEPTION 'Not enough stock in this batch';
  END IF;
  RETURN NEW;
END $$;
-- The balance changes only through a movement, never by a direct statement.
CREATE FUNCTION guard_stock_balance() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth() < 2 THEN RAISE EXCEPTION 'stock_balance changes only through stock_movement'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stock_balance_guard BEFORE INSERT OR UPDATE ON stock_balance FOR EACH ROW EXECUTE FUNCTION guard_stock_balance();
CREATE TRIGGER stock_movement_apply AFTER INSERT ON stock_movement FOR EACH ROW EXECUTE FUNCTION apply_stock_movement();

-- ---------------------------------------------------------------- compliance and audit
CREATE TABLE prescription_line (
  id                 uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id             uuid NOT NULL,
  store_id           uuid NOT NULL,
  bill_line_id       uuid NOT NULL UNIQUE,
  doctor_id          uuid NOT NULL,
  doctor_reg_no      text NOT NULL,
  prescription_date  date NOT NULL CHECK (prescription_date <= app_today()),
  photo_url          text,
  approved_by        uuid NOT NULL,
  approved_at        timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, store_id, bill_line_id) REFERENCES bill_line (org_id, store_id, id),
  FOREIGN KEY (org_id, doctor_id)   REFERENCES doctor (org_id, id),
  FOREIGN KEY (org_id, approved_by) REFERENCES app_user (org_id, id)
);

CREATE TABLE h1_register (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_id           uuid NOT NULL,
  store_id         uuid NOT NULL,
  bill_line_id     uuid NOT NULL UNIQUE,
  entry_date       date NOT NULL DEFAULT app_today(),
  bill_no          varchar(16) NOT NULL,
  patient_name     text NOT NULL,
  patient_address  text NOT NULL,
  doctor_name      text NOT NULL,
  doctor_reg_no    text NOT NULL,
  medicine_name    text NOT NULL,
  batch_no         text NOT NULL,
  qty_units        integer NOT NULL CHECK (qty_units > 0),
  pharmacist_id    uuid NOT NULL,
  pharmacist_name  text NOT NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, store_id, bill_line_id) REFERENCES bill_line (org_id, store_id, id),
  FOREIGN KEY (org_id, pharmacist_id) REFERENCES app_user (org_id, id)
);
CREATE INDEX ON h1_register (org_id, store_id, entry_date);

CREATE SEQUENCE audit_log_id_seq;
CREATE TABLE audit_log (
  id           bigint NOT NULL DEFAULT nextval('audit_log_id_seq'),
  org_id       uuid,                        -- NULL only for events before the owner is known
  store_id     uuid,
  user_id      uuid,
  event_type   text NOT NULL CHECK (event_type IN ('signin','user','role','price','schedule','gst','stock','purchase','bill','bill_cancel','approval','blocked',
                 'store','settings','catalogue','master','customer','import','export','console','opd','portal')),
  action       text NOT NULL,
  entity_type  text,
  entity_id    text,
  old_value    jsonb,
  new_value    jsonb,
  ip_address   inet,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (id, created_at)
) PARTITION BY RANGE (created_at);
CREATE INDEX ON audit_log (org_id, created_at DESC);
CREATE INDEX ON audit_log (store_id, user_id, event_type, created_at DESC);

-- ---------------------------------------------------------------- reporting and integration
-- One row per store per day, so dashboards never add up millions of bills.
CREATE TABLE daily_sales_summary (
  org_id           uuid NOT NULL,
  store_id         uuid NOT NULL,
  business_date    date NOT NULL,
  bill_count       integer NOT NULL,
  cancelled_count  integer NOT NULL,
  gross_paise      bigint NOT NULL,
  discount_paise   bigint NOT NULL,
  taxable_paise    bigint NOT NULL,
  cgst_paise       bigint NOT NULL,
  sgst_paise       bigint NOT NULL,
  net_paise        bigint NOT NULL,
  cash_paise       bigint NOT NULL,
  upi_paise        bigint NOT NULL,
  card_paise       bigint NOT NULL,
  credit_paise     bigint NOT NULL,
  return_paise     bigint NOT NULL,
  refreshed_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (store_id, business_date),
  FOREIGN KEY (org_id, store_id) REFERENCES store (org_id, id)
);
CREATE INDEX ON daily_sales_summary (org_id, business_date);

-- Written in the same transaction as the change; a worker sends it on (WhatsApp, accounting, new modules).
CREATE TABLE outbox_event (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  org_id        uuid NOT NULL REFERENCES organisation,
  store_id      uuid REFERENCES store,
  event_type    text NOT NULL,            -- for example bill.saved
  aggregate_id  uuid NOT NULL,
  payload       jsonb NOT NULL DEFAULT '{}',
  created_at    timestamptz NOT NULL DEFAULT now(),
  published_at  timestamptz,
  attempts      integer NOT NULL DEFAULT 0
);
CREATE INDEX outbox_pending ON outbox_event (id) WHERE published_at IS NULL;

-- Each person's chosen charts and their order.
CREATE TABLE dashboard_layout (
  user_id     uuid PRIMARY KEY,
  org_id      uuid NOT NULL,
  layout      jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (org_id, user_id) REFERENCES app_user (org_id, id)
);

CREATE FUNCTION refresh_daily_sales(p_from date, p_to date) RETURNS void LANGUAGE sql AS $$
  WITH b AS (SELECT * FROM bill WHERE business_date BETWEEN p_from AND p_to),
  s AS (
    SELECT org_id, store_id, business_date,
           count(*) FILTER (WHERE status = 'saved') AS bills,
           count(*) FILTER (WHERE status = 'cancelled') AS cancelled,
           coalesce(sum(gross_paise)    FILTER (WHERE status = 'saved'), 0) AS gross,
           coalesce(sum(discount_paise) FILTER (WHERE status = 'saved'), 0) AS discount,
           coalesce(sum(taxable_paise)  FILTER (WHERE status = 'saved'), 0) AS taxable,
           coalesce(sum(cgst_paise)     FILTER (WHERE status = 'saved'), 0) AS cgst,
           coalesce(sum(sgst_paise)     FILTER (WHERE status = 'saved'), 0) AS sgst,
           coalesce(sum(net_paise)      FILTER (WHERE status = 'saved'), 0) AS net
    FROM b GROUP BY 1, 2, 3),
  p AS (
    SELECT b.store_id, b.business_date,
           coalesce(sum(p.amount_paise) FILTER (WHERE p.mode = 'cash'), 0) AS cash,
           coalesce(sum(p.amount_paise) FILTER (WHERE p.mode = 'upi'), 0) AS upi,
           coalesce(sum(p.amount_paise) FILTER (WHERE p.mode = 'card'), 0) AS card,
           coalesce(sum(p.amount_paise) FILTER (WHERE p.mode = 'credit'), 0) AS credit
    FROM b JOIN payment p ON p.bill_id = b.id WHERE b.status = 'saved' GROUP BY 1, 2),
  r AS (
    SELECT org_id, store_id, (created_at AT TIME ZONE 'Asia/Kolkata')::date AS business_date, sum(total_paise) AS returns
    FROM credit_note
    WHERE created_at >= p_from::timestamp AT TIME ZONE 'Asia/Kolkata'
      AND created_at <  (p_to + 1)::timestamp AT TIME ZONE 'Asia/Kolkata'
    GROUP BY 1, 2, 3)
  INSERT INTO daily_sales_summary (org_id, store_id, business_date, bill_count, cancelled_count, gross_paise, discount_paise,
         taxable_paise, cgst_paise, sgst_paise, net_paise, cash_paise, upi_paise, card_paise, credit_paise, return_paise)
  SELECT org_id, store_id, business_date, coalesce(s.bills, 0), coalesce(s.cancelled, 0), coalesce(s.gross, 0), coalesce(s.discount, 0),
         coalesce(s.taxable, 0), coalesce(s.cgst, 0), coalesce(s.sgst, 0), coalesce(s.net, 0),
         coalesce(p.cash, 0), coalesce(p.upi, 0), coalesce(p.card, 0), coalesce(p.credit, 0), coalesce(r.returns, 0)
  FROM s FULL JOIN r USING (org_id, store_id, business_date) LEFT JOIN p USING (store_id, business_date)
  ON CONFLICT (store_id, business_date) DO UPDATE SET
    bill_count = EXCLUDED.bill_count, cancelled_count = EXCLUDED.cancelled_count, gross_paise = EXCLUDED.gross_paise,
    discount_paise = EXCLUDED.discount_paise, taxable_paise = EXCLUDED.taxable_paise, cgst_paise = EXCLUDED.cgst_paise,
    sgst_paise = EXCLUDED.sgst_paise, net_paise = EXCLUDED.net_paise, cash_paise = EXCLUDED.cash_paise,
    upi_paise = EXCLUDED.upi_paise, card_paise = EXCLUDED.card_paise, credit_paise = EXCLUDED.credit_paise,
    return_paise = EXCLUDED.return_paise, refreshed_at = now()
$$;

-- Nightly check: the running totals must equal the ledger. Returns only the wrong rows.
CREATE FUNCTION stock_balance_errors() RETURNS TABLE (batch_id uuid, balance bigint, ledger bigint) LANGUAGE sql STABLE AS $$
  SELECT b.batch_id, b.qty_units::bigint, coalesce(sum(m.qty_units), 0)
  FROM stock_balance b LEFT JOIN stock_movement m ON m.store_id = b.store_id AND m.batch_id = b.batch_id
  GROUP BY b.batch_id HAVING b.qty_units <> coalesce(sum(m.qty_units), 0) $$;

-- ---------------------------------------------------------------- indexes for screens and lookups
-- Foreign keys are indexed only where something searches by them: every index slows down writes.
CREATE INDEX ON user_store_role (role_id) WHERE revoked_at IS NULL;
CREATE INDEX ON app_user (org_id, name);
CREATE INDEX ON supplier (org_id, name);
CREATE INDEX customer_name_search  ON customer USING gin (org_id, name gin_trgm_ops);
CREATE INDEX customer_phone_prefix ON customer (org_id, phone bpchar_pattern_ops);
CREATE INDEX ON purchase_line (batch_id);
CREATE INDEX ON purchase_line (medicine_id);
CREATE INDEX ON payment (org_id, store_id, created_at);
CREATE INDEX ON credit_note (bill_id);
CREATE INDEX ON credit_note (org_id, store_id, created_at);
CREATE INDEX ON credit_note_line (credit_note_id);
CREATE INDEX ON customer_ledger (bill_id) WHERE bill_id IS NOT NULL;
ALTER TABLE document_series SET (fillfactor = 70);     -- updated on every bill

-- A store belongs to one owner. Without this, the planner thinks "org and store" matches almost nothing
-- and sorts a store's whole history to show 50 bills.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['bill','bill_line','payment','batch','stock_balance','stock_movement','purchase','purchase_line',
                           'credit_note','customer_ledger','prescription_line','h1_register','daily_sales_summary','quarantine_stock','appointment'] LOOP
    EXECUTE format('CREATE STATISTICS %I (dependencies) ON org_id, store_id FROM %I', t || '_org_store', t);
  END LOOP;
END $$;

-- ---------------------------------------------------------------- search
-- Under row-level security PostgreSQL will not use a text-search index (LIKE is not "leakproof").
-- These two functions run as pharmacy_search and filter by owner themselves, so the index works.
CREATE FUNCTION search_medicines(p_text text, p_limit integer DEFAULT 20) RETURNS SETOF medicine
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE q text := regexp_replace(btrim(p_text), '([\\%_])', '\\\1', 'g');
BEGIN
  RETURN QUERY EXECUTE
    'SELECT * FROM medicine
      WHERE org_id = $1 AND is_active AND (brand_name ILIKE $2 OR generic_name ILIKE $2 OR brand_name % $3)
      ORDER BY (brand_name ILIKE $4) DESC, similarity(brand_name, $3) DESC, brand_name
      LIMIT $5'
  USING app_org_id(), CASE WHEN length(q) < 3 THEN q || '%' ELSE '%' || q || '%' END, p_text, q || '%', least(p_limit, 50);
END $$;

CREATE FUNCTION search_customers(p_text text, p_limit integer DEFAULT 20) RETURNS SETOF customer
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE q text := regexp_replace(btrim(p_text), '([\\%_])', '\\\1', 'g');
BEGIN
  IF q ~ '^[0-9]+$' THEN
    RETURN QUERY EXECUTE 'SELECT * FROM customer WHERE org_id = $1 AND phone LIKE $2 ORDER BY phone LIMIT $3'
      USING app_org_id(), q || '%', least(p_limit, 50);
  ELSE
    RETURN QUERY EXECUTE 'SELECT * FROM customer WHERE org_id = $1 AND name ILIKE $2 ORDER BY name LIMIT $3'
      USING app_org_id(), '%' || q || '%', least(p_limit, 50);
  END IF;
END $$;

-- ---------------------------------------------------------------- Logicwise console
-- These run as pharmacy_support. The console itself can never read medicines, stock, bills or patients.
CREATE FUNCTION console_onboarding(p_store uuid)
RETURNS TABLE (has_licence_and_phone boolean, has_staff boolean, has_catalogue boolean, has_opening_stock boolean, has_first_bill boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT btrim(coalesce(s.drug_licence_no, '')) <> '' AND btrim(coalesce(s.phone, '')) <> '',
         EXISTS (SELECT 1 FROM user_store_role u WHERE u.store_id = s.id AND u.revoked_at IS NULL),
         EXISTS (SELECT 1 FROM medicine m WHERE m.org_id = s.org_id),
         EXISTS (SELECT 1 FROM stock_movement v WHERE v.store_id = s.id AND v.movement_type IN ('opening','purchase')),
         EXISTS (SELECT 1 FROM bill b WHERE b.store_id = s.id)
  FROM store s WHERE s.id = p_store $$;

-- Patients, only while the Owner's consent lasts. Every call is logged.
CREATE FUNCTION console_patients(p_org uuid, p_limit integer DEFAULT 50)
RETURNS TABLE (customer_id uuid, phone char(10), name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM organisation o WHERE o.id = p_org AND o.support_access_until > now()) THEN
    RAISE EXCEPTION 'The Owner has not allowed support access';
  END IF;
  INSERT INTO audit_log (org_id, user_id, event_type, action) VALUES (p_org, app_user_id(), 'console', 'Viewed the patient list');
  RETURN QUERY SELECT c.id, c.phone, c.name FROM customer c WHERE c.org_id = p_org ORDER BY c.id LIMIT least(p_limit, 200);
END $$;

-- ---------------------------------------------------------------- locked rules, enforced by the database
CREATE FUNCTION check_store_limit() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_limit integer;
BEGIN
  SELECT store_limit INTO v_limit FROM organisation WHERE id = NEW.org_id FOR NO KEY UPDATE;
  IF (SELECT count(*) FROM store WHERE org_id = NEW.org_id) >= v_limit THEN
    RAISE EXCEPTION 'Store limit of % reached. Ask Logicwise to change the plan.', v_limit;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER store_limit BEFORE INSERT ON store FOR EACH ROW EXECUTE FUNCTION check_store_limit();

CREATE FUNCTION check_bill_store() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM organisation WHERE id = NEW.org_id AND status = 'active') THEN
    RAISE EXCEPTION 'A suspended account cannot bill';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM store WHERE id = NEW.store_id AND status = 'active' AND btrim(coalesce(drug_licence_no,'')) <> '') THEN
    RAISE EXCEPTION 'The store must be active and have a drug licence number before billing';
  END IF;
  IF NEW.appointment_id IS NOT NULL THEN
    PERFORM 1 FROM appointment WHERE id = NEW.appointment_id AND status = 'booked' AND customer_id = NEW.customer_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'An OPD bill needs a booked appointment of the same patient'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bill_store BEFORE INSERT ON bill FOR EACH ROW EXECUTE FUNCTION check_bill_store();

CREATE FUNCTION check_bill_line() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE m medicine; v_age integer; v_loose boolean;
BEGIN
  SELECT * INTO m FROM medicine WHERE id = NEW.medicine_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'This item is not in the catalogue'; END IF;
  NEW.schedule := m.schedule;
  NEW.item_type := m.item_type;
  IF NEW.schedule IN ('X','NDPS') THEN RAISE EXCEPTION 'Schedule X and narcotic medicines cannot be billed'; END IF;

  IF m.min_age IS NOT NULL OR m.max_age IS NOT NULL THEN
    SELECT buyer_age_years INTO v_age FROM bill WHERE id = NEW.bill_id;
    IF v_age IS NULL THEN RAISE EXCEPTION 'This item has an age limit: confirm the age of the buyer'; END IF;
    IF v_age < m.min_age OR v_age > m.max_age THEN RAISE EXCEPTION 'The buyer is outside the age limit of this item'; END IF;
  END IF;

  IF m.item_type IN ('lab','consult') THEN
    IF NEW.batch_id IS NOT NULL THEN RAISE EXCEPTION 'A lab test or consultation has no batch'; END IF;
    NEW.batch_no := NULL;
    NEW.expiry_date := NULL;
    RETURN NEW;
  END IF;

  SELECT expiry_date, batch_no INTO NEW.expiry_date, NEW.batch_no FROM batch WHERE id = NEW.batch_id AND medicine_id = NEW.medicine_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'The batch does not belong to this medicine'; END IF;
  IF NEW.expiry_date < app_today() THEN RAISE EXCEPTION 'An expired batch cannot be sold'; END IF;

  IF NEW.is_loose OR NEW.qty_units % m.units_per_pack <> 0 THEN
    v_loose := CASE m.loose_sale WHEN 'yes' THEN true WHEN 'no' THEN false
                 ELSE (SELECT loose_sale_default FROM organisation WHERE id = NEW.org_id) END;
    IF NOT coalesce(v_loose, false) THEN RAISE EXCEPTION 'This item is sold in full packs only'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bill_line_rules BEFORE INSERT ON bill_line FOR EACH ROW EXECUTE FUNCTION check_bill_line();

CREATE FUNCTION check_approver() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM app_user WHERE id = NEW.approved_by AND status = 'active' AND btrim(coalesce(pharmacist_licence_no,'')) <> '') THEN
    RAISE EXCEPTION 'The approver must be an active pharmacist with a licence number';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER prescription_approver BEFORE INSERT ON prescription_line FOR EACH ROW EXECUTE FUNCTION check_approver();

CREATE FUNCTION check_batch_item() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM medicine WHERE id = NEW.medicine_id AND item_type IN ('lab','consult')) THEN
    RAISE EXCEPTION 'A lab test or consultation has no batch';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER batch_item BEFORE INSERT ON batch FOR EACH ROW EXECUTE FUNCTION check_batch_item();

-- Checked at COMMIT, when every row of the bill is in place.
CREATE FUNCTION check_scheduled_line() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.schedule IN ('H','H1') AND NOT EXISTS (SELECT 1 FROM prescription_line WHERE bill_line_id = NEW.id) THEN
    RAISE EXCEPTION 'Schedule % needs prescription details and a pharmacist approval', NEW.schedule;
  END IF;
  IF NEW.schedule = 'H1' AND NOT EXISTS (SELECT 1 FROM h1_register WHERE bill_line_id = NEW.id) THEN
    RAISE EXCEPTION 'Schedule H1 needs a register entry';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER bill_line_compliance AFTER INSERT ON bill_line
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_scheduled_line();

-- Lines and payments must both add up to the bill, so nothing can be added to a bill later.
CREATE FUNCTION check_bill_totals() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_bill uuid; v_net bigint;
BEGIN
  IF TG_TABLE_NAME = 'bill' THEN v_bill := NEW.id; ELSE v_bill := NEW.bill_id; END IF;
  SELECT net_paise INTO v_net FROM bill WHERE id = v_bill;
  IF (SELECT coalesce(sum(net_paise),-1) FROM bill_line WHERE bill_id = v_bill) <> v_net THEN
    RAISE EXCEPTION 'Bill lines do not add up to the bill total';
  END IF;
  IF (SELECT coalesce(sum(amount_paise),0) FROM payment WHERE bill_id = v_bill) <> v_net THEN
    RAISE EXCEPTION 'Payments do not add up to the bill total';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER bill_totals AFTER INSERT ON bill       DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_bill_totals();
CREATE CONSTRAINT TRIGGER line_totals AFTER INSERT ON bill_line  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_bill_totals();
CREATE CONSTRAINT TRIGGER pay_totals  AFTER INSERT ON payment    DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_bill_totals();

-- A return needs the account switch on and a licensed pharmacist who inspected the goods.
CREATE FUNCTION check_credit_note() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM organisation WHERE id = NEW.org_id AND returns_enabled) THEN
    RAISE EXCEPTION 'Returns are switched off for this account';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM app_user WHERE id = NEW.inspected_by AND status = 'active' AND btrim(coalesce(pharmacist_licence_no,'')) <> '') THEN
    RAISE EXCEPTION 'A return must be inspected by an active pharmacist with a licence number';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER credit_note_rules BEFORE INSERT ON credit_note FOR EACH ROW EXECUTE FUNCTION check_credit_note();

-- Returns: only on a saved bill, never more than was sold.
CREATE FUNCTION check_return() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_sold integer; v_status text; v_bill uuid; v_type text;
BEGIN
  SELECT bill_id, qty_units, item_type INTO v_bill, v_sold, v_type FROM bill_line WHERE id = NEW.bill_line_id;
  IF v_type IN ('lab','consult') THEN RAISE EXCEPTION 'A lab test or consultation cannot be returned'; END IF;
  IF v_bill IS DISTINCT FROM (SELECT bill_id FROM credit_note WHERE id = NEW.credit_note_id) THEN
    RAISE EXCEPTION 'The returned item is not on this bill';
  END IF;
  SELECT status INTO v_status FROM bill WHERE id = v_bill FOR UPDATE;
  IF v_status <> 'saved' THEN RAISE EXCEPTION 'A cancelled bill cannot take a return'; END IF;
  IF NEW.qty_units + (SELECT coalesce(sum(qty_units),0) FROM credit_note_line WHERE bill_line_id = NEW.bill_line_id) > v_sold THEN
    RAISE EXCEPTION 'Return is more than was sold';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER return_rules BEFORE INSERT ON credit_note_line FOR EACH ROW EXECUTE FUNCTION check_return();

-- Checked at COMMIT: accepted units are back in their own batch, rejected units are only in quarantine.
CREATE FUNCTION check_return_outcome() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_line uuid; l credit_note_line; v_batch uuid; v_back bigint; v_back_ok bigint; v_held bigint; v_held_ok bigint;
BEGIN
  IF TG_TABLE_NAME = 'credit_note_line' THEN v_line := NEW.id; ELSE v_line := NEW.credit_note_line_id; END IF;
  IF v_line IS NULL THEN RAISE EXCEPTION 'A return movement needs its credit note line'; END IF;
  SELECT * INTO l FROM credit_note_line WHERE id = v_line;
  SELECT batch_id INTO v_batch FROM bill_line WHERE id = l.bill_line_id;
  SELECT coalesce(sum(qty_units), 0), coalesce(sum(qty_units) FILTER (WHERE batch_id = v_batch AND movement_type = 'return'), 0)
    INTO v_back, v_back_ok FROM stock_movement WHERE credit_note_line_id = v_line;
  SELECT coalesce(sum(qty_units), 0), coalesce(sum(qty_units) FILTER (WHERE batch_id = v_batch), 0)
    INTO v_held, v_held_ok FROM quarantine_stock WHERE credit_note_line_id = v_line;
  IF l.outcome = 'accept' AND (v_back <> l.qty_units OR v_back_ok <> l.qty_units OR v_held <> 0) THEN
    RAISE EXCEPTION 'Accepted goods must go back to their batch';
  END IF;
  IF l.outcome = 'reject' AND (v_held <> l.qty_units OR v_held_ok <> l.qty_units OR v_back <> 0) THEN
    RAISE EXCEPTION 'Rejected goods must go to quarantine, not back to stock';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER return_outcome AFTER INSERT ON credit_note_line DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_return_outcome();
CREATE CONSTRAINT TRIGGER quarantine_outcome AFTER INSERT ON quarantine_stock DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION check_return_outcome();
CREATE CONSTRAINT TRIGGER movement_outcome AFTER INSERT ON stock_movement DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW WHEN (NEW.movement_type = 'return' OR NEW.credit_note_line_id IS NOT NULL) EXECUTE FUNCTION check_return_outcome();

-- A wrong opening, purchase or adjustment entry is undone on its own date, then later entries are replayed.
CREATE FUNCTION check_reversal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE o stock_movement;
BEGIN
  SELECT * INTO o FROM stock_movement WHERE id = NEW.reverses_movement_id AND batch_id = NEW.batch_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'The entry to reverse was not found in this batch'; END IF;
  IF o.movement_type NOT IN ('opening','purchase','adjustment') THEN
    RAISE EXCEPTION 'Only an opening, purchase or adjustment entry can be reversed';
  END IF;
  NEW.qty_units := -o.qty_units;
  NEW.business_date := o.business_date;
  PERFORM 1 FROM stock_balance WHERE batch_id = NEW.batch_id FOR UPDATE;    -- no sale may slip in between
  IF EXISTS (SELECT 1 FROM stock_movement WHERE reverses_movement_id = o.id) THEN
    RAISE EXCEPTION 'This entry is already reversed';
  END IF;
  IF o.purchase_line_id IS NOT NULL AND EXISTS (
       SELECT 1 FROM stock_movement WHERE batch_id = o.batch_id AND purchase_line_id = o.purchase_line_id AND movement_type = 'purchase_cancel') THEN
    RAISE EXCEPTION 'This purchase is already cancelled';
  END IF;
  IF NOT coalesce((SELECT negative_stock_allowed FROM store_setting WHERE store_id = NEW.store_id), false) AND EXISTS (
       SELECT 1 FROM (
         SELECT m.business_date, m.id, sum(m.qty_units) OVER (ORDER BY m.business_date, m.id) AS running
         FROM stock_movement m
         WHERE m.store_id = NEW.store_id AND m.batch_id = NEW.batch_id AND m.id <> o.id AND m.movement_type <> 'reversal'
           AND NOT EXISTS (SELECT 1 FROM stock_movement x WHERE x.store_id = m.store_id AND x.batch_id = m.batch_id AND x.reverses_movement_id = m.id)
       ) replay
       WHERE running < 0 AND (business_date, id) > (o.business_date, o.id)) THEN
    RAISE EXCEPTION 'This reversal would have left stock below zero';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stock_movement_reversal BEFORE INSERT ON stock_movement
  FOR EACH ROW WHEN (NEW.movement_type = 'reversal') EXECUTE FUNCTION check_reversal();

-- ---------------------------------------------------------------- OPD rules
CREATE FUNCTION check_appointment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d doctor; v_minutes integer; v_moved boolean := true;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'booked' THEN RAISE EXCEPTION 'A new appointment starts as booked'; END IF;
  ELSE
    v_moved := (NEW.doctor_id, NEW.appt_date, NEW.slot_time) IS DISTINCT FROM (OLD.doctor_id, OLD.appt_date, OLD.slot_time);
    IF OLD.status = 'cancelled' THEN RAISE EXCEPTION 'A cancelled appointment cannot change'; END IF;
    IF OLD.status = 'billed' AND (NEW.status = 'cancelled' OR v_moved OR NEW.customer_id <> OLD.customer_id) THEN
      RAISE EXCEPTION 'A billed appointment cannot change: cancel its bill first';
    END IF;
    -- booked and billed follow the bill, so neither can be typed in by hand
    IF NEW.status <> 'cancelled' AND NEW.status <> OLD.status
       AND (NEW.status = 'billed') <> EXISTS (SELECT 1 FROM bill WHERE appointment_id = NEW.id AND status = 'saved') THEN
      RAISE EXCEPTION 'Only a saved OPD bill closes an appointment';
    END IF;
    NEW.slot_no := OLD.slot_no;
  END IF;
  IF NOT v_moved THEN RETURN NEW; END IF;

  SELECT * INTO d FROM doctor WHERE id = NEW.doctor_id;
  IF NOT FOUND OR NOT d.is_active OR d.work_days IS NULL THEN RAISE EXCEPTION 'This doctor has no bookable slots'; END IF;
  IF NEW.appt_date < app_today() THEN RAISE EXCEPTION 'An appointment cannot be booked in the past'; END IF;
  v_minutes := extract(epoch FROM NEW.slot_time - d.slot_from)::integer / 60;
  IF NOT extract(dow FROM NEW.appt_date)::smallint = ANY (d.work_days)
     OR NEW.slot_time < d.slot_from
     OR extract(epoch FROM NEW.slot_time - d.slot_from)::integer % (d.slot_minutes * 60) <> 0
     OR extract(epoch FROM d.slot_to - NEW.slot_time) < d.slot_minutes * 60 THEN
    RAISE EXCEPTION 'This time is not one of the doctor''s slots';
  END IF;
  NEW.slot_no := v_minutes / d.slot_minutes + 1;
  RETURN NEW;
END $$;
CREATE TRIGGER appointment_rules BEFORE INSERT OR UPDATE ON appointment FOR EACH ROW EXECUTE FUNCTION check_appointment();

-- An OPD bill closes its appointment; cancelling that bill opens it again.
CREATE FUNCTION sync_appointment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE appointment SET status = CASE NEW.status WHEN 'saved' THEN 'billed' ELSE 'booked' END WHERE id = NEW.appointment_id;
  RETURN NULL;
END $$;
CREATE TRIGGER bill_appointment AFTER INSERT OR UPDATE OF status ON bill
  FOR EACH ROW WHEN (NEW.appointment_id IS NOT NULL) EXECUTE FUNCTION sync_appointment();

-- A changed family mobile must be verified again before its records show.
CREATE FUNCTION reset_family_mobile() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.mobile IS DISTINCT FROM OLD.mobile THEN NEW.mobile_verified_at := NULL; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER portal_family_mobile_reset BEFORE UPDATE ON portal_family FOR EACH ROW EXECUTE FUNCTION reset_family_mobile();

-- A saved bill can only be cancelled; a cancelled bill cannot change.
CREATE FUNCTION guard_bill_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status <> 'saved' OR NEW.status <> 'cancelled'
     OR (to_jsonb(NEW) - ARRAY['status','cancel_reason','cancelled_at','cancelled_by','business_date'])
        <> (to_jsonb(OLD) - ARRAY['status','cancel_reason','cancelled_at','cancelled_by','business_date']) THEN
    RAISE EXCEPTION 'A saved bill can only be cancelled';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM organisation WHERE id = OLD.org_id AND returns_enabled) THEN
    RAISE EXCEPTION 'Bill cancellations are switched off for this account';
  END IF;
  IF EXISTS (SELECT 1 FROM credit_note WHERE bill_id = OLD.id) THEN
    RAISE EXCEPTION 'A bill with a return cannot be cancelled';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER bill_guard BEFORE UPDATE ON bill FOR EACH ROW EXECUTE FUNCTION guard_bill_update();
CREATE TRIGGER bill_no_delete BEFORE DELETE ON bill FOR EACH ROW EXECUTE FUNCTION refuse_change();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['batch','audit_log','stock_movement','h1_register','prescription_line','bill_line','purchase_line','payment','credit_note','credit_note_line','customer_ledger','quarantine_stock'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION refuse_change()', t || '_append_only', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['organisation','store','store_setting','role','role_permission','medicine','supplier','doctor','customer'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE INSERT OR UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION stamp_row()', t || '_stamp', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['purchase_order','purchase_order_line','purchase','appointment','portal_account','portal_family','dashboard_layout'] LOOP
    EXECUTE format('CREATE TRIGGER %I BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION touch_updated_at()', t || '_touch', t);
  END LOOP;
END $$;

-- Signing in updates counters on app_user; that must not look like an edit by an administrator.
CREATE TRIGGER app_user_stamp_new BEFORE INSERT ON app_user FOR EACH ROW EXECUTE FUNCTION stamp_row();
CREATE TRIGGER app_user_stamp BEFORE UPDATE OF name, mobile, email, pin_hash, pharmacist_licence_no, status ON app_user
  FOR EACH ROW EXECUTE FUNCTION stamp_row();

-- ---------------------------------------------------------------- report views (security_invoker keeps row-level security on)
CREATE VIEW v_stock_on_hand WITH (security_invoker = true) AS
  SELECT s.org_id, s.store_id, s.medicine_id, m.brand_name, s.batch_id, b.batch_no, s.expiry_date,
         s.qty_units, b.mrp_paise, (b.cost_paise * s.qty_units) / m.units_per_pack AS cost_value_paise,
         s.expiry_date - app_today() AS days_to_expiry
  FROM stock_balance s JOIN batch b ON b.id = s.batch_id JOIN medicine m ON m.id = s.medicine_id
  WHERE s.qty_units <> 0;

-- bill_date is a stored column, so a date filter on this view uses the index.
CREATE VIEW v_gst_summary WITH (security_invoker = true) AS
  SELECT bl.org_id, bl.store_id, bl.business_date AS bill_date, l.gst_rate,
         sum(l.taxable_paise) AS taxable_paise, sum(l.cgst_paise) AS cgst_paise, sum(l.sgst_paise) AS sgst_paise
  FROM bill_line l JOIN bill bl ON bl.id = l.bill_id
  WHERE bl.status = 'saved'
  GROUP BY 1, 2, 3, 4;

-- ---------------------------------------------------------------- access and tenant isolation
GRANT USAGE ON SCHEMA public TO pharmacy_app, pharmacy_auth, pharmacy_platform, pharmacy_portal, pharmacy_support;

-- Application: read, add and change. No deletes, except a parked draft and a dashboard layout.
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO pharmacy_app;
REVOKE ALL ON otp_code, store_code_series, portal_account, portal_family, portal_session FROM pharmacy_app;
-- Staff can open a portal account for a patient but can never read its password or mark it verified.
GRANT SELECT (id, org_id, login, mobile, email, verified_at, name, address, date_of_birth, photo_url, created_at, updated_at),
      INSERT (id, org_id, login, mobile, email, password_hash, name, address, date_of_birth) ON portal_account TO pharmacy_app;
GRANT SELECT ON portal_family TO pharmacy_app;
REVOKE UPDATE ON audit_log, stock_movement, h1_register, prescription_line, bill_line, purchase_line, payment, credit_note, credit_note_line, customer_ledger FROM pharmacy_app;
REVOKE INSERT, UPDATE ON organisation, v_stock_on_hand, v_gst_summary, daily_sales_summary FROM pharmacy_app;
-- The Owner's own choices on the account; the plan and status belong to the console.
GRANT UPDATE (labels, returns_enabled, loose_sale_default, support_access_until) ON organisation TO pharmacy_app;
REVOKE UPDATE ON batch, outbox_event, quarantine_stock FROM pharmacy_app;
GRANT USAGE ON SEQUENCE stock_movement_id_seq, audit_log_id_seq TO pharmacy_app;
GRANT USAGE ON SEQUENCE audit_log_id_seq TO pharmacy_auth, pharmacy_platform, pharmacy_support;
-- The Owner adds stores within the plan and edits their profile, but never the status, or the code and bill prefix later.
REVOKE INSERT, UPDATE ON store FROM pharmacy_app;
GRANT INSERT (id, org_id, name, company_name, store_type, code, bill_prefix, address, city, district, state_code, phone, logo_url, drug_licence_no, gstin, opened_on)
  ON store TO pharmacy_app;
GRANT UPDATE (name, company_name, address, city, district, state_code, phone, logo_url, drug_licence_no, gstin, opened_on) ON store TO pharmacy_app;
GRANT DELETE ON parked_bill, dashboard_layout TO pharmacy_app;
REVOKE ALL ON FUNCTION next_store_code(text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION next_store_code(text, text, text) TO pharmacy_app, pharmacy_platform;

-- Sign-in service: finds a user by mobile before the owner is known.
GRANT SELECT ON app_user TO pharmacy_auth;
GRANT UPDATE (last_sign_in_at, pin_failed_count, pin_locked_until) ON app_user TO pharmacy_auth;
GRANT SELECT, INSERT, UPDATE ON otp_code, user_session TO pharmacy_auth;
GRANT INSERT ON audit_log TO pharmacy_auth;
GRANT SELECT, INSERT, UPDATE ON portal_account, portal_session TO pharmacy_auth;
GRANT SELECT, UPDATE (mobile_verified_at) ON portal_family TO pharmacy_auth;

-- Logicwise console: accounts, stores and users only. No customer, bill or prescription data.
GRANT SELECT ON organisation TO pharmacy_platform;
-- support_access_until is left out: only the Owner can give that consent.
GRANT INSERT (id, account_no, name, address, state_code, gstin, plan_name, store_limit, renewal_date, labels, returns_enabled, loose_sale_default, status),
      UPDATE (name, address, state_code, gstin, plan_name, store_limit, renewal_date, labels, returns_enabled, loose_sale_default, status)
  ON organisation TO pharmacy_platform;
GRANT USAGE ON SEQUENCE account_no_seq TO pharmacy_platform;
GRANT SELECT, INSERT, UPDATE ON store, store_setting, app_user, role, role_permission, user_store_role TO pharmacy_platform;
GRANT INSERT ON audit_log TO pharmacy_platform;

DO $$
DECLARE t text;
BEGIN
  FOR t IN SELECT c.table_name FROM information_schema.columns c JOIN information_schema.tables tb USING (table_schema, table_name)
           WHERE c.table_schema = current_schema() AND c.column_name = 'org_id' AND tb.table_type = 'BASE TABLE' LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    -- (SELECT ...) makes PostgreSQL read the setting once per query instead of once per row.
    EXECUTE format('CREATE POLICY tenant ON %I TO pharmacy_app USING (org_id = (SELECT app_org_id())) WITH CHECK (org_id = (SELECT app_org_id()))', t);
  END LOOP;
END $$;

ALTER TABLE organisation ENABLE ROW LEVEL SECURITY;
ALTER TABLE organisation FORCE ROW LEVEL SECURITY;
CREATE POLICY tenant ON organisation TO pharmacy_app USING (id = (SELECT app_org_id()));

-- Second lock: inside one owner, rows of stores the user is not assigned to stay hidden.
DO $$
DECLARE t text; cond text;
BEGIN
  FOR t IN SELECT c.table_name FROM information_schema.columns c JOIN information_schema.tables tb USING (table_schema, table_name)
           WHERE c.table_schema = current_schema() AND c.column_name = 'store_id' AND tb.table_type = 'BASE TABLE'
             AND c.table_name NOT IN ('user_store_role','user_session') LOOP
    cond := 'store_id = ANY ((SELECT app_store_ids())::uuid[])';
    IF t IN ('audit_log','outbox_event') THEN cond := 'store_id IS NULL OR ' || cond; END IF;
    EXECUTE format('CREATE POLICY store_scope ON %I AS RESTRICTIVE TO pharmacy_app USING (%s) WITH CHECK (%s)', t, cond, cond);
  END LOOP;
END $$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['organisation','store','store_setting','app_user','role','role_permission','user_store_role'] LOOP
    EXECUTE format('CREATE POLICY console ON %I TO pharmacy_platform USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;
CREATE POLICY console_log ON audit_log    FOR INSERT TO pharmacy_platform WITH CHECK (true);
CREATE POLICY signin      ON app_user     TO pharmacy_auth USING (true) WITH CHECK (true);
CREATE POLICY signin      ON user_session TO pharmacy_auth USING (true) WITH CHECK (true);
CREATE POLICY signin_log  ON audit_log    FOR INSERT TO pharmacy_auth WITH CHECK (true);

CREATE POLICY signin      ON portal_account TO pharmacy_auth USING (true) WITH CHECK (true);
CREATE POLICY signin      ON portal_family  TO pharmacy_auth USING (true) WITH CHECK (true);
CREATE POLICY signin      ON portal_session TO pharmacy_auth USING (true) WITH CHECK (true);

-- A person reads and changes only their own dashboard.
CREATE POLICY own_layout ON dashboard_layout AS RESTRICTIVE TO pharmacy_app
  USING (user_id = (SELECT app_user_id())) WITH CHECK (user_id = (SELECT app_user_id()));

-- Patient portal: own profile and family, and the records of verified mobiles that gave consent. Nothing else.
GRANT SELECT (id, org_id, login, mobile, email, verified_at, name, address, date_of_birth, photo_url, created_at, updated_at),
      UPDATE (name, address, date_of_birth, photo_url) ON portal_account TO pharmacy_portal;
GRANT SELECT, INSERT (id, org_id, account_id, name, relation, date_of_birth, mobile),
      UPDATE (name, relation, date_of_birth, mobile, is_active) ON portal_family TO pharmacy_portal;
GRANT SELECT (id, name, labels) ON organisation TO pharmacy_portal;
GRANT SELECT (id, org_id, name, address, city, phone, logo_url, drug_licence_no, gstin) ON store TO pharmacy_portal;
GRANT SELECT (id, org_id, name, registration_no) ON doctor TO pharmacy_portal;
GRANT SELECT (id, org_id, phone, name) ON customer TO pharmacy_portal;
GRANT SELECT ON bill, bill_line, payment, prescription_line TO pharmacy_portal;
CREATE POLICY portal ON portal_account TO pharmacy_portal USING (id = (SELECT app_portal_account_id()));
CREATE POLICY portal ON portal_family  TO pharmacy_portal USING (account_id = (SELECT app_portal_account_id()));
CREATE POLICY portal ON organisation FOR SELECT TO pharmacy_portal USING (id = (SELECT org_id FROM portal_account));
CREATE POLICY portal ON store        FOR SELECT TO pharmacy_portal USING (org_id = (SELECT org_id FROM portal_account));
CREATE POLICY portal ON doctor       FOR SELECT TO pharmacy_portal USING (org_id = (SELECT org_id FROM portal_account));
CREATE POLICY portal ON customer     FOR SELECT TO pharmacy_portal USING (
  consent_at IS NOT NULL AND (org_id, phone) IN (
    SELECT org_id, mobile FROM portal_account WHERE verified_at IS NOT NULL
    UNION ALL
    SELECT org_id, mobile FROM portal_family WHERE is_active AND mobile_verified_at IS NOT NULL));
CREATE POLICY portal ON bill              FOR SELECT TO pharmacy_portal USING (customer_id  IN (SELECT id FROM customer));
CREATE POLICY portal ON bill_line         FOR SELECT TO pharmacy_portal USING (bill_id      IN (SELECT id FROM bill));
CREATE POLICY portal ON payment           FOR SELECT TO pharmacy_portal USING (bill_id      IN (SELECT id FROM bill));
CREATE POLICY portal ON prescription_line FOR SELECT TO pharmacy_portal USING (bill_line_id IN (SELECT id FROM bill_line));

-- Background jobs: daily summary, stock check, outbox, new partitions.
GRANT SELECT ON bill, payment, credit_note, stock_movement, stock_balance TO pharmacy_jobs;
GRANT SELECT, INSERT, UPDATE ON daily_sales_summary TO pharmacy_jobs;
GRANT SELECT, UPDATE (published_at, attempts), DELETE ON outbox_event TO pharmacy_jobs;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['bill','payment','credit_note','stock_movement','stock_balance','daily_sales_summary','outbox_event'] LOOP
    EXECUTE format('CREATE POLICY jobs ON %I TO pharmacy_jobs USING (true) WITH CHECK (true)', t);
  END LOOP;
END $$;

-- Search functions run as pharmacy_search, which can only read these two tables.
GRANT SELECT ON medicine, customer TO pharmacy_search;
CREATE POLICY search ON medicine FOR SELECT TO pharmacy_search USING (true);
CREATE POLICY search ON customer FOR SELECT TO pharmacy_search USING (true);
GRANT pharmacy_search TO CURRENT_USER;
GRANT CREATE ON SCHEMA public TO pharmacy_search;
ALTER FUNCTION search_medicines(text, integer) OWNER TO pharmacy_search;
ALTER FUNCTION search_customers(text, integer) OWNER TO pharmacy_search;
REVOKE CREATE ON SCHEMA public FROM pharmacy_search;
REVOKE ALL ON FUNCTION search_medicines(text, integer), search_customers(text, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION search_medicines(text, integer), search_customers(text, integer) TO pharmacy_app;

-- Console functions run as pharmacy_support, which nobody signs in as.
GRANT SELECT ON organisation, store, user_store_role, medicine, stock_movement, bill, customer TO pharmacy_support;
GRANT INSERT ON audit_log TO pharmacy_support;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['organisation','store','user_store_role','medicine','stock_movement','bill','customer'] LOOP
    EXECUTE format('CREATE POLICY support ON %I FOR SELECT TO pharmacy_support USING (true)', t);
  END LOOP;
END $$;
CREATE POLICY support_log ON audit_log FOR INSERT TO pharmacy_support WITH CHECK (true);
GRANT pharmacy_support TO CURRENT_USER;
GRANT CREATE ON SCHEMA public TO pharmacy_support;
ALTER FUNCTION console_onboarding(uuid) OWNER TO pharmacy_support;
ALTER FUNCTION console_patients(uuid, integer) OWNER TO pharmacy_support;
REVOKE CREATE ON SCHEMA public FROM pharmacy_support;
REVOKE ALL ON FUNCTION console_onboarding(uuid), console_patients(uuid, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION console_onboarding(uuid), console_patients(uuid, integer) TO pharmacy_platform;

-- ---------------------------------------------------------------- monthly partitions
-- Run every month from a scheduler. A partition has no grants of its own: it is reached only through the parent.
CREATE FUNCTION create_partitions(p_from date, p_months integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE m date; n date; part text;
BEGIN
  FOR i IN 0 .. p_months - 1 LOOP
    m := (date_trunc('month', p_from) + make_interval(months => i))::date;
    n := (m + interval '1 month')::date;
    part := 'stock_movement_' || to_char(m, 'YYYY_MM');
    IF to_regclass(part) IS NULL THEN
      EXECUTE format('CREATE TABLE %I PARTITION OF stock_movement FOR VALUES FROM (%L) TO (%L)', part, m, n);
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', part);
    END IF;
    part := 'audit_log_' || to_char(m, 'YYYY_MM');
    IF to_regclass(part) IS NULL THEN
      EXECUTE format('CREATE TABLE %I PARTITION OF audit_log FOR VALUES FROM (%L) TO (%L)', part,
                     m::timestamp AT TIME ZONE 'Asia/Kolkata', n::timestamp AT TIME ZONE 'Asia/Kolkata');
      EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', part);
    END IF;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION create_partitions(date, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION create_partitions(date, integer) TO pharmacy_jobs;

-- A safety net: rows here mean the monthly job did not run.
CREATE TABLE stock_movement_default PARTITION OF stock_movement DEFAULT;
CREATE TABLE audit_log_default      PARTITION OF audit_log DEFAULT;
ALTER TABLE stock_movement_default ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_log_default      ENABLE ROW LEVEL SECURITY;
SELECT create_partitions((app_today() - interval '1 month')::date, 15);

COMMIT;
