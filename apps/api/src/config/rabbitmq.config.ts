import { registerAs } from '@nestjs/config';

export interface RabbitMqConfig {
  url?: string;
}

export const rabbitmqConfig = registerAs('rabbitmq', (): RabbitMqConfig => {
  const raw = process.env.RABBITMQ_URL?.trim();
  return {
    url: raw && raw.length > 0 ? raw : undefined,
  };
});
