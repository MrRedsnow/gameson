# Catan 2D rendering checks

The interactive surface uses the same view center and scale as the hit targets.
The first two CSS pixels of a single drag trigger a synchronous camera preview.
Releasing before eight pixels restores the tap position. Crossing the drag threshold
suppresses the click. The board keeps its display resolution while the wave pass
has a separate mobile budget of 450,000 pixels at up to 30 updates per second.

For one-handed zoom in 2D and 3D, tap twice and keep the finger down on the second tap.
Drag down to zoom in or up to zoom out around that spot. The second touch
must land within 32 CSS pixels and 280 ms of the first release. A horizontal
drag still pans. Run `node tests/catan-touch-zoom-browser.mjs` against the
Catan UX preview to check zoom, placement and pings in both 2D and both 3D views.

## Local measurements on 16 December 2026

Playwright used a production fixture with 43 hexes, seed `pan`, 390 × 844 CSS
pixels, touch enabled and pixel ratio 3. Each row samples 120 animation-frame
intervals during a synthetic drag at 6× zoom. The interval column gives the 95th
percentile. These values describe callback cadence on a desktop computer.
Display presentation, physical touch latency and energy consumption require
measurements on the device.

| Browser and renderer | Mode | Classic Hz | Winter Hz | Interval in both themes |
| --- | --- | ---: | ---: | ---: |
| WebKit, Apple GPU | Live | 60.0 | 59.0 | 18 ms |
| WebKit, Apple GPU | Battery | 60.1 | 59.9 | 18 ms |
| Chromium, SwiftShader software rendering | Live | 37.7 | 35.8 | 33.4 ms |
| Chromium, SwiftShader software rendering | Battery | 37.1 | 36.7 | 33.4 ms |

Separate pixel checks at 1× and 6× sampled a 128 × 128 patch inside the island
immediately after the 2 px and 12 px touch moves. The patch followed the 10 px
delta in both themes and modes. The two events caused zero texture uploads,
geometry uploads or shader compilations. After settling, the battery view drew
zero further frames in the 450 ms observation window.

Comparison with the previous SVG view showed the same camera framing and piece
positions. Texture filtering, glyph edges and small animated details such as wakes
and snow can differ. The SVG fallback retains the original static artwork.

## Repeating the checks

After a build, start the [QA preview](../tests/catan-ux-preview.mjs) and run
the [browser checks](../tests/catan-webgl-browser.mjs) as described in the
[development guide](../README.md#development). For a production fixture use
`node tests/catan-refinement-performance.mjs freeze baseline` once, then
`node tests/catan-refinement-performance.mjs serve baseline 3002` instead of
the development preview. Use a fresh snapshot name for subsequent builds.

On an iPhone 13, repeat the same seed, zoom and drag in each view. Compare
immediate re-grabs with starts after a pause. Film the finger and a tile edge
together in slow motion. Count the frames between the first finger movement
and the first corresponding edge movement. Compare typical and slow starts
with the prior 2D build and the 3D view on that phone. During longer drags,
record frame gaps and their 95th percentile. For energy checks, repeat equal
idle and drag periods at fixed brightness and similar device temperature.
