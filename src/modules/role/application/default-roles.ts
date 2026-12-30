import { ACTIONS, type Rights } from './permissions.js';

/** V view, C create, E edit, D deactivate or cancel, A approve, X export. */
const rights = (letters: Record<string, string>): Rights =>
  Object.fromEntries(
    Object.entries(letters).map(([module, held]) => [
      module,
      ACTIONS.filter((action) =>
        held.includes(action === 'export' ? 'X' : action[0].toUpperCase()),
      ),
    ]),
  );

/**
 * The three default roles of PRD v1.4, section 7 (DEC-05, DEC-07, DEC-37, DEC-40),
 * with the money modules of DEC-45 to DEC-48 and the Cashier role.
 * database/seed-dev.sql holds the same values.
 */
export const DEFAULT_ROLES = {
  owner: {
    name: 'Owner',
    rights: rights({
      inventory: 'VCEDX',
      catalogue: 'VCEDX',
      purchase: 'VCEDX',
      billing: 'VCEDAX',
      payment: 'VCEDA',
      advance: 'C',
      refund: 'CA',
      compliance: 'VX',
      opd: 'VCEDX',
      report: 'VX',
      users: 'VCED',
      permission: 'VCE',
    }),
  },
  admin: {
    name: 'Store Administrator',
    rights: rights({
      inventory: 'VCEX',
      catalogue: 'V',
      purchase: 'VCEX',
      payment: 'VCED',
      advance: 'C',
      opd: 'VCEX',
      report: 'VX',
      users: 'VCED',
      permission: 'VCE',
    }),
  },
  /** A ready-made custom role (DEC-05 keeps three standard ones). */
  cashier: {
    name: 'Cashier',
    rights: rights({
      inventory: 'V',
      catalogue: 'V',
      billing: 'VC',
      payment: 'VCE',
    }),
  },
  pharmacist: {
    name: 'Pharmacist',
    rights: rights({
      inventory: 'VC',
      catalogue: 'VCE',
      purchase: 'VC',
      billing: 'VCD',
      payment: 'V',
      compliance: 'VCAX',
      opd: 'VCE',
    }),
  },
};
