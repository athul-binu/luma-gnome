# Website deployment

Production uses `wrangler.jsonc`. Cloudflare serves the files in `site/`
directly. Pull request previews use `npx wrangler preview` through
Cloudflare Builds and are public.

The previous waitlist endpoint, `/api/early-access`, returns HTTP 410 Gone
for every method. It accepts no new signups and does not read request bodies.
Other API routes return 404.

The production and preview Workers have no D1 or signup rate-limit bindings.
The existing Cloudflare databases have been retained, including the private
`luma-early-access` signup records. Removing a binding here does not issue any
database deletion or data migration. Administrators can still access the
retained records through the Cloudflare dashboard.

`website/schema.sql` is retained as documentation of the archived table.
There is no need to initialize a database when previewing or deploying the site.

Install the pinned deployment CLI with `npm ci`. Run website checks with
`node --test website/worker.test.mjs`.
