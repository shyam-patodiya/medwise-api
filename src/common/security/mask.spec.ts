import { maskContact, maskText } from './mask.js';

describe('masking of sign-in contacts', () => {
  it('keeps only enough to recognise the contact', () => {
    expect(maskContact('raj@example.com')).toBe('r•••@example.com');
    expect(maskContact('9800003210')).toBe('••••••3210');
  });

  it('masks contacts inside a sentence, and nothing else', () => {
    expect(maskText('Sign-in failed for 9800003210; raj@example.com')).toBe(
      'Sign-in failed for ••••••3210; r•••@example.com',
    );
    expect(maskText('MH-PUN-R-001 for 12345')).toBe('MH-PUN-R-001 for 12345');
  });
});
