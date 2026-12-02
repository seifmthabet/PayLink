import { describe, expect, it } from 'vitest';

import { computeRequestHash } from './request-hash.js';

describe('computeRequestHash', () => {
  const base = {
    method: 'POST',
    path: '/payments',
    body: { amount: '10.00', billerId: 'biller-1' },
  };

  it('returns a stable sha256 hex digest', () => {
    const hash = computeRequestHash(base);

    expect(hash).toMatch(/^[a-f0-9]{64}$/);
    expect(computeRequestHash(base)).toBe(hash);
  });

  it('is independent of object key order', () => {
    const reordered = computeRequestHash({
      ...base,
      body: { billerId: 'biller-1', amount: '10.00' },
    });

    expect(reordered).toBe(computeRequestHash(base));
  });

  it('changes when the method, path, or body changes', () => {
    const hash = computeRequestHash(base);

    expect(computeRequestHash({ ...base, method: 'PUT' })).not.toBe(hash);
    expect(computeRequestHash({ ...base, path: '/payments/1' })).not.toBe(
      hash,
    );
    expect(
      computeRequestHash({
        ...base,
        body: { ...base.body, amount: '11.00' },
      }),
    ).not.toBe(hash);
  });

  it('treats a missing body and an explicit null body the same', () => {
    const withoutBody = computeRequestHash({
      method: 'POST',
      path: '/payments',
    });
    const withNullBody = computeRequestHash({
      method: 'POST',
      path: '/payments',
      body: null,
    });

    expect(withNullBody).toBe(withoutBody);
  });

  it('preserves array order while canonicalizing nested objects', () => {
    const canonical = computeRequestHash({
      method: 'POST',
      path: '/payments',
      body: { items: [{ b: 2, a: 1 }] },
    });
    const reordered = computeRequestHash({
      method: 'POST',
      path: '/payments',
      body: { items: [{ a: 1, b: 2 }] },
    });
    const different = computeRequestHash({
      method: 'POST',
      path: '/payments',
      body: { items: [{ a: 2, b: 1 }] },
    });

    expect(reordered).toBe(canonical);
    expect(different).not.toBe(canonical);
  });
});
