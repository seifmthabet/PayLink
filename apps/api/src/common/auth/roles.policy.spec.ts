import { Role, isRole } from './roles.enum.js';
import { Roles } from './roles.decorator.js';
import { RolesPolicy } from './roles.policy.js';
import { Logger } from '@nestjs/common';

vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});

describe('RolesPolicy and @Roles()', () => {
  const policy = new RolesPolicy();

  it('recognizes all required PayLink roles', () => {
    expect(isRole(Role.Customer)).toBe(true);
    expect(isRole(Role.Agent)).toBe(true);
    expect(isRole(Role.Support)).toBe(true);
    expect(isRole(Role.Admin)).toBe(true);
    expect(isRole('unknown')).toBe(false);
    expect(isRole(null)).toBe(false);
  });

  it('allows users whose role is in the allowed list and denies others or guests', () => {
    expect(policy.hasRole(null, [Role.Customer])).toBe(false);
    expect(
      policy.hasRole({ id: 'u-1', role: Role.Customer }, [Role.Customer]),
    ).toBe(true);
    expect(
      policy.hasRole({ id: 'u-2', role: Role.Agent }, [
        Role.Customer,
        Role.Agent,
      ]),
    ).toBe(true);
    expect(
      policy.hasRole({ id: 'u-3', role: Role.Support }, [Role.Admin]),
    ).toBe(false);
    expect(
      policy.hasRole({ id: 'u-4', role: Role.Admin }, [
        Role.Support,
        Role.Admin,
      ]),
    ).toBe(true);
  });

  it('throws when @Roles() is called without roles', () => {
    expect(() => Roles()).toThrow('@Roles() requires at least one role.');
  });
});
