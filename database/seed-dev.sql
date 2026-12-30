-- Development only: one owner, one store, the three default roles, the Cashier role and one Owner user (mobile 9800000001) to try sign-in.
-- Run it once, as a superuser, on an empty database.
BEGIN;
WITH org AS (
  INSERT INTO organisation (name, address, state_code, plan_name, store_limit, renewal_date)
  VALUES ('Demo Pharmacy', 'Demo Road', 'MH', 'Starter', 5, '2030-01-01') RETURNING id
), shop AS (
  INSERT INTO store (org_id, name, company_name, code, bill_prefix, address, city, state_code)
  SELECT id, 'Demo Store', 'Demo Pharmacy', next_store_code('MH', 'Pune', 'R'), 'PUN', 'Demo Road', 'Pune', 'MH' FROM org
  RETURNING id, org_id
), setting AS (
  INSERT INTO store_setting (store_id, org_id) SELECT id, org_id FROM shop
), person AS (
  INSERT INTO app_user (org_id, name, mobile) SELECT id, 'Demo Owner', '9800000001' FROM org
  RETURNING id, org_id
), roles AS (
  INSERT INTO role (org_id, name, template, is_system)
  SELECT org.id, r.name, r.template, r.template <> 'custom'
  FROM org, (VALUES ('Owner','owner'), ('Store Administrator','admin'), ('Pharmacist','pharmacist'), ('Cashier','custom'))
    AS r(name, template)
  RETURNING id, org_id, template
), rights AS (
  -- PRD v1.4 section 7. v=view c=create e=edit d=deactivate a=approve x=export.
  INSERT INTO role_permission (org_id, role_id, module, can_view, can_create, can_edit, can_deactivate, can_approve, can_export)
  SELECT roles.org_id, roles.id, g.module,
         g.a LIKE '%v%', g.a LIKE '%c%', g.a LIKE '%e%', g.a LIKE '%d%', g.a LIKE '%a%', g.a LIKE '%x%'
  FROM roles JOIN (VALUES
    ('owner','inventory','vcedx'), ('owner','catalogue','vcedx'), ('owner','purchase','vcedx'), ('owner','billing','vcedax'),
    ('owner','compliance','vx'), ('owner','opd','vcedx'), ('owner','report','vx'), ('owner','users','vced'),
    ('owner','permission','vce'), ('owner','payment','vceda'), ('owner','advance','c'), ('owner','refund','ca'),
    ('admin','payment','vced'), ('admin','advance','c'), ('pharmacist','payment','v'),
    ('custom','inventory','v'), ('custom','catalogue','v'), ('custom','billing','vc'), ('custom','payment','vce'),
    ('admin','inventory','vcex'), ('admin','catalogue','v'), ('admin','purchase','vcex'), ('admin','opd','vcex'),
    ('admin','report','vx'), ('admin','users','vced'), ('admin','permission','vce'),
    ('pharmacist','inventory','vc'), ('pharmacist','catalogue','vce'), ('pharmacist','purchase','vc'),
    ('pharmacist','billing','vcd'), ('pharmacist','compliance','vcax'), ('pharmacist','opd','vce')
  ) AS g(template, module, a) ON g.template = roles.template
)
INSERT INTO user_store_role (org_id, user_id, role_id)
SELECT person.org_id, person.id, roles.id FROM person JOIN roles ON roles.template = 'owner';
COMMIT;
