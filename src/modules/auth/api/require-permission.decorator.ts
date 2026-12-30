import { SetMetadata } from '@nestjs/common';
import type {
  PermissionAction,
  PermissionModule,
} from '../../role/application/permissions.js';

export const PERMISSION = 'permission';

export interface RequiredPermission {
  module: PermissionModule;
  action: PermissionAction;
}

/** The route needs this right in the store of the session. */
export const RequirePermission = (
  module: PermissionModule,
  action: PermissionAction,
) => SetMetadata(PERMISSION, [{ module, action }]);

/** The route needs one of these rights, e.g. ['opd', 'view'], ['billing', 'create']. */
export const RequireAnyPermission = (
  ...rights: [PermissionModule, PermissionAction][]
) =>
  SetMetadata(
    PERMISSION,
    rights.map(([module, action]) => ({ module, action })),
  );
