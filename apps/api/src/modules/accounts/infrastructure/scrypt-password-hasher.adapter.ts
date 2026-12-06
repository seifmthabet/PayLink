import { Inject, Injectable } from '@nestjs/common';
import { PasswordHasher } from '@nestjs/authentication';
import type { PasswordHasherPort } from '../application/password-hasher.port.js';

/**
 * Wraps `@nestjs/authentication`'s scrypt hasher. The application layer only
 * sees `PasswordHasherPort`, so it stays framework-free.
 */
@Injectable()
export class ScryptPasswordHasherAdapter implements PasswordHasherPort {
  constructor(
    @Inject(PasswordHasher) private readonly passwordHasher: PasswordHasher,
  ) {}

  hash(password: string): Promise<string> {
    return this.passwordHasher.hash(password);
  }

  verify(password: string, encoded: string | null): Promise<boolean> {
    return this.passwordHasher.verify(password, encoded);
  }
}
