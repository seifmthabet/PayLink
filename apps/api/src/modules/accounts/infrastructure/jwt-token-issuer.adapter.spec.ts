import type { TokenService } from '@nestjs/authentication';
import { Role } from '../../../common/auth/roles.enum.js';
import { createCustomerAccount } from '../domain/index.js';
import { JwtTokenIssuerAdapter } from './jwt-token-issuer.adapter.js';

describe('JwtTokenIssuerAdapter', () => {
  it('issues the access token with the claims JwtAuthProvider reads', async () => {
    const issue = vi.fn().mockResolvedValue({
      accessToken: 'signed-token',
      expiresIn: 3600,
    });
    const adapter = new JwtTokenIssuerAdapter({
      issue,
    } as unknown as TokenService);
    const account = createCustomerAccount({
      id: 'account-1',
      name: 'Ada',
      email: 'ada@example.test',
      phone: '+201012345678',
      identifier: 'ada@example.test',
      passwordHash: '$scrypt$hash',
    });

    await expect(adapter.issue(account)).resolves.toEqual({
      accessToken: 'signed-token',
      expiresIn: 3600,
    });
    expect(issue).toHaveBeenCalledWith('account-1', {
      claims: {
        role: Role.Customer,
        email: 'ada@example.test',
        name: 'Ada',
      },
    });
  });
});
