import { Module } from '@nestjs/common';
import { SystemClock, type Clock } from '@repo/shared-kernel';

import { IdempotencyService } from './application/idempotency.service.js';
import {
  IDEMPOTENCY_STORE,
  type IdempotencyStore,
} from './application/idempotency-store.port.js';
import {
  SLEEPER,
  TimeoutSleeper,
  type Sleeper,
} from './application/sleeper.port.js';
import { DrizzleIdempotencyStore } from './infrastructure/drizzle-idempotency.store.js';

const CLOCK = Symbol('CLOCK');

@Module({
  providers: [
    { provide: CLOCK, useValue: new SystemClock() },
    { provide: SLEEPER, useValue: new TimeoutSleeper() },
    DrizzleIdempotencyStore,
    { provide: IDEMPOTENCY_STORE, useExisting: DrizzleIdempotencyStore },
    {
      provide: IdempotencyService,
      useFactory: (
        store: IdempotencyStore,
        clock: Clock,
        sleeper: Sleeper,
      ): IdempotencyService =>
        new IdempotencyService(store, clock, sleeper),
      inject: [IDEMPOTENCY_STORE, CLOCK, SLEEPER],
    },
  ],
  exports: [IdempotencyService],
})
export class PaymentsModule {}
