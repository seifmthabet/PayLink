import { Money, type Clock } from '@repo/shared-kernel';
import type { AuditEvent, AuditPort } from '../../audit/index.js';
import { EntityNotFoundError, DomainValidationError, ExternalGatewayError, RateLimitExceededError } from '../../../common/errors/domain.error.js';
import type { CatalogInputValidationPort, PayableServiceView } from '../../biller-catalog/index.js';
import type { FeeCalculationService } from '../../fees/index.js';
import type {
  BillerAdapter,
  BillInquiryResult,
} from '../../biller-integration/index.js';
import { BillInquiryService } from './bill-inquiry.service.js';
import type { BillInquiryLogger, InquiryRateLimiter } from './bill-inquiry.port.js';

const NOW = new Date('2026-12-16T10:00:00.000Z');

const payableService: PayableServiceView = {
  serviceId: 'service-1',
  serviceCode: 'postpaid',
  serviceName: 'Electricity postpaid',
  category: 'ELECTRICITY',
  amountMode: 'fixed',
  minAmount: '5.00',
  maxAmount: '500.00',
  billerId: 'biller-1',
  billerCode: 'ELECTROCO',
  billerName: 'ElectroCo',
  inputFields: [
    {
      name: 'meterNumber',
      label: 'Meter number',
      type: 'string',
      required: true,
      validation: { pattern: '^\\d{8}$' },
    },
  ],
};

function adapterReturning(result: BillInquiryResult): BillerAdapter {
  return {
    code: 'ELECTROCO',
    capabilities: { liveInquiry: true, asyncPayments: false },
    inquire: vi.fn().mockResolvedValue(result),
    pay: vi.fn(),
    queryStatus: vi.fn(),
  } as unknown as BillerAdapter;
}

function createHarness(
  options: {
    adapterResult?: BillInquiryResult;
    adapterError?: unknown;
    catalogError?: unknown;
    catalogService?: PayableServiceView;
    feeQuote?: {
      billerId: string;
      amount: Money;
      baseFee: Money;
      effectiveFee: Money;
      commission: Money;
      promotionId: string | null;
    };
    rateLimitError?: unknown;
  } = {},
) {
  const clock: Clock = { now: vi.fn(() => NOW) };
  const catalog = {
    validateInputs: vi.fn(),
    validateInputsByCode: vi.fn(),
  } as unknown as CatalogInputValidationPort;
  if (options.catalogError) {
    vi.mocked(catalog.validateInputsByCode).mockRejectedValue(
      options.catalogError,
    );
  } else {
    vi.mocked(catalog.validateInputsByCode).mockResolvedValue(
      options.catalogService ?? payableService,
    );
  }

  const adapter = adapterReturning(
    options.adapterResult ?? {
      status: 'FOUND',
      amountDue: new Money('450.00', 'EGP'),
      billRef: 'ELC-1',
      customerName: 'Sensitive Customer',
      dueDate: '2026-12-31',
    },
  );
  if (options.adapterError) {
    vi.mocked(adapter.inquire).mockRejectedValue(options.adapterError);
  }
  const adapters = {
    forCode: vi.fn().mockReturnValue(adapter),
  };

  const feeQuote = options.feeQuote ?? {
    billerId: 'biller-1',
    amount: new Money('450.00', 'EGP'),
    baseFee: new Money('2.50', 'EGP'),
    effectiveFee: new Money('2.50', 'EGP'),
    commission: new Money('1.00', 'EGP'),
    promotionId: null,
  };
  const fees = {
    calculate: vi.fn().mockResolvedValue(feeQuote),
  } as unknown as FeeCalculationService;

  const events: AuditEvent[] = [];
  const audit: AuditPort = {
    record: vi.fn(async (event: AuditEvent) => {
      events.push(event);
    }),
  };

  const rateLimiter: InquiryRateLimiter = {
    consume: options.rateLimitError
      ? vi.fn(() => {
          throw options.rateLimitError;
        })
      : vi.fn(),
  };

  const logger: BillInquiryLogger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  };

  const service = new BillInquiryService(
    catalog,
    adapters as never,
    fees,
    audit,
    rateLimiter,
    clock,
    logger,
  );

  return { service, catalog, adapter, adapters, fees, audit, events, rateLimiter, logger, clock };
}

describe('BillInquiryService', () => {
  it('returns the bill amount, effective fee, total and a short expiry without exposing biller extra fields', async () => {
    const harness = createHarness();
    const inputs = { meterNumber: '12345678' };

    const result = await harness.service.inquire(
      {
        billerCode: 'ELECTROCO',
        serviceCode: 'postpaid',
        customerInputs: inputs,
      },
      'customer-1',
    );

    expect(harness.catalog.validateInputsByCode).toHaveBeenCalledWith(
      'ELECTROCO',
      'postpaid',
      inputs,
    );
    expect(harness.adapters.forCode).toHaveBeenCalledWith('ELECTROCO');
    expect(harness.adapter.inquire).toHaveBeenCalledWith({
      inputs: { meterNumber: '12345678' },
    });
    expect(harness.fees.calculate).toHaveBeenCalledWith({
      billerId: 'biller-1',
      category: 'ELECTRICITY',
      amount: new Money('450.00', 'EGP'),
    });
          expect(result).toEqual({
        amountMode: 'fixed',
        inquiryId: expect.stringMatching(
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
      ),
      billerCode: 'ELECTROCO',
      serviceCode: 'postpaid',
      billerReference: 'ELC-1',
      billAmount: '450.00',
      serviceFee: '2.50',
      totalAmount: '452.50',
      currency: 'EGP',
      status: 'success',
      expiresAt: '2026-12-16T10:00:30.000Z',
    });
    expect(result).not.toHaveProperty('customerName');
    expect(result).not.toHaveProperty('dueDate');
    expect(result).not.toHaveProperty('customerInputs');

    expect(harness.events).toHaveLength(1);
    expect(harness.events[0]).toMatchObject({
      action: 'bill.inquiry.completed',
      entityType: 'bill_inquiry',
      entityId: result.inquiryId,
      actorId: 'customer-1',
      actorType: 'USER',
    });
    expect(JSON.stringify(harness.events[0])).not.toContain('12345678');
    expect(JSON.stringify(harness.events[0])).not.toContain('Sensitive Customer');
    expect(harness.logger.info).toHaveBeenCalled();
    expect(JSON.stringify(vi.mocked(harness.logger.info).mock.calls)).not.toContain(
      '12345678',
    );
  });

  it('does not enforce catalog min/max on the biller amount and applies promotional fee', async () => {
    const harness = createHarness({
      adapterResult: {
        status: 'FOUND',
        amountDue: new Money('1.00', 'EGP'),
      },
      feeQuote: {
        billerId: 'biller-1',
        amount: new Money('1.00', 'EGP'),
        baseFee: new Money('2.50', 'EGP'),
        effectiveFee: new Money('0.00', 'EGP'),
        commission: new Money('0.00', 'EGP'),
        promotionId: 'promo-1',
      },
    });

    const result = await harness.service.inquire(
      {
        billerCode: 'ELECTROCO',
        serviceCode: 'postpaid',
        customerInputs: { meterNumber: '12345678' },
      },
      'customer-1',
    );

    expect(result).toMatchObject({
      billAmount: '1.00',
      serviceFee: '0.00',
      totalAmount: '1.00',
    });
    expect(result).not.toHaveProperty('billerReference');
  });

  it('reports no bill as a 404 domain not-found error', async () => {
    const harness = createHarness({
      adapterResult: { status: 'NOT_FOUND' },
    });

    await expect(
      harness.service.inquire(
        {
          billerCode: 'ELECTROCO',
          serviceCode: 'postpaid',
          customerInputs: { meterNumber: '12345678' },
        },
        'customer-1',
      ),
    ).rejects.toMatchObject({
      kind: 'NOT_FOUND',
      code: 'BILL_INQUIRY_BILL_NOT_FOUND',
    });
    expect(harness.fees.calculate).not.toHaveBeenCalled();
    expect(harness.events[0]).toMatchObject({
      action: 'bill.inquiry.failed',
      actorId: 'customer-1',
    });
  });

  it('reports an unsupported inquiry as a 422 domain validation error', async () => {
    const harness = createHarness({
      adapterResult: { status: 'NOT_SUPPORTED' },
    });

    await expect(
      harness.service.inquire(
        {
          billerCode: 'ELECTROCO',
          serviceCode: 'postpaid',
          customerInputs: { meterNumber: '12345678' },
        },
        'customer-1',
      ),
    ).rejects.toMatchObject({
      kind: 'VALIDATION',
      code: 'BILL_INQUIRY_NOT_SUPPORTED',
    });
    expect(harness.fees.calculate).not.toHaveBeenCalled();
  });

  it('reports an unavailable biller as a 502 gateway error', async () => {
    const harness = createHarness({
      adapterResult: { status: 'UNAVAILABLE' },
    });

    await expect(
      harness.service.inquire(
        {
          billerCode: 'ELECTROCO',
          serviceCode: 'postpaid',
          customerInputs: { meterNumber: '12345678' },
        },
        'customer-1',
      ),
    ).rejects.toMatchObject({
      kind: 'BAD_GATEWAY',
      code: 'BILL_INQUIRY_BILLER_UNAVAILABLE',
      message: 'The biller is temporarily unavailable. Please try again later.',
    });
  });

  it('reports unknown or disabled biller/services with one safe 404 message', async () => {
    const harness = createHarness({
      catalogError: new EntityNotFoundError(
        'Service not found',
        'CATALOG_SERVICE_NOT_FOUND',
        { billerCode: 'UNKNOWN', serviceCode: 'postpaid' },
      ),
    });

    await expect(
      harness.service.inquire(
        {
          billerCode: 'UNKNOWN',
          serviceCode: 'postpaid',
          customerInputs: { meterNumber: '12345678' },
        },
        'customer-1',
      ),
    ).rejects.toMatchObject({
      kind: 'NOT_FOUND',
      code: 'BILL_INQUIRY_SERVICE_UNAVAILABLE',
      message: 'The selected biller or service is unknown or unavailable.',
    });
    expect(harness.adapters.forCode).not.toHaveBeenCalled();
  });

  it('preserves catalog input validation violations as 422', async () => {
    const error = new DomainValidationError(
      'Some input fields are missing or invalid',
      'CATALOG_INVALID_INPUT_FIELDS',
      { violations: [{ field: 'meterNumber', code: 'REQUIRED', message: 'Meter number is required' }] },
    );
    const harness = createHarness({ catalogError: error });

    await expect(
      harness.service.inquire(
        { billerCode: 'ELECTROCO', serviceCode: 'postpaid', customerInputs: {} },
        'customer-1',
      ),
    ).rejects.toBe(error);
    expect(harness.adapters.forCode).not.toHaveBeenCalled();
  });

  it('maps a missing adapter registration to a safe gateway error', async () => {
    const harness = createHarness();
    harness.adapters.forCode.mockImplementation(() => {
      throw new ExternalGatewayError(
        'No adapter is registered',
        'BILLER_ADAPTER_NOT_REGISTERED',
      );
    });

    await expect(
      harness.service.inquire(
        {
          billerCode: 'ELECTROCO',
          serviceCode: 'postpaid',
          customerInputs: { meterNumber: '12345678' },
        },
        'customer-1',
      ),
    ).rejects.toMatchObject({
      kind: 'BAD_GATEWAY',
      code: 'BILL_INQUIRY_BILLER_UNAVAILABLE',
    });
  });

  it('rejects over-limit callers before catalog or biller work and does not audit them', async () => {
    const rateLimitError = new RateLimitExceededError(
      'Too many requests',
      'BILL_INQUIRY_RATE_LIMITED',
      { retryAfterSeconds: 30 },
    );
    const harness = createHarness({ rateLimitError });

    await expect(
      harness.service.inquire(
        {
          billerCode: 'ELECTROCO',
          serviceCode: 'postpaid',
          customerInputs: { meterNumber: '12345678' },
        },
        'customer-1',
      ),
    ).rejects.toBe(rateLimitError);
    expect(harness.catalog.validateInputsByCode).not.toHaveBeenCalled();
    expect(harness.adapters.forCode).not.toHaveBeenCalled();
    expect(harness.events).toHaveLength(0);
    expect(harness.logger.warn).toHaveBeenCalled();
  });

  it('does not fail the inquiry when the independent audit write fails', async () => {
    const harness = createHarness();
    vi.mocked(harness.audit.record).mockRejectedValue(new Error('audit down'));

    const result = await harness.service.inquire(
      {
        billerCode: 'ELECTROCO',
        serviceCode: 'postpaid',
        customerInputs: { meterNumber: '12345678' },
      },
      'customer-1',
    );

    expect(result.status).toBe('success');
    expect(harness.logger.error).toHaveBeenCalledWith(
      'bill_inquiry.audit_failed',
      expect.objectContaining({ action: 'bill.inquiry.completed' }),
    );
  });
});
