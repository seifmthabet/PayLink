import { Module } from '@nestjs/common';
import { DATABASE_CONNECTION, type Database } from '../../database/index.js';
import { AUDIT_PORT, AuditModule } from '../audit/index.js';
import { LIMITS_PORT, SettingsModule } from '../settings/index.js';
import { WalletsModule } from '../wallets/index.js';
import { ACCOUNT_REPOSITORY_PORT } from './application/account.repository.port.js';
import { ACCOUNT_TRANSACTION_PORT } from './application/account-transaction.port.js';
import { PASSWORD_HASHER_PORT } from './application/password-hasher.port.js';
import { SECURITY_AUDIT_LOGGER } from './application/security-audit-logger.port.js';
import { TOKEN_ISSUER_PORT } from './application/token-issuer.port.js';
import { CurrentAccountController } from './api/current-account.controller.js';
import { LoginController } from './api/login.controller.js';
import { RegistrationController } from './api/registration.controller.js';
import { VerificationController } from './api/verification.controller.js';
import { SupportAccountStatusController } from './api/support-account-status.controller.js';
import { SupportUserStatusController } from './api/support-user-status.controller.js';
import { GetCurrentAccountService } from './application/get-current-account.service.js';
import { LoginService } from './application/login.service.js';
import { RegisterCustomerService } from './application/register-customer.service.js';
import { VerifyCustomerService } from './application/verify-customer.service.js';
import { UpdateAccountStatusService } from './application/update-account-status.service.js';
import { DrizzleAccountRepository } from './infrastructure/drizzle-account.repository.js';
import { DrizzleAccountTransaction } from './infrastructure/drizzle-account-transaction.js';
import { JwtTokenIssuerAdapter } from './infrastructure/jwt-token-issuer.adapter.js';
import { NestSecurityAuditLogger } from './infrastructure/nest-security-audit.logger.js';
import { ScryptPasswordHasherAdapter } from './infrastructure/scrypt-password-hasher.adapter.js';
import {
  ACCOUNT_VERIFICATION_PORT,
} from './application/account-verification.port.js';
import {
  AGENT_CUSTOMER_AUTHORIZATION_PORT,
  AGENT_CUSTOMER_AUTHORIZATION_REPOSITORY_PORT,
  type AgentCustomerAuthorizationRepositoryPort,
} from './application/agent-customer-authorization.port.js';
import { AgentCustomerAuthorizationService } from './application/agent-customer-authorization.service.js';
import { DrizzleAccountVerificationAdapter } from './infrastructure/drizzle-account-verification.adapter.js';
import { DrizzleAgentCustomerAuthorizationRepository } from './infrastructure/drizzle-agent-customer-authorization.repository.js';

/**
 * Accounts module: `accounts.account`, registration, login, the current
 * account and admin verification. It depends on wallets for provisioning and
 * on audit/settings through their public indexes; wallets never imports it.
 */
@Module({
  imports: [AuditModule, SettingsModule, WalletsModule],
  controllers: [
    RegistrationController,
    LoginController,
    CurrentAccountController,
    VerificationController,
    SupportAccountStatusController,
    SupportUserStatusController,
  ],
  providers: [
    {
      provide: ACCOUNT_REPOSITORY_PORT,
      useFactory: (db: Database) => new DrizzleAccountRepository(db),
      inject: [DATABASE_CONNECTION],
    },
    DrizzleAccountTransaction,
    { provide: ACCOUNT_TRANSACTION_PORT, useExisting: DrizzleAccountTransaction },
    ScryptPasswordHasherAdapter,
    DrizzleAccountVerificationAdapter,
    {
      provide: ACCOUNT_VERIFICATION_PORT,
      useExisting: DrizzleAccountVerificationAdapter,
    },
    DrizzleAgentCustomerAuthorizationRepository,
    {
      provide: AGENT_CUSTOMER_AUTHORIZATION_REPOSITORY_PORT,
      useExisting: DrizzleAgentCustomerAuthorizationRepository,
    },
    {
      provide: AgentCustomerAuthorizationService,
      useFactory: (
        repository: AgentCustomerAuthorizationRepositoryPort,
        audit: ConstructorParameters<typeof AgentCustomerAuthorizationService>[1],
      ) => new AgentCustomerAuthorizationService(repository, audit),
      inject: [AGENT_CUSTOMER_AUTHORIZATION_REPOSITORY_PORT, AUDIT_PORT],
    },
    {
      provide: AGENT_CUSTOMER_AUTHORIZATION_PORT,
      useExisting: AgentCustomerAuthorizationService,
    },
    { provide: PASSWORD_HASHER_PORT, useExisting: ScryptPasswordHasherAdapter },
    JwtTokenIssuerAdapter,
    { provide: TOKEN_ISSUER_PORT, useExisting: JwtTokenIssuerAdapter },
    NestSecurityAuditLogger,
    { provide: SECURITY_AUDIT_LOGGER, useExisting: NestSecurityAuditLogger },
    {
      provide: RegisterCustomerService,
      useFactory: (
        transactions: ConstructorParameters<typeof RegisterCustomerService>[0],
        passwordHasher: ConstructorParameters<typeof RegisterCustomerService>[1],
        tokenIssuer: ConstructorParameters<typeof RegisterCustomerService>[2],
      ) => new RegisterCustomerService(transactions, passwordHasher, tokenIssuer),
      inject: [ACCOUNT_TRANSACTION_PORT, PASSWORD_HASHER_PORT, TOKEN_ISSUER_PORT],
    },
    {
      provide: LoginService,
      useFactory: (
        accounts: ConstructorParameters<typeof LoginService>[0],
        passwordHasher: ConstructorParameters<typeof LoginService>[1],
        tokenIssuer: ConstructorParameters<typeof LoginService>[2],
        audit: ConstructorParameters<typeof LoginService>[3],
        securityLogger: ConstructorParameters<typeof LoginService>[4],
      ) =>
        new LoginService(
          accounts,
          passwordHasher,
          tokenIssuer,
          audit,
          securityLogger,
        ),
      inject: [
        ACCOUNT_REPOSITORY_PORT,
        PASSWORD_HASHER_PORT,
        TOKEN_ISSUER_PORT,
        AUDIT_PORT,
        SECURITY_AUDIT_LOGGER,
      ],
    },
    {
      provide: VerifyCustomerService,
      useFactory: (
        transactions: ConstructorParameters<typeof VerifyCustomerService>[0],
      ) => new VerifyCustomerService(transactions),
      inject: [ACCOUNT_TRANSACTION_PORT],
    },
    {
      provide: UpdateAccountStatusService,
      useFactory: (
        transactions: ConstructorParameters<typeof UpdateAccountStatusService>[0],
      ) => new UpdateAccountStatusService(transactions),
      inject: [ACCOUNT_TRANSACTION_PORT],
    },
    {
      provide: GetCurrentAccountService,
      useFactory: (
        accounts: ConstructorParameters<typeof GetCurrentAccountService>[0],
        limits: ConstructorParameters<typeof GetCurrentAccountService>[1],
      ) => new GetCurrentAccountService(accounts, limits),
      inject: [ACCOUNT_REPOSITORY_PORT, LIMITS_PORT],
    },
  ],
  exports: [
    GetCurrentAccountService,
    LoginService,
    ACCOUNT_VERIFICATION_PORT,
    AGENT_CUSTOMER_AUTHORIZATION_PORT,
  ],
})
export class AccountsModule {}
