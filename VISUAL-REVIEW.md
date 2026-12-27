# Luma 2 visual review

Full review of the Luma-owned bars, panels and media path on GNOME Shell 46. The extension uses GNOME St theme CSS, Clutter transitions and small Cairo drawing areas. GNOME's own calendar, system menus and screenshot tool retain their native styling.

| Category | Evidence | Result |
| --- | --- | --- |
| Typography | Installed fonts, normal and expanded clocks, percentages, panel titles | 1 finding addressed |
| Surfaces | Dark aurora and light gray wallpapers, idle and active cards, world clocks | 2 findings addressed |
| Animations | Open, reverse, close, disable animations, track change and pause | 2 findings addressed |
| Icons | Compact meters and expanded metric selector | 1 finding addressed |
| Performance | Sampling, cover loading, cached panel lifetime | 2 findings addressed |

## Findings

| Severity | Location | Before | After | Why |
| --- | --- | --- | --- | --- |
| Medium | extension/stylesheet.css:2, extension/bar.js:90 | Ubuntu, 12 px percentages | Bear Sans UI with 14 px readings and reserved space, Bear Sans UI Heading for titles | A larger text size makes compact values easier to read. |
| Medium | extension/stylesheet.css:6, extension/design.js:16 | Gray strokes and rectangular shadows | Borderless wallpaper tints and focus-only indicators | Shape and contrast define the controls without darkening the wallpaper around them. |
| Low | extension/pane.js:236, extension/stylesheet.css:62 | Four plain rows and a generic media glyph | Two-column city cards and an art-colored media section | The grouping makes the place and time readable together. |
| Medium | extension/pane.js:54, extension/pane.js:845 | Cold panel creation on every click | Smaller entrance transform, continuity on reversal, warm player reuse for 12 seconds | Avoids reconstructing common controls during quick revisits. |
| Low | extension/bar.js, extension/support.js:17 | Abrupt title swaps and flat press states | Subtle track fade, moving playback bars during visible playback, 0.96 press scale and native reduced motion | Feedback stays near the action. Playback motion stops when its bar is hidden or animations are off. |
| Medium | extension/design.js:54, extension/pane.js:485 | Three text names and percentages | Blue processor, pink graphics, violet RAM, usage plots, selector, relative process bars | Distinct shapes stay readable without relying on hue. |
| Medium | extension/support.js:74, extension/design.js:94 | No visual history | One 40-sample history per metric, cleared when hidden everywhere | Avoids duplicate sampling and misleading continuity over gaps. |
| Medium | extension/visuals.py:1, extension/pane.js:263 | No cover or playback timing | Bounded worker requests, three-image memory cache, progress updates only on the open card | Image work stays off the Shell thread. Stale replies cannot replace the current cover. |

## Considered alternatives

| Location | Candidate | Rejected because |
| --- | --- | --- |
| All capsules | Continuously blur the live desktop | Oriel documents wallpaper color matching. Continuous window blur would add compositor work to each active display. |
| Center capsule | Audio-driven waveform | The small bars indicate playback state using native transforms. They require no audio capture or extra media requests. |
| Meter buttons | Permanent edge strokes | The reference graphics separate the capsules with tone and spacing. The user prefers the clean edge. |

## Verification

The gallery references are [processor](https://tryoriel.app/media/w/cpu.jpg), [graphics](https://tryoriel.app/media/w/gpu.jpg), [memory](https://tryoriel.app/media/w/memory.jpg) and [playback](https://tryoriel.app/#meet). GNOME tests use a private compositor. Run `npm test`, `bash tests/isolated.sh` or `LUMA_STRESS=1 bash tests/isolated.sh`. The [verification log](VERIFICATION.md) records the measurements and limits.

**Verdict — Approve for the tested virtual layouts.** Physical frame pacing, live Spotify retrieval and a 10% speed motion inspection are unverified. The test exercises real transition callbacks, including intermediate close frames. Native menus retain their system theme.
