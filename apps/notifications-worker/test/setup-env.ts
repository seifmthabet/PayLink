/**
 * Test bootstrap: ConfigModule.forRoot({ validate }) runs while AppModule is
 * imported, before any beforeAll hook. Provide valid placeholder URLs so
 * importing the composition root never fails; integration tests replace these
 * values with their real container URLs before compiling their modules.
 */
process.env.NODE_ENV ??= 'test';
process.env.DATABASE_URL ??=
  'postgres://postgres:test@localhost:5432/paylink_test';
process.env.RABBITMQ_URL ??= 'amqp://guest:guest@localhost:5672';
