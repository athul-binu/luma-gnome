import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import worker from './worker.js';

const origin = 'https://luma.athulbinu.dev';
const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

function submit(env, email, headers = {}) {
  const body = JSON.stringify({email});
  return worker.fetch(new Request(origin + '/api/early-access', {
    method:'POST', body,
    headers:{ Origin:origin, 'Content-Type':'application/json',
      'Content-Length':String(Buffer.byteLength(body)), ...headers }
  }), env);
}

test('signups store one case-insensitive address and do not reveal duplicates', async t => {
  const db = new DatabaseSync(':memory:');
  t.after(()=>db.close());
  db.exec(schema);
  const env = {
    WAITLIST: {prepare: sql => ({bind: value => ({run: () => db.prepare(sql).run(value)})})},
    SIGNUP_LIMIT: {limit: async () => ({success:true})}
  };
  for (const email of ['  Alex+Luma@Example.org ', 'alex+luma@example.org']) {
    const result = await submit(env,email);
    assert.equal(result.status,200);
    assert.equal(result.headers.get('Cache-Control'),'no-store');
    assert.deepEqual(await result.json(),{ok:true});
  }
  const rows = db.prepare('SELECT * FROM signups').all();
  assert.equal(rows.length,1);
  assert.equal(rows[0].email,'alex+luma@example.org');
  assert.ok(rows[0].created_at);
});

test('rejects invalid, oversized and cross-origin writes before using the database', async () => {
  for (const email of [null, 4, 'hello', 'a..b@example.org', 'a@host', 'a@x..com', 'x@-test.org', 'a@x.org\nb@x.org']) {
    assert.equal((await submit({},email)).status,400);
  }
  assert.equal((await submit({},'x'.repeat(1025))).status,413);
  assert.equal((await submit({},'a@example.org',{Origin:'https://other.example.org'})).status,403);
  assert.equal((await submit({},'a@example.org',{'Content-Type':'text/plain'})).status,415);
});

test('no public reads, no false success on rate limits or outages', async () => {
  assert.equal((await worker.fetch(new Request(origin+'/api/early-access'),{})).status,405);
  assert.equal((await worker.fetch(new Request(origin+'/api/signups'),{})).status,404);
  const env = {SIGNUP_LIMIT:{limit:async()=>({success:false})}};
  const result = await submit(env,'a@example.org');
  assert.equal(result.status,429);
  assert.equal(result.headers.get('Retry-After'),'60');
  env.SIGNUP_LIMIT.limit = async()=>({success:true});
  assert.equal((await submit(env,'a@example.org')).status,503);
});
