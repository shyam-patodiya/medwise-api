-- PRD v1.3 as updated on 28 December 2026.
--   1. A doctor's days and slots are set for each store (doctor_schedule).
--   2. Prescription details are saved once per bill (prescription).
--   3. An email belongs to one user, so the email code finds one person.
-- Run once, after 0001, as the schema owner (a superuser):
--   psql -v ON_ERROR_STOP=1 -d pharmacy -f database/migrations/0002_doctor_schedule_prescription_email.sql

BEGIN;

-- ---------------------------------------------------------------- 1. doctor schedule, per store
CREATE TABLE doctor_schedule (
  id            uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id        uuid NOT NULL,
  store_id      uuid NOT NULL,
  doctor_id     uuid NOT NULL,
  work_days     smallint[] NOT NULL CHECK (work_days <@ ARRAY[0,1,2,3,4,5,6]::smallint[] AND cardinality(work_days) > 0),   -- 0 is Sunday
  slot_from     time NOT NULL,
  slot_to       time NOT NULL,
  slot_minutes  integer NOT NULL CHECK (slot_minutes BETWEEN 20 AND 30),
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now(),
  created_by    uuid,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  updated_by    uuid,
  row_version   integer NOT NULL DEFAULT 1,
  UNIQUE (store_id, doctor_id),
  FOREIGN KEY (org_id, store_id)  REFERENCES store (org_id, id),
  FOREIGN KEY (org_id, doctor_id) REFERENCES doctor (org_id, id),
  CHECK (slot_to > slot_from)
);

-- Until now a doctor's hours applied at every store of the owner, so each store gets a copy.
INSERT INTO doctor_schedule (org_id, store_id, doctor_id, work_days, slot_from, slot_to, slot_minutes, created_by, updated_by)
SELECT d.org_id, s.id, d.id, d.work_days, d.slot_from, d.slot_to, d.slot_minutes, d.created_by, d.updated_by
FROM doctor d JOIN store s ON s.org_id = d.org_id
WHERE d.work_days IS NOT NULL;

CREATE OR REPLACE FUNCTION check_appointment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE d doctor_schedule; v_minutes integer; v_moved boolean := true;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'booked' THEN RAISE EXCEPTION 'A new appointment starts as booked'; END IF;
  ELSE
    v_moved := (NEW.store_id, NEW.doctor_id, NEW.appt_date, NEW.slot_time)
               IS DISTINCT FROM (OLD.store_id, OLD.doctor_id, OLD.appt_date, OLD.slot_time);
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

  SELECT s.* INTO d FROM doctor_schedule s JOIN doctor doc ON doc.id = s.doctor_id
  WHERE s.store_id = NEW.store_id AND s.doctor_id = NEW.doctor_id AND s.is_active AND doc.is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'This doctor has no bookable slots'; END IF;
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

ALTER TABLE doctor DROP COLUMN work_days, DROP COLUMN slot_from, DROP COLUMN slot_to, DROP COLUMN slot_minutes;

CREATE TRIGGER doctor_schedule_stamp BEFORE INSERT OR UPDATE ON doctor_schedule FOR EACH ROW EXECUTE FUNCTION stamp_row();

-- ---------------------------------------------------------------- 2. one prescription per bill
CREATE TABLE prescription (
  id                 uuid PRIMARY KEY DEFAULT uuid_v7(),
  org_id             uuid NOT NULL,
  store_id           uuid NOT NULL,
  bill_id            uuid NOT NULL UNIQUE,
  doctor_id          uuid NOT NULL,
  doctor_reg_no      text NOT NULL,
  prescription_date  date NOT NULL CHECK (prescription_date <= app_today()),
  photo_url          text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (org_id, store_id, id),
  FOREIGN KEY (org_id, store_id, bill_id) REFERENCES bill (org_id, store_id, id),
  FOREIGN KEY (org_id, doctor_id)         REFERENCES doctor (org_id, id)
);
CREATE STATISTICS prescription_org_store (dependencies) ON org_id, store_id FROM prescription;

-- Move saved prescription details up to the bill. Stop if one bill holds two different sets.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM prescription_line p JOIN bill_line l ON l.id = p.bill_line_id
             GROUP BY l.bill_id
             HAVING count(DISTINCT (p.doctor_id, p.doctor_reg_no, p.prescription_date, p.photo_url)) > 1) THEN
    RAISE EXCEPTION 'A bill has lines with different prescription details. Fix them by hand before this migration.';
  END IF;
END $$;

INSERT INTO prescription (org_id, store_id, bill_id, doctor_id, doctor_reg_no, prescription_date, photo_url, created_at)
SELECT DISTINCT ON (l.bill_id) p.org_id, p.store_id, l.bill_id, p.doctor_id, p.doctor_reg_no, p.prescription_date, p.photo_url, p.approved_at
FROM prescription_line p JOIN bill_line l ON l.id = p.bill_line_id
ORDER BY l.bill_id, p.approved_at;

ALTER TABLE prescription_line ADD COLUMN prescription_id uuid;
ALTER TABLE prescription_line DISABLE TRIGGER prescription_line_append_only;
UPDATE prescription_line p SET prescription_id = r.id
FROM bill_line l JOIN prescription r ON r.bill_id = l.bill_id
WHERE l.id = p.bill_line_id;
ALTER TABLE prescription_line ENABLE TRIGGER prescription_line_append_only;

ALTER TABLE prescription_line
  ALTER COLUMN prescription_id SET NOT NULL,
  ADD FOREIGN KEY (org_id, store_id, prescription_id) REFERENCES prescription (org_id, store_id, id),
  DROP COLUMN doctor_id, DROP COLUMN doctor_reg_no, DROP COLUMN prescription_date, DROP COLUMN photo_url;
CREATE INDEX ON prescription_line (prescription_id);

CREATE FUNCTION check_prescription_bill() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM bill_line l JOIN prescription p ON p.bill_id = l.bill_id
                 WHERE l.id = NEW.bill_line_id AND p.id = NEW.prescription_id) THEN
    RAISE EXCEPTION 'The prescription belongs to another bill';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER prescription_same_bill BEFORE INSERT ON prescription_line FOR EACH ROW EXECUTE FUNCTION check_prescription_bill();
CREATE TRIGGER prescription_append_only BEFORE UPDATE OR DELETE ON prescription FOR EACH ROW EXECUTE FUNCTION refuse_change();

-- ---------------------------------------------------------------- 3. one user per email
-- Fails if two users already share an email; change one of them first.
CREATE UNIQUE INDEX app_user_email_once ON app_user (lower(email)) WHERE email IS NOT NULL;

-- ---------------------------------------------------------------- access and tenant isolation
GRANT SELECT, INSERT, UPDATE ON doctor_schedule TO pharmacy_app;
GRANT SELECT, INSERT ON prescription TO pharmacy_app;
GRANT SELECT ON prescription TO pharmacy_portal;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['doctor_schedule','prescription'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant ON %I TO pharmacy_app USING (org_id = (SELECT app_org_id())) WITH CHECK (org_id = (SELECT app_org_id()))', t);
    EXECUTE format('CREATE POLICY store_scope ON %I AS RESTRICTIVE TO pharmacy_app USING (store_id = ANY ((SELECT app_store_ids())::uuid[])) WITH CHECK (store_id = ANY ((SELECT app_store_ids())::uuid[]))', t);
  END LOOP;
END $$;
CREATE POLICY portal ON prescription FOR SELECT TO pharmacy_portal USING (bill_id IN (SELECT id FROM bill));

COMMIT;
