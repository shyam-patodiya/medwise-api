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
 * The three default roles of PRD v1.4, section 7 (DEC-05, DEC-07, DEC-37, DEC-40).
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
      opd: 'VCEX',
      report: 'VX',
      users: 'VCED',
      permission: 'VCE',
    }),
  },
  pharmacist: {
    name: 'Pharmacist',
    rights: rights({
      inventory: 'VC',
      catalogue: 'VCE',
      purchase: 'VC',
      billing: 'VCD',
      compliance: 'VCAX',
      opd: 'VCE',
    }),
  },
};
