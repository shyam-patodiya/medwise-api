import { changes, csvCell } from './audit-text.js';

describe('audit text', () => {
  it('names only the fields that changed', () => {
    expect(
      changes(
        { name: 'A', city: 'Pune', rowVersion: 1 },
        { name: 'B', city: 'Pune', rowVersion: 2 },
      ),
    ).toBe('name: A to B');
    expect(changes(null, { name: 'B' })).toBe('');
  });

  it('keeps a spreadsheet from running a cell', () => {
    expect(csvCell('=1+1')).toBe(`"'=1+1"`);
    expect(csvCell('a "b"')).toBe('"a ""b"""');
  });
});
