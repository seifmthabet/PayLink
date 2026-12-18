import { request as httpRequest } from 'node:http';
import { createServer } from 'node:http';
import type { Config } from './config.js';

const BILLER_ROUTES = [
  ['electroco', 'electrocoPort'],
  ['aquaco', 'aquacoPort'],
  ['topupnet', 'topupnetPort'],
  ['netco', 'netcoPort'],
] as const;

/** Vercel exposes one HTTP port per service; route private binding paths to mock listeners. */
export function startServiceGateway(config: Config): void {
  const rawPort = process.env.PORT;
  if (!rawPort) return;
  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`PORT must be a valid TCP port, got "${rawPort}"`);
  }

  const server = createServer((incoming, outgoing) => {
    const requestUrl = new URL(incoming.url ?? '/', 'http://gateway.local');
    if (requestUrl.pathname === '/health' && incoming.method === 'GET') {
      void checkListeners(config).then((healthy) => {
        outgoing.statusCode = healthy ? 200 : 503;
        outgoing.setHeader('content-type', 'application/json');
        outgoing.end(JSON.stringify({ status: healthy ? 'healthy' : 'unhealthy' }));
      });
      return;
    }

    const [prefix, route] = BILLER_ROUTES.find(([name]) =>
      requestUrl.pathname.startsWith(`/${name}/`),
    ) ?? [];
    if (!prefix || !route) {
      outgoing.statusCode = 404;
      outgoing.end('Not found');
      return;
    }

    const targetPort = config[route];
    if (targetPort === null) {
      outgoing.statusCode = 404;
      outgoing.end('Biller is disabled');
      return;
    }

    const upstream = httpRequest(
      {
        hostname: '127.0.0.1',
        port: targetPort,
        method: incoming.method,
        path: `${requestUrl.pathname.slice(prefix.length + 1)}${requestUrl.search}`,
        headers: { ...incoming.headers, host: `127.0.0.1:${targetPort}` },
      },
      (response) => {
        outgoing.writeHead(response.statusCode ?? 502, response.headers);
        response.pipe(outgoing);
      },
    );
    upstream.on('error', () => {
      if (outgoing.headersSent) {
        outgoing.destroy();
        return;
      }
      outgoing.statusCode = 502;
      outgoing.end('Mock biller listener is unavailable');
    });
    incoming.pipe(upstream);
  });

  server.listen(port, '0.0.0.0', () => {
    process.stdout.write(`${JSON.stringify({ event: 'mock-biller-gateway-started', port })}\n`);
  });
  server.on('error', (error) => {
    process.stderr.write(`${JSON.stringify({ event: 'mock-biller-gateway-error', error: error.message })}\n`);
    process.exitCode = 1;
  });
  process.once('SIGTERM', () => server.close());
  process.once('SIGINT', () => server.close());
}

async function checkListeners(config: Config): Promise<boolean> {
  const listeners = [
    { port: config.controlPort, path: '/__control/health' },
    { port: config.electrocoPort, path: '/health' },
    { port: config.aquacoPort, path: '/health' },
    { port: config.topupnetPort, path: '/health' },
    ...(config.netcoPort === null
      ? []
      : [{ port: config.netcoPort, path: '/health' }]),
  ];
  const checks = await Promise.all(
    listeners.map(async ({ port, path }) => {
      try {
        const response = await fetch(`http://127.0.0.1:${port}${path}`);
        return response.ok;
      } catch {
        return false;
      }
    }),
  );
  return checks.every(Boolean);
}
