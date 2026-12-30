/** The stored values of a change as one readable line. */
export function changes(
  before: Record<string, unknown> | null,
  after: Record<string, unknown> | null,
): string {
  if (!before || !after) return '';
  const text = (value: unknown): string =>
    value === null || value === ''
      ? 'empty'
      : typeof value === 'object'
        ? JSON.stringify(value)
        : JSON.stringify(value).replaceAll('"', '');
  return Object.keys(after)
    .filter((key) => !['rowVersion', 'id'].includes(key))
    .filter(
      (key) =>
        key in before &&
        JSON.stringify(before[key]) !== JSON.stringify(after[key]),
    )
    .map((key) => `${key}: ${text(before[key])} to ${text(after[key])}`)
    .join('; ')
    .slice(0, 500);
}

/** One CSV cell. A leading = + - @ would run as a formula in a spreadsheet. */
export function csvCell(text: string): string {
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
}
