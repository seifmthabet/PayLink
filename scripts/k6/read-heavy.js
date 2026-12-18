import http from 'k6/http';
import { check, sleep } from 'k6';

export const options = {
  vus: 8,
  duration: '8s',
  thresholds: {
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500'],
    checks: ['rate>0.99'],
  },
};

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:3000';

export function setup() {
  const loginRes = http.post(
    `${BASE_URL}/v1/auth/login`,
    JSON.stringify({
      identifier: __ENV.IDENTIFIER || 'CUST-1001',
      password: __ENV.PASSWORD || 'password123',
    }),
    { headers: { 'Content-Type': 'application/json' } },
  );
  check(loginRes, {
    'setup login succeeded': (res) => res.status === 200 && Boolean(res.json('accessToken')),
  });
  return { token: loginRes.json('accessToken') };
}

export default function (data) {
  const headers = { Authorization: `Bearer ${data.token}` };

  const health = http.get(`${BASE_URL}/health`);
  check(health, {
    'health is 200': (res) => res.status === 200,
  });

  const catalog = http.get(`${BASE_URL}/v1/billers/ELECTROCO`, { headers });
  check(catalog, {
    'catalog is 200': (res) => res.status === 200,
  });

  const payments = http.get(`${BASE_URL}/v1/payments?page=1&limit=20`, { headers });
  check(payments, {
    'payments list is 200': (res) => res.status === 200,
    'payments list is paginated': (res) => Array.isArray(res.json('data')),
  });

  const wallet = http.get(`${BASE_URL}/v1/wallet`, { headers });
  check(wallet, {
    'wallet is 200': (res) => res.status === 200,
  });

  const history = http.get(`${BASE_URL}/v1/wallet/transactions?page=1&limit=20`, { headers });
  check(history, {
    'wallet history is 200': (res) => res.status === 200,
  });

  sleep(0.1);
}
