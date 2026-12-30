import type { Request } from 'express';
import type { DbContext } from '../../../database/database.service.js';
import type { Rights } from '../../role/application/permissions.js';
import type { StoreSummary } from '../../store/application/store-access.service.js';

/** The signed-in person, rebuilt from the session on every request. */
export interface AuthContext {
  sessionId: string;
  user: {
    id: string;
    name: string;
    mobile: string;
    isPlatform: boolean;
    /** A pharmacist without a PIN of their own sets one first (USR-03). */
    mustSetPin?: boolean;
  };
  /** null for a Logicwise console user. */
  orgId: string | null;
  storeId: string | null;
  organisationName: string;
  /** roleName is the person's role in that store, for display. */
  stores: (StoreSummary & { roleName: string })[];
  isOwner: boolean;
  rights: Rights;
  labels: Record<string, string>;
  /** Of the chosen store (PLT-05). Left out until a store is chosen. */
  settings?: { pinLength: number; idleTimeoutSec: number };
  /** The counter is locked until a PIN is accepted (AUT-04). */
  locked: boolean;
  /** The session began with a one-time code, not a PIN switch. */
  byCode: boolean;
}

/** The database context of a request. Only the signed-in session supplies it. */
export function dbContext(auth: AuthContext): DbContext {
  return {
    orgId: auth.orgId!,
    userId: auth.user.id,
    storeIds: auth.stores.map((store) => store.id),
  };
}

export type AuthRequest = Request & { auth?: AuthContext };
