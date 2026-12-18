import { Module, type MiddlewareConsumer, type NestModule } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_FILTER, APP_PIPE } from '@nestjs/core';
import { AuthenticationModule, type Duration } from '@nestjs/authentication';
import { AuthorizationModule } from '@nestjs/authorization';
import { createObserveModule } from '@nestjs/observe';
import { AuthModule } from './common/auth/auth.module.js';
import { GlobalExceptionFilter } from './common/filters/global-exception.filter.js';
import { RequestIdMiddleware } from './common/http/request-id.middleware.js';
import { HealthController } from './common/health/health.controller.js';
import { createGlobalValidationPipe } from './common/pipes/validation.pipe.js';
import {
  appConfig,
  authConfig,
  databaseConfig,
  limitsConfig,
  paymentRequeryConfig,
  rabbitmqConfig,
  validateEnv,
  type AuthConfig,
} from './config/index.js';
import { DatabaseModule } from './database/index.js';
import { MessagingModule } from './messaging/index.js';
import { BillerCatalogModule } from './modules/biller-catalog/index.js';
import { BillInquiryModule } from './modules/bill-inquiry/index.js';
import { AccountsModule } from './modules/accounts/index.js';
import { AuditModule } from './modules/audit/index.js';
import { SettingsModule } from './modules/settings/index.js';
import { PaymentsModule } from './modules/payments/index.js';
import { PaymentOrchestrationModule } from './modules/payment-orchestration/index.js';
import { WalletsModule } from './modules/wallets/index.js';
import { OutboxModule } from './modules/outbox/index.js';
import { BillerIntegrationModule } from './modules/biller-integration/index.js';
import { NotificationsModule } from './modules/notifications/index.js';
import { FeesModule } from './modules/fees/index.js';
import { FraudModule } from './modules/fraud/index.js';
import { ReconciliationModule } from './modules/reconciliation/index.js';

export const { ObserveModule, ObserveInstrument } = createObserveModule();

@Module({
  imports: [
    // Distributed tracing, auto-correlated logs, request/job metrics, error
    // telemetry, alarms, and more — out of the box. Sign up at https://observe.nestjs.com,
    // then run `npx @nestjs/observe link` to write your key pair into .env.
    ObserveModule.forRoot({
      appKey: process.env.OBSERVE_APP_KEY ?? 'YOUR_APP_KEY',
      appSecret: process.env.OBSERVE_APP_SECRET ?? 'YOUR_APP_SECRET',
      serviceId: 'api',
    }),
    ConfigModule.forRoot({
      isGlobal: true,
      load: [
        appConfig,
        authConfig,
        databaseConfig,
        limitsConfig,
        rabbitmqConfig,
        paymentRequeryConfig,
      ],
      validate: validateEnv,
    }),
    AuthenticationModule.forRootAsync({
      inject: [authConfig.KEY],
      useFactory: (auth: AuthConfig) => ({
        accessToken: {
          key: auth.jwtSecret,
          ttl: auth.jwtExpiresIn as Duration,
          ...(auth.jwtIssuer ? { issuer: auth.jwtIssuer } : {}),
          ...(auth.jwtAudience ? { audience: auth.jwtAudience } : {}),
        },
        refreshToken: false,
      }),
    }),
    AuthorizationModule.forRoot(),
    DatabaseModule,
    MessagingModule,
    AuditModule,
    SettingsModule,
    BillerCatalogModule,
    BillInquiryModule,
    AccountsModule,
    AuthModule,
    PaymentsModule,
    PaymentOrchestrationModule,
    WalletsModule,
    OutboxModule,
    BillerIntegrationModule,
    NotificationsModule,
    FeesModule,
    FraudModule,
    ReconciliationModule,
  ],
  controllers: [HealthController],
  providers: [
    {
      provide: APP_PIPE,
      useFactory: createGlobalValidationPipe,
    },
    {
      provide: APP_FILTER,
      useClass: GlobalExceptionFilter,
    },
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestIdMiddleware).forRoutes('*');
  }
}
