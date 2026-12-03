import { registerAs } from '@nestjs/config';
import type { NodeEnv } from './env.validation.js';

export interface AppConfig {
  nodeEnv: NodeEnv;
  port: number;
  observeAppKey: string;
  observeAppSecret: string;
}

export const appConfig = registerAs(
  'app',
  (): AppConfig => ({
    nodeEnv: (process.env.NODE_ENV as NodeEnv | undefined) ?? 'development',
    port: Number(process.env.PORT ?? 3000),
    observeAppKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
    observeAppSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
  }),
);
