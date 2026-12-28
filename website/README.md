# Website deployment

Production uses the top-level configuration in `wrangler.jsonc`. Pull request
previews use `npx wrangler preview` through Cloudflare Builds and are public.

The `previews` configuration binds `WAITLIST` to `luma-early-access-preview`
and uses a separate rate-limit namespace. Preview branches share this test
database; they never use the production signup database. Its schema is defined
in `website/schema.sql` and must be applied separately when it changes.

`PREVIEW=true` permits the preview hostname for signups. Requests still require
a matching Origin header, and the flag is absent from production configuration.

Install the pinned deployment CLI with `npm ci`. Run website checks with
`node --test website/worker.test.mjs`.
