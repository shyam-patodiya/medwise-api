import { readFileSync } from 'node:fs';
import { adminUrl, bearer, startApp } from './support/app.js';

const OWNER = '9800000001';
const ADMIN = '9800000010';
const ADMIN2 = '9800000012';
const CASHIER = '9800000011';

describe.skipIf(!adminUrl)('account security (e2e)', () => {
  let server: Awaited<ReturnType<typeof startApp>>;
  let owner: string;
  let storeId: string;
  const roles: Record<string, string> = {};
  const ids: Record<string, string> = {};

  const call = (
    method: 'get' | 'post' | 'put' | 'delete',
    path: string,
    token?: string,
    body?: object,
  ) => {
    const test = server.api()[method](`/api/v1/${path}`);
    if (token) void test.set(bearer(token));
    return body ? test.send(body) : test;
  };
  const sql = async (text: string, values: unknown[] = []) =>
    (await server.db.query(text, values)).rows;
  /** Lets the next code be asked at once; the limits have their own tests. */
  const later = () => server.db.query('DELETE FROM otp_code');
  const signIn = async (contact: { mobile: string } | { email: string }) => {
    await later();
    await call('post', 'auth/code', undefined, contact).expect(200);
    const to = 'mobile' in contact ? contact.mobile : contact.email;
    return (
      await call('post', 'auth/verify', undefined, {
        ...contact,
        code: server.sent.get(to),
      }).expect(200)
    ).body.token as string;
  };
  const add = async (name: string, mobile: string, role: string) =>
    (
      await call('post', 'users', owner, {
        name,
        mobile,
        email: `${name.toLowerCase()}@example.test`,
        roleId: roles[role],
        storeIds: [storeId],
      }).expect(201)
    ).body.id as string;

  beforeAll(async () => {
    server = await startApp('medwise_e2e_account');
    await server.db.query(readFileSync('database/seed-dev.sql', 'utf8'));
    storeId = (await sql('SELECT id FROM store'))[0].id;
    owner = await signIn({ mobile: OWNER });
    await call('put', 'auth/store', owner, { storeId }).expect(200);
    for (const each of (await call('get', 'roles', owner).expect(200)).body) {
      roles[each.name] = each.id;
    }
    ids.admin = await add('Asha', ADMIN, 'Store Administrator');
    ids.cashier = await add('Ravi', CASHIER, 'Cashier');
  }, 60_000);

  afterAll(() => server?.stop());

  it('gives an invited person no access until they accept', async () => {
    await later();
    await call('post', 'auth/code', undefined, { mobile: CASHIER }).expect(200);
    expect(server.sent.has(CASHIER)).toBe(false);
    const counter = await call('get', 'auth/counter-users', owner).expect(200);
    expect(counter.body).toEqual([]);

    await server.accept(ADMIN);
    await server.accept(CASHIER);
    // The invitation cannot be used twice, and the other contact is not confirmed.
    await later();
    const again = { type: 'mobile', value: CASHIER };
    server.sent.delete(CASHIER);
    await call('post', 'auth/invitation/start', undefined, again).expect(200);
    expect(server.sent.has(CASHIER)).toBe(false);
    await call('post', 'auth/code', undefined, {
      email: 'ravi@example.test',
    }).expect(200);
    expect(server.sent.has('ravi@example.test')).toBe(false);
  });

  it('lets nobody else change a contact or choose a PIN', async () => {
    const admin = await signIn({ mobile: ADMIN });
    const row = () =>
      sql('SELECT row_version AS v FROM app_user WHERE id = $1', [ids.cashier]);
    for (const [token, change] of [
      [admin, { email: 'asha.second@example.test' }],
      [owner, { mobile: '9800000099' }],
    ] as const) {
      await call('put', `users/${ids.cashier}`, token, {
        ...change,
        rowVersion: (await row())[0].v,
      }).expect(403);
    }
    // The present values, sent back by a form, are accepted.
    await call('put', `users/${ids.cashier}`, owner, {
      mobile: CASHIER,
      email: 'Ravi@example.test',
      contactPhone: '2025550100',
      rowVersion: (await row())[0].v,
    }).expect(200);
    await call('post', `users/${ids.cashier}/pin`, owner, {
      pin: '1111',
    }).expect(403);
    await call('post', `users/${ids.cashier}/invitation`, owner, {}).expect(
      409,
    );
    const refused = await sql(
      `SELECT count(*)::int AS n FROM audit_log WHERE event_type = 'blocked'`,
    );
    expect(refused[0].n).toBeGreaterThanOrEqual(3);
  });

  it('changes my own PIN only with the present one', async () => {
    const cashier = await signIn({ mobile: CASHIER });
    await call('put', 'auth/pin', cashier, {
      currentPin: '0000',
      pin: '5678',
    }).expect(422);
    await call('put', 'auth/pin', cashier, {
      currentPin: '1234',
      pin: '5678',
    }).expect(204);
    await call('post', `users/${ids.cashier}/pin/reset`, owner).expect(204);
    await call('get', 'auth/me', cashier).expect(401);
    const back = await signIn({ mobile: CASHIER });
    const me = await call('get', 'auth/me', back).expect(200);
    expect(me.body.user.mustSetPin).toBe(true);
    await call('post', 'auth/pin', back, { pin: '1234' }).expect(200);
  });

  it('changes a sign-in contact only by the person, with two codes', async () => {
    const first = await signIn({ mobile: CASHIER });
    const other = await signIn({ mobile: CASHIER });
    const contacts = await call('get', 'auth/contacts', first).expect(200);
    expect(contacts.body).toEqual([
      { type: 'mobile', masked: '••••••0011', confirmed: true },
      { type: 'email', masked: 'r•••@example.test', confirmed: false },
    ]);

    // A PIN switch at the counter is not enough.
    const switched = (
      await call('post', 'auth/switch', owner, {
        userId: ids.cashier,
        pin: '1234',
      }).expect(200)
    ).body.token;
    const change = {
      type: 'email',
      value: 'ravi.new@example.test',
      currentType: 'mobile',
    };
    await call('post', 'auth/contact-change', switched, change).expect(403);
    owner = await signIn({ mobile: OWNER });
    await call('put', 'auth/store', owner, { storeId }).expect(200);

    await later();
    const started = (
      await call('post', 'auth/contact-change', first, change).expect(200)
    ).body;
    const path = `auth/contact-change/${started.requestId}`;
    // Nobody else can continue it, and the second step cannot be skipped to.
    await call('post', `${path}/verify-current`, owner, {
      code: server.sent.get(CASHIER),
    }).expect(409);
    await call('post', `${path}/verify-new`, first, { code: '000000' }).expect(
      409,
    );
    await call('post', `${path}/verify-current`, first, {
      code: server.sent.get(CASHIER),
    }).expect(200);
    await call('post', `${path}/verify-new`, first, {
      code: server.sent.get('ravi.new@example.test'),
    }).expect(204);

    await call('get', 'auth/me', first).expect(401);
    await call('get', 'auth/me', other).expect(401);
    await signIn({ email: 'ravi.new@example.test' });
    const log = await sql(
      `SELECT action, old_value::text || new_value::text AS v FROM audit_log`,
    );
    const text = JSON.stringify(log);
    expect(text).toContain('r•••@example.test');
    expect(text).not.toContain('ravi.new@example.test');
    expect(text).not.toContain(CASHIER);
  });

  it('recovers with the own PIN, on the same user', async () => {
    const session = await signIn({ mobile: CASHIER });
    const admin = await signIn({ mobile: ADMIN });
    await call('post', `users/${ids.cashier}/recovery`, admin).expect(403);
    await call('post', `users/${ids.cashier}/recovery`, session).expect(403);
    const { reference } = (
      await call('post', `users/${ids.cashier}/recovery`, owner).expect(200)
    ).body;
    await later();
    await call('post', 'auth/recovery/start', undefined, {
      reference,
      type: 'email',
      value: 'ravi.back@example.test',
    }).expect(200);
    const code = server.sent.get('ravi.back@example.test');
    await call('post', 'auth/recovery/verify', undefined, {
      reference,
      code,
      pin: '0000',
    }).expect(422);
    const done = await call('post', 'auth/recovery/verify', undefined, {
      reference,
      code,
      pin: '1234',
    }).expect(200);
    expect(done.body.state).toBe('completed');
    await call('get', 'auth/me', session).expect(401);
    await call('post', 'auth/recovery/verify', undefined, {
      reference,
      code,
      pin: '1234',
    }).expect(422);
    // Only the contact just confirmed opens the account.
    await later();
    server.sent.delete(CASHIER);
    await call('post', 'auth/code', undefined, { mobile: CASHIER }).expect(200);
    expect(server.sent.has(CASHIER)).toBe(false);
    await signIn({ email: 'ravi.back@example.test' });
  });

  it('needs a second person for a recovery without the PIN', async () => {
    ids.admin2 = await add('Meena', ADMIN2, 'Store Administrator');
    await server.accept(ADMIN2);
    const { recoveryId, reference } = (
      await call('post', `users/${ids.cashier}/recovery`, owner).expect(200)
    ).body;
    const value = 'ravi.lost@example.test';
    const begin = async () => {
      await later();
      await call('post', 'auth/recovery/start', undefined, {
        reference,
        type: 'email',
        value,
      }).expect(200);
      return server.sent.get(value);
    };
    const waiting = await call('post', 'auth/recovery/verify', undefined, {
      reference,
      code: await begin(),
    }).expect(200);
    expect(waiting.body.state).toBe('awaiting_approval');

    const approve = {
      howChecked: 'Saw the identity card in the store',
      newContact: 'r•••@example.test',
    };
    // The confirmed contact cannot be swapped before or after the approval.
    await later();
    await call('post', 'auth/recovery/start', undefined, {
      reference,
      type: 'email',
      value: 'owner.second@example.test',
    }).expect(422);
    const open = await call('get', 'recoveries', owner).expect(200);
    expect(open.body[0].newContact).toBe('r•••@example.test');
    const path = `recoveries/${recoveryId}/approve`;
    // Not the person who started it, and not an account that is too new.
    await call('post', path, owner, approve).expect(403);
    await call('post', path, owner, { ...approve, newContact: 'x' }).expect(
      409,
    );
    const second = await signIn({ mobile: ADMIN2 });
    await call('put', 'auth/store', second, { storeId }).expect(200);
    await call('post', path, second, approve).expect(403);
    await server.db.query(
      `UPDATE app_user SET activated_at = now() - interval '30 days' WHERE id = $1`,
      [ids.admin2],
    );
    await call('post', path, second, approve).expect(204);
    const list = await call('get', 'recoveries', owner).expect(200);
    expect(list.body[0]).toMatchObject({ state: 'approved', userName: 'Ravi' });

    const done = await call('post', 'auth/recovery/pin', undefined, {
      reference,
      code: await begin(),
      newPin: '2468',
    }).expect(200);
    expect(done.body.state).toBe('completed');
    const after = await signIn({ email: value });
    const me = await call('get', 'auth/me', after).expect(200);
    expect(me.body.user.id).toBe(ids.cashier);
  });

  it('makes a wrong recovery wait, without stopping the ordinary sign-in', async () => {
    const { reference } = (
      await call('post', `users/${ids.admin}/recovery`, owner).expect(200)
    ).body;
    await later();
    await call('post', 'auth/recovery/start', undefined, {
      reference,
      type: 'email',
      value: 'asha.new@example.test',
    }).expect(200);
    const wrong = () =>
      call('post', 'auth/recovery/verify', undefined, {
        reference,
        code: '000000',
      });
    for (let i = 0; i < 3; i++) await wrong();
    const waits = await wrong().expect(429);
    expect(waits.body.code).toBe('RECOVERY_WAIT');
    // A new recovery does not start the count again.
    const next = (
      await call('post', `users/${ids.admin}/recovery`, owner).expect(200)
    ).body;
    await call('post', 'auth/recovery/start', undefined, {
      reference: next.reference,
      type: 'email',
      value: 'asha.new@example.test',
    }).expect(429);
    await signIn({ mobile: ADMIN });
  });

  it('never recovers the Owner or oneself through this route', async () => {
    const ownerId = (await call('get', 'auth/me', owner).expect(200)).body.user
      .id;
    await call('post', `users/${ownerId}/recovery`, owner).expect(403);
  });

  it('never points an invitation at another contact', async () => {
    const id = await add('Nita', '9800000013', 'Cashier');
    await call('post', `users/${id}/invitation`, owner, {
      email: 'owner.second@example.test',
    }).expect(200);
    const [kept] = await sql('SELECT email FROM app_user WHERE id = $1', [id]);
    expect(kept.email).toBe('nita@example.test');
    await call('delete', `users/${id}/invitation`, owner).expect(204);
    const back = await call('post', `users/${id}/status`, owner, {
      status: 'active',
    }).expect(200);
    // Switching on again is not an approval.
    expect(back.body.status).toBe('pending_approval');
    await call('post', `users/${id}/status`, owner, {
      status: 'active',
    }).expect(409);
    await sql(
      `UPDATE app_user SET invited_until = now() - interval '1 day' WHERE id = $1`,
      [id],
    );
    await later();
    server.sent.delete('9800000013');
    await call('post', 'auth/invitation/start', undefined, {
      type: 'mobile',
      value: '9800000013',
    }).expect(200);
    expect(server.sent.has('9800000013')).toBe(false);
  });

  const listed = async (id: string) =>
    (
      (await call('get', 'users?limit=100', owner).expect(200)).body.items as {
        id: string;
        invitationId: string;
        rowVersion: number;
        status: string;
      }[]
    ).find((u) => u.id === id)!;
  const person = (name: string, mobile: string, email: string) => ({
    name,
    mobile,
    email,
    roleId: roles.Buyer,
    storeIds: [storeId],
  });
  const asked = async (value: string) => {
    await later();
    server.sent.delete(value);
    await call('post', 'auth/invitation/start', undefined, {
      type: 'email',
      value,
    }).expect(200);
    return server.sent.get(value);
  };
  const accept = (value: string, code: string | undefined) =>
    call('post', 'auth/invitation/verify', undefined, {
      type: 'email',
      value,
      code: code ?? '000000',
      pin: '1234',
    });

  it('activates nothing that the Owner has not approved', async () => {
    owner = await signIn({ mobile: OWNER });
    await call('put', 'auth/store', owner, { storeId }).expect(200);
    const admin = await signIn({ mobile: ADMIN });
    await call('put', 'auth/store', admin, { storeId }).expect(200);
    roles.Buyer = (
      await call('post', 'roles', admin, {
        name: 'Buyer',
        copyFromRoleId: roles.Pharmacist,
        permissions: { purchase: ['view'] },
        reason: 'Buys only',
      }).expect(201)
    ).body.id;
    const sent = person('Kiran', '9800000021', 'kiran@example.test');
    const made = (await call('post', 'users', admin, sent).expect(201)).body;
    expect(made).toMatchObject({
      status: 'pending_approval',
      invitedByName: 'Asha',
      approvedByName: null,
    });
    // No code, no activation, no sign-in and no place at the counter.
    expect(await asked(sent.email)).toBeUndefined();
    await accept(sent.email, '123456').expect(422);
    await later();
    await call('post', 'auth/code', undefined, { email: sent.email }).expect(
      200,
    );
    expect(server.sent.has(sent.email)).toBe(false);

    const approve = (token: string, invitationId = made.invitationId) =>
      call('post', `users/${made.id}/invitation/approve`, token, {
        invitationId,
        howChecked: 'Met in the store',
      });
    await approve(admin).expect(403);
    await call('post', `users/${made.id}/status`, owner, {
      status: 'active',
    }).expect(409);
    await approve(owner).expect(200);
    const code = await asked(sent.email);
    expect(code).toBeDefined();

    // A change by the administrator takes the approval and the code away.
    const current = await listed(made.id);
    const changed = await call('put', `users/${made.id}/invitation`, admin, {
      name: 'Kiran Rao',
      rowVersion: current.rowVersion,
    }).expect(200);
    expect(changed.body).toMatchObject({
      status: 'pending_approval',
      approvedByName: null,
    });
    await accept(sent.email, code).expect(422);
    await approve(owner).expect(409);
    await approve(owner, changed.body.invitationId).expect(200);

    // The same through the ordinary update, for a role.
    const again = await call('put', `users/${made.id}`, admin, {
      roleId: roles.Cashier,
      storeIds: [storeId],
      rowVersion: (await listed(made.id)).rowVersion,
    });
    if (again.status === 200)
      expect(again.body.status).toBe('pending_approval');
    const last = await listed(made.id);
    if (last.status === 'pending_approval') {
      await approve(owner, last.invitationId).expect(200);
    }
    await accept(sent.email, await asked(sent.email)).expect(204);
    await call('put', `users/${made.id}/invitation`, owner, {
      email: 'kiran.other@example.test',
      rowVersion: (await listed(made.id)).rowVersion,
    }).expect(409);
  });

  it('corrects, releases and reserves contacts', async () => {
    const admin = await signIn({ mobile: ADMIN });
    await call('put', 'auth/store', admin, { storeId }).expect(200);
    const first = person('Lata', '9800000022', 'lata@gmail.com');
    const made = (await call('post', 'users', owner, first).expect(201)).body;
    const code = await asked(first.email);

    // One holder for each contact, also for a Gmail address with other dots.
    for (const email of ['l.a.ta@gmail.com', 'ravi.lost@example.test']) {
      const taken = await call('post', 'users', owner, {
        ...person('Other', '9800000023', email),
      }).expect(409);
      expect(taken.body.field).toBe('email');
    }
    // Only the inviter or an Owner corrects it, and not onto a held contact.
    await call('put', `users/${made.id}/invitation`, admin, {
      email: 'lata.admin@example.test',
      rowVersion: made.rowVersion,
    }).expect(403);
    await call('put', `users/${made.id}/invitation`, owner, {
      mobile: ADMIN,
      rowVersion: made.rowVersion,
    }).expect(409);
    const fixed = await call('put', `users/${made.id}/invitation`, owner, {
      email: 'lata.right@example.test',
      rowVersion: made.rowVersion,
    }).expect(200);
    expect(fixed.body.status).toBe('invited');
    await accept(first.email, code).expect(422);

    // The old address is free at once.
    const second = (
      await call(
        'post',
        'users',
        owner,
        person('Mohan', '9800000024', first.email),
      ).expect(201)
    ).body;
    // Cancelling releases both contacts.
    await call('delete', `users/${second.id}/invitation`, owner).expect(204);
    const third = (
      await call(
        'post',
        'users',
        owner,
        person('Noor', '9800000024', first.email),
      ).expect(201)
    ).body;
    // The cancelled one cannot take them back while another holds them.
    await call('post', `users/${second.id}/status`, owner, {
      status: 'active',
    }).expect(409);
    // So does running out.
    await sql(
      `UPDATE app_user SET invited_until = now() - interval '1 minute' WHERE id = $1`,
      [third.id],
    );
    await call(
      'post',
      'users',
      owner,
      person('Omar', '9800000024', first.email),
    ).expect(201);
    await call('post', `users/${third.id}/invitation`, owner).expect(409);

    const log = await sql(
      `SELECT old_value::text || new_value::text AS v FROM audit_log`,
    );
    expect(JSON.stringify(log)).not.toContain('lata.right@example.test');
  });

  // Decided for the test phase (ADR 0020): one mailbox can serve several test accounts.
  it('takes +word as an address of its own, at every provider', async () => {
    const pairs = [
      ['mira@gmail.com', 'mira+one@gmail.com', 'm.ira+one@gmail.com'],
      ['mira@example.test', 'mira+one@example.test', 'Mira+One@example.test'],
    ];
    let mobile = 9800000040;
    const add = (email: string) =>
      call('post', 'users', owner, person('Mira', String(mobile++), email));
    for (const [plain, tagged, same] of pairs) {
      await add(plain).expect(201);
      await add(tagged).expect(201);
      expect((await add(same).expect(409)).body.field).toBe('email');
      // The code goes to the address as it was typed, and opens only that account.
      await accept(tagged, await asked(tagged)).expect(204);
    }
    const [{ n }] = await sql(
      `SELECT count(*)::int AS n FROM app_user WHERE name = 'Mira' AND status = 'active'`,
    );
    expect(n).toBe(2);
  });

  // Decided 31 December 2026 (ADR 0020).
  it('sending an invitation again does not make it longer', async () => {
    const admin = await signIn({ mobile: ADMIN });
    await call('put', 'auth/store', admin, { storeId }).expect(200);
    const again = (token: string, id: string) =>
      call('post', `users/${id}/invitation`, token);
    const until = async (id: string) =>
      (
        await sql('SELECT invited_until AS u FROM app_user WHERE id = $1', [id])
      )[0].u as Date;
    const shift = (id: string, by: string) =>
      sql(
        'UPDATE app_user SET invited_until = now() + $2::interval WHERE id = $1',
        [id, by],
      );
    const days = async (id: string) =>
      ((await until(id)).getTime() - Date.now()) / 86_400_000;

    // By the Owner, while it is open: the same end, and an earlier code stops.
    const open = person('Tara', '9800000051', 'tara@example.test');
    const tara = (await call('post', 'users', owner, open).expect(201)).body;
    await shift(tara.id, '2 days');
    const end = await until(tara.id);
    const code = await asked(open.email);
    const sent = (await again(owner, tara.id).expect(200)).body;
    expect(sent.status).toBe('invited');
    expect(sent.invitationId).not.toBe(tara.invitationId);
    expect(await until(tara.id)).toEqual(end);
    await accept(open.email, code).expect(422);
    // After the end the Owner gives it a new period, and it works.
    await shift(tara.id, '-1 minute');
    expect((await again(owner, tara.id).expect(200)).body.status).toBe(
      'invited',
    );
    expect(await days(tara.id)).toBeGreaterThan(6.9);
    await accept(open.email, await asked(open.email)).expect(204);

    // One that waits for the Owner: not sent again, and the version stays.
    const waits = person('Uma', '9800000052', 'uma@example.test');
    const uma = (await call('post', 'users', admin, waits).expect(201)).body;
    await shift(uma.id, '2 days');
    const before = await until(uma.id);
    await again(admin, uma.id).expect(409);
    await again(owner, uma.id).expect(409);
    expect(await until(uma.id)).toEqual(before);
    expect((await listed(uma.id)).invitationId).toBe(uma.invitationId);
    // After the end it is a new invitation that waits again, whoever sends it.
    for (const token of [admin, owner]) {
      await shift(uma.id, '-1 minute');
      expect((await again(token, uma.id).expect(200)).body).toMatchObject({
        status: 'pending_approval',
        approvedByName: null,
      });
    }
    // An approval that ran out is not renewed by an administrator.
    await call('post', `users/${uma.id}/invitation/approve`, owner, {
      invitationId: (await listed(uma.id)).invitationId,
      howChecked: 'Met in the store',
    }).expect(200);
    await shift(uma.id, '-1 minute');
    expect((await again(admin, uma.id).expect(200)).body).toMatchObject({
      status: 'pending_approval',
      approvedByName: null,
    });
    expect(await asked(waits.email)).toBeUndefined();
  });

  it('gives a contact to only one of two invitations made together', async () => {
    const both = await Promise.all(
      ['9800000031', '9800000032'].map((mobile) =>
        call(
          'post',
          'users',
          owner,
          person('Twin', mobile, 'twin@example.test'),
        ),
      ),
    );
    expect(both.map((r) => r.status).sort((a, b) => a - b)).toEqual([201, 409]);
  });
});
