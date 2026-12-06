export const PASSWORD_HASHER_PORT = Symbol('PASSWORD_HASHER_PORT');

/**
 * Password hashing port. `verify()` receives `null` for an unknown account so
 * the adapter can run the library's dummy hash and keep the response time
 * independent of whether the identifier exists.
 */
export interface PasswordHasherPort {
  hash(password: string): Promise<string>;
  verify(password: string, encoded: string | null): Promise<boolean>;
}
