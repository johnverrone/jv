# Music Week 2026 — "Last Call"

The site is the 2am drive home from the afterparty. Route: `/music/2026`
(`src/routes/(immersive)/music/2026`), data in `src/lib/music/2026.ts`.

## Art direction

- **Concept:** night drive + afterparty. Leave the bar, pull up to the Drive-In for the live performance of the year, then cruise past 22 neon highway signs (each with a drink pairing and JV liner note) counting down to the #1 overhead gantry and sunrise.
- **Palette:** near-black navy, wet asphalt, sodium-orange streetlights; neon pink / cyan / violet / amber / lime per sign. Dawn is mauve → peach.
- **Type:** Anton (display, uppercase), Yellowtail (neon script on signs & JV signature), Space Mono (dashboard HUD & road map).
- **Texture:** windshield rain & tandem wiper ignition sweep (intro), mood-reactive fog, bloom on neon, subtle film grain, chromatic aberration, vignette.
- **Motion:** two paths from the bar — **Guided ("Go on the ride →")** with JV's voice-over + synced captions, or **Self-service scroll**. On the highway, **Cruise** glides continuously while slowing slightly at each billboard; manual scroll or clicking any number on the right-edge **Road Map** jumps directly along the road.

## Architecture

- **3D Engine (`src/lib/music/lastcall/`):**
  - `scene.ts`: Three.js WebGL scene + `EffectComposer` (RenderPass → UnrealBloom → rain/wipers → OutputPass → grade), 4 sign architectural styles (`classic`, `motel`, `rooftop`, `#1 gantry`), instanced streetlight halos, sculpted oncoming traffic, FOV-locked car hood, and 3D→CSS homography projection for the Drive-In screen. All GPU resources are scoped per `createDrive()` instance and cleanly disposed on navigation.
  - `shaders.ts`: wet road Reflector, night→dawn sky with skyline/searchlights, windshield rain + wipers, tunnel tiles, retroreflective highway hardware, final film grade.
  - `curve.ts` & `layout.ts`: shared road centerline `cx(z)` (mirrored in GLSL) and stop layout (`Parked → Drive-In → #22…#1 → Sunrise`).
  - `world.ts` & `ambience.ts`: hills, Warped Tunnel, overpass ("POP PUNK'S NOT DEAD"), delineators/chevrons/guardrails, Florida palms with neon uplights, power lines.
  - `drivein.ts` & `homography.ts`: 16:9 Drive-In cinema screen + `quadToMatrix3d()` CSS projection so the live `youtube-nocookie` embed sits pixel-for-pixel inside the 3D screen.
  - `textures.ts`, `neon.ts`, `glasses.ts`: procedural canvas textures (shared mile markers, neon titles, drink glass tube geometry).
- **Audio & Playback:**
  - `MobileStereo.svelte` (default on desktop & mobile): dual-deck persistent `<audio playsinline>` engine unlocked on first user tap. Runs 950ms equal-power DJ crossfades on desktop/Android and zero-overlap handoffs on iOS, renders JV's inline liner note, auto-pauses on backgrounded tabs, and self-heals expired preview URLs via `GET /music/2026/preview?rank=…&fresh=1`.
  - `Stereo.svelte`: optional Spotify Embed iFrame fallback (`?stereo=spotify`), with `startSeconds` seeking for logged-in Spotify users.
  - `ambienceAudio.ts`: procedural Web Audio soundscape (rain outside the bar, starter ignition + wiper swish, speed-reactive tires/engine, tunnel resonance, passing-car Doppler) that ducks during music/speech and suspends when backgrounded.
  - `VoiceOverIntro.svelte`: outside-the-bar welcome audio + live synced captions + "Jump in the car →" CTA.
- **HUD & Navigation:**
  - `AudioMixer.svelte`: header mixer popover with Global Mute, Music volume/mute (mute-only on iOS where volume is hardware-controlled), and Road & Rain SFX volume/mute, plus click-outside dismissal.
  - `RoadMap.svelte`: interactive top-to-bottom route map along the right edge (`★ → 22…1 → ☀ ▾`) showing the glowing path ahead and jumping straight to any stop.
  - `BarTab.svelte`: full tracklist escape hatch (`LIST` in the header) with `#1 → #22` / `#22 → #1` sorting, Spotify links, and focus management.
  - Visual-viewport `.hud-frame` (`100dvh` / `visualViewport`) so iOS Chrome's bottom toolbar never clips bottom controls.
  - Fallbacks: `prefers-reduced-motion`, no WebGL, or `?flat` render a static accessible tracklist.

## Server Data (`+page.server.ts`, `spotify.ts`, `previews.ts`, `preview/+server.ts`)

- **Spotify metadata:** Client Credentials (`SPOTIFY_CLIENT_ID` / `SPOTIFY_CLIENT_SECRET`) with 1h edge + dev memory cache, in-flight token deduplication, and 429 cooldown circuit breaker.
- **30s previews:** `previews.ts` resolves official HTTPS preview streams via Apple iTunes Search API (6h TTL) with Deezer fallback (4m TTL for signed `hdnea=` URLs), cover/karaoke filtering, in-flight deduplication, and no edge negative-caching. `GET /music/2026/preview` refreshes a single track on demand if a signed token expires mid-drive.
