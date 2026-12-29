export const MODULES = [
  'inventory',
  'catalogue',
  'purchase',
  'billing',
  'compliance',
  'opd',
  'report',
  'users',
  'permission',
] as const;
export const ACTIONS = [
  'view',
  'create',
  'edit',
  'deactivate',
  'approve',
  'export',
] as const;

export type PermissionModule = (typeof MODULES)[number];
export type PermissionAction = (typeof ACTIONS)[number];
export type Rights = Partial<Record<PermissionModule, PermissionAction[]>>;
