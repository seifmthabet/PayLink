import {
  loginSchema,
  registerSchema,
  verificationSchema,
} from './account.schemas.js';

const validRegistration = {
  name: 'Ada Lovelace',
  email: 'ada@example.test',
  phone: '+201012345678',
  identifier: 'ada@example.test',
  password: 'correct horse battery',
};

describe('registerSchema', () => {
  it('accepts a complete registration body', () => {
    expect(registerSchema.parse(validRegistration)).toMatchObject(
      validRegistration,
    );
  });

  it.each([
    ['email', { email: 'not-an-email' }],
    ['phone', { phone: '123' }],
    ['password', { password: 'short' }],
    ['name', { name: 'A' }],
    ['unknown key', { nickname: 'Ada' }],
  ])('rejects an invalid %s', (_field, override) => {
    expect(
      registerSchema.safeParse({ ...validRegistration, ...override }).success,
    ).toBe(false);
  });
});

describe('loginSchema', () => {
  it('requires an identifier and a password', () => {
    expect(loginSchema.safeParse({ identifier: 'ada', password: 'x' }).success).toBe(
      true,
    );
    expect(loginSchema.safeParse({ identifier: '', password: 'x' }).success).toBe(
      false,
    );
    expect(loginSchema.safeParse({ identifier: 'ada' }).success).toBe(false);
  });
});

describe('verificationSchema', () => {
  it('only accepts basic or verified', () => {
    expect(verificationSchema.safeParse({ level: 'verified' }).success).toBe(
      true,
    );
    expect(verificationSchema.safeParse({ level: 'gold' }).success).toBe(false);
  });
});
