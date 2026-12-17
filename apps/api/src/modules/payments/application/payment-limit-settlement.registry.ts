import type {
  PaymentLimitSettlementPort,
  PaymentLimitSettlementRegistrar,
} from './biller-outcome.port.js';

/**
 * Decoupled hook that allows the fraud module to register account-limit
 * finalization/release with `BillerOutcomeHandler` without introducing a
 * circular Nest module dependency between `PaymentsModule` and `FraudModule`.
 */
export class PaymentLimitSettlementRegistry
  implements PaymentLimitSettlementPort, PaymentLimitSettlementRegistrar
{
  private port?: PaymentLimitSettlementPort;

  register(port: PaymentLimitSettlementPort): void {
    this.port = port;
  }

  async finalize(
    input: {
      readonly accountId: string;
      readonly paymentId: string;
      readonly amount: string;
    },
    options?: {
      readonly transaction?: unknown;
      readonly ignoreMissing?: boolean;
    },
  ): Promise<void> {
    await this.port?.finalize(input, options);
  }

  async release(
    input: {
      readonly accountId: string;
      readonly paymentId: string;
      readonly amount: string;
      readonly reason?: string;
    },
    options?: {
      readonly transaction?: unknown;
      readonly ignoreMissing?: boolean;
    },
  ): Promise<void> {
    await this.port?.release(input, options);
  }
}
