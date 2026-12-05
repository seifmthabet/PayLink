/**
 * Transport protocols the platform can use to reach a biller.
 * The values are stored verbatim in the `catalog.biller_protocol` enum.
 */
export const BILLER_PROTOCOLS = [
  'REST_JSON',
  'SOAP_XML',
  'ASYNC_JSON',
  'BATCH_CSV',
] as const;

export type BillerProtocol = (typeof BILLER_PROTOCOLS)[number];
