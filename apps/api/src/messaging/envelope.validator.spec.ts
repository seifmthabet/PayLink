import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  InvalidEnvelopeError,
  parseAndValidateEnvelope,
} from './envelope.validator.js';

describe('parseAndValidateEnvelope', () => {
  const validPayload = {
    paymentId: 'pay-123',
    reference: 'REF-123',
    customerId: 'cust-1',
    total: '100.00',
  };

  const validEnvelope = {
    messageId: 'msg-123',
    type: 'payment.completed',
    version: 1,
    occurredAt: '2026-12-08T18:00:00.000Z',
    payload: validPayload,
  };

  it('parses and validates a valid JSON envelope buffer', () => {
    const raw = Buffer.from(JSON.stringify(validEnvelope), 'utf8');

    const result = parseAndValidateEnvelope(raw);

    expect(result).toEqual(validEnvelope);
  });

  it('validates payload with an optional payload schema when provided', () => {
    const raw = Buffer.from(JSON.stringify(validEnvelope), 'utf8');
    const payloadSchema = z.object({
      paymentId: z.string().min(1),
      reference: z.string().min(1),
      customerId: z.string().min(1),
      total: z.string().min(1),
    });

    const result = parseAndValidateEnvelope(raw, payloadSchema);

    expect(result.payload).toEqual(validPayload);
  });

  it('throws InvalidEnvelopeError on malformed JSON', () => {
    const raw = Buffer.from('{not valid json', 'utf8');

    expect(() => parseAndValidateEnvelope(raw)).toThrow(InvalidEnvelopeError);
  });

  it('throws InvalidEnvelopeError when envelope is not a JSON object', () => {
    for (const rawValue of ['null', '[]', '"hello"', '123']) {
      expect(() =>
        parseAndValidateEnvelope(Buffer.from(rawValue, 'utf8')),
      ).toThrow(InvalidEnvelopeError);
    }
  });

  it('throws InvalidEnvelopeError when required envelope fields are missing or invalid', () => {
    const invalidCases = [
      { ...validEnvelope, messageId: '' },
      { ...validEnvelope, messageId: '   ' },
      { ...validEnvelope, type: '' },
      { ...validEnvelope, version: 0 },
      { ...validEnvelope, version: 1.5 },
      { ...validEnvelope, occurredAt: 'not-a-timestamp' },
      { ...validEnvelope, occurredAt: '' },
      { ...validEnvelope, payload: undefined },
      { ...validEnvelope, payload: null },
    ];

    for (const candidate of invalidCases) {
      const raw = Buffer.from(JSON.stringify(candidate), 'utf8');
      expect(() => parseAndValidateEnvelope(raw)).toThrow(InvalidEnvelopeError);
    }
  });

  it('throws InvalidEnvelopeError when optional payload schema fails', () => {
    const raw = Buffer.from(
      JSON.stringify({ ...validEnvelope, payload: { paymentId: 42 } }),
      'utf8',
    );
    const payloadSchema = z.object({
      paymentId: z.string().min(1),
    });

    expect(() => parseAndValidateEnvelope(raw, payloadSchema)).toThrow(
      InvalidEnvelopeError,
    );
  });
});
