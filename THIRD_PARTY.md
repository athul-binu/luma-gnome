# Release asset inventory

This inventory records what the Ubuntu package includes and which sources still need confirmation. It does not grant a license.

| Item | Distribution | Source or remaining check |
| --- | --- | --- |
| Luma code and Graphite logo | Extension and setup | Confirm the project license and keep the source artwork with the release records. |
| Today mesh backgrounds | Six PNG textures in extension/assets | Reproducible using tools/build-mesh.js. |
| Wired monitor illustration | extension/assets/iem.png | Generated for Luma with ImageGen and resized for the connection card. |
| Earbud illustration | extension/assets/earbuds.png | Imported with v27. Confirm original artwork provenance before public distribution. |
| Codex and WhatsApp icons | extension/assets/codex.png and extension/assets/whatsapp.png | The README identifies the [Codex icon source](https://github.com/backnotprop/orchestrator/blob/main/assets/providers/codex-icon-light.png) and [WhatsApp Web favicon](https://web.whatsapp.com/favicon.ico). Verify redistribution terms or substitute generic icons before publication. |
| Bear Sans UI and Bear Sans UI Heading | Local system fonts | The package contains no font files. Check the fallback appearance on a stock installation. |
| Bluetooth protocol reference | Documentation link and source comments | [QuickBuds protocol notes](https://github.com/spizganed/QuickBuds/blob/main/docs/OPPO-PROTOCOL.md) informed the battery reader. No QuickBuds application is included. |
| Weather | Optional network service | [Open-Meteo](https://open-meteo.com/) supplies location and forecast data. Check attribution in the weather interface before release. |
| GNOME, Python modules, command-line tools | Installed separately | The installer checks local dependencies. The release ZIP does not bundle these packages. |
| Screenshots, wallpapers and animated demos | Repository and full source bundle | Check the individual wallpapers, logos and sample content before public use. The compact package excludes these previews except for the Graphite logo. |
