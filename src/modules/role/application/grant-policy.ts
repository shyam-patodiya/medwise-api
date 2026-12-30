import {
  ACTIONS,
  MODULES,
  type PermissionModule,
  type Rights,
} from './permissions.js';

export interface RoleFacts {
  name: string;
  template: 'owner' | 'admin' | 'pharmacist' | 'custom';
  isSystem: boolean;
  changeReason: string | null;
  rights: Rights;
}

export interface Caller {
  isOwner: boolean;
  rights: Rights;
}

export const canApprove = (rights: Rights) =>
  !!rights.compliance?.includes('approve');

/** A role that can add or edit users counts as a Store Administrator role. */
export const managesUsers = (rights: Rights) =>
  !!rights.users?.some((a) => a === 'create' || a === 'edit');

export const holdsAll = (held: Rights, wanted: Rights) =>
  MODULES.every((module) =>
    (wanted[module] ?? []).every((action) => held[module]?.includes(action)),
  );

/** May the caller give this role to someone, or manage a person who has it? */
export function canGrant(caller: Caller, role: RoleFacts): boolean {
  if (role.template === 'owner') return false;
  if (caller.isOwner) return true;
  if (role.template === 'admin' || managesUsers(role.rights)) return false;
  return !canApprove(role.rights) && holdsAll(caller.rights, role.rights);
}

/** Acts on something seen under another module, so these have no view of their own. */
const WITHOUT_VIEW: PermissionModule[] = ['advance', 'refund'];

/** Puts actions in a fixed order, and any right also gives view. */
export function normaliseRights(rights: Rights): Rights {
  const result: Rights = {};
  for (const module of MODULES) {
    const wanted = rights[module] ?? [];
    if (!wanted.length) continue;
    result[module] = ACTIONS.filter(
      (a) =>
        wanted.includes(a) || (a === 'view' && !WITHOUT_VIEW.includes(module)),
    );
  }
  return result;
}

export function sameRights(a: Rights, b: Rights): boolean {
  return holdsAll(a, b) && holdsAll(b, a);
}

/** Reads the rights a screen sent; returns null when a module or action is unknown. */
export function parseRights(input: Record<string, unknown>): Rights | null {
  const rights: Rights = {};
  for (const [module, actions] of Object.entries(input)) {
    if (!MODULES.includes(module as PermissionModule)) return null;
    if (!Array.isArray(actions)) return null;
    if (!actions.every((a) => ACTIONS.includes(a))) return null;
    rights[module as PermissionModule] = actions;
  }
  return normaliseRights(rights);
}
