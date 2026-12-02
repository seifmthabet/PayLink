import { AuthenticationRegistry } from '@nestjs/authentication';
import { vi } from 'vitest';
import { JwtAuthProvider } from './jwt-auth.provider.js';
import { Role } from './roles.enum.js';

describe('JwtAuthProvider', () => {
  function createRegistryMock() {
    const registerProvider = vi.fn();
    return {
      registry: {
        registerProvider,
      } as unknown as AuthenticationRegistry,
      registerProvider,
    };
  }

  it('registers itself on construction and resolves valid user claims', async () => {
    const { registry, registerProvider } = createRegistryMock();
    const provider = new JwtAuthProvider(registry);

    expect(registerProvider).toHaveBeenCalledWith(provider, {
      order: 1,
    });

    const user = await (
      provider as unknown as {
        validate: (claims: Record<string, unknown>) => Promise<unknown>;
      }
    ).validate({
      sub: 'user-123',
      role: Role.Support,
      email: 'support@paylink.example',
      name: 'Support Staff',
    });

    expect(user).toEqual({
      id: 'user-123',
      role: Role.Support,
      email: 'support@paylink.example',
      name: 'Support Staff',
    });
  });

  it('rejects claims missing a valid subject or supported role', async () => {
    const { registry } = createRegistryMock();
    const provider = new JwtAuthProvider(registry);
    const validate = (
      provider as unknown as {
        validate: (claims: Record<string, unknown>) => Promise<unknown>;
      }
    ).validate.bind(provider);

    await expect(validate({ role: Role.Customer })).resolves.toBeNull();
    await expect(validate({ sub: '   ', role: Role.Customer })).resolves.toBeNull();
    await expect(validate({ sub: 'user-1', role: 'superadmin' })).resolves.toBeNull();
  });

  it('delegates to a custom AuthenticatedUserResolver when provided', async () => {
    const resolvedUser = { id: 'db-user-1', role: Role.Admin };
    const resolver = { resolve: vi.fn().mockResolvedValue(resolvedUser) };
    const { registry } = createRegistryMock();
    const provider = new JwtAuthProvider(registry, resolver);

    const user = await (
      provider as unknown as {
        validate: (claims: Record<string, unknown>) => Promise<unknown>;
      }
    ).validate({ sub: 'db-user-1' });

    expect(resolver.resolve).toHaveBeenCalledWith({ sub: 'db-user-1' });
    expect(user).toEqual(resolvedUser);
  });
});
