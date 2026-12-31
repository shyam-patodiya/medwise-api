import { Controller, Get } from '@nestjs/common';
import { hashSecret } from '../src/common/security/secret-hash.js';
import { RequirePermission } from '../src/modules/auth/api/require-permission.decorator.js';
import { adminUrl, bearer, startApp } from './support/app.js';

@Controller('sample')
class SampleController {
  @RequirePermission('users', 'view')
  @Get('users')
  users() {
    return { ok: true };
  }

  @RequirePermission('billing', 'create')
  @Get('bill')
  bill() {
    return { ok: true };
  }
}

const OWNER = '9800000001';
const CASHIER = '9800000002';

describe.skipIf(!adminUrl)('sign-in (e2e)', () => {
  let server: Awaited<ReturnType<typeof startApp>>;
  let db: typeof server.db;
  let sent: typeof server.sent;
  const ids: Record<string, string> = {};

  const api = () => server.api();
  const signIn = (mobile: string) => server.signIn(mobile);
  const one = async (sql: string, values: unknown[] = []) =>
    (await db.query(sql, values)).rows[0].id as string;

  beforeAll(async () => {
    server = await startApp('medwise_e2e_auth', [SampleController]);
    ({ db, sent } = server);

    const org = await one(
      `INSERT INTO organisation (name, address, state_code, plan_name, renewal_date, store_limit)
       VALUES ('Test Owner', 'Road 1', '27', 'Starter', '2030-01-01', 5) RETURNING id`,
    );
    for (const n of [1, 2]) {
      ids[`store${n}`] = await one(
        `INSERT INTO store (org_id, name, company_name, code, bill_prefix, address, city, state_code)
         VALUES ($1, 'Store ${n}', 'Test', 'MH-PUN-R-00${n}', 'S${n}', 'Road', 'Pune', '27') RETURNING id`,
        [org],
      );
      await db.query(
        'INSERT INTO store_setting (store_id, org_id) VALUES ($1, $2)',
        [ids[`store${n}`], org],
      );
    }
    const pin = await hashSecret('1234');
    for (const [key, mobile] of [
      ['owner', OWNER],
      ['cashier', CASHIER],
    ]) {
      ids[key] = await one(
        `INSERT INTO app_user (org_id, name, mobile, pin_hash, pin_own) VALUES ($1, $2, $3, $4, true) RETURNING id`,
        [org, key, mobile, pin],
      );
    }
    const role = async (name: string, template: string, module: string) => {
      const id = await one(
        'INSERT INTO role (org_id, name, template) VALUES ($1, $2, $3) RETURNING id',
        [org, name, template],
      );
      await db.query(
        `INSERT INTO role_permission (org_id, role_id, module, can_view, can_create)
         VALUES ($1, $2, $3, true, true)`,
        [org, id, module],
      );
      return id;
    };
    const assign = (user: string, store: string | null, roleId: string) =>
      db.query(
        'INSERT INTO user_store_role (org_id, user_id, store_id, role_id) VALUES ($1, $2, $3, $4)',
        [org, user, store, roleId],
      );
    await assign(ids.owner, null, await role('Owner', 'owner', 'users'));
    await assign(
      ids.cashier,
      ids.store1,
      await role('Cashier', 'custom', 'billing'),
    );
  }, 60_000);

  afterAll(() => server?.stop());

  it('refuses a call without a session', async () => {
    const { body } = await api().get('/api/v1/auth/me').expect(401);
    expect(body.code).toBe('NOT_SIGNED_IN');
  });

  it('answers the same for an unknown mobile and sends nothing', async () => {
    await api()
      .post('/api/v1/auth/code')
      .send({ mobile: '9800000099' })
      .expect(200);
    expect(sent.has('9800000099')).toBe(false);
  });

  it('locks the code after three wrong tries', async () => {
    const mobile = '9800000098';
    await api().post('/api/v1/auth/code').send({ mobile }).expect(200);
    const wrong = () =>
      api().post('/api/v1/auth/verify').send({ mobile, code: '000000' });
    for (let i = 0; i < 2; i++) await wrong().expect(422);
    const third = await wrong().expect(429);
    expect(third.body).toMatchObject({ code: 'LOCKED', retryAfterSec: 300 });
    await wrong().expect(429);
    const { body } = await api()
      .post('/api/v1/auth/code')
      .send({ mobile })
      .expect(429);
    expect(body.code).toBe('LOCKED');
  });

  it('signs the owner in, chooses a store and switches to the cashier by PIN', async () => {
    const owner = await signIn(OWNER);
    expect(owner.storeId).toBeNull();
    const early = await api()
      .get('/api/v1/sample/users')
      .set(bearer(owner.token))
      .expect(403);
    expect(early.body.code).toBe('STORE_NOT_CHOSEN');

    await api()
      .put('/api/v1/auth/store')
      .set(bearer(owner.token))
      .send({ storeId: ids.store1 })
      .expect(200);
    await api()
      .get('/api/v1/sample/users')
      .set(bearer(owner.token))
      .expect(200);

    const people = await api()
      .get('/api/v1/auth/counter-users')
      .set(bearer(owner.token))
      .expect(200);
    expect(people.body.map((p: { name: string }) => p.name)).toEqual([
      'cashier',
      'owner',
    ]);

    await api()
      .post('/api/v1/auth/switch')
      .set(bearer(owner.token))
      .send({ userId: ids.cashier, pin: '9999' })
      .expect(422);
    const { body } = await api()
      .post('/api/v1/auth/switch')
      .set(bearer(owner.token))
      .send({ userId: ids.cashier, pin: '1234' })
      .expect(200);
    expect(body.rights).toEqual({ billing: ['view', 'create'] });
    await api().get('/api/v1/auth/me').set(bearer(owner.token)).expect(401);

    await api().get('/api/v1/sample/bill').set(bearer(body.token)).expect(200);
    await api().get('/api/v1/sample/users').set(bearer(body.token)).expect(403);
    await api()
      .put('/api/v1/auth/store')
      .set(bearer(body.token))
      .send({ storeId: ids.store2 })
      .expect(403);
    const blocked = await db.query(
      `SELECT action FROM audit_log WHERE event_type = 'blocked' AND user_id = $1 ORDER BY id`,
      [ids.cashier],
    );
    expect(blocked.rows.map((r) => r.action)).toEqual([
      'Refused users.view',
      'Refused a store',
    ]);

    await api()
      .post('/api/v1/auth/signout')
      .set(bearer(body.token))
      .expect(204);
    await api().get('/api/v1/auth/me').set(bearer(body.token)).expect(401);
  });

  it('says when a code has expired', async () => {
    const mobile = '9800000097';
    await api().post('/api/v1/auth/code').send({ mobile }).expect(200);
    await db.query(
      `UPDATE otp_code SET expires_at = now() - interval '1 minute'
       WHERE destination = $1`,
      [mobile],
    );
    const { body } = await api()
      .post('/api/v1/auth/verify')
      .send({ mobile, code: '000000' })
      .expect(422);
    expect(body.code).toBe('CODE_EXPIRED');
  });

  it('keeps a locked counter closed until a PIN is accepted', async () => {
    await db.query('DELETE FROM otp_code');
    const { token } = await signIn(CASHIER);
    const me = await api().get('/api/v1/auth/me').set(bearer(token));
    expect(me.body).toMatchObject({
      organisationName: 'Test Owner',
      stores: [{ city: 'Pune', roleName: 'Cashier' }],
      settings: { pinLength: 4, idleTimeoutSec: 1800 },
      locked: false,
    });

    await api()
      .post('/api/v1/auth/session/lock')
      .set(bearer(token))
      .send({ storeId: ids.store1 })
      .expect(204);
    const closed = await api()
      .get('/api/v1/sample/bill')
      .set(bearer(token))
      .expect(403);
    expect(closed.body.code).toBe('COUNTER_LOCKED');
    const state = await api().get('/api/v1/auth/me').set(bearer(token));
    expect(state.body.locked).toBe(true);
    await api()
      .get('/api/v1/auth/counter-users')
      .set(bearer(token))
      .expect(200);

    const wrong = await api()
      .post('/api/v1/auth/switch')
      .set(bearer(token))
      .send({ userId: ids.cashier, pin: '9999' })
      .expect(422);
    expect(wrong.body.code).toBe('PIN_WRONG');
    const { body } = await api()
      .post('/api/v1/auth/switch')
      .set(bearer(token))
      .send({ userId: ids.cashier, pin: '1234' })
      .expect(200);
    expect(body.locked).toBe(false);
    await api().get('/api/v1/sample/bill').set(bearer(body.token)).expect(200);
  });

  it('locks the PIN after three wrong tries', async () => {
    await db.query('DELETE FROM otp_code');
    const { token } = await signIn(CASHIER);
    const attempt = (pin: string) =>
      api()
        .post('/api/v1/auth/switch')
        .set(bearer(token))
        .send({ userId: ids.owner, pin });
    for (let i = 0; i < 3; i++) await attempt('0000').expect(422);
    await attempt('1234').expect(429);
  });

  it('ends a session that was idle too long', async () => {
    await db.query('DELETE FROM otp_code');
    const { token } = await signIn(CASHIER);
    await db.query(
      `UPDATE user_session SET last_seen_at = now() - interval '31 minutes'`,
    );
    await api().get('/api/v1/auth/me').set(bearer(token)).expect(401);
  });

  it('ends a session on the next call when the store is suspended', async () => {
    await db.query('DELETE FROM otp_code');
    const { token } = await signIn(CASHIER);
    await db.query(`UPDATE store SET status = 'suspended' WHERE id = $1`, [
      ids.store1,
    ]);
    const { body } = await api()
      .get('/api/v1/auth/me')
      .set(bearer(token))
      .expect(403);
    expect(body.code).toBe('STORE_SUSPENDED');
    await api().get('/api/v1/auth/me').set(bearer(token)).expect(401);
  });
});
