import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import {
  SETTLEMENT_SOURCE_REGISTRY,
  type SettlementSourceRegistry,
} from '../../biller-integration/index.js';
import {
  SETTLEMENT_FILE_INGESTOR,
  SETTLEMENT_INGESTION_OPTIONS,
  SETTLEMENT_FILE_STORE,
  type SettlementFileIngestor,
  type SettlementFileStore,
  type SettlementIngestionOptions,
} from '../application/settlement-file.port.js';

@Injectable()
export class SettlementIngestionWorker
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(SettlementIngestionWorker.name);
  private timer?: ReturnType<typeof setInterval>;
  private inFlightPromise?: Promise<void>;
  private stopped = false;

  constructor(
    @Inject(SETTLEMENT_FILE_STORE)
    private readonly store: SettlementFileStore,
    @Inject(SETTLEMENT_SOURCE_REGISTRY)
    private readonly sources: SettlementSourceRegistry,
    @Inject(SETTLEMENT_FILE_INGESTOR)
    private readonly ingestion: SettlementFileIngestor,
    @Inject(SETTLEMENT_INGESTION_OPTIONS)
    private readonly options: SettlementIngestionOptions,
  ) {}

  onApplicationBootstrap(): void {
    this.stopped = false;
    this.timer = setInterval(() => {
      void this.tick();
    }, this.options.pollIntervalMs);
    this.timer.unref?.();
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

    this.inFlightPromise = this.runOnce(now)
      .then(() => undefined)
      .catch((error: unknown) => {
        this.logger.error(
          `Settlement ingestion sweep failed: ${errorMessage(error)}`,
          error instanceof Error ? error.stack : undefined,
        );
      })
      .finally(() => {
        this.inFlightPromise = undefined;
      });

    await this.inFlightPromise;
  }

  async runOnce(now = new Date()): Promise<void> {
    if (this.stopped) return;
    const businessDate = previousBusinessDate(now, this.options.timeZone);

    await Promise.all(
      this.sources.sources.map(async (source) => {
        if (this.stopped) return;
        const billerCode = source.billerCode;

        try {
          if (await this.store.hasFileForDate(billerCode, businessDate)) return;
          const file = await source.fetch(businessDate);
          await this.ingestion.ingest({
            billerCode,
            businessDate,
            fileName: file.fileName,
            content: file.content,
            items: file.items,
          });
        } catch (error) {
          this.logger.warn(
            `${billerCode} settlement ingestion failed for ${businessDate}: ${errorMessage(error)}`,
          );
        }
      }),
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

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
