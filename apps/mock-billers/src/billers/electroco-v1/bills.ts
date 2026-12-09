export interface Bill {
  readonly meterNumber: string;
  readonly customerName: string;
  readonly billRef: string;
  /** The amount due in piasters. */
  readonly amountDue: bigint;
  /** ISO date. */
  readonly dueDate: string;
}

/**
 * The electricity bills the mock knows. A meter that is not in this list is
 * unknown to ElectroCo. 12345678 matches the account used by the shared
 * adapter contract tests.
 */
export const SEED_BILLS: readonly Bill[] = [
  bill('12345678', 'Ahmed Hassan', 20000n),
  bill('87654321', 'Mona Adel', 35075n),
  bill('11112222', 'Karim Samir', 8950n),
  bill('55550000', 'Salma Nabil', 150000n),
];

function bill(meterNumber: string, customerName: string, amountDue: bigint): Bill {
  return {
    meterNumber,
    customerName,
    billRef: `EB-${meterNumber}-2026-12`,
    amountDue,
    dueDate: '2026-12-31',
  };
}
