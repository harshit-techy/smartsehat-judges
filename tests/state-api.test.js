import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer, request } from 'node:http';
import test from 'node:test';
import handler from '../api/state.js';

async function withApi(t) {
  const originalEnvironment = process.env.NODE_ENV;
  process.env.NODE_ENV = 'test';
  t.after(() => {
    if (originalEnvironment === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalEnvironment;
  });
  const server = createServer(handler);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  return 'http://127.0.0.1:' + server.address().port;
}

function put(origin, body, headers = {}) {
  return fetch(origin + '/api/state', {
    method: 'PUT',
    headers: { Origin: origin, 'Content-Type': 'application/json', 'X-Centrebook-Request': 'demo', ...headers },
    body,
  });
}

function streamedPut(origin, body) {
  return new Promise((resolve, reject) => {
    const req = request(origin + '/api/state', {
      method: 'PUT',
      headers: {
        Origin: origin,
        'Content-Type': 'application/json',
        'X-Centrebook-Request': 'demo',
        'Transfer-Encoding': 'chunked',
      },
    }, (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    });
    req.on('error', reject);
    req.write(body.slice(0, 65_536));
    req.end(body.slice(65_536));
  });
}

test('rejects wrong-origin and missing-CSRF-header mutations', async (t) => {
  const origin = await withApi(t);
  assert.equal((await put(origin, '{}', { Origin: 'https://other.example' })).status, 403);
  assert.equal((await put(origin, '{}', { 'Sec-Fetch-Site': 'same-site' })).status, 403);
  assert.equal((await put(origin, '{}', { 'X-Centrebook-Request': '' })).status, 403);
  assert.equal((await fetch(origin + '/api/state', {
    method: 'DELETE', headers: { Origin: 'null', 'X-Centrebook-Request': 'demo' },
  })).status, 403);
  assert.equal((await fetch(origin + '/api/state', {
    method: 'DELETE', headers: { 'X-Centrebook-Request': 'demo' },
  })).status, 403);
});

test('rejects oversized declared and chunked bodies and malformed snapshots', async (t) => {
  const origin = await withApi(t);
  const oversized = ' '.repeat(128 * 1024 + 1);
  assert.equal((await put(origin, oversized)).status, 413);
  assert.equal(await streamedPut(origin, oversized), 413);
  assert.equal((await put(origin, '{"state":')).status, 400);
  assert.equal((await put(origin, Buffer.from([0xc0, 0xaf]))).status, 400);
  assert.equal((await put(origin, '{"state":{"children":[]},"version":0}')).status, 400);
  assert.equal((await put(origin, '{}', { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await fetch(origin + '/api/state', {
    method: 'DELETE', headers: { Origin: origin, 'X-Centrebook-Request': 'demo' }, body: 'x',
  })).status, 413);
});

test('returns 503 with no database and limits requests per demo session', async (t) => {
  const origin = await withApi(t);
  const originalUrl = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  t.after(() => {
    if (originalUrl !== undefined) process.env.DATABASE_URL = originalUrl;
  });
  t.mock.method(Date, 'now', () => 123_480_000);

  const headers = { Cookie: 'centrebook_session=' + 'A'.repeat(43) };
  for (let i = 0; i < 90; i += 1) {
    const response = await fetch(origin + '/api/state', { headers });
    assert.equal(response.status, 503);
    await response.arrayBuffer();
  }
  const limited = await fetch(origin + '/api/state', { headers });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get('retry-after'), '60');
});
