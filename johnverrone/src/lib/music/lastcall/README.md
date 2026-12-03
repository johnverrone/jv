# Music Week 2026 — "Last Call"

The site is the 2am drive home from the afterparty. Route: `/music/2026`
(`src/routes/(immersive)/music/2026`), data in `src/lib/music/2026.ts`.

## Art direction

- **Concept:** night drive + afterparty. Each song is a neon bar sign on the
  highway shoulder; the sign's glass is the drink pairing. Mile markers count
  the ranks down. #1 is an overhead gantry, then the sun comes up.
- **Palette:** near-black navy, wet asphalt, sodium-orange streetlights; neon
  pink / cyan / violet / amber / lime per sign. Dawn is mauve → peach.
- **Type:** Anton (display, uppercase), Yellowtail (neon script on signs),
  Space Mono (dashboard HUD). All readable text is real HTML over the canvas.
- **Texture:** rain on the windshield (intro only), bloom on neon, film grain,
  light chromatic aberration, vignette, faint scanlines.
- **Motion:** scroll is the gas pedal. The camera eases between dwell points
  so it slows at each sign; pointer = slight head turn. Signs flicker on as
  you approach; one has a dying tube.

## How it's built

- `scene.ts`: plain three.js plus `three/addons` post-processing:
  RenderPass → UnrealBloom → rain → OutputPass → grade.
- `shaders.ts`: wet road (a Reflector with procedural asphalt, paint,
  lamp pools, headlights, smeared reflections), sky (night → dawn,
  ridgeline), windshield rain, grade.
- `glasses.ts`: neon tube outlines per `Glass` type.
- `textures.ts`: canvas textures for neon text, mile markers, glow sprites.
- Fallbacks: `prefers-reduced-motion`, no WebGL, or `?flat` render a static
  neon list. Phones get lower DPR, no MSAA, and a smaller reflection buffer.

## Next passes

- Real tracks, drink pairings, covers (pick sign accents from cover art).
- Albums as billboards, favorite performance on a drive-in screen, and the
  playlist embed in the car stereo.
- OG image, a performance pass on a real phone, and audio (later).
