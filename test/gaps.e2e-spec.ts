import { readFileSync } from 'node:fs';
import { adminUrl, bearer, startApp } from './support/app.js';

const OWNER = '9800000001';
const NEW_OWNER = '9800000050';

describe.skipIf(!adminUrl)(
  'audit log, first store, money modules (e2e)',
  () => {
    let server: Awaited<ReturnType<typeof startApp>>;
    let token: string;

    const call = (
      method: 'get' | 'post' | 'put',
      path: string,
      body?: object,
      as = token,
    ) => {
      const test = server.api()[method](`/api/v1/${path}`).set(bearer(as));
      return body ? test.send(body) : test;
    };

    beforeAll(async () => {
      server = await startApp('medwise_e2e_gaps');
      await server.db.query(readFileSync('database/seed-dev.sql', 'utf8'));
      token = (await server.signIn(OWNER)).token;
      const storeId = (await server.db.query('SELECT id FROM store')).rows[0]
        .id;
      await call('put', 'auth/store', { storeId }).expect(200);
    }, 60_000);

    afterAll(() => server?.stop());

    it('keeps the rights of a module the screen does not send', async () => {
      const roles = (await call('get', 'roles').expect(200)).body as {
        id: string;
        name: string;
      }[];
      const id = roles.find((r) => r.name === 'Cashier')!.id;
      const before = (await call('get', `roles/${id}`).expect(200)).body;
      expect(before.rights.payment).toEqual(['view', 'create', 'edit']);

      const kept = await call('put', `roles/${id}`, {
        permissions: { inventory: ['view'] },
        rowVersion: before.rowVersion,
        reason: 'Counter only',
      }).expect(200);
      expect(kept.body.rights.payment).toEqual(before.rights.payment);
      const reply = await call('put', `roles/${id}`, {
        permissions: { payment: [], advance: ['create'] },
        rowVersion: kept.body.rowVersion,
        reason: 'No dues here',
      });
      expect(reply.body).not.toHaveProperty('code');
      const cleared = reply;
      expect(cleared.body.rights.payment).toBeUndefined();
      expect(cleared.body.rights.advance).toEqual(['create']);
    });

    it('shows the owner the audit log, filtered, and exports it', async () => {
      const all = (await call('get', 'audit-log?pageSize=100').expect(200))
        .body;
      expect(all.total).toBeGreaterThan(2);
      expect(all.users).toContain('Demo Owner');
      expect(all.items[0]).toMatchObject({
        type: 'role',
        userName: 'Demo Owner',
        accountName: 'Demo Pharmacy',
        storeName: '',
      });
      expect(all.items[0].detail).toContain('rights:');

      const today = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
      }).format(new Date());
      const filtered = (
        await call(
          'get',
          `audit-log?type=signin&userName=Demo%20Owner&search=code&from=${today}&to=${today}&sortKey=user`,
        ).expect(200)
      ).body;
      expect(filtered.total).toBe(1);
      expect(
        (await call('get', 'audit-log?userName=Nobody').expect(200)).body.total,
      ).toBe(0);

      const file = await call('get', 'audit-log/export?type=role').expect(200);
      expect(file.headers['content-type']).toContain('text/csv');
      expect(file.text.split('\r\n')[0]).toBe(
        '"At","Store","User","Type","Action","Detail"',
      );
      expect(
        (await call('get', 'audit-log?type=export').expect(200)).body.total,
      ).toBe(1);
    });

    it('searches the users of the store and counts them', async () => {
      const found = (await call('get', 'users?search=demo').expect(200)).body;
      expect(found).toMatchObject({ total: 1, nextCursor: null });
      expect(
        (await call('get', 'users?search=zzz').expect(200)).body.total,
      ).toBe(0);
    });

    it('lets an owner with no store sign in and add the first one', async () => {
      await server.db.query(`
      WITH org AS (
        INSERT INTO organisation (name, address, state_code, plan_name, store_limit, renewal_date)
        VALUES ('New Pharmacy', 'Road', 'MH', 'Starter', 1, '2030-01-01') RETURNING id
      ), person AS (
        INSERT INTO app_user (org_id, name, mobile) SELECT id, 'New Owner', '${NEW_OWNER}' FROM org RETURNING id, org_id
      ), owner AS (
        INSERT INTO role (org_id, name, template, is_system) SELECT id, 'Owner', 'owner', true FROM org RETURNING id, org_id
      )
      INSERT INTO user_store_role (org_id, user_id, role_id)
      SELECT person.org_id, person.id, owner.id FROM person, owner`);
      const session = await server.signIn(NEW_OWNER);
      expect(session.storeId).toBeNull();

      const refused = await call(
        'get',
        'audit-log',
        undefined,
        session.token,
      ).expect(403);
      expect(refused.body.code).toBe('STORE_NOT_CHOSEN');
      const store = {
        name: 'First',
        companyName: 'New Pharmacy',
        storeType: 'R',
        address: 'Road',
        city: 'Pune',
        stateCode: 'MH',
      };
      const added = await call('post', 'stores', store, session.token).expect(
        201,
      );
      await call(
        'put',
        'auth/store',
        { storeId: added.body.id },
        session.token,
      ).expect(200);
    });

    it("leaves a pharmacist's PIN and licence to the right people", async () => {
      const roles = (await call('get', 'roles').expect(200)).body as {
        id: string;
        name: string;
      }[];
      const roleId = (name: string) => roles.find((r) => r.name === name)!.id;
      const storeIds = [
        (await call('get', 'auth/me').expect(200)).body.storeId,
      ];
      const find = async (id: string) => {
        const list = (await call('get', 'users?limit=100').expect(200)).body;
        return (list.items as { id: string; rowVersion: number }[]).find(
          (u) => u.id === id,
        )!;
      };
      const pharmacist = {
        name: 'Meera',
        mobile: '9800000061',
        pharmacistLicenceNo: 'PH-1',
        roleId: roleId('Pharmacist'),
        storeIds,
      };

      const chosen = await call('post', 'users', {
        ...pharmacist,
        pin: '1111',
      }).expect(422);
      expect(chosen.body).toMatchObject({
        code: 'PIN_NOT_ALLOWED',
        field: 'pin',
      });
      const made = (await call('post', 'users', pharmacist).expect(201)).body;
      expect(made).toMatchObject({
        approves: true,
        pinWaiting: true,
        hasPin: false,
      });
      expect(made.licenceHistory).toMatchObject([
        { byName: 'Demo Owner', from: '', to: 'PH-1' },
      ]);
      await call('post', `users/${made.id}/pin`, { pin: '1111' }).expect(403);

      // The pharmacist signs in with a code and sets the PIN.
      const session = (await server.signIn(pharmacist.mobile)) as {
        token: string;
        user?: { mustSetPin?: boolean };
      };
      expect(session.user?.mustSetPin).toBe(true);
      await call('post', 'auth/pin', { pin: '12' }, session.token).expect(400);
      const set = await call(
        'post',
        'auth/pin',
        { pin: '2468' },
        session.token,
      ).expect(200);
      expect(set.body.user.mustSetPin).toBeUndefined();
      const again = await call(
        'post',
        'auth/pin',
        { pin: '1357' },
        session.token,
      ).expect(409);
      expect(again.body.code).toBe('PIN_ALREADY_SET');
      const counter = (await call('get', 'auth/counter-users').expect(200))
        .body as { id: string }[];
      expect(counter.map((p) => p.id)).toContain(made.id);

      const changed = await call('put', `users/${made.id}`, {
        pharmacistLicenceNo: 'PH-2',
        rowVersion: (await find(made.id)).rowVersion,
      }).expect(200);
      expect(changed.body.licenceHistory.at(-1)).toMatchObject({
        from: 'PH-1',
        to: 'PH-2',
      });

      // A reset ends the pharmacist's session and leaves the PIN to them.
      await call('post', `users/${made.id}/pin/reset`).expect(204);
      await call('get', 'auth/me', undefined, session.token).expect(401);
      expect(await find(made.id)).toMatchObject({
        pinWaiting: true,
        hasPin: false,
      });

      // A Cashier does not add doctors (DEC-52).
      await call('post', 'users', {
        name: 'Priya',
        mobile: '9800000062',
        pin: '1234',
        roleId: roleId('Cashier'),
        storeIds,
      }).expect(201);
      const cashier = (await server.signIn('9800000062')).token;
      const doctor = { name: 'Dr A', regNo: 'R-1', active: true };
      await call('post', 'doctors', doctor, cashier).expect(403);
      await call('post', 'doctors', doctor).expect(201);
    });
  },
);
