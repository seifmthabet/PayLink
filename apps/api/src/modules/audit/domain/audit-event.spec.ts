import { DomainValidationError } from '../../../common/errors/domain.error.js';
import {
  MAX_AUDIT_ACTION_LENGTH,
  MAX_AUDIT_DETAILS_BYTES,
  normalizeAndValidateAuditEvent,
} from './audit-event.js';

describe('normalizeAndValidateAuditEvent', () => {
  it('normalizes a valid general-purpose audit event across categories', () => {
    const normalized = normalizeAndValidateAuditEvent({
      action: ' account.customer.registered ',
      entityType: ' account ',
      entityId: ' acc-123 ',
      actorId: ' acc-123 ',
      actorType: 'USER',
      reason: ' Self-service signup ',
      correlationId: ' corr-1 ',
      details: { verificationLevel: 'basic' },
    });

    expect(normalized).toEqual({
      action: 'account.customer.registered',
      entityType: 'account',
      entityId: 'acc-123',
      actorId: 'acc-123',
      actorType: 'USER',
      reason: 'Self-service signup',
      correlationId: 'corr-1',
      details: { verificationLevel: 'basic' },
    });
  });

  it('defaults actorType to SYSTEM when actorId is null and USER when actorId is present', () => {
    expect(
      normalizeAndValidateAuditEvent({
        action: 'account.login.failed',
        entityType: 'account',
        entityId: 'unknown',
        actorId: null,
      }),
    ).toMatchObject({
      actorId: null,
      actorType: 'SYSTEM',
      reason: null,
      correlationId: null,
      details: {},
    });

    expect(
      normalizeAndValidateAuditEvent({
        action: 'wallet.hold.succeeded',
        entityType: 'hold',
        entityId: 'hold-1',
        actorId: 'user-1',
      }),
    ).toMatchObject({
      actorId: 'user-1',
      actorType: 'USER',
    });
  });

  it('requires actorId when actorType is USER or ADMIN', () => {
    expect(() =>
      normalizeAndValidateAuditEvent({
        action: 'catalog.biller.disabled',
        entityType: 'biller',
        entityId: 'biller-1',
        actorId: null,
        actorType: 'ADMIN',
      }),
    ).toThrow(
      expect.objectContaining({
        code: 'AUDIT_ACTOR_ID_REQUIRED',
      }),
    );
  });

  it('enforces mandatory reason when requireReason is enabled', () => {
    expect(() =>
      normalizeAndValidateAuditEvent(
        {
          action: 'account.verification.changed',
          entityType: 'account',
          entityId: 'acc-1',
          actorId: 'admin-1',
          actorType: 'ADMIN',
        },
        { requireReason: true },
      ),
    ).toThrow(
      expect.objectContaining({
        code: 'AUDIT_REASON_REQUIRED',
      }),
    );

    expect(
      normalizeAndValidateAuditEvent(
        {
          action: 'account.verification.changed',
          entityType: 'account',
          entityId: 'acc-1',
          actorId: 'admin-1',
          actorType: 'ADMIN',
          reason: 'KYC document approved',
        },
        { requireReason: true },
      ).reason,
    ).toBe('KYC document approved');
  });

  it('rejects blank reason, invalid actions, and oversized fields', () => {
    expect(() =>
      normalizeAndValidateAuditEvent({
        action: 'bad action with spaces',
        entityType: 'account',
        entityId: 'acc-1',
        actorId: null,
      }),
    ).toThrow(DomainValidationError);

    expect(() =>
      normalizeAndValidateAuditEvent({
        action: 'a'.repeat(MAX_AUDIT_ACTION_LENGTH + 1),
        entityType: 'account',
        entityId: 'acc-1',
        actorId: null,
      }),
    ).toThrow(expect.objectContaining({ code: 'AUDIT_INVALID_ACTION' }));

    expect(() =>
      normalizeAndValidateAuditEvent({
        action: 'account.updated',
        entityType: 'account',
        entityId: 'acc-1',
        actorId: 'admin-1',
        actorType: 'ADMIN',
        reason: '   ',
      }),
    ).toThrow(expect.objectContaining({ code: 'AUDIT_INVALID_REASON' }));
  });

  it('rejects sensitive keys and credential patterns inside details', () => {
    for (const sensitiveKey of [
      'password',
      'passwordHash',
      'password_hash',
      'accessToken',
      'refresh_token',
      'secret',
      'api_key',
      'authorization',
      'cvv',
      'cardNumber',
    ]) {
      expect(() =>
        normalizeAndValidateAuditEvent({
          action: 'account.login.failed',
          entityType: 'account',
          entityId: 'acc-1',
          actorId: null,
          details: { nested: { [sensitiveKey]: 'sensitive-value' } },
        }),
      ).toThrow(
        expect.objectContaining({
          code: 'AUDIT_SENSITIVE_DATA_FORBIDDEN',
        }),
      );
    }

    expect(() =>
      normalizeAndValidateAuditEvent({
        action: 'account.customer.registered',
        entityType: 'account',
        entityId: 'acc-1',
        actorId: 'acc-1',
        details: { note: '$scrypt$n=16384,r=8,p=1$abc$def' },
      }),
    ).toThrow(
      expect.objectContaining({
        code: 'AUDIT_SENSITIVE_DATA_FORBIDDEN',
      }),
    );

    expect(() =>
      normalizeAndValidateAuditEvent({
        action: 'account.login.failed',
        entityType: 'account',
        entityId: 'acc-1',
        actorId: null,
        details: { header: 'Bearer aaa.bbb.ccc' },
      }),
    ).toThrow(
      expect.objectContaining({
        code: 'AUDIT_SENSITIVE_DATA_FORBIDDEN',
      }),
    );
  });

  it('rejects non-plain, circular, non-finite, and oversized details payloads', () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;

    expect(() =>
      normalizeAndValidateAuditEvent({
        action: 'account.updated',
        entityType: 'account',
        entityId: 'acc-1',
        actorId: null,
        details: circular,
      }),
    ).toThrow(expect.objectContaining({ code: 'AUDIT_INVALID_DETAILS' }));

    expect(() =>
      normalizeAndValidateAuditEvent({
        action: 'account.updated',
        entityType: 'account',
        entityId: 'acc-1',
        actorId: null,
        details: { amount: Number.NaN },
      }),
    ).toThrow(expect.objectContaining({ code: 'AUDIT_INVALID_DETAILS' }));

    expect(() =>
      normalizeAndValidateAuditEvent({
        action: 'account.updated',
        entityType: 'account',
        entityId: 'acc-1',
        actorId: null,
        details: { blob: 'x'.repeat(MAX_AUDIT_DETAILS_BYTES + 1) },
      }),
    ).toThrow(expect.objectContaining({ code: 'AUDIT_DETAILS_TOO_LARGE' }));
  });
});
