import { createMockBillers } from './app.js';

async function main(): Promise<void> {
  const instance = await createMockBillers();
  process.stdout.write(
    `${JSON.stringify({ event: 'mock-billers-started', ports: instance.ports })}\n`,
  );
  let closing: Promise<void> | undefined;
  const shutdown = (): void => {
    closing ??= instance.close();
    void closing.catch((error: unknown) => {
      process.stderr.write(
        `${JSON.stringify({
          level: 'error',
          message: error instanceof Error ? error.message : String(error),
        })}\n`,
      );
      process.exitCode = 1;
    });
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

void main().catch((error: unknown) => {
  process.stderr.write(
    `${JSON.stringify({
      level: 'error',
      message: error instanceof Error ? error.message : String(error),
    })}\n`,
  );
  process.exitCode = 1;
});
