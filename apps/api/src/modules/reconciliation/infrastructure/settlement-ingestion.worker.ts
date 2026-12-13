import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import {
  SETTLEMENT_BILLER_CODES,
  SETTLEMENT_FILE_INGESTOR,
  SETTLEMENT_INGESTION_OPTIONS,
  SETTLEMENT_SOURCE_CLIENT,
  SETTLEMENT_FILE_STORE,
  type SettlementFileIngestor,
  type SettlementFileStore,
  type SettlementIngestionOptions,
  type SettlementSourceClient,
} from '../application/settlement-file.port.js';
import { previousBusinessDate } from '../domain/business-date.js';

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
    @Inject(SETTLEMENT_SOURCE_CLIENT)
    private readonly client: SettlementSourceClient,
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
      SETTLEMENT_BILLER_CODES.map(async (billerCode) => {
        if (this.stopped) return;

        try {
          if (await this.store.hasFileForDate(billerCode, businessDate)) return;
          const file = await this.client.fetch(billerCode, businessDate);
          await this.ingestion.ingest({
            billerCode,
            businessDate,
            fileName: file.fileName,
            content: file.content,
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

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
