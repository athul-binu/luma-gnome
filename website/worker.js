// Retain an explicit response for clients using the retired waitlist endpoint.
// Static files are served directly by Cloudflare's asset handler.
export default {
  fetch(request) {
    const { pathname } = new URL(request.url);
    if (pathname !== '/api/early-access') {
      return new Response('Not found', {status:404});
    }
    return Response.json(
      {ok:false, message:'Early-access signups are closed.'},
      {status:410, headers:{'Cache-Control':'no-store'}}
    );
  }
};
