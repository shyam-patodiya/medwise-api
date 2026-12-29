import { Transform } from 'class-transformer';
import { ValidateIf } from 'class-validator';

/** Trims the text. An empty text becomes null, so a form can clear a field. */
export const TrimToNull = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() || null : value,
  );

export const Trim = () =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );

/** The field may be left out, but not sent as null. */
export const Optional = () => ValidateIf((_dto, value) => value !== undefined);
