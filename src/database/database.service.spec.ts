import type { Pool } from 'pg';
import { DatabaseService } from './database.service.js';
import { pgTypes } from './pg-types.js';

const context = { orgId: 'org', userId: 'user', storeIds: ['s1', 's2'] };

function setup() {
  const client = {
    query: vi.fn().mockResolvedValue({ rows: [] }),
    release: vi.fn(),
  };
  const pool = { on: vi.fn(), connect: vi.fn().mockResolvedValue(client) };
  const service = new DatabaseService(
    pool as unknown as Pool,
    pool as unknown as Pool,
  );
  const statements = () =>
    client.query.mock.calls.map(([sql]) => sql as string);
  return { client, service, statements };
}

describe('DatabaseService.withContext', () => {
  it('sets the owner, user and stores before the work, then commits', async () => {
    const { client, service, statements } = setup();
    await service.withContext(context, (c) => c.query('WORK'));

    expect(statements()[0]).toBe('BEGIN');
    expect(client.query.mock.calls[1][1]).toEqual(['org', 'user', '{s1,s2}']);
    expect(statements().slice(2)).toEqual(['WORK', 'COMMIT']);
    expect(client.release).toHaveBeenCalledWith(false);
  });

  it('rolls back and passes the error on', async () => {
    const { client, service, statements } = setup();
    const work = () => Promise.reject(new Error('no stock'));

    await expect(service.withContext(context, work)).rejects.toThrow(
      'no stock',
    );
    expect(statements().at(-1)).toBe('ROLLBACK');
    expect(statements()).not.toContain('COMMIT');
    expect(client.release).toHaveBeenCalledWith(false);
  });
});

describe('pgTypes', () => {
  it('reads paise as a number and refuses unsafe values', () => {
    const parse = pgTypes.getTypeParser(20, 'text') as (v: string) => unknown;
    expect(parse('4200')).toBe(4200);
    expect(() => parse('9007199254740993')).toThrow(RangeError);
  });

  it('keeps a date as text', () => {
    const parse = pgTypes.getTypeParser(1082, 'text') as (v: string) => unknown;
    expect(parse('2030-01-31')).toBe('2030-01-31');
  });
});
