import { adminUrl, startApp } from './support/app.js';

interface Operation {
  summary?: string;
  security?: unknown[];
  responses: Record<string, { content?: unknown }>;
}

// The root and health routes are probes, open on purpose.
const isProbe = (name: string) =>
  name.includes('health') || name === 'get /api/v1';

describe.skipIf(!adminUrl)('API documents (e2e)', () => {
  let server: Awaited<ReturnType<typeof startApp>>;
  let operations: [string, Operation][];

  beforeAll(async () => {
    server = await startApp('medwise_e2e_docs');
    const { body } = await server.api().get('/api/docs-json').expect(200);
    operations = Object.entries(
      body.paths as Record<string, Record<string, Operation>>,
    ).flatMap(([path, methods]) =>
      Object.entries(methods).map(([method, op]): [string, Operation] => [
        `${method} ${path}`,
        op,
      ]),
    );
  }, 60_000);

  afterAll(() => server?.stop());

  it('gives every call a summary, and every reply its format', () => {
    const bare = operations
      .filter(([name, op]) => !isProbe(name) && !op.summary)
      .map(([name]) => name);
    const shapeless = operations
      .filter(([name]) => !isProbe(name) && !name.endsWith('/export'))
      .filter(([, op]) =>
        Object.entries(op.responses).some(
          ([status, r]) => status !== '204' && !r.content,
        ),
      )
      .map(([name]) => name);
    expect({ bare, shapeless }).toEqual({ bare: [], shapeless: [] });
  });

  it('asks for a token everywhere except the open sign-in calls', () => {
    const open = operations
      .filter(([name, op]) => !isProbe(name) && !op.security?.length)
      .map(([name]) => name);
    expect(open.sort()).toEqual([
      'post /api/v1/auth/code',
      'post /api/v1/auth/invitation/start',
      'post /api/v1/auth/invitation/verify',
      'post /api/v1/auth/recovery/pin',
      'post /api/v1/auth/recovery/start',
      'post /api/v1/auth/recovery/verify',
      'post /api/v1/auth/verify',
    ]);
  });
});
