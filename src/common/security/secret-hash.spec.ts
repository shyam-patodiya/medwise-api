import { hashSecret, verifySecret } from './secret-hash.js';

describe('secret hash', () => {
  it('accepts the right secret only, and salts every hash', async () => {
    const first = await hashSecret('1234');
    expect(await verifySecret('1234', first)).toBe(true);
    expect(await verifySecret('1235', first)).toBe(false);
    expect(await hashSecret('1234')).not.toBe(first);
    expect(await verifySecret('1234', null)).toBe(false);
  });
});
