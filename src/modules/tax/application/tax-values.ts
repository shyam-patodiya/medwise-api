export const GSTIN = /^\d{2}[A-Z]{5}\d{4}[A-Z][0-9A-Z]Z[0-9A-Z]$/;

/** The first two digits of a GSTIN are the GST state code. */
const STATE_DIGITS: Record<string, string> = {
  '01': 'JK',
  '02': 'HP',
  '03': 'PB',
  '04': 'CH',
  '05': 'UK',
  '06': 'HR',
  '07': 'DL',
  '08': 'RJ',
  '09': 'UP',
  '10': 'BR',
  '11': 'SK',
  '12': 'AR',
  '13': 'NL',
  '14': 'MN',
  '15': 'MZ',
  '16': 'TR',
  '17': 'ML',
  '18': 'AS',
  '19': 'WB',
  '20': 'JH',
  '21': 'OD',
  '22': 'CG',
  '23': 'MP',
  '24': 'GJ',
  '26': 'DH',
  '27': 'MH',
  '29': 'KA',
  '30': 'GA',
  '31': 'LD',
  '32': 'KL',
  '33': 'TN',
  '34': 'PY',
  '35': 'AN',
  '36': 'TS',
  '37': 'AP',
  '38': 'LA',
};
export const stateOfGstin = (gstin: string): string =>
  STATE_DIGITS[gstin.slice(0, 2)] ?? '';
/** Characters 3 to 12 of a GSTIN are the PAN. */
export const panOfGstin = (gstin: string): string => gstin.slice(2, 12);
/** Names are compared without case, spaces and punctuation. */
export const sameName = (a: string, b: string): boolean => {
  const key = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
  return key(a) === key(b);
};
/** The day before a 'YYYY-MM-DD' day, or after it with 1. */
export const addDays = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
