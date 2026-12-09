import { SEED_BILLS, type Bill } from './bills.js';

/** ElectroCo's own refusal codes. The real adapter maps them to canonical reasons. */
export const ELECTROCO_ERRORS = {
  METER_NOT_FOUND: 'METER_NOT_FOUND',
  AMOUNT_EXCEEDS_BILL: 'AMOUNT_EXCEEDS_BILL',
} as const;

export interface PaymentInput {
  readonly reference: string;
  readonly meterNumber: string;
  /** In piasters. */
  readonly amount: bigint;
}

export type PaymentRecord =
  | (PaymentInput & {
      readonly status: 'PAID';
      readonly receiptNo: string;
      readonly paidAt: Date;
    })
  | (PaymentInput & {
      readonly status: 'REFUSED';
      readonly errorCode: string;
      readonly message: string;
    });

export type Clock = () => Date;

/**
 * Everything ElectroCo remembers, in memory (decision D2-098). Payments are
 * keyed by the PayLink reference, which is how the biller deduplicates (D2-094).
 */
export class ElectroCoStore {
  private readonly bills = new Map<string, Bill>();
  private readonly payments = new Map<string, PaymentRecord>();
  private receiptCounter = 0;

  constructor(private readonly now: Clock) {
    this.loadBills();
  }

  findBill(meterNumber: string): Bill | undefined {
    return this.bills.get(meterNumber);
  }

  findPayment(reference: string): PaymentRecord | undefined {
    return this.payments.get(reference);
  }

  /** Payments the biller received and confirmed, in the order they arrived. */
  paidPayments(): PaymentRecord[] {
    return [...this.payments.values()].filter((payment) => payment.status === 'PAID');
  }

  /**
   * Handles a payment request. A reference seen before returns the first
   * outcome unchanged: nothing is paid twice, even when the settings of the
   * mock changed in between.
   *
   * `failWith` is the control setting: a code makes the biller refuse with
   * that code (the generic SERVER_ERROR and DROP_CONNECTION never get here).
   */
  receivePayment(input: PaymentInput, failWith: string | null): PaymentRecord {
    const existing = this.payments.get(input.reference);
    if (existing !== undefined) {
      return existing;
    }

    const record = this.decide(input, failWith);
    this.payments.set(input.reference, record);
    return record;
  }

  /** Forgets every payment and starts the receipt numbers again. */
  reset(): void {
    this.payments.clear();
    this.receiptCounter = 0;
  }

  private decide(input: PaymentInput, failWith: string | null): PaymentRecord {
    if (failWith !== null) {
      return refused(input, failWith, `ElectroCo refused the payment (${failWith})`);
    }

    const bill = this.bills.get(input.meterNumber);
    if (bill === undefined) {
      return refused(
        input,
        ELECTROCO_ERRORS.METER_NOT_FOUND,
        `No meter ${input.meterNumber}`,
      );
    }

    if (input.amount > bill.amountDue) {
      return refused(
        input,
        ELECTROCO_ERRORS.AMOUNT_EXCEEDS_BILL,
        'The amount is higher than the bill',
      );
    }

    this.receiptCounter += 1;
    return {
      ...input,
      status: 'PAID',
      receiptNo: `EC-${String(this.receiptCounter).padStart(6, '0')}`,
      paidAt: this.now(),
    };
  }

  private loadBills(): void {
    for (const bill of SEED_BILLS) {
      this.bills.set(bill.meterNumber, bill);
    }
  }
}

function refused(input: PaymentInput, errorCode: string, message: string): PaymentRecord {
  return { ...input, status: 'REFUSED', errorCode, message };
}
