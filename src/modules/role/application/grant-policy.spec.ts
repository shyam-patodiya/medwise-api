import {
  canGrant,
  normaliseRights,
  parseRights,
  type RoleFacts,
} from './grant-policy.js';

const role = (over: Partial<RoleFacts>): RoleFacts => ({
  name: 'Helper',
  template: 'custom',
  isSystem: false,
  changeReason: null,
  rights: { purchase: ['view'] },
  ...over,
});
const admin = { isOwner: false, rights: { purchase: ['view' as const] } };
const owner = { isOwner: true, rights: {} };

describe('grant policy', () => {
  it('never gives the Owner role', () => {
    expect(canGrant(owner, role({ template: 'owner' }))).toBe(false);
  });

  it('limits a person who is not the Owner', () => {
    expect(canGrant(admin, role({}))).toBe(true);
    expect(canGrant(admin, role({ template: 'admin' }))).toBe(false);
    expect(canGrant(admin, role({ rights: { billing: ['view'] } }))).toBe(
      false,
    );
    expect(
      canGrant(admin, role({ rights: { compliance: ['view', 'approve'] } })),
    ).toBe(false);
  });

  it('treats a role that manages users as a Store Administrator', () => {
    const rights = { users: ['view' as const, 'create' as const] };
    expect(canGrant({ isOwner: false, rights }, role({ rights }))).toBe(false);
  });

  it('adds view to any right and refuses unknown words', () => {
    expect(normaliseRights({ billing: ['create'] })).toEqual({
      billing: ['view', 'create'],
    });
    expect(parseRights({ billing: ['delete'] })).toBeNull();
    expect(parseRights({ payroll: ['view'] })).toBeNull();
  });
});
