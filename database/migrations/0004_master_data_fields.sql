-- Fields the supplier, doctor, patient and catalogue screens keep, and rules the screens expect.
BEGIN;

ALTER TABLE supplier ADD COLUMN contact_name text, ADD COLUMN city text, ADD COLUMN payment_terms text;
CREATE UNIQUE INDEX supplier_gstin_once ON supplier (org_id, gstin) WHERE gstin IS NOT NULL;

ALTER TABLE doctor ADD COLUMN speciality text, ADD COLUMN phone text;
CREATE UNIQUE INDEX doctor_reg_no_once ON doctor (org_id, lower(registration_no));

-- CUS-03: a patient may know their age and not their date of birth. It is personal data, so it needs consent.
ALTER TABLE customer
  ADD COLUMN age_years integer CHECK (age_years BETWEEN 0 AND 120),
  ADD COLUMN age_on date,
  ADD CONSTRAINT customer_age_pair CHECK (num_nonnulls(age_years, age_on) IN (0, 2)),
  ADD CONSTRAINT customer_age_consent CHECK (age_years IS NULL OR (consent_at IS NOT NULL AND consent_by IS NOT NULL));

CREATE UNIQUE INDEX medicine_once ON medicine
  (org_id, lower(brand_name), lower(coalesce(strength, '')), lower(coalesce(dosage_form, '')));
-- A barcode is a lookup key of a medicine, not a business record, so it may be replaced.
GRANT DELETE ON medicine_barcode TO pharmacy_app;

COMMIT;
