/**
 * Test bootstrap: `ConfigModule.forRoot({ validate })` runs while `AppModule` is
 * imported, which happens before any `beforeAll` hook. Provide safe defaults so
 * importing the composition root never fails on missing environment variables;
 * tests that need their own values still override them.
 */
process.env.NODE_ENV ??= 'test';
process.env.DATABASE_URL ??=
  'postgres://postgres:dev@localhost:5432/paylink_test';
process.env.JWT_SECRET ??=
  'test-jwt-secret-0123456789abcdef0123456789abcdef';
// Prevent ConfigModule.forRoot() from picking up a local .env RABBITMQ_URL at
// import time; messaging e2e suites explicitly set it to their test broker URL.
process.env.RABBITMQ_URL ??= '';
