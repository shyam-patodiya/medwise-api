import { billPrefix } from './stores.service.js';

describe('billPrefix', () => {
  it('uses three letters of the city and stays unique', () => {
    expect(billPrefix('Pune', [])).toBe('PUN');
    expect(billPrefix('Pune', ['PUN'])).toBe('PU2');
    expect(billPrefix('Pune', ['PUN', 'PU2'])).toBe('PU3');
  });
});
