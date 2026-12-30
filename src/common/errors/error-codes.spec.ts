import { readdirSync, readFileSync } from 'node:fs';
import { ERROR_CODES } from './error-codes.js';

describe('error codes in the API documents', () => {
  it('lists every code the source refuses with', () => {
    const listed = new Set(Object.values(ERROR_CODES).flat());
    const missing = new Set<string>();
    for (const file of readdirSync('src', {
      recursive: true,
      encoding: 'utf8',
    })) {
      if (
        !file.endsWith('.ts') ||
        file.endsWith('.spec.ts') ||
        file.endsWith('api-error.exception.ts')
      )
        continue; // its comment holds an example
      const source = readFileSync(`src/${file}`, 'utf8');
      const uses = source.matchAll(
        /(?:ApiException\(\s*\d+,|conflict\(|tooMany\(|code:)\s*'([A-Z_]+)'/g,
      );
      for (const [, code] of uses) if (!listed.has(code)) missing.add(code);
    }
    expect([...missing]).toEqual([]);
  });
});
