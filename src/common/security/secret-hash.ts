import { argon2, createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const OPTIONS = { memory: 19456, passes: 2, parallelism: 1, tagLength: 32 };

function derive(secret: string, nonce: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2('argon2id', { message: secret, nonce, ...OPTIONS }, (error, key) =>
      error ? reject(error) : resolve(key),
    );
  });
}

/** Slow hash for PINs and one-time codes. */
export async function hashSecret(secret: string): Promise<string> {
  const nonce = randomBytes(16);
  const key = await derive(secret, nonce);
  return `argon2id$${nonce.toString('base64url')}$${key.toString('base64url')}`;
}

export async function verifySecret(
  secret: string,
  stored: string | null,
): Promise<boolean> {
  const [kind, nonce, key] = (stored ?? '').split('$');
  if (kind !== 'argon2id' || !nonce || !key) return false;
  const expected = Buffer.from(key, 'base64url');
  const actual = await derive(secret, Buffer.from(nonce, 'base64url'));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** Session tokens are long and random, so a fast hash is enough and allows lookup by hash. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
