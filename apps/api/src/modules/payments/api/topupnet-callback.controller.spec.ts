import { createHmac } from 'node:crypto';
import { ConfigService } from '@nestjs/config';
import { UnauthorizedException, BadRequestException } from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import type { Request } from 'express';
import { TopUpNetCallbackService } from '../application/topupnet-callback.service.js';
import { TopUpNetCallbackController } from './topupnet-callback.controller.js';

const SECRET = 'test-secret-topupnet-callback';
const callback = {
  event: 'topup.completed' as const,
  topup_id: 'TN-1',
  reference: 'PL-1',
  status: 'SUCCESS' as const,
  amount: '10.00',
  timestamp: '2026-12-12T10:00:00.000Z',
};

describe('TopUpNetCallbackController', () => {
  const handle = vi.fn();
  const callbacks = {
    handle,
  } as unknown as TopUpNetCallbackService;
  const controller = new TopUpNetCallbackController(
    callbacks,
    new ConfigService({ TOPUPNET_CALLBACK_SECRET: SECRET }),
  );
  const rawBody = Buffer.from(JSON.stringify(callback));
  const request = { rawBody } as RawBodyRequest<Request>;
  const sign = (body: Buffer) =>
    `sha256=${createHmac('sha256', SECRET).update(body).digest('hex')}`;

  beforeEach(() => handle.mockReset());

  it('validates the HMAC over the exact raw body and acknowledges accepted callbacks', async () => {
    handle.mockResolvedValue({
      disposition: 'APPLIED',
      reason: 'COMPLETED',
    });
    await expect(
      controller.receive(request, sign(rawBody), callback),
    ).resolves.toEqual({
      accepted: true,
      duplicate: false,
    });
    expect(handle).toHaveBeenCalledWith(callback);
  });

  it('acknowledges duplicates as successful no-ops', async () => {
    handle.mockResolvedValue({
      disposition: 'IGNORED',
      reason: 'DUPLICATE',
    });
    await expect(
      controller.receive(request, sign(rawBody), callback),
    ).resolves.toEqual({
      accepted: true,
      duplicate: true,
    });
  });

  it.each([undefined, 'sha256=invalid', `sha256=${'a'.repeat(64)}`])(
    'rejects invalid signatures (%s)',
    async (signature) => {
      await expect(
        controller.receive(request, signature, callback),
      ).rejects.toBeInstanceOf(UnauthorizedException);
      expect(handle).not.toHaveBeenCalled();
    },
  );

  it('rejects requests without the raw body needed for signature validation', async () => {
    await expect(
      controller.receive(
        {} as RawBodyRequest<Request>,
        sign(rawBody),
        callback,
      ),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(handle).not.toHaveBeenCalled();
  });
});
