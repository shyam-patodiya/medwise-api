/** A contact as it may be shown or logged (DEC-53): enough to recognise, not to use. */
export function maskContact(value: string): string {
  const at = value.indexOf('@');
  return at > 0
    ? `${value[0]}•••${value.slice(at)}`
    : `••••••${value.slice(-4)}`;
}

/** Masks every email address and mobile number inside a text. */
export function maskText(text: string): string {
  return text.replace(
    /[^\s"':;,<>()]+@[^\s"':;,<>()]+\.[A-Za-z]{2,}|(?<![\w-])[6-9]\d{9}(?![\w-])/g,
    maskContact,
  );
}
