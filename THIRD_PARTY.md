# Luma asset terms and credits

Luma’s original source code is [GPL-3.0-or-later](LICENSE). See [NOTICE](NOTICE) for the scope. The following terms apply to the materials listed here.

## Illustrations and backgrounds

To the extent the Luma contributors hold rights in them, they license the following assets under [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/).

- The earbud and wired monitor illustrations at `extension/assets/earbuds.png` and `extension/assets/iem.png`.
- The six Today backgrounds at `extension/assets/mesh-*.png` and the identical Lagoon copy at `extension/assets/codex.png`. Older updaters require that filename.
- The website’s Ribbed Glass, Ember, Lagoon, Iris, Tide, Obsidian and Juniper wallpapers in `site/assets/`, including their small exports.

You can copy and adapt these assets, including commercially. Credit the contributors, link to the source and license, indicate any changes and retain applicable notices. The [license text](https://creativecommons.org/licenses/by/4.0/legalcode) governs.

Suggested credit for an unchanged asset

> Artwork by [Luma contributors](https://github.com/athul-binu/luma-gnome), © 2026, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).

## Branding and promotional media

The Luma name and branding are reserved. You may include the unaltered Graphite logo with unmodified Luma builds. This permission does not grant endorsement or extend to branding a modified build. The logo, favicon, branded banner and social card are outside the artwork license.

No additional license is granted here for the promotional screenshots, animations, showcase film, music or effects. Third-party names, trademarks and theme artwork remain subject to their respective terms. The artwork license covers only the listed underlying assets.

## Ubuntu Yaru icons in desktop captures

The coloured application icons in `site/assets/gnome/pill-dock.webp`, `site/assets/gnome/bar.webp`, `previews/bar-wide.png`, `previews/bar-compact.png` and `previews/playing.png` are rendered from the installed Ubuntu Yaru icon theme. The icons are copyright 2018 Sam Hewitt and the Yaru contributors and licensed under CC BY-SA 4.0. Luma’s contributions to these five captured compositions are shared under [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). This grant does not extend to third-party service marks visible in the captures; those remain subject to their owners’ terms. They were captured from GNOME with sample application entries and exported to WebP for Luma. The icons are not Luma original artwork.

Source: [Ubuntu Yaru](https://github.com/ubuntu/yaru). The packaged upstream notices and license terms are in [docs/licenses/yaru-copyright](docs/licenses/yaru-copyright).

## Fonts

Albert Sans is copyright 2021 The Albert Sans Project Authors. The [desktop variable font](https://github.com/google/fonts/tree/main/ofl/albertsans) and website font are distributed under the SIL Open Font License 1.1. Keep the respective copyright and license notices with the font files.

- Desktop builds include `extension/assets/fonts/AlbertSans.ttf` and [OFL.txt](extension/assets/fonts/OFL.txt).
- The website uses `site/assets/fonts/albert-sans-latin.woff2` and its accompanying `OFL.txt`.

## Sources and capture process

The maintainer confirmed that the generated material was created under their account for Luma. OpenAI image generation assisted with the Graphite identity, banner, illustrations and website’s Ribbed Glass, Ember and Lagoon wallpapers. The design process used reference screenshots. Saved originals or reproduced conversions matched the exported artwork. The extension’s six meshes come from `tools/build-mesh.js`. Four small website backgrounds derive from these meshes.

The interface footage and stills were captured from GNOME Shell 50 with Albert Sans, a temporary profile and sample data. App names and readings illustrate features. The film uses music and interface effects generated with OpenAI Sound. The original mix was reproduced and its encoded audio retained in the new video.

Luma reads Codex, Claude and WhatsApp icons from local desktop entries or icon themes at runtime. It neither downloads nor ships those app icons. The published previews show the terminal, star and message fallbacks. The earlier downloaded Codex and WhatsApp images are excluded from these builds. Earlier tags, downloads and Git history may still contain them. These terms grant no permission for those earlier third-party images.

[QuickBuds protocol notes](https://github.com/spizganed/QuickBuds/blob/main/docs/OPPO-PROTOCOL.md) informed the optional Bluetooth battery reader. Luma does not bundle QuickBuds. Optional weather data comes from [Open-Meteo](https://open-meteo.com/) and is credited in the interface.

The [SHA-256 inventory](docs/asset-audit.sha256) covers extension assets, previews and website assets in the source tree. Setup packages include only the extension assets and Graphite logo from this inventory.

### Service icons in refreshed previews

The refreshed AI previews, WhatsApp notification screenshot and showcase bar use icons resolved by GNOME from installed application launchers and the active icon theme. OpenAI/Codex, Claude and WhatsApp names and logos belong to their respective owners; the Luma artwork license does not grant rights to those marks. These recordings identify the corresponding integrations and do not imply endorsement. The WhatsApp launcher icon is provided by the locally installed [Papirus theme](https://github.com/PapirusDevelopmentTeam/papirus-icon-theme), whose artwork is licensed under GPL-3.0. No standalone service-logo files are added to the extension. The colourful Yaru application icons also appear in the refreshed showcase video; the Yaru credit above applies to that artwork.
