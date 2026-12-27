# Luma community showcase

The standalone website lives in `site/`. The opening introduces the GNOME desktop. Its chapter rail, full-screen control and three wallpaper options sit below the preview, with the replay index below the moving widget wall. Open `site/index.html` directly or run the following command in the repository root and open [the local preview](http://127.0.0.1:8080).

```sh
/usr/bin/python3 -m http.server 8080 --bind 127.0.0.1 --directory site
```

## Hosting

For Cloudflare Workers Builds, leave the build command empty, use the repository root and set the deploy command to `npx wrangler deploy --assets ./site`. No build step or frontend package install is required. Check that the deployed site serves `assets/showcase.mp4` as video.

Publish only the contents of `site/`. The relative URLs work under a GitHub Pages project path or at a custom domain. For GitHub Pages with an Actions publishing workflow, the Pages upload path should be `site/`. Keep the extension source, release ZIPs and design review files outside the web root.

The website is a preview with no download endpoint, analytics, sign-up form or server component. When the project opens, add a verified release link in the navigation. Test a fresh download before announcing availability. To make a standalone archive, run `mkdir -p dist && (cd site && zip -qr ../luma-showcase.zip .)` from the repository root.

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
