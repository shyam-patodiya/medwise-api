-- Checks the schema's rules. Use a throwaway database only, never the real one: this leaves test rows behind.
--   createdb pharmacy_test, load every file in migrations/ in order, then:  psql -d pharmacy_test -f database/test.sql
\set QUIET on
\set ON_ERROR_STOP off
\pset tuples_only on
CREATE TABLE t_result (name text, ok boolean);
GRANT INSERT ON t_result TO pharmacy_app, pharmacy_auth, pharmacy_platform, pharmacy_jobs, pharmacy_portal;

-- expect(name, sql, fragment): the statement must fail with a message containing fragment
CREATE FUNCTION expect(p_name text, p_sql text, p_like text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
    SET CONSTRAINTS ALL IMMEDIATE;
    INSERT INTO t_result VALUES (p_name, false);
    RAISE EXCEPTION 'undo';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> 'undo' THEN INSERT INTO t_result VALUES (p_name, SQLERRM ILIKE '%' || p_like || '%'); END IF;
  END;
  SET CONSTRAINTS ALL DEFERRED;
END $$;

-- Two owners, created through the console role
SET ROLE pharmacy_platform;
INSERT INTO organisation (id,name,address,state_code,plan_name,store_limit,renewal_date) VALUES
 ('a0000000-0000-0000-0000-000000000001','Owner A','Mumbai','MH','Starter',1,'2027-12-31'),
 ('b0000000-0000-0000-0000-000000000001','Owner B','Pune','MH','Starter',1,'2027-12-31');
INSERT INTO store (id,org_id,name,company_name,code,bill_prefix,address,city,state_code,drug_licence_no) VALUES
 ('a0000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-000000000001','A Andheri','A Co','MH-MUM-R-901','AND','x','Mumbai','MH','DL-1'),
 ('b0000000-0000-0000-0000-000000000002','b0000000-0000-0000-0000-000000000001','B Kothrud','B Co','MH-PUN-R-901','KOT','x','Pune','MH','DL-2');
INSERT INTO store_setting (store_id,org_id) SELECT id, org_id FROM store;
INSERT INTO app_user (id,org_id,name,mobile,pharmacist_licence_no) VALUES
 ('a0000000-0000-0000-0000-000000000003','a0000000-0000-0000-0000-000000000001','Pharmacist A','9820000001','LIC-1'),
 ('b0000000-0000-0000-0000-000000000003','b0000000-0000-0000-0000-000000000001','User B','9820000002',NULL);
SELECT expect('store limit is enforced', $q$INSERT INTO store (org_id,name,company_name,code,bill_prefix,address,city,state_code) VALUES ('a0000000-0000-0000-0000-000000000001','x','x','MH-MUM-R-902','ZZZ','x','x','MH')$q$, 'Store limit');
SELECT expect('console cannot read customers', 'SELECT * FROM customer', 'permission denied');
RESET ROLE;

SET ROLE pharmacy_app;
SET app.org_id = 'b0000000-0000-0000-0000-000000000001';
SET app.user_id = 'b0000000-0000-0000-0000-000000000003';
SET app.store_ids = '{b0000000-0000-0000-0000-000000000002}';
INSERT INTO customer (org_id,phone) VALUES ('b0000000-0000-0000-0000-000000000001','9000000009');
INSERT INTO medicine (id,org_id,brand_name,generic_name,dosage_form,pack_label,units_per_pack,unit_name,manufacturer,hsn_code,gst_rate,schedule,default_mrp_paise) VALUES
 ('b0000000-0000-0000-0000-000000000010','b0000000-0000-0000-0000-000000000001','B Med','g','Tablet','Strip',10,'tablet','m','3004',5,'OTC',1000);

SET app.org_id = 'a0000000-0000-0000-0000-000000000001';
SET app.user_id = 'a0000000-0000-0000-0000-000000000003';
SET app.store_ids = '{a0000000-0000-0000-0000-000000000002}';
INSERT INTO medicine (id,org_id,brand_name,generic_name,dosage_form,pack_label,units_per_pack,unit_name,manufacturer,hsn_code,gst_rate,schedule,default_mrp_paise) VALUES
 ('a0000000-0000-0000-0000-000000000010','a0000000-0000-0000-0000-000000000001','Dolo 650','Paracetamol','Tablet','Strip of 15',15,'tablet','Micro Labs','3004',5,'OTC',3150),
 ('a0000000-0000-0000-0000-000000000011','a0000000-0000-0000-0000-000000000001','Taxim-O 200','Cefixime','Tablet','Strip of 10',10,'tablet','Alkem','3004',5,'H1',10980),
 ('a0000000-0000-0000-0000-000000000012','a0000000-0000-0000-0000-000000000001','Aneket 50','Ketamine','Injection','Vial',1,'vial','Neon','3004',5,'X',6800);
INSERT INTO doctor (id,org_id,name,registration_no) VALUES ('a0000000-0000-0000-0000-000000000020','a0000000-0000-0000-0000-000000000001','Dr. K','MMC-1');
INSERT INTO batch (id,org_id,store_id,medicine_id,batch_no,expiry_date,cost_paise,mrp_paise)
SELECT v.id::uuid,'a0000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-000000000002',v.med::uuid,v.no,v.exp::date,100,v.mrp FROM (VALUES
 ('a0000000-0000-0000-0000-000000000030','a0000000-0000-0000-0000-000000000010','D1','2030-01-31',3150),
 ('a0000000-0000-0000-0000-000000000031','a0000000-0000-0000-0000-000000000011','T1','2030-01-31',10980),
 ('a0000000-0000-0000-0000-000000000032','a0000000-0000-0000-0000-000000000012','K1','2030-01-31',6800),
 ('a0000000-0000-0000-0000-000000000033','a0000000-0000-0000-0000-000000000010','OLD','2020-01-31',3150)) v(id,med,no,exp,mrp);
INSERT INTO stock_movement (org_id,store_id,batch_id,movement_type,qty_units,created_by)
SELECT org_id, store_id, id, 'opening', 30, 'a0000000-0000-0000-0000-000000000003' FROM batch;

-- A helper that saves a one-line, 10-unit bill the way the API would
CREATE FUNCTION pg_temp.sell(p_batch uuid, p_req uuid, p_rx boolean, p_paid bigint DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE o uuid := app_org_id(); s uuid := 'a0000000-0000-0000-0000-000000000002'; u uuid := 'a0000000-0000-0000-0000-000000000003';
        b uuid := gen_random_uuid(); l uuid := gen_random_uuid(); bt batch; m medicine; no text; net bigint; tax bigint; gst bigint;
BEGIN
  SELECT * INTO bt FROM batch WHERE id = p_batch;  SELECT * INTO m FROM medicine WHERE id = bt.medicine_id;
  net := bt.mrp_paise * 10 / m.units_per_pack;  tax := round(net * 100 / 105.0);  gst := net - tax;
  no := 'AND/' || fin_year(app_today()) || '/' || lpad(next_document_no(s,'bill')::text, 6, '0');
  INSERT INTO bill (id,org_id,store_id,bill_no,request_id,billed_by,gross_paise,taxable_paise,cgst_paise,sgst_paise,net_paise)
  VALUES (b,o,s,no,p_req,u,net,tax,gst/2,gst-gst/2,net);
  INSERT INTO bill_line (id,org_id,store_id,bill_id,line_no,medicine_id,batch_id,medicine_name,batch_no,expiry_date,hsn_code,schedule,qty_units,units_per_pack,mrp_pack_paise,gst_rate,gross_paise,taxable_paise,cgst_paise,sgst_paise,net_paise)
  VALUES (l,o,s,b,1,m.id,p_batch,m.brand_name,'',app_today(),m.hsn_code,'OTC',10,m.units_per_pack,bt.mrp_paise,m.gst_rate,net,tax,gst/2,gst-gst/2,net);
  IF p_rx THEN
    INSERT INTO prescription (org_id,store_id,bill_id,doctor_id,doctor_reg_no,prescription_date)
    VALUES (o,s,b,'a0000000-0000-0000-0000-000000000020','MMC-1',app_today());
    INSERT INTO prescription_line (org_id,store_id,bill_line_id,prescription_id,approved_by)
    SELECT o,s,l,id,u FROM prescription WHERE bill_id = b;
    INSERT INTO h1_register (org_id,store_id,bill_line_id,bill_no,patient_name,patient_address,doctor_name,doctor_reg_no,medicine_name,batch_no,qty_units,pharmacist_id,pharmacist_name)
    VALUES (o,s,l,no,'P','Addr','Dr. K','MMC-1',m.brand_name,bt.batch_no,10,u,'Pharmacist A');
  END IF;
  INSERT INTO payment (org_id,store_id,bill_id,mode,amount_paise) VALUES (o,s,b,'cash',coalesce(p_paid,net));
  INSERT INTO stock_movement (org_id,store_id,batch_id,movement_type,qty_units,bill_line_id,created_by) VALUES (o,s,p_batch,'sale',-10,l,u);
END $$;

BEGIN; SELECT pg_temp.sell('a0000000-0000-0000-0000-000000000030','c0000000-0000-0000-0000-000000000001',false); COMMIT;
BEGIN; SELECT pg_temp.sell('a0000000-0000-0000-0000-000000000031','c0000000-0000-0000-0000-000000000002',true); COMMIT;

INSERT INTO t_result SELECT 'OTC and H1 bills save', count(*) = 2 FROM bill;
INSERT INTO t_result SELECT 'bill numbers are consecutive', array_agg(right(bill_no,1) ORDER BY bill_no) = ARRAY['1','2'] FROM bill;
INSERT INTO t_result SELECT 'stock is reduced by the sale', qty_units = 20 FROM stock_balance WHERE batch_id = 'a0000000-0000-0000-0000-000000000030';
INSERT INTO t_result SELECT 'owner A sees no customer of owner B', count(*) = 0 FROM customer;
INSERT INTO t_result SELECT 'views keep row-level security', count(DISTINCT org_id) = 1 FROM v_stock_on_hand;
SELECT expect('cannot write a row for another owner', $q$INSERT INTO customer (org_id,phone) VALUES ('b0000000-0000-0000-0000-000000000001','9000000001')$q$, 'row-level security');
SELECT expect('cannot point at another owner''s medicine', $q$INSERT INTO medicine_barcode (org_id,barcode,medicine_id) VALUES ('a0000000-0000-0000-0000-000000000001','1','b0000000-0000-0000-0000-000000000010')$q$, 'foreign key');
SELECT expect('Schedule X is blocked', $q$SELECT pg_temp.sell('a0000000-0000-0000-0000-000000000032', gen_random_uuid(), false)$q$, 'cannot be billed');
SELECT expect('expired batch is blocked', $q$SELECT pg_temp.sell('a0000000-0000-0000-0000-000000000033', gen_random_uuid(), false)$q$, 'expired');
SELECT expect('H1 without approval is blocked', $q$SELECT pg_temp.sell('a0000000-0000-0000-0000-000000000031', gen_random_uuid(), false)$q$, 'pharmacist approval');
SELECT expect('wrong payment total is blocked', $q$SELECT pg_temp.sell('a0000000-0000-0000-0000-000000000030', gen_random_uuid(), false, 1)$q$, 'add up');
SELECT expect('repeated save makes no second bill', $q$SELECT pg_temp.sell('a0000000-0000-0000-0000-000000000030','c0000000-0000-0000-0000-000000000001',false)$q$, 'duplicate key');
SELECT expect('overselling is blocked', $q$INSERT INTO stock_movement (org_id,store_id,batch_id,movement_type,qty_units,created_by) VALUES ('a0000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-000000000030','sale',-999,'a0000000-0000-0000-0000-000000000003')$q$, 'Not enough stock');
SELECT expect('saved bill cannot be edited', 'UPDATE bill SET net_paise = 1', 'only be cancelled');
SELECT expect('bill cannot be deleted', 'DELETE FROM bill', 'permission denied');
SELECT expect('audit log cannot be changed', $q$UPDATE audit_log SET action = 'x'$q$, 'permission denied');
SELECT expect('name without consent is refused', $q$INSERT INTO customer (org_id,phone,name) VALUES ('a0000000-0000-0000-0000-000000000001','9000000002','N')$q$, 'check constraint');
SELECT expect('stock total cannot be edited', 'UPDATE stock_balance SET qty_units = 999', 'only through stock_movement');
SELECT expect('no line can be added to a saved bill', $q$INSERT INTO payment (org_id,store_id,bill_id,mode,amount_paise) SELECT org_id,store_id,id,'cash',5 FROM bill LIMIT 1$q$, 'add up');
SELECT expect('store cannot change its own status', $q$UPDATE store SET status = 'active'$q$, 'permission denied');
SELECT expect('cannot return more than sold', $q$WITH c AS (INSERT INTO credit_note (org_id,store_id,credit_note_no,bill_id,reason,refund_mode,total_paise,inspected_by,created_by) SELECT org_id,store_id,'CN/1',id,'r','cash',1,billed_by,billed_by FROM bill LIMIT 1 RETURNING *) INSERT INTO credit_note_line (org_id,store_id,credit_note_id,bill_line_id,qty_units,amount_paise,outcome) SELECT c.org_id,c.store_id,c.id,l.id,11,1,'accept' FROM c JOIN bill_line l ON l.bill_id = c.bill_id$q$, 'more than was sold');
INSERT INTO t_result SELECT 'failed bills left no gap', next_document_no('a0000000-0000-0000-0000-000000000002','bill') = 3;
UPDATE bill SET status='cancelled', cancel_reason='r', cancelled_at=now(), cancelled_by='a0000000-0000-0000-0000-000000000003' WHERE request_id='c0000000-0000-0000-0000-000000000001';
INSERT INTO t_result SELECT 'a saved bill can be cancelled', count(*) = 1 FROM bill WHERE status = 'cancelled';
SELECT expect('a batch cannot be changed', 'UPDATE batch SET mrp_paise = 1', 'permission denied');
SELECT expect('a partition cannot be read directly', 'SELECT * FROM stock_movement_default', 'permission denied');
UPDATE medicine SET remarks = 'x' WHERE id = 'a0000000-0000-0000-0000-000000000010';
INSERT INTO t_result SELECT 'editor and row version are recorded', row_version = 2 AND updated_by = app_user_id() FROM medicine WHERE id = 'a0000000-0000-0000-0000-000000000010';
INSERT INTO t_result SELECT 'search finds the medicine', count(*) = 1 FROM search_medicines('dol');
INSERT INTO t_result SELECT 'search never returns another owner', count(*) = 0 FROM search_medicines('B Med');

-- ------------------------------------------------------------ version 3
-- One bill for any item. p_batch NULL = a lab test or consultation.
CREATE FUNCTION pg_temp.sell3(p_med uuid, p_batch uuid, p_qty integer, p_age integer DEFAULT NULL, p_customer uuid DEFAULT NULL, p_appt uuid DEFAULT NULL, p_bill uuid DEFAULT gen_random_uuid())
RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE o uuid := app_org_id(); s uuid := 'a0000000-0000-0000-0000-000000000002'; u uuid := app_user_id(); l uuid := gen_random_uuid(); m medicine; mrp bigint; net bigint;
BEGIN
  SELECT * INTO m FROM medicine WHERE id = p_med;
  SELECT coalesce((SELECT mrp_paise FROM batch WHERE id = p_batch), m.default_mrp_paise) INTO mrp;
  net := mrp * p_qty / m.units_per_pack;
  INSERT INTO bill (id,org_id,store_id,bill_no,request_id,customer_id,appointment_id,buyer_age_years,billed_by,gross_paise,taxable_paise,cgst_paise,sgst_paise,net_paise)
  VALUES (p_bill,o,s,'AND/T/'||next_document_no(s,'bill'),gen_random_uuid(),p_customer,p_appt,p_age,u,net,net,0,0,net);
  INSERT INTO bill_line (id,org_id,store_id,bill_id,line_no,medicine_id,batch_id,medicine_name,hsn_code,schedule,qty_units,units_per_pack,mrp_pack_paise,gst_rate,gross_paise,taxable_paise,cgst_paise,sgst_paise,net_paise,item_type)
  VALUES (l,o,s,p_bill,1,m.id,p_batch,m.brand_name,m.hsn_code,'OTC',p_qty,m.units_per_pack,mrp,0,net,net,0,0,net,m.item_type);
  INSERT INTO payment (org_id,store_id,bill_id,mode,amount_paise) VALUES (o,s,p_bill,'cash',net);
  IF p_batch IS NOT NULL THEN
    INSERT INTO stock_movement (org_id,store_id,batch_id,movement_type,qty_units,bill_line_id,created_by) VALUES (o,s,p_batch,'sale',-p_qty,l,u);
  END IF;
  RETURN l;
END $$;
-- A one-line return. p_back = units put back in stock, p_held = units in quarantine.
CREATE FUNCTION pg_temp.give_back(p_line uuid, p_qty integer, p_outcome text, p_back integer, p_held integer, p_inspector uuid DEFAULT 'a0000000-0000-0000-0000-000000000003')
RETURNS void LANGUAGE plpgsql AS $$
DECLARE l bill_line; c uuid := gen_random_uuid(); cl uuid := gen_random_uuid(); u uuid := app_user_id();
BEGIN
  SELECT * INTO l FROM bill_line WHERE id = p_line;
  INSERT INTO credit_note (id,org_id,store_id,credit_note_no,bill_id,reason,refund_mode,total_paise,inspected_by,created_by) VALUES (c,l.org_id,l.store_id,'CN/'||c,l.bill_id,'r','cash',1,p_inspector,u);
  INSERT INTO credit_note_line (id,org_id,store_id,credit_note_id,bill_line_id,qty_units,amount_paise,outcome) VALUES (cl,l.org_id,l.store_id,c,p_line,p_qty,1,p_outcome);
  IF p_back > 0 THEN INSERT INTO stock_movement (org_id,store_id,batch_id,movement_type,qty_units,credit_note_line_id,created_by) VALUES (l.org_id,l.store_id,l.batch_id,'return',p_back,cl,u); END IF;
  IF p_held > 0 THEN INSERT INTO quarantine_stock (org_id,store_id,batch_id,credit_note_line_id,qty_units,created_by) VALUES (l.org_id,l.store_id,l.batch_id,cl,p_held,u); END IF;
END $$;
-- The next date that falls on the doctor's working day (Monday)
CREATE FUNCTION pg_temp.monday() RETURNS date LANGUAGE sql AS $$ SELECT app_today() + 7 - (extract(isodow FROM app_today())::int - 1) $$;

INSERT INTO doctor_schedule (org_id,store_id,doctor_id,work_days,slot_from,slot_to,slot_minutes)
VALUES (app_org_id(),'a0000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-000000000020','{1}','10:00','12:00',30);
INSERT INTO app_user (id,org_id,name,mobile) VALUES ('a0000000-0000-0000-0000-000000000004','a0000000-0000-0000-0000-000000000001','No licence','9820000009');
INSERT INTO medicine (id,org_id,item_type,brand_name,doctor_id,hsn_code,gst_rate,schedule,default_mrp_paise) VALUES
 ('a0000000-0000-0000-0000-000000000013','a0000000-0000-0000-0000-000000000001','lab','CBC',NULL,'9993',0,'OTC',30000),
 ('a0000000-0000-0000-0000-000000000014','a0000000-0000-0000-0000-000000000001','consult','Dr. K visit','a0000000-0000-0000-0000-000000000020','9993',0,'OTC',50000);
INSERT INTO medicine (id,org_id,item_type,brand_name,generic_name,dosage_form,pack_label,units_per_pack,unit_name,manufacturer,hsn_code,gst_rate,schedule,default_mrp_paise,loose_sale,min_age,low_mode,low_value,target_units) VALUES
 ('a0000000-0000-0000-0000-000000000015','a0000000-0000-0000-0000-000000000001','other','Nicotine gum','g','Gum','Box of 10',10,'piece','m','2404',18,'OTC',10000,'no',18,'pct',25,90);
INSERT INTO batch (id,org_id,store_id,medicine_id,batch_no,expiry_date,cost_paise,mrp_paise) VALUES
 ('a0000000-0000-0000-0000-000000000035','a0000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-000000000015','G1','2030-01-31',100,10000);
INSERT INTO stock_movement (org_id,store_id,batch_id,movement_type,qty_units,created_by) VALUES ('a0000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-000000000035','opening',100,app_user_id());
INSERT INTO customer (id,org_id,phone,name,consent_at,consent_by) VALUES
 ('a0000000-0000-0000-0000-000000000040','a0000000-0000-0000-0000-000000000001','9000000040','Patient',now(),app_user_id());
INSERT INTO customer (id,org_id,phone) VALUES ('a0000000-0000-0000-0000-000000000041','a0000000-0000-0000-0000-000000000001','9000000041');

INSERT INTO t_result SELECT 'low level in percent is worked out', low_level_units = 23 FROM medicine WHERE id = 'a0000000-0000-0000-0000-000000000015';
SELECT expect('a consultation needs a doctor', $q$INSERT INTO medicine (org_id,item_type,brand_name,hsn_code,gst_rate,schedule,default_mrp_paise) VALUES (app_org_id(),'consult','x','1',0,'OTC',1)$q$, 'check constraint');
SELECT expect('a medicine needs its pack details', $q$INSERT INTO medicine (org_id,brand_name,hsn_code,gst_rate,schedule,default_mrp_paise) VALUES (app_org_id(),'x','1',0,'OTC',1)$q$, 'check constraint');
SELECT expect('a lab test has no batch', $q$INSERT INTO batch (org_id,store_id,medicine_id,batch_no,expiry_date,cost_paise,mrp_paise) VALUES (app_org_id(),'a0000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-000000000013','x','2030-01-31',1,1)$q$, 'has no batch');
SELECT expect('no age confirmed is refused', $q$SELECT pg_temp.sell3('a0000000-0000-0000-0000-000000000015','a0000000-0000-0000-0000-000000000035',10)$q$, 'confirm the age');
SELECT expect('an under-age buyer is refused', $q$SELECT pg_temp.sell3('a0000000-0000-0000-0000-000000000015','a0000000-0000-0000-0000-000000000035',10,17)$q$, 'age limit');
SELECT expect('loose sale of a full-pack item is refused', $q$SELECT pg_temp.sell3('a0000000-0000-0000-0000-000000000015','a0000000-0000-0000-0000-000000000035',5,30)$q$, 'full packs');
CREATE TEMP TABLE t_line (name text, id uuid);
INSERT INTO t_line SELECT 'gum', pg_temp.sell3('a0000000-0000-0000-0000-000000000015','a0000000-0000-0000-0000-000000000035',20,30);
INSERT INTO t_line SELECT 'lab', pg_temp.sell3('a0000000-0000-0000-0000-000000000013',NULL,1);
INSERT INTO t_result SELECT 'a lab test bills without stock', batch_id IS NULL AND item_type = 'lab' FROM bill_line WHERE id = (SELECT id FROM t_line WHERE name = 'lab');

SELECT expect('a lab test cannot be returned', $q$SELECT pg_temp.give_back((SELECT id FROM t_line WHERE name='lab'),1,'accept',0,0)$q$, 'cannot be returned');
SELECT expect('an unlicensed inspector is refused', $q$SELECT pg_temp.give_back((SELECT id FROM t_line WHERE name='gum'),2,'accept',2,0,'a0000000-0000-0000-0000-000000000004')$q$, 'licence number');
SELECT expect('accepted goods must return to stock', $q$SELECT pg_temp.give_back((SELECT id FROM t_line WHERE name='gum'),2,'accept',0,0)$q$, 'go back to their batch');
SELECT expect('rejected goods cannot return to stock', $q$SELECT pg_temp.give_back((SELECT id FROM t_line WHERE name='gum'),2,'reject',2,0)$q$, 'quarantine');
BEGIN; SELECT pg_temp.give_back((SELECT id FROM t_line WHERE name='gum'),2,'accept',2,0); COMMIT;
BEGIN; SELECT pg_temp.give_back((SELECT id FROM t_line WHERE name='gum'),3,'reject',0,3); COMMIT;
INSERT INTO t_result SELECT 'only accepted units are back in stock', qty_units = 82 FROM stock_balance WHERE batch_id = 'a0000000-0000-0000-0000-000000000035';
INSERT INTO t_result SELECT 'rejected units are in quarantine', sum(qty_units) = 3 FROM quarantine_stock;
SELECT expect('a bill with a return cannot be cancelled', $q$UPDATE bill SET status='cancelled',cancel_reason='r',cancelled_at=now(),cancelled_by=app_user_id() WHERE id=(SELECT bill_id FROM bill_line WHERE id=(SELECT id FROM t_line WHERE name='gum'))$q$, 'with a return');
UPDATE organisation SET returns_enabled = false;
SELECT expect('returns can be switched off', $q$SELECT pg_temp.give_back((SELECT id FROM t_line WHERE name='gum'),1,'accept',1,0)$q$, 'switched off');
SELECT expect('cancellations are switched off too', $q$UPDATE bill SET status='cancelled',cancel_reason='r',cancelled_at=now(),cancelled_by=app_user_id() WHERE id=(SELECT bill_id FROM bill_line WHERE id=(SELECT id FROM t_line WHERE name='lab'))$q$, 'switched off');
UPDATE organisation SET returns_enabled = true;

-- Reversals. The gum batch: opening +100, sale -20, return +2.
CREATE FUNCTION pg_temp.undo(p_type text) RETURNS void LANGUAGE sql AS $$
  INSERT INTO stock_movement (org_id,store_id,batch_id,movement_type,qty_units,reason,reverses_movement_id,created_by)
  SELECT org_id,store_id,batch_id,'reversal',1,'typing mistake',id,app_user_id() FROM stock_movement WHERE batch_id='a0000000-0000-0000-0000-000000000035' AND movement_type=p_type LIMIT 1 $$;
INSERT INTO stock_movement (org_id,store_id,batch_id,movement_type,qty_units,reason,business_date,created_by) VALUES (app_org_id(),'a0000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-000000000035','adjustment',7,'difference',app_today()-1,app_user_id());
SELECT expect('a sale cannot be reversed', $q$SELECT pg_temp.undo('sale')$q$, 'can be reversed');
SELECT expect('a reversal cannot leave stock below zero', $q$SELECT pg_temp.undo('opening')$q$, 'below zero');
SELECT pg_temp.undo('adjustment');
INSERT INTO t_result SELECT 'a reversal takes the original date and amount', qty_units = -7 AND business_date = app_today()-1 FROM stock_movement WHERE movement_type = 'reversal';
SELECT expect('an entry is reversed only once', $q$SELECT pg_temp.undo('adjustment')$q$, 'already reversed');

-- OPD
CREATE FUNCTION pg_temp.book(p_id uuid, p_day date, p_time time) RETURNS void LANGUAGE sql AS $$
  INSERT INTO appointment (id,org_id,store_id,doctor_id,customer_id,appt_date,slot_time,booked_by)
  VALUES (p_id,app_org_id(),'a0000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-000000000020','a0000000-0000-0000-0000-000000000040',p_day,p_time,app_user_id()) $$;
SELECT pg_temp.book('a0000000-0000-0000-0000-000000000050', pg_temp.monday(), '11:30');
INSERT INTO t_result SELECT 'the slot number is set', slot_no = 4 FROM appointment;
SELECT expect('a slot cannot be booked twice', $q$SELECT pg_temp.book(gen_random_uuid(), pg_temp.monday(), '11:30')$q$, 'duplicate key');
SELECT expect('a time outside the hours is refused', $q$SELECT pg_temp.book(gen_random_uuid(), pg_temp.monday(), '12:00')$q$, 'slots');
SELECT expect('a time between slots is refused', $q$SELECT pg_temp.book(gen_random_uuid(), pg_temp.monday(), '10:10')$q$, 'slots');
SELECT expect('a day off is refused', $q$SELECT pg_temp.book(gen_random_uuid(), pg_temp.monday()+1, '10:00')$q$, 'slots');
SELECT expect('a past date is refused', $q$SELECT pg_temp.book(gen_random_uuid(), pg_temp.monday()-14, '10:00')$q$, 'in the past');
SELECT expect('an appointment is not closed by hand', $q$UPDATE appointment SET status='billed'$q$, 'Only a saved');
SELECT expect('an OPD bill for another patient is refused', $q$SELECT pg_temp.sell3('a0000000-0000-0000-0000-000000000014',NULL,1,NULL,'a0000000-0000-0000-0000-000000000041','a0000000-0000-0000-0000-000000000050')$q$, 'same patient');
SELECT pg_temp.sell3('a0000000-0000-0000-0000-000000000014',NULL,1,NULL,'a0000000-0000-0000-0000-000000000040','a0000000-0000-0000-0000-000000000050','a0000000-0000-0000-0000-000000000060');
INSERT INTO t_result SELECT 'the OPD bill closes the appointment', status = 'billed' FROM appointment;
SELECT expect('an appointment is billed once', $q$SELECT pg_temp.sell3('a0000000-0000-0000-0000-000000000014',NULL,1,NULL,'a0000000-0000-0000-0000-000000000040','a0000000-0000-0000-0000-000000000050')$q$, 'booked appointment');
SELECT expect('a billed appointment cannot be cancelled', $q$UPDATE appointment SET status='cancelled',cancel_reason='r'$q$, 'cancel its bill');
UPDATE bill SET status='cancelled',cancel_reason='r',cancelled_at=now(),cancelled_by=app_user_id() WHERE id='a0000000-0000-0000-0000-000000000060';
INSERT INTO t_result SELECT 'cancelling the OPD bill opens it again', status = 'booked' FROM appointment;
SELECT pg_temp.sell3('a0000000-0000-0000-0000-000000000014',NULL,1,NULL,'a0000000-0000-0000-0000-000000000040');
SELECT pg_temp.sell3('a0000000-0000-0000-0000-000000000013',NULL,1,NULL,'a0000000-0000-0000-0000-000000000041');

-- Migration 0002
SELECT expect('a prescription is saved once per bill', $q$INSERT INTO prescription (org_id,store_id,bill_id,doctor_id,doctor_reg_no,prescription_date) SELECT org_id,store_id,bill_id,doctor_id,doctor_reg_no,prescription_date FROM prescription LIMIT 1$q$, 'duplicate key');
SELECT expect('a prescription cannot be changed', $q$UPDATE prescription SET doctor_reg_no = 'x'$q$, 'permission denied');
SELECT expect('a line cannot use another bill''s prescription', $q$INSERT INTO prescription_line (org_id,store_id,bill_line_id,prescription_id,approved_by) SELECT l.org_id,l.store_id,l.id,p.id,app_user_id() FROM bill_line l JOIN prescription p ON p.bill_id <> l.bill_id LIMIT 1$q$, 'another bill');
SELECT expect('an email belongs to one user', $q$INSERT INTO app_user (org_id,name,mobile,email) VALUES (app_org_id(),'x','9820000091','a@x.in'),(app_org_id(),'y','9820000092','A@X.IN')$q$, 'contact_reservation_pkey');

-- Account, stores and dashboard
INSERT INTO t_result SELECT 'store IDs run in order', next_store_code('MH','Pune','R') = 'MH-PUN-R-001' AND next_store_code('MH','Pune','R') = 'MH-PUN-R-002';
SELECT expect('the Owner cannot add stores above the plan', $q$INSERT INTO store (org_id,name,company_name,code,bill_prefix,address,city,state_code) VALUES (app_org_id(),'x','x',next_store_code('MH','Pune','R'),'ZZZ','x','x','MH')$q$, 'Store limit');
SELECT expect('the Owner cannot change the plan', 'UPDATE organisation SET store_limit = 99', 'permission denied');
SELECT expect('the store ID series cannot be edited', 'UPDATE store_code_series SET last_no = 0', 'permission denied');
SELECT expect('staff cannot read a portal password', 'SELECT password_hash FROM portal_account', 'permission denied');
INSERT INTO dashboard_layout (user_id,org_id,layout) VALUES (app_user_id(),app_org_id(),'[]');
SET app.user_id = 'a0000000-0000-0000-0000-000000000004';
INSERT INTO t_result SELECT 'a dashboard is private to its person', count(*) = 0 FROM dashboard_layout;
SET app.user_id = 'a0000000-0000-0000-0000-000000000003';
RESET ROLE;

-- Patient portal
SET ROLE pharmacy_auth;
INSERT INTO portal_account (id,org_id,login,mobile,password_hash,verified_at,name) VALUES
 ('a0000000-0000-0000-0000-000000000070','a0000000-0000-0000-0000-000000000001','9000000040','9000000040','x',now(),'Patient'),
 ('b0000000-0000-0000-0000-000000000070','b0000000-0000-0000-0000-000000000001','9000000040','9000000040','x',now(),'Same mobile, other owner');
SELECT expect('a verified mobile has one portal account', $q$INSERT INTO portal_account (org_id,login,mobile,password_hash,verified_at,name) VALUES ('a0000000-0000-0000-0000-000000000001','z','9000000040','x',now(),'z')$q$, 'duplicate key');
RESET ROLE;
SET ROLE pharmacy_portal;
INSERT INTO t_result SELECT 'no portal session means no rows', (SELECT count(*) FROM bill) = 0 AND (SELECT count(*) FROM portal_account) = 0;
SET app.portal_account_id = 'a0000000-0000-0000-0000-000000000070';
INSERT INTO t_result SELECT 'a patient sees only their own bills', count(*) = 2 AND count(DISTINCT customer_id) = 1 FROM bill;
INSERT INTO t_result SELECT 'a patient sees the lines of those bills', count(*) = 2 FROM bill_line;
INSERT INTO portal_family (org_id,account_id,name,relation,mobile) VALUES ('a0000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-000000000070','Kin','Son','9000000041');
SELECT expect('a patient cannot verify a mobile', 'UPDATE portal_family SET mobile_verified_at = now()', 'permission denied');
SELECT expect('a patient cannot add to another account', $q$INSERT INTO portal_family (org_id,account_id,name,relation) VALUES ('b0000000-0000-0000-0000-000000000001','b0000000-0000-0000-0000-000000000070','x','x')$q$, 'row-level security');
SELECT expect('a patient cannot read a password', 'SELECT password_hash FROM portal_account', 'permission denied');
SET app.portal_account_id = 'b0000000-0000-0000-0000-000000000070';
INSERT INTO t_result SELECT 'the same mobile at another owner sees nothing', count(*) = 0 FROM bill;
RESET ROLE;
SET ROLE pharmacy_auth;
UPDATE portal_family SET mobile_verified_at = now();
RESET ROLE;
SET ROLE pharmacy_portal;
SET app.portal_account_id = 'a0000000-0000-0000-0000-000000000070';
INSERT INTO t_result SELECT 'family records without consent stay hidden', count(*) = 2 FROM bill;
UPDATE portal_family SET mobile = '9000000042';
INSERT INTO t_result SELECT 'a changed family mobile must be verified again', mobile_verified_at IS NULL FROM portal_family;
RESET ROLE;

-- Logicwise console
SET ROLE pharmacy_platform;
INSERT INTO t_result SELECT 'account numbers are given', bool_and(account_no ~ '^LW-[0-9]{4}$') FROM organisation;
INSERT INTO t_result SELECT 'onboarding progress answers yes or no', has_catalogue AND has_opening_stock AND has_first_bill AND NOT has_licence_and_phone FROM console_onboarding('a0000000-0000-0000-0000-000000000002');
SELECT expect('patients are hidden without the Owner''s consent', $q$SELECT * FROM console_patients('a0000000-0000-0000-0000-000000000001')$q$, 'not allowed support');
SELECT expect('the console cannot give itself consent', 'UPDATE organisation SET support_access_until = now()', 'permission denied');
SELECT expect('only Enterprise has no store limit', 'UPDATE organisation SET store_limit = NULL', 'check constraint');
RESET ROLE;
SET ROLE pharmacy_app;
UPDATE organisation SET support_access_until = now() + interval '1 hour';
RESET ROLE;
SET ROLE pharmacy_platform;
INSERT INTO t_result SELECT 'patients show while consent lasts', count(*) = 2 FROM console_patients('a0000000-0000-0000-0000-000000000001');
RESET ROLE;
SET ROLE pharmacy_app;
INSERT INTO t_result SELECT 'that view is logged', count(*) = 1 FROM audit_log WHERE event_type = 'console';

SET app.store_ids = '{b0000000-0000-0000-0000-000000000002}';
INSERT INTO t_result SELECT 'an unassigned store is hidden', (SELECT count(*) FROM bill) = 0 AND (SELECT count(*) FROM v_stock_on_hand) = 0 AND (SELECT count(*) FROM stock_movement) = 0;
SET app.store_ids = '{a0000000-0000-0000-0000-000000000002}';
RESET ROLE;
SET ROLE pharmacy_jobs;
SELECT refresh_daily_sales(app_today(), app_today());
INSERT INTO t_result SELECT 'daily summary matches the bills', (SELECT sum(net_paise) FROM daily_sales_summary) = (SELECT sum(net_paise) FROM bill WHERE status = 'saved');
INSERT INTO t_result SELECT 'stock totals match the ledger', count(*) = 0 FROM stock_balance_errors();
RESET ROLE;
SET ROLE pharmacy_app;
SET app.org_id = '';
INSERT INTO t_result SELECT 'no owner set means no rows', count(*) = 0 FROM medicine;
RESET ROLE;

SELECT CASE WHEN ok THEN 'PASS ' ELSE 'FAIL ' END || name FROM t_result;
SELECT count(*) FILTER (WHERE ok) || ' of ' || count(*) || ' passed' FROM t_result;
DROP FUNCTION expect(text,text,text);
DROP TABLE t_result;
