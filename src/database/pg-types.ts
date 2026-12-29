import { types, type CustomTypesConfig } from 'pg';

const BIGINT = 20;
const DATE = 1082;

function parseBigint(value: string): number {
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed)) {
    throw new RangeError('A bigint is too large to read as a number');
  }
  return parsed;
}

/**
 * bigint: money in paise arrives as a number, not a string.
 * date: stays 'YYYY-MM-DD', because a JavaScript Date would shift it by the time zone.
 */
export const pgTypes: CustomTypesConfig = {
  getTypeParser: (oid, format) => {
    if (format !== 'binary') {
      if (oid === BIGINT) return parseBigint;
      if (oid === DATE) return (value: string) => value;
    }
    return types.getTypeParser(oid, format);
  },
};
