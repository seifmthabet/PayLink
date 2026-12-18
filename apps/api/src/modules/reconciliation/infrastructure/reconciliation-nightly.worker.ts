import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { ReconciliationRunPublisher } from '../application/reconciliation-run.publisher.js';
import {
  SETTLEMENT_INGESTION_OPTIONS,
  type SettlementIngestionOptions,
} from '../application/settlement-file.port.js';

@Injectable()
export class ReconciliationNightlyWorker implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(ReconciliationNightlyWorker.name);
  private timer?: ReturnType<typeof setInterval>;
  private inFlightPromise?: Promise<void>;
  private stopped = false;
  private lastRunBusinessDate: string | null = null;

  constructor(
    @Inject(ReconciliationRunPublisher)
    private readonly publisher: ReconciliationRunPublisher,
    @Inject(SETTLEMENT_INGESTION_OPTIONS)
    private readonly options: SettlementIngestionOptions,
  ) {}

  onApplicationBootstrap(): void {
    this.stopped = false;
    // Check every minute whether it's time to run the nightly reconciliation
    this.timer = setInterval(() => {
      void this.tick();
    }, 60_000);
    this.timer.unref?.();
    // Also try once on bootstrap (useful in dev)
    void this.tick();
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = undefined;
    }
    await this.inFlightPromise;
  }

  async tick(now = new Date()): Promise<void> {
    if (this.inFlightPromise || this.stopped) return;

    const businessDate = previousBusinessDate(now, this.options.timeZone);
    if (this.lastRunBusinessDate === businessDate) return;

    const hour = getHourInTimeZone(now, this.options.timeZone);
    // Run at 2 AM (hour >= 2) for the previous business date
    if (hour < 2) return;

    this.inFlightPromise = this.runForDate(businessDate)
      .then(() => {
        this.lastRunBusinessDate = businessDate;
      })
      .catch((error: unknown) => {
        this.logger.error(
          `Nightly reconciliation failed for ${businessDate}: ${errorMessage(error)}`,
          error instanceof Error ? error.stack : undefined,
        );
      })
      .finally(() => {
        this.inFlightPromise = undefined;
      });

    await this.inFlightPromise;
  }

  async runForDate(businessDate: string): Promise<void> {
    if (this.stopped) return;
    this.logger.log(`Requesting nightly reconciliation for ${businessDate}`);
    await this.publisher.publish(
      businessDate,
      'system:reconciliation-nightly',
    );
    this.logger.log(
      `Nightly reconciliation request published for ${businessDate}`,
    );
  }
}

function previousBusinessDate(now: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, part.value]),
  );
  const previous = new Date(
    Date.UTC(
      Number(values.year),
      Number(values.month) - 1,
      Number(values.day) - 1,
    ),
  );
  return previous.toISOString().slice(0, 10);
}

function getHourInTimeZone(now: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone,
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const hourPart = parts.find((p) => p.type === 'hour');
  return hourPart ? Number(hourPart.value) : now.getUTCHours();
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
