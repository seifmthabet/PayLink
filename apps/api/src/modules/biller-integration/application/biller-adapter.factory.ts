import {
  ConflictDomainError,
  DomainValidationError,
  ExternalGatewayError,
} from '../../../common/errors/domain.error.js';
import { BILLER_CODE_PATTERN } from './biller-adapter.types.js';
import type { BillerAdapter } from './ports/biller-adapter.port.js';

/**
 * Finds the adapter for a biller code (hard case 8: adding a biller adds an
 * adapter and one registration line, nothing else).
 *
 * A plain class: the infrastructure providers build it from the list of
 * registered adapters. A broken registration (a malformed or duplicated code)
 * fails when the application starts, not when the first payment arrives.
 */
export class BillerAdapterFactory {
  private readonly byCode = new Map<string, BillerAdapter>();

  constructor(adapters: readonly BillerAdapter[]) {
    for (const adapter of adapters) {
      if (!BILLER_CODE_PATTERN.test(adapter.code)) {
        throw new DomainValidationError(
          `Biller adapter code "${adapter.code}" is not valid`,
          'BILLER_ADAPTER_INVALID_CODE',
          { code: adapter.code },
        );
      }

      if (this.byCode.has(adapter.code)) {
        throw new ConflictDomainError(
          `More than one adapter is registered for biller "${adapter.code}"`,
          'BILLER_ADAPTER_DUPLICATE',
          { code: adapter.code },
        );
      }

      this.byCode.set(adapter.code, adapter);
    }
  }

  /**
   * The adapter for a catalog biller code. Matching is exact and case-sensitive.
   * A biller in the catalog with no adapter is a setup problem, not a customer
   * mistake, so it surfaces as a gateway error.
   */
  forCode(code: string): BillerAdapter {
    const adapter = this.byCode.get(code);

    if (!adapter) {
      throw new ExternalGatewayError(
        `No adapter is registered for biller "${code}"`,
        'BILLER_ADAPTER_NOT_REGISTERED',
        { code },
      );
    }

    return adapter;
  }

  has(code: string): boolean {
    return this.byCode.has(code);
  }

  /** Registered biller codes in alphabetical order. */
  registeredCodes(): string[] {
    return [...this.byCode.keys()].sort();
  }
}
