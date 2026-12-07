import {
  ConflictDomainError,
  DomainValidationError,
  ExternalGatewayError,
} from '../../../common/errors/domain.error.js';
import { BillerAdapterFactory } from './biller-adapter.factory.js';
import type {
  BillerPaymentResult,
  BillerStatusResult,
  BillInquiryResult,
} from './biller-adapter.types.js';
import type { BillerAdapter } from './ports/biller-adapter.port.js';

/** A minimal adapter: the factory only cares about the code. */
function adapterFor(code: string): BillerAdapter {
  return {
    code,
    capabilities: { liveInquiry: true, asyncPayments: false },
    inquire: () => Promise.resolve<BillInquiryResult>({ status: 'NOT_FOUND' }),
    pay: () => Promise.resolve<BillerPaymentResult>({ status: 'TIMEOUT' }),
    queryStatus: () =>
      Promise.resolve<BillerStatusResult>({ status: 'NOT_FOUND' }),
  };
}

describe('BillerAdapterFactory', () => {
  const electro = adapterFor('ELECTROCO');
  const aqua = adapterFor('AQUACO');

  it('resolves the adapter registered for a biller code', () => {
    const factory = new BillerAdapterFactory([electro, aqua]);

    expect(factory.forCode('ELECTROCO')).toBe(electro);
    expect(factory.forCode('AQUACO')).toBe(aqua);
  });

  it('lists the registered codes in alphabetical order', () => {
    const factory = new BillerAdapterFactory([electro, aqua]);

    expect(factory.registeredCodes()).toEqual(['AQUACO', 'ELECTROCO']);
    expect(factory.has('AQUACO')).toBe(true);
    expect(factory.has('NETCO')).toBe(false);
  });

  it('works with no adapters registered yet', () => {
    const factory = new BillerAdapterFactory([]);

    expect(factory.registeredCodes()).toEqual([]);
    expect(factory.has('ELECTROCO')).toBe(false);
  });

  describe('a biller with no adapter', () => {
    it('is a gateway error with a stable code, not a crash', () => {
      const factory = new BillerAdapterFactory([electro]);

      let thrown: unknown;
      try {
        factory.forCode('TOPUPNET');
      } catch (error) {
        thrown = error;
      }

      expect(thrown).toBeInstanceOf(ExternalGatewayError);
      expect(thrown).toMatchObject({
        kind: 'BAD_GATEWAY',
        code: 'BILLER_ADAPTER_NOT_REGISTERED',
        details: { code: 'TOPUPNET' },
      });
    });

    it('does not match a code written in another case', () => {
      const factory = new BillerAdapterFactory([electro]);

      expect(() => factory.forCode('electroco')).toThrow(ExternalGatewayError);
    });
  });

  describe('a broken registration fails at startup', () => {
    it('rejects two adapters for the same biller', () => {
      expect(
        () => new BillerAdapterFactory([electro, adapterFor('ELECTROCO')]),
      ).toThrow(ConflictDomainError);
    });

    it.each([['electroco'], ['E'], ['ELECTRO CO'], ['']])(
      'rejects the adapter code "%s"',
      (code) => {
        expect(() => new BillerAdapterFactory([adapterFor(code)])).toThrow(
          DomainValidationError,
        );
      },
    );
  });
});
