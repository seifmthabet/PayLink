import type { Envelope } from '@repo/contracts';
import { z } from 'zod';
import { DomainValidationError } from '../common/errors/domain.error.js';

/**
 * Thrown when an incoming broker payload is not valid JSON or violates the
 * shared `Envelope` contract. Consumers reject these without requeue so they
 * route straight to the Dead Letter Queue.
 */
export class InvalidEnvelopeError extends DomainValidationError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 'INVALID_MESSAGE_ENVELOPE', details);
  }
}

const envelopeSchema = z.object({
  messageId: z.string().trim().min(1, 'messageId must be a non-empty string'),
  type: z.string().trim().min(1, 'type must be a non-empty string'),
  version: z.number().int().positive('version must be a positive integer'),
  occurredAt: z
    .string()
    .trim()
    .min(1, 'occurredAt must be a non-empty timestamp')
    .refine((value) => !Number.isNaN(Date.parse(value)), {
      message: 'occurredAt must be a valid ISO-8601 timestamp',
    }),
  payload: z
    .unknown()
    .refine((value) => value !== undefined && value !== null, {
      message: 'payload is required',
    }),
});

export interface PayloadValidator<TPayload> {
  safeParse(
    input: unknown,
  ): { success: true; data: TPayload } | { success: false; error: unknown };
}

/**
 * Parses a raw AMQP message buffer and validates its envelope structure
 * (`messageId`, `type`, `version`, `occurredAt`, `payload`) plus an optional
 * consumer-specific payload schema.
 */
export function parseAndValidateEnvelope<TPayload = unknown>(
  rawContent: Buffer,
  payloadSchema?: PayloadValidator<TPayload>,
): Envelope<TPayload> {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawContent.toString('utf8'));
  } catch (error) {
    throw new InvalidEnvelopeError('Incoming message is not valid JSON', {
      cause: error instanceof Error ? error.message : String(error),
    });
  }

  if (
    typeof parsedJson !== 'object' ||
    parsedJson === null ||
    Array.isArray(parsedJson)
  ) {
    throw new InvalidEnvelopeError(
      'Incoming message envelope must be a JSON object',
    );
  }

  const envelopeResult = envelopeSchema.safeParse(parsedJson);
  if (!envelopeResult.success) {
    throw new InvalidEnvelopeError(
      'Incoming message failed envelope validation',
      { issues: envelopeResult.error.issues },
    );
  }

  const envelope = envelopeResult.data;
  if (!payloadSchema) {
    return {
      messageId: envelope.messageId,
      type: envelope.type,
      version: envelope.version,
      occurredAt: envelope.occurredAt,
      payload: envelope.payload as TPayload,
    };
  }

  const payloadResult = payloadSchema.safeParse(envelope.payload);
  if (!payloadResult.success) {
    throw new InvalidEnvelopeError(
      'Incoming message failed payload schema validation',
      { cause: payloadResult.error },
    );
  }

  return {
    messageId: envelope.messageId,
    type: envelope.type,
    version: envelope.version,
    occurredAt: envelope.occurredAt,
    payload: payloadResult.data,
  };
}
