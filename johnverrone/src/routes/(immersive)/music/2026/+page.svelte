<script lang="ts">
	import { onMount } from 'svelte';
	import { music2026 as data } from '$lib/music/2026';
	import type { Drive, DriveFrame } from '$lib/music/lastcall/scene';
	import { hasDriveIn, segmentCount } from '$lib/music/lastcall/layout';
	import Stereo from '$lib/music/lastcall/Stereo.svelte';
	import SpotifyIcon from '~icons/simple-icons/spotify';
	import type { Track } from '$lib/music/2026';
	import { shortTitle, spotifyTrackId } from '$lib/music/spotify';
	import type { PageData } from './$types';

	let { data: live }: { data: PageData } = $props();

	/** Spotify metadata (when we have it) wins over the repo's placeholder text. */
	const metaFor = (t: Track) => live.spotify[t.rank];
	const withSpotify = (t: Track): Track => {
		const m = metaFor(t);
		return m
			? {
					...t,
					title: shortTitle(m.name),
					artists: m.artists.map((a) => a.name),
					album: m.album.name
				}
			: t;
	};

	/** The road counts down: last rank first, #1 at the end. */
	const road = [...data.tracks].sort((a, b) => b.rank - a.rank).map(withSpotify);
	const N = road.length;
	const show = data.performance;
	const showOnRoad = hasDriveIn(N, show);
	const SEGMENTS = segmentCount(N, show);

	let canvas: HTMLCanvasElement | undefined = $state();
	let mode = $state<'loading' | '3d' | 'flat'>('loading');
	let f = $state<DriveFrame>({
		progress: 0,
		focusIndex: -1,
		focus: 0,
		mph: 0,
		dawn: 0,
		intro: 0,
		driveIn: 0
	});
	let rolling = $state(false);
	let stereoOn = $state(false);

	/** Turn the key: the click switches the stereo on (browsers need one), then pulls up to the first sign. */
	function startTheCar() {
		stereoOn = true;
		const max = document.documentElement.scrollHeight - window.innerHeight;
		window.scrollTo({ top: max / SEGMENTS, behavior: 'smooth' });
	}
	let lastFocus = $state(-1);

	const current = $derived(lastFocus >= 0 ? road[lastFocus] : null);
	const currentMeta = $derived(current ? metaFor(current) : undefined);
	/** The stereo follows the sign you last passed (or the first one with a Spotify link). */
	// The embed only needs the ID, so the stereo works even if the metadata fetch didn't.
	const trackUri = (t: Track) => {
		const id = spotifyTrackId(t.spotifyUrl);
		return id ? `spotify:track:${id}` : null;
	};
	const dialTrack = $derived(
		(current && trackUri(current) ? current : road.find((t) => trackUri(t))) ?? null
	);
	const clock = $derived.by(() => {
		const mins = Math.round(127 + f.progress * (352 - 127));
		const h = Math.floor(mins / 60);
		const m = String(mins % 60).padStart(2, '0');
		return `${h}:${m}`;
	});
	const introOpacity = $derived(1 - Math.min(1, Math.max(0, (f.intro - 0.02) / 0.22)));
	const outroOpacity = $derived(Math.min(1, Math.max(0, (f.dawn - 0.55) / 0.35)));

	const smooth = (a: number, b: number, x: number) => {
		const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
		return t * t * (3 - 2 * t);
	};

	const driveInOpacity = $derived(smooth(0.1, 0.6, f.driveIn));
	/** Pull out of the lot and the film stops. */
	$effect(() => {
		if (f.driveIn < 0.05) rolling = false;
	});
	// One sound source at a time: starting the drive-in film switches the stereo off.
	$effect(() => {
		if (rolling) stereoOn = false;
	});

	function webglOK() {
		try {
			const c = document.createElement('canvas');
			return !!(c.getContext('webgl2') || c.getContext('webgl'));
		} catch {
			return false;
		}
	}

	onMount(() => {
		const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
		const forceFlat = new URLSearchParams(location.search).has('flat');
		if (reduce || forceFlat || !webglOK()) {
			mode = 'flat';
			return;
		}

		let drive: Drive | undefined;
		let disposed = false;
		const lowPower = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 760;

		const readScroll = () => {
			const max = document.documentElement.scrollHeight - window.innerHeight;
			drive?.setProgress(max > 0 ? window.scrollY / max : 0);
		};
		const onPointer = (e: PointerEvent) => {
			drive?.setPointer(
				(e.clientX / window.innerWidth) * 2 - 1,
				(e.clientY / window.innerHeight) * 2 - 1
			);
		};
		const onResize = () => {
			drive?.resize();
			readScroll();
		};

		import('$lib/music/lastcall/scene').then(async ({ createDrive }) => {
			if (disposed || !canvas) return;
			mode = '3d';
			drive = await createDrive(canvas, {
				tracks: road,
				driveIn: show,
				quality: lowPower ? 'low' : 'high',
				onFrame: (frame) => {
					f = frame;
					if (frame.focusIndex >= 0 && frame.focus > 0.05) lastFocus = frame.focusIndex;
				}
			});
			if (disposed) drive.dispose();
			readScroll();
		});

		window.addEventListener('scroll', readScroll, { passive: true });
		window.addEventListener('pointermove', onPointer, { passive: true });
		window.addEventListener('resize', onResize);
		return () => {
			disposed = true;
			window.removeEventListener('scroll', readScroll);
			window.removeEventListener('pointermove', onPointer);
			window.removeEventListener('resize', onResize);
			drive?.dispose();
		};
	});
</script>

<svelte:head>
	<title>{data.title} · {data.tagline}</title>
	<meta name="description" content="JV's music week 2026: the drive home from the afterparty." />
	<meta property="og:title" content={`${data.title} · ${data.tagline}`} />
	<meta property="og:description" content="The drive home from the afterparty." />
	<meta property="og:type" content="website" />
	<meta property="og:url" content="https://johnverrone.com/music/2026" />
	<link
		href="https://fonts.googleapis.com/css2?family=Anton&family=Space+Mono:wght@400;700&family=Yellowtail&display=swap"
		rel="stylesheet"
	/>
</svelte:head>

<div class="lastcall" class:flat={mode === 'flat'}>
	{#if mode !== 'flat'}
		<canvas bind:this={canvas} class="stage" aria-hidden="true"></canvas>
		<div class="scroll-track" style:height={`${SEGMENTS * 115 + 100}vh`}></div>

		<header class="topbar">
			<a href="/" class="mono back">← johnverrone</a>
			<div class="mono dash">
				<span>{clock}<small>AM</small></span>
				<span class="mph">{Math.round(f.mph).toString().padStart(2, '0')}<small>MPH</small></span>
				<Stereo
					bind:on={stereoOn}
					uri={dialTrack ? trackUri(dialTrack) : null}
					label={dialTrack ? `${dialTrack.title} · ${dialTrack.artists[0]}` : ''}
				/>
			</div>
		</header>

		<section
			class="intro"
			style:opacity={introOpacity}
			style:transform={`translateY(${-(1 - introOpacity) * 30}px)`}
			style:visibility={introOpacity < 0.01 ? 'hidden' : 'visible'}
		>
			<p class="mono eyebrow">{data.title} · 2:07 AM · it's raining</p>
			<h1>{data.tagline}</h1>
			<p class="lede">{data.intro}</p>
			<p class="signoff">{data.signoff}</p>
			{#if dialTrack}
				<button class="mono key" onclick={startTheCar} disabled={introOpacity < 0.5}>
					<SpotifyIcon aria-hidden="true" /> turn the key · music on
				</button>
			{/if}
			<p class="mono hint">scroll to drive <span>↓</span></p>
		</section>

		{#if current}
			<aside
				class="readout"
				style:--accent={current.accent}
				style:--glass={current.drink.color ?? current.accent}
				style:opacity={smooth(0.15, 0.7, f.focus) * (1 - outroOpacity) * (1 - driveInOpacity)}
				style:transform={`translateY(${(1 - smooth(0.15, 0.7, f.focus)) * 16}px)`}
			>
				<div class="mile mono">
					<span>MILE</span>
					<strong>{current.rank}</strong>
				</div>
				<div class="now">
					<p class="mono label">now passing</p>
					<h2>{current.title}</h2>
					<p class="artists">
						{current.artists.join(', ')}{current.album ? ` · ${current.album}` : ''}
					</p>
					<p class="mono pairing"><span>pairs with</span> {current.drink.name}</p>
				</div>
				{#if currentMeta}
					<a
						class="spot"
						href={currentMeta.url}
						target="_blank"
						rel="noreferrer"
						style:pointer-events={f.focus > 0.5 ? 'auto' : 'none'}
						aria-label={`${current.title} on Spotify`}
					>
						{#if currentMeta.cover}
							<img
								src={currentMeta.cover.url}
								width={currentMeta.cover.width}
								height={currentMeta.cover.height}
								alt={`${currentMeta.album.name} cover`}
							/>
						{/if}
						<span class="mono"><SpotifyIcon aria-hidden="true" /> Play on Spotify</span>
					</a>
				{/if}
			</aside>
		{/if}

		{#if show && showOnRoad}
			<aside
				class="drivein"
				aria-label="Live performance of the year"
				style:opacity={driveInOpacity}
				style:transform={`translateY(${(1 - driveInOpacity) * 18}px)`}
				style:visibility={driveInOpacity < 0.01 ? 'hidden' : 'visible'}
				style:pointer-events={driveInOpacity > 0.5 ? 'auto' : 'none'}
			>
				{@render showCard(show)}
			</aside>
		{/if}

		<section
			class="outro"
			style:opacity={outroOpacity}
			style:visibility={outroOpacity < 0.01 ? 'hidden' : 'visible'}
		>
			<p class="mono eyebrow">5:52 AM · home</p>
			<h2>Sun's up.</h2>
			<p class="lede">That's the drive. Here's the whole mix for the next one.</p>
			<div class="actions">
				<a class="btn" href={data.playlistUrl} target="_blank" rel="noreferrer"
					><SpotifyIcon aria-hidden="true" /> Open on Spotify</a
				>
				<button class="btn ghost" onclick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}>
					Back to the bar ↑
				</button>
			</div>
		</section>
	{/if}

	<section class="tracklist" class:sr-only={mode !== 'flat'} aria-label="Songs">
		{#if mode === 'flat'}
			<p class="mono eyebrow">{data.title}</p>
			<h1>{data.tagline}</h1>
			<p class="lede">{data.intro}</p>
		{/if}
		<ol>
			{#each road as t (t.rank)}
				<li style:--accent={t.accent} style:--glass={t.drink.color ?? t.accent}>
					<span class="mono rank">{t.rank}</span>
					<div>
						<h3>{t.title}</h3>
						<p class="artists">{t.artists.join(', ')}</p>
						<p class="mono pairing"><span>pairs with</span> {t.drink.name}</p>
						{#if metaFor(t)}
							<a class="mono listen" href={metaFor(t)?.url} target="_blank" rel="noreferrer"
								><SpotifyIcon aria-hidden="true" /> Play on Spotify</a
							>
						{/if}
					</div>
					{#if mode === 'flat' && metaFor(t)?.cover}
						<img class="cover" src={metaFor(t)?.cover?.url} alt="" width="72" height="72" />
					{/if}
				</li>
			{/each}
		</ol>
		{#if show && mode === 'flat'}
			<div class="drivein flat-show">{@render showCard(show)}</div>
		{/if}
	</section>
</div>

{#snippet showCard(s: NonNullable<typeof show>)}
	<p class="mono eyebrow"><span class="tonight">tonight only</span> live performance of the year</p>
	<h2>{s.title}</h2>
	<p class="mono meta">{s.artist} · {s.venue}</p>
	{#if s.youtubeId}
		<div class="screen">
			{#if rolling}
				<iframe
					src={`https://www.youtube-nocookie.com/embed/${s.youtubeId}?autoplay=1&rel=0&playsinline=1`}
					title={`${s.title}: ${s.artist} at ${s.venue}`}
					allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
					allowfullscreen
				></iframe>
			{:else}
				<button class="poster" onclick={() => (rolling = true)} aria-label={`Play ${s.title}`}>
					<img
						src={s.poster ?? `https://i.ytimg.com/vi/${s.youtubeId}/hqdefault.jpg`}
						alt=""
						loading="lazy"
						onerror={(e) => ((e.currentTarget as HTMLImageElement).style.visibility = 'hidden')}
					/>
					<span class="play" aria-hidden="true">▶</span>
				</button>
			{/if}
		</div>
	{/if}
	<p class="note">{s.note}</p>
	<a class="mono watch" href={s.link} target="_blank" rel="noreferrer">Watch on YouTube ↗</a>
{/snippet}

<style>
	:global(html:has(.lastcall)),
	:global(body:has(.lastcall)) {
		background: #05050a;
	}

	.lastcall {
		--ink: #f4ede6;
		--ink-dim: rgba(244, 237, 230, 0.62);
		--pink: #ff2e88;
		--amber: #ffb13b;
		--display: 'Anton', 'Oxygen', sans-serif;
		--neon: 'Yellowtail', cursive;
		--mono: 'Space Mono', 'Fira Code', monospace;
		color: var(--ink);
		font-family: var(--mono);
	}

	.mono {
		font-family: var(--mono);
		text-transform: uppercase;
		letter-spacing: 0.14em;
		font-size: 0.72rem;
	}

	.stage {
		position: fixed;
		inset: 0;
		width: 100vw;
		height: 100vh;
		height: 100lvh;
		display: block;
	}

	.scroll-track {
		position: relative;
		pointer-events: none;
	}

	.topbar {
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding: 16px clamp(16px, 3vw, 32px);
		z-index: 3;
	}

	.back {
		color: var(--ink-dim);
		text-decoration: none;
	}
	.back:hover {
		color: var(--ink);
	}

	.dash {
		display: flex;
		gap: 18px;
		color: var(--amber);
		text-shadow: 0 0 12px rgba(255, 177, 59, 0.55);
		font-size: 0.95rem;
		font-variant-numeric: tabular-nums;
		align-items: center;
	}
	.dash small {
		font-size: 0.6rem;
		margin-left: 4px;
		opacity: 0.7;
	}

	/* intro */
	.intro {
		position: fixed;
		left: clamp(16px, 6vw, 96px);
		bottom: clamp(48px, 12vh, 140px);
		max-width: min(560px, calc(100vw - 32px));
		z-index: 2;
		will-change: opacity, transform;
	}

	.eyebrow {
		color: var(--ink-dim);
		margin-bottom: 10px;
	}

	h1 {
		font-family: var(--display);
		font-weight: 400;
		text-transform: uppercase;
		font-size: clamp(4rem, 13vw, 10rem);
		line-height: 0.85;
		letter-spacing: -0.01em;
		margin: 0 0 18px;
		color: var(--ink);
		text-shadow:
			0 0 2px rgba(255, 255, 255, 0.6),
			0 0 30px rgba(255, 46, 136, 0.45);
	}

	.lede {
		font-family: 'Fira Sans', sans-serif;
		font-size: clamp(1rem, 1.6vw, 1.15rem);
		line-height: 1.5;
		color: var(--ink-dim);
		max-width: 46ch;
	}

	.signoff {
		font-family: var(--neon);
		font-size: 1.8rem;
		color: var(--pink);
		text-shadow: 0 0 12px rgba(255, 46, 136, 0.8);
		margin-top: 6px;
	}

	.key {
		margin-top: 24px;
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 10px 16px;
		border: 1px solid rgb(30 215 96 / 0.6);
		border-radius: 999px;
		background: rgb(0 0 0 / 0.45);
		color: #fff6ec;
		font-size: 0.75rem;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		cursor: pointer;
		pointer-events: auto;
		box-shadow: 0 0 24px rgb(30 215 96 / 0.25);
	}
	.key :global(svg) {
		width: 16px;
		height: 16px;
		color: #1ed760;
	}
	.key:hover {
		background: rgb(30 215 96 / 0.15);
	}
	.hint {
		margin-top: 20px;
		color: var(--amber);
	}
	.hint span {
		display: inline-block;
		animation: nudge 1.6s ease-in-out infinite;
	}
	@keyframes nudge {
		50% {
			transform: translateY(5px);
		}
	}

	/* dashboard readout */
	.readout {
		position: fixed;
		left: clamp(16px, 4vw, 56px);
		right: clamp(16px, 4vw, 56px);
		bottom: clamp(16px, 4vh, 44px);
		display: flex;
		gap: 22px;
		align-items: flex-end;
		z-index: 2;
		pointer-events: none;
		will-change: opacity, transform;
	}

	.mile {
		display: grid;
		place-items: center;
		width: 74px;
		padding: 10px 0 8px;
		background: #0d6b3a;
		border: 3px solid #f4f4ee;
		border-radius: 8px;
		color: #f4f4ee;
		box-shadow: 0 0 0 3px #0d6b3a;
		flex-shrink: 0;
	}
	.mile span {
		font-size: 0.6rem;
	}
	.mile strong {
		font-family: var(--display);
		font-weight: 400;
		font-size: 2.6rem;
		line-height: 1;
		letter-spacing: 0;
	}

	.now {
		min-width: 0;
	}
	.label {
		color: var(--ink-dim);
	}
	.now h2 {
		font-family: var(--display);
		font-weight: 400;
		text-transform: uppercase;
		font-size: clamp(2rem, 5.5vw, 4.2rem);
		line-height: 0.95;
		margin: 4px 0 6px;
		color: var(--ink);
		text-shadow: 0 0 24px color-mix(in srgb, var(--accent) 70%, transparent);
		overflow-wrap: anywhere;
	}
	.artists {
		font-family: 'Fira Sans', sans-serif;
		color: var(--ink);
		font-size: 1rem;
	}
	.pairing {
		margin-top: 8px;
		color: var(--glass);
		text-shadow: 0 0 10px color-mix(in srgb, var(--glass) 60%, transparent);
	}
	.pairing span {
		color: var(--ink-dim);
		text-shadow: none;
		margin-right: 6px;
	}

	/* outro */
	.outro {
		position: fixed;
		inset: auto 0 clamp(40px, 12vh, 120px) 0;
		text-align: center;
		z-index: 2;
		padding: 0 16px;
	}
	.outro h2 {
		font-family: var(--display);
		font-weight: 400;
		text-transform: uppercase;
		font-size: clamp(3rem, 10vw, 7rem);
		line-height: 0.9;
		color: #fff6ec;
		text-shadow: 0 2px 30px rgba(120, 40, 60, 0.5);
	}
	.outro .lede {
		margin: 12px auto 22px;
		color: rgba(255, 246, 236, 0.85);
	}
	.outro .eyebrow {
		color: rgba(255, 246, 236, 0.8);
	}
	.actions {
		display: flex;
		gap: 12px;
		justify-content: center;
		flex-wrap: wrap;
	}
	.btn {
		font-family: var(--mono);
		text-transform: uppercase;
		letter-spacing: 0.12em;
		font-size: 0.78rem;
		padding: 14px 20px;
		border-radius: 999px;
		background: #fff6ec;
		color: #1a0d14;
		border: 1px solid #fff6ec;
		text-decoration: none;
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		gap: 8px;
	}
	.btn.ghost {
		background: transparent;
		color: #fff6ec;
	}

	/* flat fallback + screen reader list */
	.sr-only {
		position: absolute;
		width: 1px;
		height: 1px;
		overflow: hidden;
		clip: rect(0 0 0 0);
		white-space: nowrap;
	}

	.tracklist:not(.sr-only) {
		max-width: 760px;
		margin: 0 auto;
		padding: 64px 16px 96px;
	}
	.tracklist ol {
		list-style: none;
		padding: 0;
		margin: 48px 0 0;
		display: grid;
		gap: 28px;
	}
	.tracklist li {
		display: grid;
		grid-template-columns: 56px 1fr auto;
		gap: 16px;
		align-items: start;
	}
	.tracklist .rank {
		font-size: 1.4rem;
		color: var(--accent);
		text-shadow: 0 0 10px var(--accent);
		letter-spacing: 0;
	}
	.tracklist h3 {
		font-family: var(--neon);
		font-weight: 400;
		font-size: 2rem;
		line-height: 1.1;
		color: var(--accent);
		text-shadow: 0 0 14px color-mix(in srgb, var(--accent) 70%, transparent);
	}
	/* drive-in */
	.drivein {
		position: fixed;
		right: clamp(16px, 4vw, 56px);
		bottom: clamp(16px, 4vh, 44px);
		width: min(420px, calc(100vw - 32px));
		padding: 18px 18px 16px;
		background: rgb(10 6 14 / 0.72);
		backdrop-filter: blur(10px);
		border: 1px solid rgb(255 178 74 / 0.45);
		border-radius: 12px;
		box-shadow:
			0 0 0 1px rgb(255 61 154 / 0.18),
			0 0 40px rgb(255 61 154 / 0.18);
		z-index: 3;
		will-change: opacity, transform;
	}
	.drivein .eyebrow {
		color: #ffb24a;
		font-size: 0.7rem;
	}
	.tonight {
		color: #3ff0ff;
		text-shadow: 0 0 8px #3ff0ff;
		margin-right: 6px;
		text-transform: uppercase;
	}
	.drivein h2 {
		font-family: var(--neon);
		font-weight: 400;
		font-size: clamp(2.4rem, 6vw, 3.2rem);
		line-height: 1.05;
		margin: 2px 0 0;
		color: #ff3d9a;
		text-shadow:
			0 0 8px #ff3d9a,
			0 0 28px rgb(255 61 154 / 0.6);
	}
	.drivein .meta {
		color: var(--ink-dim);
		font-size: 0.75rem;
		margin-bottom: 12px;
	}
	.screen {
		position: relative;
		aspect-ratio: 16 / 9;
		border-radius: 6px;
		overflow: hidden;
		background: #000;
	}
	.screen iframe,
	.poster,
	.poster img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		border: 0;
	}
	.poster {
		padding: 0;
		background: radial-gradient(circle at 50% 40%, #6b2a8f, #12061c 70%);
		cursor: pointer;
	}
	.poster img {
		object-fit: cover;
		filter: saturate(0.85) brightness(0.8);
		transition: filter 0.2s;
	}
	.poster:hover img,
	.poster:focus-visible img {
		filter: none;
	}
	.play {
		position: absolute;
		left: 50%;
		top: 50%;
		translate: -50% -50%;
		display: grid;
		place-items: center;
		width: 64px;
		height: 64px;
		padding-left: 4px;
		border-radius: 50%;
		background: rgb(255 61 154 / 0.85);
		color: #fff;
		font-size: 1.4rem;
		box-shadow: 0 0 30px rgb(255 61 154 / 0.7);
	}
	.drivein .note {
		font-family: 'Fira Sans', sans-serif;
		color: var(--ink);
		font-size: 0.95rem;
		line-height: 1.45;
		margin: 12px 0 8px;
	}
	.watch {
		color: #3ff0ff;
		font-size: 0.75rem;
	}
	.flat-show {
		position: static;
		width: auto;
		margin-top: 56px;
		backdrop-filter: none;
	}
	@media (max-width: 640px) {
		.drivein:not(.flat-show) {
			left: 16px;
			right: 16px;
			bottom: 16px;
			width: auto;
		}
	}
	/* Spotify: covers shown as-is with rounded corners, always linking back */
	.spot {
		margin-left: auto;
		display: grid;
		justify-items: end;
		gap: 8px;
		flex-shrink: 0;
		color: var(--ink);
		text-decoration: none;
	}
	.spot img {
		width: 96px;
		height: 96px;
		border-radius: 4px;
		box-shadow: 0 8px 30px rgb(0 0 0 / 0.6);
	}
	.spot span,
	.listen {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 0.68rem;
		color: var(--ink);
		text-decoration: none;
	}
	.spot :global(svg),
	.listen :global(svg),
	.btn :global(svg) {
		width: 1.1em;
		height: 1.1em;
		color: #1ed760;
		vertical-align: -0.2em;
	}
	.listen {
		margin-top: 8px;
	}
	.tracklist .cover {
		border-radius: 4px;
	}
	@media (max-width: 640px) {
		.spot img {
			width: 64px;
			height: 64px;
		}
		/* keep the logo for attribution, drop the words */
		.spot span {
			font-size: 0;
		}
		.spot span :global(svg) {
			width: 16px;
			height: 16px;
		}
	}
</style>
