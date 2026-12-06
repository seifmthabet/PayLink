import { DomainValidationError } from '../../../common/errors/domain.error.js';
import { Role } from '../../../common/auth/roles.enum.js';
import { createCustomerAccount } from './account.js';
import { isAccountStatus } from './account-status.js';
import { isVerificationLevel } from './verification-level.js';

const validInput = {
  id: '1f3c0f5a-70c8-4b4f-8c1a-1b2c3d4e5f60',
  name: '  Ada Lovelace  ',
  email: '  ada@example.test  ',
  phone: '+201012345678',
  identifier: 'ada@example.test',
  passwordHash: '$scrypt$ln=17,r=8,p=1$salt$hash',
};

describe('createCustomerAccount', () => {
  it('creates an active Basic customer and trims text fields', () => {
    const account = createCustomerAccount(validInput);

    expect(account).toMatchObject({
      id: validInput.id,
      role: Role.Customer,
      name: 'Ada Lovelace',
      email: 'ada@example.test',
      status: 'active',
      verificationLevel: 'basic',
    });
  });

  it.each(['id', 'name', 'email', 'phone', 'identifier', 'passwordHash'] as const)(
    'rejects a blank %s',
    (field) => {
      const label = field === 'passwordHash' ? 'password hash' : field;

      expect(() =>
        createCustomerAccount({ ...validInput, [field]: '   ' }),
      ).toThrow(
        expect.objectContaining({
          code: 'ACCOUNT_FIELD_REQUIRED',
          details: { field: label },
        }),
      );
    },
  );

  it('rejects a blank field as a domain validation error', () => {
    expect(() => createCustomerAccount({ ...validInput, name: '' })).toThrow(
      DomainValidationError,
    );
  });
});

describe('account value objects', () => {
  it('accepts only the documented verification levels', () => {
    expect(isVerificationLevel('basic')).toBe(true);
    expect(isVerificationLevel('verified')).toBe(true);
    expect(isVerificationLevel('gold')).toBe(false);
  });

  it('accepts only the documented statuses', () => {
    expect(isAccountStatus('active')).toBe(true);
    expect(isAccountStatus('blocked')).toBe(true);
    expect(isAccountStatus('deleted')).toBe(false);
  });
});
