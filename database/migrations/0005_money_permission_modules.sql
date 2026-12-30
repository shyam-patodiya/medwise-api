-- DEC-45 to DEC-48: three permission modules for money, and a ready-made Cashier custom role.
BEGIN;

ALTER TABLE role_permission
  DROP CONSTRAINT role_permission_module_check,
  ADD CONSTRAINT role_permission_module_check CHECK (module IN
    ('inventory','catalogue','purchase','billing','payment','advance','refund','compliance','opd','report','users','permission'));

INSERT INTO role_permission (org_id, role_id, module, can_view, can_create, can_edit, can_deactivate, can_approve)
SELECT r.org_id, r.id, g.module,
       g.a LIKE '%v%', g.a LIKE '%c%', g.a LIKE '%e%', g.a LIKE '%d%', g.a LIKE '%a%'
FROM role r JOIN (VALUES
  ('owner','payment','vceda'), ('owner','advance','c'), ('owner','refund','ca'),
  ('admin','payment','vced'), ('admin','advance','c'),
  ('pharmacist','payment','v')
) AS g(template, module, a) ON g.template = r.template
WHERE r.is_system;

WITH cashier AS (
  INSERT INTO role (org_id, name, template)
  SELECT o.id, 'Cashier', 'custom' FROM organisation o
  WHERE NOT EXISTS (SELECT 1 FROM role r WHERE r.org_id = o.id AND lower(r.name) = 'cashier')
  RETURNING id, org_id
)
INSERT INTO role_permission (org_id, role_id, module, can_view, can_create, can_edit)
SELECT c.org_id, c.id, g.module, g.a LIKE '%v%', g.a LIKE '%c%', g.a LIKE '%e%'
FROM cashier c CROSS JOIN (VALUES
  ('inventory','v'), ('catalogue','v'), ('billing','vc'), ('payment','vce')
) AS g(module, a);

COMMIT;
