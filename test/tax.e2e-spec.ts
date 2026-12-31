import { readFileSync } from 'node:fs';
import { adminUrl, bearer, startApp } from './support/app.js';

const OWNER = '9800000001';
const LOGICWISE = '9800000099';
const GSTIN = '27AAAAA0000A1Z5';
const certificate = {
  kind: 'certificate',
  reference: 'REG-1',
  date: '2024-04-01',
  scan: 'data:image/png;base64,AAAA',
};
const found = {
  source: 'portal',
  sourceName: '',
  checkedOn: '2024-05-01',
  legalName: 'Demo Pharmacy Pvt Ltd',
  tradeName: 'Demo',
  state: 'active',
  stateCode: 'MH',
  effectiveFrom: '2024-04-01',
};
const submission = (from: string, gstRegistrationId: string) => ({
  status: 'registered',
  gstRegistrationId,
  from,
  evidence: certificate,
  note: '',
});

describe.skipIf(!adminUrl)('legal entity and tax status (e2e)', () => {
  let server: Awaited<ReturnType<typeof startApp>>;
  let owner: string;
  let logicwise: string;
  let registration: string;

  const call = (
    method: 'get' | 'post' | 'put',
    path: string,
    token: string,
    body?: object,
  ) => {
    const test = server.api()[method](`/api/v1/${path}`).set(bearer(token));
    return body ? test.send(body) : test;
  };
  const decide = (id: string, body: object) =>
    call('post', `console/tax-checks/${id}/decision`, logicwise, {
      ok: true,
      complete: true,
      note: '',
      verification: found,
      ...body,
    });

  beforeAll(async () => {
    server = await startApp('medwise_e2e_tax');
    await server.db.query(readFileSync('database/seed-dev.sql', 'utf8'));
    await server.db.query(
      `INSERT INTO app_user (name, mobile, is_platform) VALUES ('Logicwise', '${LOGICWISE}', true)`,
    );
    owner = (await server.signIn(OWNER)).token;
    const storeId = (await server.db.query('SELECT id FROM store')).rows[0].id;
    await call('put', 'auth/store', owner, { storeId }).expect(200);
    logicwise = (await server.signIn(LOGICWISE)).token;
  }, 60_000);

  afterAll(() => server?.stop());

  it('starts as Pending, with one legal entity and checked GSTINs', async () => {
    const posting = (await call('get', 'tax/posting', owner).expect(200)).body;
    expect(posting).toMatchObject({
      ok: false,
      status: 'pending',
      block: 'missing',
    });
    await call('post', 'tax/registrations', owner, { gstin: GSTIN }).expect(
      409,
    );
    await call('post', 'tax/entity', owner, {
      legalName: 'Demo Pharmacy Pvt Ltd',
    }).expect(201);
    expect(
      (
        await call('post', 'tax/entity', owner, { legalName: 'Second' }).expect(
          409,
        )
      ).body.code,
    ).toBe('ONE_ENTITY');
    await call('post', 'tax/registrations', owner, { gstin: 'WRONG' }).expect(
      422,
    );
    registration = (
      await call('post', 'tax/registrations', owner, {
        gstin: GSTIN.toLowerCase(),
      }).expect(201)
    ).body.id;
    const other = await call('post', 'tax/registrations', owner, {
      gstin: '29BBBBB0000B1Z5',
    }).expect(422);
    expect(other.body.message).toContain('another PAN');
  });

  it('puts a status in use only after the check by Logicwise', async () => {
    const withoutProof = {
      ...submission('2024-04-01', registration),
      evidence: { ...certificate, scan: '' },
    };
    expect(
      (await call('post', 'tax/status', owner, withoutProof).expect(422)).body
        .field,
    ).toBe('scan');
    const sent = (
      await call(
        'post',
        'tax/status',
        owner,
        submission('2024-04-01', registration),
      ).expect(201)
    ).body;
    expect(sent.state).toBe('waiting');
    await call(
      'post',
      'tax/status',
      owner,
      submission('2024-04-01', registration),
    ).expect(409);

    await call('get', 'console/tax-checks', owner).expect(403);
    const waiting = (
      await call(
        'get',
        'console/tax-checks?state=waiting&search=demo',
        logicwise,
      ).expect(200)
    ).body;
    expect(waiting).toMatchObject({
      total: 1,
      items: [
        { storeName: 'Demo Store', accountName: 'Demo Pharmacy', gstin: GSTIN },
      ],
    });

    expect(
      (
        await decide(sent.id, {
          verification: { ...found, state: 'cancelled' },
        }).expect(422)
      ).body.field,
    ).toBe('foundState');
    expect(
      (
        await decide(sent.id, {
          verification: { ...found, legalName: 'Someone Else' },
        }).expect(422)
      ).body.field,
    ).toBe('foundName');
    expect((await decide(sent.id, {}).expect(200)).body.state).toBe('current');
    await decide(sent.id, {}).expect(409);

    const posting = (await call('get', 'tax/posting', owner).expect(200)).body;
    expect(posting).toMatchObject({
      ok: true,
      status: 'registered',
      gstin: GSTIN,
      legalName: 'Demo Pharmacy Pvt Ltd',
    });
  });

  it('keeps periods apart and stops posting when the registration closes', async () => {
    const early = await call(
      'post',
      'tax/status',
      owner,
      submission('2024-04-01', registration),
    ).expect(422);
    expect(early.body.field).toBe('from');
    const next = (
      await call(
        'post',
        'tax/status',
        owner,
        submission('2025-04-01', registration),
      ).expect(201)
    ).body;
    await decide(next.id, {}).expect(200);
    const overview = (await call('get', 'tax/overview', owner).expect(200))
      .body;
    expect(
      overview.profiles.map((p: { from: string; to: string }) => [
        p.from,
        p.to,
      ]),
    ).toEqual([
      ['2025-04-01', ''],
      ['2024-04-01', '2025-03-31'],
    ]);
    expect(overview.registrations[0].stores).toEqual(['Demo Store']);
    expect(overview.earliest).toBe('2025-04-02');

    await call('post', `tax/registrations/${registration}/close`, owner, {
      reason: 'Surrendered',
    }).expect(200);
    expect(
      (await call('get', 'tax/posting', owner).expect(200)).body,
    ).toMatchObject({ ok: false, block: 'registration' });
    const log = (
      await call('get', 'audit-log?type=tax&pageSize=100', owner).expect(200)
    ).body;
    expect(log.total).toBeGreaterThanOrEqual(6);
  });

  it('lets staff read the store and the posting state, and only the Owner change them', async () => {
    const roles = (await call('get', 'roles', owner).expect(200)).body as {
      id: string;
      name: string;
    }[];
    const storeId = (await server.db.query('SELECT id FROM store')).rows[0].id;
    await call('post', 'users', owner, {
      name: 'Counter',
      mobile: '9800000071',
      email: 'counter@example.test',
      roleId: roles.find((r) => r.name === 'Cashier')!.id,
      storeIds: [storeId],
    }).expect(201);
    await server.accept('9800000071');
    const staff = (await server.signIn('9800000071')).token;
    for (const path of [
      'store',
      'store/settings',
      'account/settings',
      'tax/posting',
    ]) {
      await call('get', path, staff).expect(200);
    }
    await call('get', 'tax/overview', staff).expect(403);
    await call('post', 'tax/entity', staff, { legalName: 'Mine' }).expect(403);
    await call('put', 'store/settings', staff, {}).expect(403);
    await call('put', 'account/settings', staff, {}).expect(403);
  });
  it('uses a new legal name only after the check, and never for the past', async () => {
    const entity = (await call('get', 'tax/overview', owner).expect(200)).body
      .entity;
    const change = {
      legalName: 'Demo Health Pvt Ltd',
      effectiveFrom: '2025-01-01',
      evidence: certificate,
      samePan: true,
      note: '',
    };
    const other = await call('post', `tax/entity/${entity.id}/names`, owner, {
      ...change,
      samePan: false,
    }).expect(422);
    expect(other.body.field).toBe('samePan');
    const sent = (
      await call('post', `tax/entity/${entity.id}/names`, owner, change).expect(
        201,
      )
    ).body;
    expect(sent).toMatchObject({
      state: 'waiting',
      from: 'Demo Pharmacy Pvt Ltd',
      gstins: [GSTIN],
    });
    await call('post', `tax/entity/${entity.id}/names`, owner, change).expect(
      409,
    );
    expect(
      (await call('get', 'console/name-checks', logicwise).expect(200)).body,
    ).toHaveLength(1);

    const answer = (name: string) => ({
      ok: true,
      complete: true,
      note: '',
      verification: { ...found, legalName: name },
    });
    await call(
      'post',
      `console/name-checks/${sent.id}/decision`,
      logicwise,
      answer('Someone Else'),
    ).expect(422);
    const done = (
      await call(
        'post',
        `console/name-checks/${sent.id}/decision`,
        logicwise,
        answer(change.legalName),
      ).expect(200)
    ).body;
    expect(done.state).toBe('done');
    expect(done.usedFrom > change.effectiveFrom).toBe(true);
    const after = (await call('get', 'tax/overview', owner).expect(200)).body;
    expect(after.entity.legalName).toBe(change.legalName);
    expect(after.entity.names).toHaveLength(2);
  });
});
