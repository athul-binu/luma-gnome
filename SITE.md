# Luma community showcase

The desktop tour lives in `site/`. Cloudflare serves these files directly. A Worker in `website/worker.js` handles early access at `/api/early-access`. Only the `site/` directory is public.

## Preview and deploy

Run the following commands from the repository root with Node 22.13 or later. Local testing uses a separate SQLite database.

```sh
node --test website/worker.test.mjs
npx wrangler d1 execute luma-early-access --local --file=website/schema.sql
npx wrangler dev
```

The Cloudflare Workers build uses the repository root, no build step and `npx wrangler deploy`. The checked-in Wrangler configuration binds the static files, D1 database and rate limiter. The production schema is already initialized. For a new environment, create a separate D1 database, update the binding and initialize that database with `website/schema.sql` before deployment.

## Waitlist and visits

- The header links to `/#early-access`. A successful submission stores a normalized email address and UTC signup time. Repeat submissions return the same confirmation. The site sends no emails and the form is for Luma beta invitations only.
- Use Cloudflare → Storage & databases → D1 → `luma-early-access` → Explore Data → `signups` to view the private list. For a count, run `SELECT COUNT(*) AS signups FROM signups;` in the D1 console. Keep exported addresses private and out of Git.
- Cloudflare Web Analytics is already enabled on the parent domain. Under Web Analytics → athulbinu.dev, filter **Host equals luma.athulbinu.dev** and **Exclude bots equals Yes**. Visits can include repeat visitors and development checks. No second analytics script is needed.
- The form posts JSON over the same origin. It sends no addresses in the URL. The Worker uses the client IP for transient rate limiting and does not write it to D1. There is no public endpoint for reading signups.
- To verify signup behavior, use the local Worker. Check that invalid addresses and server errors leave the form usable, and that duplicate submissions produce a single row.


## Content and assets

- Watch video opens a 30-second, 1280 × 720 MP4 with stereo music and four interface effects. The 5.35 MB file is fetched on demand. The player uses a local blob URL for seeking on hosts without HTTP range support. Try the tour starts the separate interactive desktop. The footer links to Athul Binu’s website and GitHub profile.
- The widget gallery and tour use GNOME Shell 50 captures of Luma v41 (47f3d36). We recorded the rendered layers in a private session and used sample weather, device, calendar, media, usage and notification data. The helper and the UI have no connection to visitors’ devices.
- `site/assets/gnome/` contains the complete captured bar, individual pill images for responsive arrangements, 18 still panels and their one-shot opening animations. The frames come from the native Clutter timelines sampled at 20 ms intervals. The page controls playback, placement and resizing. It does not execute GNOME actions.
- The wide bar includes captured RAM and GPU meters, each with a matching replay. The tour also covers Timer, Focus, File Stash and its edge drop target. The desktop app accepts local files. This page never requests access to them.
- `site/widgets.js` holds the clip names, sizes and descriptions. `site/tour.js` selects frames for the tour, gallery filters and replay dialog. Reduced motion shows real still captures.
- The default wallpaper is Ribbed Glass. The other two options are Lagoon and Ember. Gallery variants also use Luma's own Iris and Tide meshes. The glass has a light blur and the mesh wallpapers have a stronger blur. GNOME captures stay sharp. No landscape artwork is used.
- The header, footer and browser icons use scaled PNG exports of the [original Graphite logo](previews/luma-graphite.png). The small control icons are SVGs.
- The Albert Sans variable font and its license are in `site/assets/fonts/`.

## Preview checklist

Verify that the initial page makes no MP4 request. Choose Watch video, check playback with sound, mute, seek, and close with Escape. Confirm playback stops and focus returns to Watch video. Reopen the video and confirm it starts over. Check both footer links and the back-to-top control.

Scroll once from the introduction and check that the desktop and its controls fit under the header. Continue through the gallery, widget list and compatibility section. On shorter screens, check that long sections scroll freely. Try all nine chapter controls, pause and resume, and choose each wallpaper. Use the full-screen control in a supported browser, then press Escape to return. Confirm the progress line pauses and resumes with the tour. On a phone, try the navigation menu and dismiss it with Escape. Open a scrolling preview, switch widgets with the arrow keys and close with Escape. Filter the collection, confirm the replay stays within that filter, and repeat with reduced motion enabled. Check the layout at a phone width and with a keyboard before publishing.
