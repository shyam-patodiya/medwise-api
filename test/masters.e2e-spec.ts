import { readFileSync } from 'node:fs';
import { adminUrl, bearer, startApp } from './support/app.js';

const OWNER = '9800000001';
const UNKNOWN = '00000000-0000-7000-8000-000000000000';

describe.skipIf(!adminUrl)(
  'suppliers, doctors, patients, medicines (e2e)',
  () => {
    let server: Awaited<ReturnType<typeof startApp>>;
    let token: string;
    let storeId: string;

    const call = (
      method: 'get' | 'post' | 'put',
      path: string,
      body?: object,
    ) => {
      const test = server.api()[method](`/api/v1/${path}`).set(bearer(token));
      return body ? test.send(body) : test;
    };

    const supplier = {
      name: 'Kiran Distributors',
      gstin: '27ABCDE1234F1Z5',
      contact: 'Kiran',
      phone: '9890000001',
      address: '1 Market Road',
      city: 'Pune',
      paymentTerms: '30 days',
      active: true,
    };
    const doctor = {
      name: 'Dr Asha',
      regNo: 'MMC-101',
      speciality: 'General',
      phone: '',
      active: true,
    };
    const patient = {
      phone: '9890000002',
      name: '',
      address: '',
      dob: '',
      age: null,
      consentGiven: false,
    };
    const medicine = {
      type: 'medicine',
      brand: 'Paracip',
      generic: 'Paracetamol',
      strength: '500 mg',
      form: 'Tablet',
      packDescription: 'Strip of 10',
      unitsPerPack: 10,
      unitName: 'tablet',
      manufacturer: 'Cipla',
      hsn: '3004',
      gstRate: 12,
      schedule: 'OTC',
      mrp: 25.5,
      lowStockLevel: 20,
      lowStockPct: null,
      targetStock: null,
      minAge: null,
      maxAge: null,
      barcode: '8901234567890',
      allowLooseSale: true,
      remarks: '',
      active: true,
    };

    beforeAll(async () => {
      server = await startApp('medwise_e2e_masters');
      await server.db.query(readFileSync('database/seed-dev.sql', 'utf8'));
      token = (await server.signIn(OWNER)).token;
      storeId = (await server.db.query('SELECT id FROM store')).rows[0].id;
      await call('put', 'auth/store', { storeId }).expect(200);
    }, 60_000);

    afterAll(() => server?.stop());

    it('keeps suppliers, with one GSTIN each', async () => {
      const { body } = await call('post', 'suppliers', supplier).expect(201);
      expect(body).toEqual({ ...supplier, id: body.id });

      const again = await call('post', 'suppliers', {
        ...supplier,
        name: 'Other',
      }).expect(409);
      expect(again.body.field).toBe('gstin');

      await call('put', `suppliers/${body.id}/status`, {
        active: false,
      }).expect(200);
      expect((await call('get', 'suppliers').expect(200)).body).toEqual({
        items: [],
        total: 0,
      });
      const all = await call(
        'get',
        'suppliers?includeInactive=true&search=kiran&page=1&pageSize=10&sortKey=city&sortDirection=desc',
      ).expect(200);
      expect(all.body.total).toBe(1);
      await call('put', `suppliers/${UNKNOWN}`, supplier).expect(404);
    });

    it('keeps doctors and their times in the store', async () => {
      const { body } = await call('post', 'doctors', doctor).expect(201);
      expect(body).toEqual({ ...doctor, id: body.id, schedules: {} });
      await call('post', 'doctors', { ...doctor, regNo: 'mmc-101' }).expect(
        409,
      );

      const schedule = {
        days: [1, 3],
        from: '10:00',
        to: '13:00',
        slotMin: 20,
      };
      const saved = await call('put', `doctors/${body.id}/schedule`, {
        schedule,
      }).expect(200);
      expect(saved.body.schedules).toEqual({ [storeId]: schedule });
      const bad = await call('put', `doctors/${body.id}/schedule`, {
        schedule: { ...schedule, to: '10:10' },
      }).expect(400);
      expect(bad.body.field).toBe('schedule.to');
      const removed = await call('put', `doctors/${body.id}/schedule`, {
        schedule: null,
      }).expect(200);
      expect(removed.body.schedules).toEqual({});
      expect(
        (await call('get', 'doctors?search=asha').expect(200)).body.total,
      ).toBe(1);
    });

    it('needs consent for anything beyond the phone of a patient', async () => {
      const { body } = await call('post', 'patients', patient).expect(201);
      expect(body).toMatchObject({
        name: '',
        age: null,
        consent: null,
        dues: 0,
      });

      const refused = await call('put', `patients/${body.id}`, {
        ...patient,
        name: 'Rohan',
      }).expect(400);
      expect(refused.body.field).toBe('consentGiven');

      const named = await call('put', `patients/${body.id}`, {
        ...patient,
        name: 'Rohan',
        age: 15,
        consentGiven: true,
      }).expect(200);
      expect(named.body).toMatchObject({
        name: 'Rohan',
        age: { years: 15 },
        consent: { byName: 'Demo Owner' },
      });

      await call('post', 'patients', patient).expect(409);
      const found = await call('get', 'patients?search=98900').expect(200);
      expect(found.body.total).toBe(1);
      expect(
        (await call('get', 'patients?withDues=true').expect(200)).body.total,
      ).toBe(0);
      await call('get', `patients/${body.id}`).expect(200);
      const log = await server.db.query(
        "SELECT action, new_value FROM audit_log WHERE event_type = 'customer'",
      );
      expect(log.rows.map((r) => r.action)).toContain('Opened patient record');
      expect(JSON.stringify(log.rows)).not.toContain('Rohan');
    });

    it('keeps the catalogue with barcode, price and typo search', async () => {
      const { body } = await call('post', 'medicines', medicine).expect(201);
      expect(body).toEqual({ ...medicine, id: body.id, doctorId: '' });

      const twice = await call('post', 'medicines', {
        ...medicine,
        barcode: '',
      }).expect(409);
      expect(twice.body.field).toBe('brand');
      const barcode = await call('post', 'medicines', {
        ...medicine,
        brand: 'Other',
      }).expect(409);
      expect(barcode.body.field).toBe('barcode');

      for (const search of ['Paracp', '8901234567890', 'cipla']) {
        const found = await call('get', `medicines?search=${search}`).expect(
          200,
        );
        expect(found.body.total).toBe(1);
      }

      const changed = await call('put', `medicines/${body.id}`, {
        ...medicine,
        schedule: 'NARC',
        mrp: 30,
        lowStockPct: 25,
        targetStock: 100,
        barcode: '',
      }).expect(200);
      expect(changed.body).toMatchObject({
        schedule: 'NARC',
        mrp: 30,
        lowStockPct: 25,
        lowStockLevel: 25,
        barcode: '',
      });
      const events = await server.db.query(
        "SELECT event_type FROM audit_log WHERE entity_type = 'medicine'",
      );
      expect(events.rows.map((r) => r.event_type)).toEqual(
        expect.arrayContaining(['catalogue', 'schedule', 'price']),
      );

      await call('put', `medicines/${body.id}/status`, {
        active: false,
      }).expect(200);
      expect((await call('get', 'medicines').expect(200)).body.total).toBe(0);
    });

    it('adds a consultation only with its doctor', async () => {
      const consultation = {
        ...medicine,
        type: 'consultation',
        brand: 'Consultation',
        generic: '',
        strength: '',
        form: '',
        packDescription: '',
        unitsPerPack: 1,
        unitName: '',
        manufacturer: '',
        barcode: '',
        mrp: 300,
      };
      const bad = await call('post', 'medicines', {
        ...consultation,
        doctorId: UNKNOWN,
      }).expect(400);
      expect(bad.body.field).toBe('doctorId');
      const doctorId = (await server.db.query('SELECT id FROM doctor LIMIT 1'))
        .rows[0].id;
      await call('post', 'medicines', { ...consultation, doctorId }).expect(
        201,
      );
    });
  },
);
