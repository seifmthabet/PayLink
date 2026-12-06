import { createCustomerAccount } from '../domain/index.js';
import { toAccountView } from './account.view.js';

describe('toAccountView', () => {
  it('never exposes the password hash or the login identifier', () => {
    const account = createCustomerAccount({
      id: 'account-1',
      name: 'Ada',
      email: 'ada@example.test',
      phone: '+201012345678',
      identifier: 'ada@example.test',
      passwordHash: 'super-secret-hash',
    });

    const view = toAccountView(account);

    expect(view).not.toHaveProperty('passwordHash');
    expect(view).not.toHaveProperty('identifier');
    expect(view).toMatchObject({
      id: 'account-1',
      email: 'ada@example.test',
      verificationLevel: 'basic',
    });
  });
});
