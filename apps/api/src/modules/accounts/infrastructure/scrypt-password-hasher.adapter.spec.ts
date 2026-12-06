import { PasswordHasher } from '@nestjs/authentication';
import { ScryptPasswordHasherAdapter } from './scrypt-password-hasher.adapter.js';

describe('ScryptPasswordHasherAdapter', () => {
  const adapter = new ScryptPasswordHasherAdapter(
    new PasswordHasher({ logN: 11 }),
  );

  it('hashes a password and verifies the original only', async () => {
    const hash = await adapter.hash('correct horse battery');

    expect(hash).toContain('$scrypt$');
    await expect(adapter.verify('correct horse battery', hash)).resolves.toBe(
      true,
    );
    await expect(adapter.verify('wrong', hash)).resolves.toBe(false);
  });

  it('answers false for an unknown account instead of throwing', async () => {
    await expect(adapter.verify('anything', null)).resolves.toBe(false);
  });
});
