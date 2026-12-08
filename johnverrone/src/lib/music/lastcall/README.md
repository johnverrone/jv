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
- `curve.ts`: the road centerline `cx(z)`, mirrored in GLSL. The road
  bends left and right but stays flat, because the wet-road Reflector needs a
  plane. Everything is placed with `along(z, lat)`. Straight out of the bar
  and straight into the sunrise.
- `world.ts`: hills, the Warped Tunnel (sodium-lit tile bore through a
  mound), the overpass ("POP PUNK'S NOT DEAD"), delineators, chevrons on the
  outside of bends, and guardrails. All retroreflective: they light up in
  the headlights.
- `glasses.ts`: neon tube outlines per `Glass` type.
- `textures.ts`: canvas textures for neon text, mile markers, glow sprites.
- Fallbacks: `prefers-reduced-motion`, no WebGL, or `?flat` render a static
  neon list. Phones get lower DPR, no MSAA, and a smaller reflection buffer.

## Next passes

- Real tracks, drink pairings, covers (pick sign accents from cover art).
- Albums as billboards, favorite performance on a drive-in screen, and the
  playlist embed in the car stereo.
- OG image, a performance pass on a real phone, and audio (later).

## The drive-in (live performance)

`performance` in `2026.ts` becomes a roadside drive-in between signs 8 and 9
(`layout.ts`). The road stretches an extra 90m there, the terrain clears a lot,
and the camera adds a stop that turns toward the screen. The screen shows a
procedural concert shader, so nothing from the real footage is in the scene.
The HTML card plays the video in a click-to-load youtube-nocookie embed that
unloads once you drive away.

## Spotify

- **Songs**: paste each track's share link into `spotifyUrl` in `2026.ts`. The
  repo only keeps the ID. `+page.server.ts` fetches `GET /v1/tracks/{id}` with
  Client Credentials (`src/lib/server/spotify.ts`) and caches it at the edge for
  an hour. If the fetch fails, the page falls back to the placeholder text.
- **Secrets**: `SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET` live in `.env`
  locally and as wrangler secrets in prod (see `.env.example`).
- **Billboards carry the info**: mile plate, title, artists and "pairs with"
  are all on the board. The camera turns toward the board and zooms a little
  at each stop so it reads on a phone. Album art is *not* on the boards:
  Spotify's artwork rules forbid distortion and filters, and the 3D scene adds
  both (perspective, rain, bloom, grade). The cover shows in the docked Spotify
  player instead.
- **Car stereo** (`Stereo.svelte`): Spotify's embed, docked bottom-left (full
  width on phones), loaded with the page. It's the only overlay while you
  drive. It always cues the sign you're passing. Once you're listening (tapped
  play in the player or "turn the key"), it changes songs as you drive and
  plays them. Pausing mid-song stops the auto-play, and a song ending doesn't.
  Phones (iOS especially) may block play() from outside the embed. When a
  song doesn't start within 2.5s, a "tap ▶" hint appears. The drive-in film
  pauses it. Note: Spotify's developer policy bars syncing recordings to visual
  media, and scroll-driven song changes sit close to that line.

## Ambience pass (Florida night)

- `ambience.ts`: instanced palms (procedural trunks + comb-edged fronds), about a
  quarter uplit in pink/teal/violet with glow pools, plus wooden power poles
  with sagging wires on the left. Placement is seeded and keeps clear of signs,
  the tunnel, the overpass and the drive-in lot.
- Billboards (`rigSign` in `scene.ts`): catwalk and railing, back bracing,
  gooseneck lamps with additive light cones, and a warm wash on the panel. All
  of it powers on with the sign's flicker.
- Sky: a distant skyline (lit windows, red beacons) in a dip in the ridge,
  magenta city haze, and two sweeping searchlights. GLSL note: never `pow()` a
  value that can be negative, and guard divisions. One NaN in the sky and bloom
  smears it over the whole frame (black screen).
