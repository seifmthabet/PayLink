/**
 * Categories a biller service can belong to.
 * The values are stored verbatim in the `catalog.service_category` enum.
 */
export const SERVICE_CATEGORIES = [
  'ELECTRICITY',
  'WATER',
  'MOBILE',
  'INTERNET',
] as const;

export type ServiceCategory = (typeof SERVICE_CATEGORIES)[number];
