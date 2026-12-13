import type {
  NetCoBatchClient,
  NetCoBatchPollResult,
  NetCoBatchSubmission,
  NetCoBatchUploadResult,
} from '../../application/netco-batch.port.js';
import type { NetCoConfig } from './netco.config.js';

export class HttpNetCoBatchClient implements NetCoBatchClient {
  constructor(private readonly config: NetCoConfig) {}

  async upload(batch: NetCoBatchSubmission): Promise<NetCoBatchUploadResult> {
    try {
      const response = await fetch(`${this.config.baseUrl}/v1/batches`, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'text/csv',
          'X-File-Name': batch.fileName,
        },
        body: batch.content,
        signal: AbortSignal.timeout(this.config.timeoutMs),
        redirect: 'manual',
      });

      const text = await response.text();
      if (response.status === 202) {
        const body = parseJson(text);
        if (
          isRecord(body) &&
          body.status === 'RECEIVED' &&
          typeof body.batch_id === 'string' &&
          body.batch_id.length > 0
        ) {
          return { kind: 'ACCEPTED', batchReference: body.batch_id };
        }
        return {
          kind: 'UNKNOWN',
          message: 'NetCo accepted the upload with an invalid response body',
        };
      }

      if (response.status >= 400 && response.status < 500) {
        return {
          kind: 'REJECTED',
          message: `NetCo rejected the batch upload with HTTP ${response.status}`,
        };
      }

      return {
        kind: 'UNKNOWN',
        message: `NetCo batch upload returned HTTP ${response.status}`,
      };
    } catch (error) {
      return {
        kind: 'UNKNOWN',
        message: `NetCo batch upload failed: ${errorMessage(error)}`,
      };
    }
  }

  async fetchResult(batchReference: string): Promise<NetCoBatchPollResult> {
    try {
      const response = await fetch(
        `${this.config.baseUrl}/v1/batches/${encodeURIComponent(batchReference)}/result`,
        {
          headers: { Accept: 'text/csv, application/json' },
          signal: AbortSignal.timeout(this.config.timeoutMs),
          redirect: 'manual',
        },
      );

      if (response.status === 202) return { kind: 'PROCESSING' };
      if (response.status === 404) return { kind: 'MISSING' };
      if (response.status === 200) {
        return { kind: 'COMPLETE', content: await response.text() };
      }

      return {
        kind: 'UNKNOWN',
        message: `NetCo result request returned HTTP ${response.status}`,
      };
    } catch (error) {
      return {
        kind: 'UNKNOWN',
        message: `NetCo result request failed: ${errorMessage(error)}`,
      };
    }
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
