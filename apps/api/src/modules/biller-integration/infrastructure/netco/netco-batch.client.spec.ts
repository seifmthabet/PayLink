import { createServer, type Server } from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import type { NetCoBatchSubmission } from '../../application/netco-batch.port.js';
import { HttpNetCoBatchClient } from './netco-batch.client.js';
import type { NetCoConfig } from './netco.config.js';

describe('HttpNetCoBatchClient', () => {
  let server: Server;
  let baseUrl: string;
  let requests: Array<{
    method: string;
    url: string;
    contentType: string | undefined;
    fileName: string | undefined;
    body: string;
  }>;
  let uploadStatus = 202;
  let resultStatus = 202;

  beforeEach(async () => {
    requests = [];
    uploadStatus = 202;
    resultStatus = 202;
    server = createServer((request, response) => {
      let body = '';
      request.setEncoding('utf8');
      request.on('data', (chunk: string) => {
        body += chunk;
      });
      request.on('end', () => {
        const contentType = request.headers['content-type'];
        const fileName = request.headers['x-file-name'];
        requests.push({
          method: request.method ?? '',
          url: request.url ?? '',
          contentType: Array.isArray(contentType)
            ? contentType[0]
            : contentType,
          fileName: Array.isArray(fileName) ? fileName[0] : fileName,
          body,
        });

        if (request.method === 'POST') {
          response.statusCode = uploadStatus;
          response.setHeader('content-type', 'application/json');
          response.end(
            JSON.stringify({ status: 'RECEIVED', batch_id: 'NB-1' }),
          );
          return;
        }

        response.statusCode = resultStatus;
        response.setHeader('content-type', 'text/csv');
        response.end('reference,status,error_code,biller_reference\n');
      });
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterEach(async () => {
    server.close();
    await once(server, 'close');
  });

  it('uploads the durable CSV with the mock biller contract and accepts its batch id', async () => {
    const client = new HttpNetCoBatchClient(config(baseUrl));
    const batch = submission();

    await expect(client.upload(batch)).resolves.toEqual({
      kind: 'ACCEPTED',
      batchReference: 'NB-1',
    });
    expect(requests[0]).toMatchObject({
      method: 'POST',
      url: '/v1/batches',
      contentType: 'text/csv',
      fileName: batch.fileName,
      body: batch.content,
    });
  });

  it('keeps definite upload refusals separate from ambiguous responses', async () => {
    uploadStatus = 400;
    const client = new HttpNetCoBatchClient(config(baseUrl));

    await expect(client.upload(submission())).resolves.toMatchObject({
      kind: 'REJECTED',
    });

    uploadStatus = 500;
    await expect(client.upload(submission())).resolves.toMatchObject({
      kind: 'UNKNOWN',
    });
  });

  it('polls the encoded batch result and returns the CSV when ready', async () => {
    resultStatus = 200;
    const client = new HttpNetCoBatchClient(config(baseUrl));

    await expect(client.fetchResult('NB/1')).resolves.toMatchObject({
      kind: 'COMPLETE',
      content: 'reference,status,error_code,biller_reference\n',
    });
    expect(requests[0]?.url).toBe('/v1/batches/NB%2F1/result');
  });
});

function config(baseUrl: string): NetCoConfig {
  return {
    baseUrl,
    timeoutMs: 1000,
    pollIntervalMs: 1000,
    retryDelayMs: 1000,
    maxRetryDelayMs: 60_000,
    leaseMs: 10_000,
    uploadTime: '00:00',
    timeZone: 'UTC',
  };
}

function submission(): NetCoBatchSubmission {
  return {
    id: 'batch-id',
    businessDate: '2026-12-09',
    fileName: 'netco-2026-12-09.csv',
    content: 'reference,account,amount\nPL-NC-1,NC-5001,10.00\n',
    attempt: 1,
  };
}
