import { registerAs } from '@nestjs/config';

export interface AuthConfig {
  jwtSecret: string;
  jwtExpiresIn: string;
  jwtIssuer?: string;
  jwtAudience?: string;
}

export const authConfig = registerAs('auth', (): AuthConfig => {
  const issuer = process.env.JWT_ISSUER?.trim();
  const audience = process.env.JWT_AUDIENCE?.trim();

  return {
    jwtSecret: process.env.JWT_SECRET ?? '',
    jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? '15m',
    ...(issuer ? { jwtIssuer: issuer } : {}),
    ...(audience ? { jwtAudience: audience } : {}),
  };
});
