import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import worker from './worker.js';

const origin = 'https://luma.athulbinu.dev';
const noAccess = new Proxy({}, {
  get() { throw new Error('The retired signup API must not use any bindings.'); }
});

test('the retired signup endpoint rejects every method without reading personal data or bindings', async () => {
  for (const method of ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS']) {
    const request = new Request(origin + '/api/early-access?source=old-link', {
      method,
      ...(['GET', 'HEAD'].includes(method) ? {} : {
        headers:{'Content-Type':'application/json', Origin:origin},
        body:JSON.stringify({email:'former-waitlist@example.org'})
      })
    });
    const response = await worker.fetch(request, noAccess);
    assert.equal(response.status, 410, method);
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    assert.deepEqual(await response.json(), {
      ok:false, message:'Early-access signups are closed.'
    });
    assert.equal(request.bodyUsed, false, method);
  }
});

test('no list endpoint or other API is exposed', async () => {
  for (const route of ['/api/signups', '/api/early-access/list', '/api/unknown']) {
    const response = await worker.fetch(new Request(origin + route), noAccess);
    assert.equal(response.status, 404);
  }
});

test('production and preview deployments have no database or signup rate-limit bindings', () => {
  const config = JSON.parse(readFileSync(new URL('../wrangler.jsonc', import.meta.url), 'utf8'));
  for (const env of [config, config.previews ?? {}, ...Object.values(config.env ?? {})]) {
    assert.deepEqual(env.d1_databases ?? [], []);
    assert.deepEqual(env.ratelimits ?? [], []);
  }
  assert.deepEqual(config.assets.run_worker_first, ['/api/*']);
});
