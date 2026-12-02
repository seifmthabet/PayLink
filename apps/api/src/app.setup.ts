import type { INestApplication } from '@nestjs/common';
import { setupSwagger } from './common/swagger/swagger.js';

/**
 * Applies application-level HTTP and lifecycle configuration shared by `main.ts` and tests.
 */
export function configureApp(app: INestApplication): void {
  app.enableShutdownHooks();
  setupSwagger(app);
}
