/** Build the private mock-gateway path from a Vercel service binding. */
export function mockBillerServiceUrl(
  bindingUrl: string | undefined,
  biller: 'electroco' | 'aquaco' | 'topupnet' | 'netco',
): string | undefined {
  const value = bindingUrl?.trim();
  if (!value) return undefined;

  let base: URL;
  try {
    base = new URL(value);
  } catch {
    throw new Error('MOCK_BILLERS_URL must be an absolute http or https URL');
  }
  if (base.protocol !== 'http:' && base.protocol !== 'https:') {
    throw new Error('MOCK_BILLERS_URL must be an absolute http or https URL');
  }

  base.pathname = `${base.pathname.replace(/\/+$/, '')}/${biller}`;
  base.search = '';
  base.hash = '';
  return base.toString().replace(/\/+$/, '');
}
