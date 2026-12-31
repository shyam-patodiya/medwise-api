import { readFileSync } from 'node:fs';
import { DEFAULT_ROLES } from '../src/modules/role/application/default-roles.js';
import { adminUrl, bearer, startApp } from './support/app.js';

const OWNER = '9800000001';
const ADMIN = '9800000010';
const STAFF = '9800000011';
const UNKNOWN = '00000000-0000-7000-8000-000000000000';

describe.skipIf(!adminUrl)('setup: store, users and roles (e2e)', () => {
  let server: Awaited<ReturnType<typeof startApp>>;
  const role: Record<string, string> = {};
  const user: Record<string, string> = {};
  let store1: string;
  let store2: string;
  let owner: string;
  let admin: string;

  const call = (
    method: 'get' | 'post' | 'put',
    path: string,
    token: string,
    body?: object,
  ) => {
    const test = server.api()[method](`/api/v1/${path}`).set(bearer(token));
    return body ? test.send(body) : test;
  };
  const person = (mobile: string, roleName: string, stores = [store1]) => ({
    name: `${roleName} ${mobile.slice(-2)}`,
    mobile,
    email: `u${mobile}@example.test`,
    roleId: role[roleName],
    storeIds: stores,
  });

  beforeAll(async () => {
    server = await startApp('medwise_e2e_setup');
    await server.db.query(readFileSync('database/seed-dev.sql', 'utf8'));
    store1 = (await server.db.query('SELECT id FROM store')).rows[0].id;

    const session = await server.signIn(OWNER);
    owner = session.token;
    await call('put', 'auth/store', owner, { storeId: store1 }).expect(200);
    const roles = await call('get', 'roles', owner).expect(200);
    for (const each of roles.body) role[each.name] = each.id;
  }, 60_000);

  afterAll(() => server?.stop());

  it('starts with the three roles of the PRD and the Cashier role', async () => {
    expect(Object.keys(role)).toHaveLength(4);
    for (const preset of Object.values(DEFAULT_ROLES)) {
      const { body } = await call('get', `roles/${role[preset.name]}`, owner);
      expect(body.rights).toEqual(preset.rights);
    }
  });

  it('lets the owner add a store up to the plan limit', async () => {
    const shop = {
      name: 'Second',
      companyName: 'Demo',
      storeType: 'R',
      address: 'Road',
      city: 'Pune',
      stateCode: 'MH',
    };
    const made = await call('post', 'stores', owner, shop).expect(201);
    expect(made.body).toMatchObject({
      code: 'MH-PUN-R-002',
      billPrefix: 'PU2',
    });
    store2 = made.body.id;
    await server.db.query('UPDATE organisation SET store_limit = 2');
    const full = await call('post', 'stores', owner, shop).expect(422);
    expect(full.body.code).toBe('STORE_LIMIT');

    await call('put', 'account/settings', owner, {
      returnsEnabled: false,
    }).expect(200);
    const account = await call('get', 'account/settings', owner).expect(200);
    expect(account.body).toEqual({
      returnsEnabled: false,
      looseSaleDefault: true,
    });
  });

  it('keeps a logo and further licence numbers', async () => {
    const before = await call('get', 'store', owner).expect(200);
    const logo = `data:image/png;base64,${'A'.repeat(150_000)}`;
    const saved = await call('put', 'store', owner, {
      logo,
      otherLicenceNos: 'MH-20B-1, MH-21B-2',
      rowVersion: before.body.rowVersion,
    }).expect(200);
    expect(saved.body).toMatchObject({
      logo,
      otherLicenceNos: 'MH-20B-1, MH-21B-2',
    });
    const audit = await server.db.query(
      `SELECT new_value->>'logo' AS logo FROM audit_log
       WHERE event_type = 'store' AND action = 'Changed the store profile'`,
    );
    expect(audit.rows[0].logo).toBe('picture');

    const rowVersion = saved.body.rowVersion;
    for (const bad of [
      'https://example.test/logo.png',
      `data:image/png;base64,${'A'.repeat(300_000)}`,
    ]) {
      await call('put', 'store', owner, { logo: bad, rowVersion }).expect(400);
    }
    const cleared = await call('put', 'store', owner, {
      logo: '',
      otherLicenceNos: '',
      rowVersion,
    }).expect(200);
    expect(cleared.body).toMatchObject({ logo: null, otherLicenceNos: null });
  });

  it('changes the store profile once for each version', async () => {
    const { body } = await call('get', 'store', owner).expect(200);
    const change = { gstin: '27ABCDE1234F1Z5', rowVersion: body.rowVersion };
    const saved = await call('put', 'store', owner, change).expect(200);
    expect(saved.body).toMatchObject({ gstin: change.gstin, code: body.code });
    const stale = await call('put', 'store', owner, change).expect(409);
    expect(stale.body.code).toBe('STALE');
    await call('put', 'store', owner, { gstin: 'bad', rowVersion: 2 }).expect(
      400,
    );
    await call('put', 'store', owner, { code: 'X', rowVersion: 2 }).expect(400);
  });

  it('checks the limits of the settings and keeps the owner words', async () => {
    const { body } = await call('get', 'store/settings', owner).expect(200);
    const rowVersion = body.rowVersion;
    await call('put', 'store/settings', owner, {
      pinLength: 7,
      rowVersion,
    }).expect(400);
    const saved = await call('put', 'store/settings', owner, {
      pinLength: 6,
      discountLimitPct: 12.5,
      rowVersion,
    }).expect(200);
    expect(saved.body).toMatchObject({ pinLength: 6, discountLimitPct: 12.5 });

    await call('put', 'labels', owner, {
      labels: { bill: 'Invoice', item: 'Item' },
    }).expect(200);
    const words = await call('put', 'labels', owner, {
      labels: { item: '' },
    }).expect(200);
    expect(words.body.labels).toEqual({ bill: 'Invoice' });
  });

  it('lets the owner add users, with a PIN and a pharmacist licence', async () => {
    // The settings test above left the store on 6 digits.
    await server.db.query('UPDATE store_setting SET pin_length = 4');

    const added = await call(
      'post',
      'users',
      owner,
      person(ADMIN, 'Store Administrator'),
    ).expect(201);
    user.admin = added.body.id;
    expect(added.body).toMatchObject({ status: 'invited', hasPin: false });

    const pharmacist = person(STAFF, 'Pharmacist');
    const refused = await call('post', 'users', owner, pharmacist).expect(422);
    expect(refused.body.field).toBe('pharmacistLicenceNo');
    const ok = await call('post', 'users', owner, {
      ...pharmacist,
      pharmacistLicenceNo: 'MH-1',
    }).expect(201);
    user.pharmacist = ok.body.id;

    const again = await call(
      'post',
      'users',
      owner,
      person(ADMIN, 'Store Administrator'),
    ).expect(409);
    expect(again.body.field).toBe('mobile');
    // Nobody chooses a PIN for another person (DEC-53).
    await call('post', `users/${user.admin}/pin`, owner, {
      pin: '4321',
    }).expect(403);
    await call('post', 'users', owner, {
      ...person('9800000019', 'Cashier'),
      pin: '1234',
    }).expect(403);

    const first = await call('get', 'users?limit=2', owner).expect(200);
    expect(first.body.items).toHaveLength(2);
    const rest = await call(
      'get',
      `users?cursor=${first.body.nextCursor}`,
      owner,
    ).expect(200);
    expect(rest.body.items).toHaveLength(1);
    expect(rest.body.nextCursor).toBeNull();
  });

  it('asks for a reason only when a role departs from its preset', async () => {
    const roles = await call('get', 'roles', owner).expect(200);
    const version = roles.body.find(
      (r: { name: string }) => r.name === 'Owner',
    ).rowVersion;
    await call('put', `roles/${role.Owner}`, owner, {
      rowVersion: version,
    }).expect(403);
    await call('post', `roles/${role.Pharmacist}/status`, owner, {
      isActive: false,
    }).expect(422);

    await call('post', 'roles', owner, {
      name: 'Second pharmacist',
      copyFromRoleId: role.Pharmacist,
    }).expect(201);
    const copy = {
      name: 'Helper',
      copyFromRoleId: role.Pharmacist,
      permissions: { inventory: ['create'] },
    };
    const refused = await call('post', 'roles', owner, copy).expect(400);
    expect(refused.body.field).toBe('reason');
    const made = await call('post', 'roles', owner, {
      ...copy,
      reason: 'Counts only',
    }).expect(201);
    expect(made.body).toMatchObject({
      template: 'pharmacist',
      rights: { inventory: ['view', 'create'] },
    });
    await call('post', `roles/${made.body.id}/status`, owner, {
      isActive: false,
    }).expect(200);
    const history = await call('get', 'roles/history', owner).expect(200);
    expect(history.body[0].action).toBe('Deactivated role Helper');
    expect(history.body[0]).toMatchObject({
      userName: 'Demo Owner',
      roleName: 'Helper',
      before: null,
    });
    const added = history.body.find(
      (e: { action: string }) => e.action === 'Added role Helper',
    );
    expect(added.after.rights).toBeDefined();
    await call('get', `roles/${UNKNOWN}`, owner).expect(404);
  });

  it('limits a Store Administrator', async () => {
    await server.accept(ADMIN);
    admin = (await server.signIn(ADMIN)).token;
    await call('get', 'store', admin).expect(200);
    await call('put', 'store', admin, { rowVersion: 1 }).expect(403);
    const listed = await call('get', 'users', admin).expect(200);
    await call(
      'post',
      'users',
      admin,
      person('9800000014', 'Store Administrator'),
    ).expect(403);
    await call(
      'post',
      'users',
      admin,
      person('9800000015', 'Pharmacist'),
    ).expect(403);
    const ownerId = listed.body.items[0].id;
    await call('post', `users/${ownerId}/pin`, admin, { pin: '1111' }).expect(
      403,
    );
    await call('post', `users/${user.pharmacist}/status`, admin, {
      status: 'disabled',
    }).expect(403);
    await call('post', `users/${user.pharmacist}/pin`, admin, {
      pin: '1111',
    }).expect(403);
    await call('post', `users/${user.admin}/status`, admin, {
      status: 'disabled',
    }).expect(422);
    await call('put', `roles/${role.Pharmacist}`, admin, {
      rowVersion: 1,
    }).expect(403);
    await call('post', 'roles', admin, {
      name: 'Boss',
      copyFromRoleId: role['Store Administrator'],
    }).expect(403);

    // Staff whose rights the administrator holds are theirs to manage.
    const buyer = await call('post', 'roles', admin, {
      name: 'Buyer',
      copyFromRoleId: role.Pharmacist,
      permissions: { purchase: ['view'] },
      reason: 'Buys only',
    }).expect(201);
    role.Buyer = buyer.body.id;
    await call(
      'post',
      'users',
      admin,
      person('9800000013', 'Buyer', [store2]),
    ).expect(403);
    const added = await call(
      'post',
      'users',
      admin,
      person('9800000013', 'Buyer'),
    ).expect(201);
    user.buyer = added.body.id;
    expect(added.body.status).toBe('pending_approval');
    await call('post', `users/${user.buyer}/invitation/approve`, owner, {
      invitationId: added.body.invitationId,
      howChecked: 'Met in the store',
    }).expect(200);
  });

  it('keeps a Store Administrator from changing a role of another store', async () => {
    const rename = async (name: string, status: number) => {
      const { body } = await call('get', `roles/${role.Buyer}`, owner);
      await call('put', `roles/${role.Buyer}`, admin, {
        rowVersion: body.rowVersion,
        name,
      }).expect(status);
    };
    // Held only in the administrator's own store.
    await rename('Purchaser', 200);
    // Now also held in a store the administrator does not manage.
    await call(
      'post',
      'users',
      owner,
      person('9800000016', 'Buyer', [store2]),
    ).expect(201);
    await rename('Buyer', 403);
  });

  it('applies a change on the next request', async () => {
    await server.accept('9800000013');
    const buyer = (await server.signIn('9800000013')).token;
    await call('get', 'users', buyer).expect(403);
    await call('post', `users/${user.buyer}/status`, admin, {
      status: 'disabled',
    }).expect(200);
    await call('get', 'auth/me', buyer).expect(401);
  });

  it("never shows another owner's role", async () => {
    const { rows } = await server.db.query(
      `WITH org AS (
         INSERT INTO organisation (name, address, state_code, plan_name, renewal_date, store_limit)
         VALUES ('Other', 'Road', '27', 'Starter', '2030-01-01', 1) RETURNING id)
       INSERT INTO role (org_id, name, template) SELECT id, 'Hidden', 'custom' FROM org RETURNING id`,
    );
    await call('get', `roles/${rows[0].id}`, owner).expect(404);
  });
});
