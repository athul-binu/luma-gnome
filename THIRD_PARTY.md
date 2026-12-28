# Asset permissions and release inventory

Audit date: 2026-12-28. Base reviewed: `8fc33f3`, plus the icon replacements
below. [The SHA-256 manifest](docs/asset-audit.sha256) identifies 111 current
files in scope in `extension/assets`, `previews` and `site/assets`, including
animated images, the MP4 and font files. A source claim or public download link
is not recorded here as a redistribution grant.

## Approved code license

Luma's original source code is **GNU GPL version 3 or, at your option, any later
version**, SPDX **`GPL-3.0-or-later`**. This was approved and added in commit
`7e1cba2`. See [LICENSE](LICENSE), [NOTICE](NOTICE), README and the Debian
copyright notice. The setup ZIP and Debian application include these notices
and this inventory through `tools/package.py` and `tools/deb.py`.

As NOTICE states, the code license does not grant rights to third-party
material, Luma branding, artwork, screenshots, fonts, audio or video assets.
No new license for those assets is granted by this audit.

## Icon decisions

| Item | Evidence and outcome |
| --- | --- |
| Former Codex brand image | The README linked [a third-party copy](https://github.com/backnotprop/orchestrator/blob/main/assets/providers/codex-icon-light.png). [OpenAI's brand guidelines](https://openai.com/brand/) identify OpenAI's ownership and require compliance with usage terms or separate permission. No permission record for this particular copied image was found. **Replaced:** the live UI now requests `utilities-terminal-symbolic`, with `application-x-executable-symbolic` as fallback, from the installed system theme. No theme artwork is bundled. |
| Former WhatsApp brand image | The README linked `https://web.whatsapp.com/favicon.ico`, without a redistribution license. [Meta's developer policies](https://developers.facebook.com/devpolicy/) refer brand use to its [Brand Resource Center](https://www.meta.com/brand/resources/). The WhatsApp-specific resource page could not be retrieved during the audit; no affirmative permission was established. **Replaced:** `extension/assets/whatsapp.png` is removed. Shortcuts/notices now request the system's `chat-message-new-symbolic`, with `mail-message-new-symbolic` as fallback. Service names remain text; the replacement is not a modified WhatsApp logo. |
| Legacy `extension/assets/codex.png` path | Older installed updaters require this filename when accepting an update ZIP. **Compatibility asset only:** it is now a byte-for-byte copy of Luma's procedural `mesh-lagoon.png`, not the former brand image. The live service UI does not load it. Tests also use Lagoon instead of the former logo as sample cover art. Retire this path only when compatibility with those updaters is intentionally dropped. |

The former image bytes can be identified in Git history by these SHA-256 values:

```text
de7d43f3386105ab20952958c2c25beb0d903e2aeb6e1aef57c49a648c0d1c07  former extension/assets/codex.png
56ab26278923f4a76027f7bfd3235be4a02a9fbbc011bb118a3d0553eb636f68  former extension/assets/whatsapp.png
```

## Illustration, soundtrack and wallpaper findings

| Material | Evidence | Outcome / required record |
| --- | --- | --- |
| `extension/assets/earbuds.png` | First appears in the v27 import, `f4e190f`. Its PNG has no creator, source URL or license metadata. The maintainer recalled that the assets were AI-generated, qualified with “I suppose”; no creation record was supplied. Appearance alone cannot identify the creator or prove generation. | **Not cleared; original source unconfirmed.** Obtain the original artwork/generation record, creator/provider, applicable terms and reference-image permissions, or replace it with documented original/licensed art. The illustration is packaged and embedded in some captures. |
| Music and interface effects in `site/assets/showcase.mp4` | Added in `6e32f2a`. `ffprobe` confirms a 30-second H.264 video with an AAC audio track. The MP4 comment reads: “Luma community preview. Original instrumental and interface sounds created with Sound.” No original audio, generation receipt or applicable terms accompanies it. Connected Sound history returned no saved clips in this workspace during the audit. | **Source claim recorded; rights unverified.** The metadata is an attribution, not independent proof of creation or a license. Retain creation evidence and applicable output-use terms covering all music/effects and embedding/distributing the resulting video, or replace/remove the complete soundtrack. No music was fetched, regenerated or relicensed in this audit. |
| Ribbed Glass: `site/assets/glass.webp`, `glass-small.webp` | SITE.md names the wallpaper but gives no creator, source file, generation record or license. Image metadata adds none. Searching the name returned unrelated similarly named products, not an identifiable source for these exact files. | **Not cleared.** Obtain the original source/generation record and terms or replace it. A tentative AI-generation recollection is insufficient. Existing composed screenshots/video may also embed it. |
| Six Today mesh PNGs in `extension/assets/` | `tools/build-mesh.js`, added in `4087b8b`, defines the palettes and pixel algorithm. All six PNGs were compared with its RGB output and matched pixel-for-pixel. | **Procedural source verified.** Reproduction needs no downloaded image. The generator is project code under GPL-3.0-or-later; NOTICE does not separately license rendered artwork for reuse. |
| Website mesh derivatives | SITE.md identifies `site/assets/{ember,lagoon}.webp`, their `-small` files and `{iris,tide,juniper,obsidian}-small.webp` as Luma mesh backgrounds. | **Project source documented.** The underlying meshes are reproducible as above; website export/conversion steps and a separate artwork license are not recorded. This finding does not cover Ribbed Glass or every image on the website. |
| `extension/assets/iem.png` | The prior inventory says ImageGen created it for Luma, followed by resizing for the connection card. No creation receipt/reference-image record accompanies that claim. | **Prior source claim retained; not independently verified.** Preserve generation evidence and applicable output-use terms. |
| Graphite logo and promotional composites | Repository history records Luma's Graphite identity and exports, including `previews/luma-graphite.png`, `site/assets/luma-graphite.png`, `luma-favicon.png` and `luma-share.jpg`. Source artwork/generation records and separate asset terms are not retained. | **Project branding identified; separate asset rights unverified.** The code license expressly excludes branding/artwork; preserve creation/reference records and document the intended asset-use grant. |

## Screenshots, animated previews and embedded material

`previews/*.png`, `previews/*.gif` and `site/assets/gnome/*.webp` are documented
as **native GNOME captures**, not AI-generated screenshots. README records a
private session with sample data and Ubuntu wallpapers. SITE.md records GNOME
Shell 50/v41 captures sampled from Clutter timelines. The current
`tests/isolated.sh` creates plain-color wallpapers; some inspected captures do
show these backgrounds. That does not establish a per-file source for every
older wallpaper/export.

**Embedded rights are not fully cleared.** Captures can contain application
icons, the former Codex/WhatsApp images, earbud artwork, rendered fonts and
sample cover art. Removing a source image does not remove its pixels from an
existing screenshot, GIF, animated WebP or video. Recapture affected media with
approved assets, or retain permissions for each embedded item.

For older Ubuntu wallpaper/sample-cover imagery, README and VERIFICATION.md do
not retain exact filenames, package versions, authors or per-file licenses.
“Installed with Ubuntu” is not a per-file redistribution license. Recover those
records or replace/recapture the affected media. Current fixtures use solid
colors and procedural Lagoon cover art. The synthetic MPRIS player does not
supply a real music recording.

## Other recorded terms and dependencies

| Item | Outcome |
| --- | --- |
| Albert Sans, `site/assets/fonts/albert-sans-latin.woff2` | `fc-scan` identifies Albert Sans. Bundled `OFL.txt` credits the Albert Sans Project Authors and contains **SIL Open Font License 1.1**. [Upstream](https://github.com/usted/Albert-Sans). Keep that copyright/license with redistributions; it does not cover other fonts in captures. |
| Bear Sans UI / Bear Sans UI Heading | Used from an existing local installation; the extension/setup package contains no font files. Terms for rendered promotional screenshots/video remain a separate check. Obtain applicable terms or recapture with a documented licensed font. |
| Bluetooth protocol reference | [QuickBuds protocol notes](https://github.com/spizganed/QuickBuds/blob/main/docs/OPPO-PROTOCOL.md) informed the battery reader. No QuickBuds application is included. |
| Weather | [Open-Meteo](https://open-meteo.com/) supplies optional forecasts. `extension/day.js` displays “Open-Meteo” and preferences identify the service. Attribution is present; service/data terms remain separate. |
| GNOME, Python modules, icons and command-line tools | Installed separately and checked by the installer. Requesting an installed theme icon does not redistribute its artwork; each component retains its own terms. |

## Clearance and distribution scope

The maintainer's tentative AI-generation recollection is a source lead, not a
creator attestation, generation receipt or license. It does not supersede the
repository's records of downloaded icons, native captures or Ubuntu imagery.

To close an unresolved item, retain its file/hash, creator/source,
generation/export record where relevant, rights to reference inputs, governing
terms/license version, required attribution and permitted distribution scope.
Otherwise replace it and regenerate every export that embeds it, including the
audio in MP4s. **This audit does not claim complete public asset clearance.**

The changes apply to new checkouts/builds. Existing Git history, the
`v0.39.0`/`v0.45.0` tag contents and uploaded release downloads are unchanged and
may retain the old images. This document does not clear those copies. Compact
packages include `extension/assets` and the Graphite logo; full source bundles
also include previews. The website serves `site/assets`, including the MP4.
The audit does not change repository visibility or replace release downloads.
