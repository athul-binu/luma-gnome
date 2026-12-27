// The static site is served by Cloudflare. Only this route accepts writes.
const allowedHosts = new Set(['luma.athulbinu.dev', 'localhost', '127.0.0.1', '[::1]']);

function validEmail(email) {
  const [local, domain, extra] = email.split('@');
  if (email.length > 254 || extra !== undefined || !domain || !local || local.length > 64) return false;
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  if (!/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+$/.test(local)) return false;
  return domain.includes('.') && domain.split('.').every(label =>
    /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label));
}

function reply(status, headers = {}) {
  return Response.json({ok:status === 200}, {
    status, headers:{'Cache-Control':'no-store', ...headers}
  });
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname !== '/api/early-access') return new Response('Not found', {status:404});
    if (request.method !== 'POST') return reply(405, {Allow:'POST'});
    const allowedHost = allowedHosts.has(url.hostname) || env.PREVIEW === 'true';
    if (!allowedHost || request.headers.get('Origin') !== url.origin) return reply(403);
    const type = request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase();
    if (type !== 'application/json') return reply(415);
    const size = Number(request.headers.get('Content-Length'));
    if (!Number.isInteger(size) || size < 1) return reply(411);
    if (size > 1024) return reply(413);

    const data = await request.json().catch(()=>null);
    const email = typeof data?.email === 'string' ? data.email.trim().toLowerCase() : '';
    if (!validEmail(email)) return reply(400);

    try {
      // Only the transient rate limiter needs an address. Never store it alongside signups.
      const key = request.headers.get('CF-Connecting-IP') || 'local';
      const {success} = await env.SIGNUP_LIMIT.limit({key});
      if (!success) return reply(429, {'Retry-After':'60'});
      await env.WAITLIST.prepare(
        'INSERT INTO signups (email) VALUES (?) ON CONFLICT(email) DO NOTHING'
      ).bind(email).run();
      // Do not reveal whether this address was already on the list.
      return reply(200);
    } catch {
      return reply(503);
    }
  }
};
