export const AMOUNT_MODES = ['fixed', 'open'] as const;

/**
 * fixed: the biller's bill decides the amount; the customer does not enter one.
 * open: the customer chooses an amount between the service's min and max.
 */
export type AmountMode = (typeof AMOUNT_MODES)[number];
