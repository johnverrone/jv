<script lang="ts">
	import { onMount } from 'svelte';
	import { music2026 as data } from '$lib/music/2026';
	import {
		DRIVEIN_EMBED_H,
		DRIVEIN_EMBED_W,
		type Drive,
		type DriveFrame
	} from '$lib/music/lastcall/scene';
	import {
		driveInStop,
		hasDriveIn,
		segmentCount,
		stopForTrack
	} from '$lib/music/lastcall/layout';
	import { createAmbienceAudio, type AmbienceAudio } from '$lib/music/lastcall/ambienceAudio';
	import Stereo from '$lib/music/lastcall/Stereo.svelte';
	import VoiceOverIntro from '$lib/music/lastcall/VoiceOverIntro.svelte';
	import TrackNoteSheet from '$lib/music/lastcall/TrackNoteSheet.svelte';
	import BarTab from '$lib/music/lastcall/BarTab.svelte';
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
		segment: 0,
		focusIndex: -1,
		activeTrackIndex: 0,
		focus: 0,
		mph: 0,
		dawn: 0,
		intro: 0,
		driveIn: 0,
		driveInMatrix: null,
		inTunnel: false,
		passingCar: 0,
		ignited: false
	});
	let hoveringSign = $state(false);
	let rolling = $state(false);
	let stereo: ReturnType<typeof Stereo> | undefined = $state();
	let vo: ReturnType<typeof VoiceOverIntro> | undefined = $state();
	let playing = $state(false);
	let voSpeaking = $state(false);

	// Interactive overlays & navigation state
	let tabOpen = $state(false);
	let noteIndex = $state<number | null>(null);
	let cruising = $state(false);
	let audioMenuOpen = $state(false);
	let envVolume = $state(0.42);
	let envMuted = $state(false);
	let envUnlocked = $state(false);

	let driveRef: Drive | undefined;
	let ambienceAudio: AmbienceAudio | undefined;
	let cruiseRaf = 0;
	let cruiseLast = 0;
	let cruiseY = 0;

	const current = $derived(f.activeTrackIndex >= 0 ? (road[f.activeTrackIndex] ?? null) : null);
	const activeNoteTrack = $derived(noteIndex !== null ? (road[noteIndex] ?? null) : null);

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
	const onSongHighway = $derived(
		f.segment >= (showOnRoad ? 1.5 : 0.45) && outroOpacity < 0.85
	);
	const drivingHudVisible = $derived(introOpacity < 0.45 && outroOpacity < 0.85);

	function scrollToStop(stopIdx: number, instant = false) {
		const clamped = Math.max(0, Math.min(SEGMENTS, stopIdx));
		const max = document.documentElement.scrollHeight - window.innerHeight;
		if (max <= 0) return;
		window.scrollTo({
			top: (clamped / SEGMENTS) * max,
			behavior: instant ? 'auto' : 'smooth'
		});
	}

	function unlockEnv() {
		if (!ambienceAudio) return;
		ambienceAudio.unlock();
		ambienceAudio.setVolume(envVolume);
		ambienceAudio.setMuted(envMuted);
		envUnlocked = true;
	}

	/** Turn the key: ignition + wiper sweep, arm stereo for after the Drive-In, then pull up to Stop 1. */
	function startTheCar() {
		vo?.pause();
		unlockEnv();
		ambienceAudio?.playIgnition();
		driveRef?.triggerIgnition();
		// Arm Spotify now (stays silently held through the Drive-In, then auto-plays at Mile 22 even if manually scrolled)
		stereo?.start();
		// Give the headlights & wipers a brief cinematic beat before pulling off the curb
		setTimeout(() => {
			scrollToStop(1);
		}, 480);
	}

	/** Leave the Drive-In with a fresh user gesture, arm Spotify, and engage Cruise Control. */
	function startSongCountdown() {
		rolling = false;
		unlockEnv();
		driveRef?.triggerIgnition();
		stereo?.start();
		// Kick straight into Cruise Control (with a brisk initial pull-out from the Drive-In onto Mile 22)
		if (!cruising) {
			cruising = true;
			cruiseY = window.scrollY;
			cruiseLast = performance.now();
			cruiseRaf = requestAnimationFrame(cruiseTick);
		}
	}

	function stopCruise() {
		cruising = false;
		if (cruiseRaf) cancelAnimationFrame(cruiseRaf);
		cruiseRaf = 0;
	}

	/**
	 * Continuous cruise control: never stops moving — glides smoothly between signs
	 * and gently eases down as it passes through each song so you can vibe & read.
	 */
	function cruiseTick(now: number) {
		if (!cruising) return;
		const dt = Math.min(0.05, Math.max(0, (now - cruiseLast) / 1000));
		cruiseLast = now;

		const max = document.documentElement.scrollHeight - window.innerHeight;
		if (max <= 0 || cruiseY >= max - 1) {
			stopCruise();
			return;
		}
		// Brisk pull-out when leaving the Drive-In toward Mile 22, then relaxed continuous highway cruise
		const pullingOutOfDriveIn = showOnRoad && f.segment < 1.82;
		const dwell = Math.max(f.focus, f.driveIn);
		const segsPerSec = pullingOutOfDriveIn ? 0.36 : 0.105 * (1 - 0.48 * dwell);
		const pxPerSec = (max / SEGMENTS) * segsPerSec;
		cruiseY = Math.min(max, cruiseY + pxPerSec * dt);
		window.scrollTo({ top: cruiseY, behavior: 'instant' });
		driveRef?.setProgress(cruiseY / max);
		cruiseRaf = requestAnimationFrame(cruiseTick);
	}

	function toggleCruise() {
		unlockEnv();
		if (cruising) {
			stopCruise();
			return;
		}
		if (!f.ignited) {
			ambienceAudio?.playIgnition();
			driveRef?.triggerIgnition();
		}
		if (onSongHighway && !playing) {
			stereo?.start();
		}
		cruising = true;
		cruiseY = window.scrollY;
		cruiseLast = performance.now();
		cruiseRaf = requestAnimationFrame(cruiseTick);
	}

	function jumpTrack(roadIdx: number) {
		stopCruise();
		unlockEnv();
		driveRef?.triggerIgnition();
		scrollToStop(stopForTrack(roadIdx, showOnRoad));
	}

	function jumpDriveIn() {
		if (!showOnRoad) return;
		stopCruise();
		unlockEnv();
		driveRef?.triggerIgnition();
		scrollToStop(driveInStop());
	}

	function setEnvVol(v: number) {
		envVolume = v;
		if (v > 0 && envMuted) envMuted = false;
		unlockEnv();
		ambienceAudio?.setVolume(v);
		ambienceAudio?.setMuted(envMuted);
	}

	function toggleEnvMute() {
		envMuted = !envMuted;
		unlockEnv();
		ambienceAudio?.setMuted(envMuted);
	}

	/** Pull out of the lot and the film stops. */
	$effect(() => {
		if (f.driveIn < 0.05) rolling = false;
	});

	/** Pause Cruise if a modal/note sheet is opened or the Drive-In film is playing. */
	$effect(() => {
		if (tabOpen || noteIndex !== null || rolling) stopCruise();
	});

	/** Unlock environmental audio subtly when the user starts the voice-over outside the bar. */
	$effect(() => {
		if (voSpeaking) unlockEnv();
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

		let disposed = false;
		const lowPower = window.matchMedia('(pointer: coarse)').matches || window.innerWidth < 760;
		ambienceAudio = createAmbienceAudio();

		const readScroll = () => {
			const max = document.documentElement.scrollHeight - window.innerHeight;
			driveRef?.setProgress(max > 0 ? window.scrollY / max : 0);
		};

		const onScroll = () => {
			// If the user dragged the scrollbar or used arrow/page keys during Cruise, hand control back cleanly
			if (cruising && Math.abs(window.scrollY - cruiseY) > 18) {
				stopCruise();
			}
			readScroll();
		};

		// Manual wheel or touch gesture takes over cleanly from Cruise Control
		const onUserDriveIntent = (e: Event) => {
			if (!cruising) return;
			const el = e.target as HTMLElement | null;
			if (el && el.closest('button, a, input, aside, nav, header, .stereo')) return;
			stopCruise();
		};

		// Ignore touch drags so thumb scrolling never pulls camera parallax off-center
		const onPointer = (e: PointerEvent) => {
			if (e.pointerType === 'touch') return;
			driveRef?.setPointer(
				(e.clientX / window.innerWidth) * 2 - 1,
				(e.clientY / window.innerHeight) * 2 - 1
			);
			if (onSongHighway && !tabOpen && noteIndex === null) {
				hoveringSign = driveRef?.pickSign(e.clientX, e.clientY) !== null;
			} else {
				hoveringSign = false;
			}
		};

		// Tap-to-inspect billboard raycast (distinguish clean taps from scroll drags)
		let tapStartX = 0;
		let tapStartY = 0;
		let tapStartT = 0;
		const onTapStart = (e: PointerEvent) => {
			tapStartX = e.clientX;
			tapStartY = e.clientY;
			tapStartT = performance.now();
		};
		const onTapEnd = (e: PointerEvent) => {
			if (tabOpen || noteIndex !== null || introOpacity > 0.5) return;
			// Ignore taps on UI buttons/links/inputs/overlays
			const targetEl = e.target as HTMLElement | null;
			if (
				targetEl &&
				targetEl.closest('button, a, input, aside, nav, header, .stereo, .drivein-stage')
			)
				return;
			const dist = Math.hypot(e.clientX - tapStartX, e.clientY - tapStartY);
			const dt = performance.now() - tapStartT;
			if (dist < 14 && dt < 420) {
				const hit = driveRef?.pickSign(e.clientX, e.clientY);
				if (hit !== null && hit !== undefined) {
					noteIndex = hit;
				}
			}
		};

		const onResize = () => {
			driveRef?.resize();
			readScroll();
		};

		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				tabOpen = false;
				noteIndex = null;
				audioMenuOpen = false;
			}
		};

		import('$lib/music/lastcall/scene').then(async ({ createDrive }) => {
			if (disposed || !canvas) return;
			mode = '3d';
			const drive = await createDrive(canvas, {
				tracks: road,
				driveIn: show,
				quality: lowPower ? 'low' : 'high',
				onFrame: (frame) => {
					f = frame;
					ambienceAudio?.update({
						mph: frame.mph,
						intro: frame.intro,
						dawn: frame.dawn,
						inTunnel: frame.inTunnel,
						passingCar: frame.passingCar,
						ignited: frame.ignited,
						duck: playing || rolling || voSpeaking
					});
				}
			});
			if (disposed) {
				drive.dispose();
				return;
			}
			driveRef = drive;
			readScroll();

			// Support deep links like #mile-5, #drive-in, #sunrise
			const hash = location.hash.toLowerCase();
			if (hash === '#drive-in' && showOnRoad) {
				drive.triggerIgnition();
				scrollToStop(driveInStop(), true);
			} else if (hash === '#sunrise') {
				drive.triggerIgnition();
				scrollToStop(SEGMENTS, true);
			} else if (hash.startsWith('#mile-')) {
				const r = Number(hash.slice(6));
				const idx = road.findIndex((t) => t.rank === r);
				if (idx >= 0) {
					drive.triggerIgnition();
					scrollToStop(stopForTrack(idx, showOnRoad), true);
				}
			}
		});

		window.addEventListener('scroll', onScroll, { passive: true });
		window.addEventListener('wheel', onUserDriveIntent, { passive: true });
		window.addEventListener('touchstart', onUserDriveIntent, { passive: true });
		window.addEventListener('pointermove', onPointer, { passive: true });
		window.addEventListener('pointerdown', onTapStart, { passive: true });
		window.addEventListener('pointerup', onTapEnd, { passive: true });
		window.addEventListener('resize', onResize);
		window.addEventListener('keydown', onKey);
		return () => {
			disposed = true;
			stopCruise();
			window.removeEventListener('scroll', onScroll);
			window.removeEventListener('wheel', onUserDriveIntent);
			window.removeEventListener('touchstart', onUserDriveIntent);
			window.removeEventListener('pointermove', onPointer);
			window.removeEventListener('pointerdown', onTapStart);
			window.removeEventListener('pointerup', onTapEnd);
			window.removeEventListener('resize', onResize);
			window.removeEventListener('keydown', onKey);
			ambienceAudio?.dispose();
			driveRef?.dispose();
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
		<canvas
			bind:this={canvas}
			class="stage"
			class:clickable={hoveringSign}
			aria-hidden="true"
		></canvas>
		<div class="scroll-track" style:height={`${SEGMENTS * 115 + 100}vh`}></div>

		<header class="topbar">
			<a href="/" class="mono back">← johnverrone</a>
			<div class="mono dash">
				<span class="clock">{clock}<small>AM</small></span>
				<span class="mph">{Math.round(f.mph).toString().padStart(2, '0')}<small>MPH</small></span>
				<button
					type="button"
					class="mono top-pill"
					class:active={audioMenuOpen || (envUnlocked && !envMuted)}
					onclick={() => {
						audioMenuOpen = !audioMenuOpen;
						if (audioMenuOpen) unlockEnv();
					}}
					aria-expanded={audioMenuOpen}
					aria-label="Environment audio controls"
				>
					{envMuted || envVolume === 0 ? 'SFX OFF' : 'SFX'}
				</button>
				<button
					type="button"
					class="mono top-pill"
					onclick={() => {
						audioMenuOpen = false;
						tabOpen = true;
					}}
					aria-label="Open full bar tab tracklist"
				>
					TAB
				</button>
			</div>
		</header>

		{#if audioMenuOpen}
			<div class="audio-pop" role="region" aria-label="Environment audio level">
				<div class="audio-row">
					<span class="mono">Road &amp; Rain SFX</span>
					<button type="button" class="mono mute-btn" onclick={toggleEnvMute}>
						{envMuted ? 'Unmute' : 'Mute'}
					</button>
				</div>
				<input
					type="range"
					min="0"
					max="1"
					step="0.02"
					value={envMuted ? 0 : envVolume}
					oninput={(e) => setEnvVol(Number((e.currentTarget as HTMLInputElement).value))}
					aria-label="Environment sound volume"
				/>
				<p class="audio-note">
					Controls rain, engine, tunnel &amp; passing cars. Music plays through Spotify below.
				</p>
			</div>
		{/if}

		<!-- Slim vertical mile progress rail on the right edge -->
		{#if drivingHudVisible}
			<div class="rail" aria-hidden="true">
				<div class="rail-fill" style:height={`${f.progress * 100}%`}></div>
				<div class="rail-dot" style:top={`${f.progress * 100}%`}></div>
			</div>
		{/if}

		<!-- The car stereo: stays silent & hidden through the intro and Drive-In, active for the 22-song countdown -->
		<Stereo
			bind:this={stereo}
			bind:playing
			uri={dialTrack ? trackUri(dialTrack) : null}
			label={dialTrack ? `${dialTrack.title} · ${dialTrack.artists[0]}` : ''}
			startAt={dialTrack?.startSeconds ?? 0}
			hold={rolling || introOpacity > 0.45 || f.driveIn > 0.06 || (showOnRoad && f.segment < 1.5)}
			visible={onSongHighway && !tabOpen && noteIndex === null}
		/>

		<!-- Minimal standalone Cruise autoplay toggle (tap billboards directly for notes) -->
		{#if onSongHighway}
			<nav class="drive-nav" aria-label="Highway cruise control">
				<button
					type="button"
					class="mono nav-btn cruise"
					class:on={cruising}
					onclick={toggleCruise}
					aria-pressed={cruising}
				>
					<i></i>{cruising ? 'Cruising' : 'Cruise'}
				</button>
			</nav>
		{/if}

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

			{#if data.voiceOver}
				<VoiceOverIntro
					bind:this={vo}
					voiceOver={data.voiceOver}
					active={introOpacity > 0.3}
					bind:speaking={voSpeaking}
					onReadyToDrive={startTheCar}
				/>
			{/if}

			<div class="intro-actions">
				<button class="mono key" onclick={startTheCar} disabled={introOpacity < 0.5}>
					{#if !showOnRoad}
						<SpotifyIcon aria-hidden="true" />
					{/if}
					{showOnRoad ? 'turn the key · pull out →' : 'turn the key · music on'}
				</button>
				<p class="mono hint">or scroll to drive <span>↓</span></p>
			</div>
		</section>

		{#if show && showOnRoad}
			<!-- YouTube player projected pixel-for-pixel inside the 3D Drive-In screen quad -->
			{#if show.youtubeId && f.driveInMatrix}
				<div
					class="drivein-stage"
					style:width={`${DRIVEIN_EMBED_W}px`}
					style:height={`${DRIVEIN_EMBED_H}px`}
					style:transform={f.driveInMatrix}
					style:opacity={driveInOpacity}
					style:pointer-events={driveInOpacity > 0.5 ? 'auto' : 'none'}
				>
					{#if rolling}
						<iframe
							src={`https://www.youtube-nocookie.com/embed/${show.youtubeId}?autoplay=1&rel=0&playsinline=1${show.startSeconds ? `&start=${show.startSeconds}` : ''}`}
							title={`${show.title}: ${show.artist} at ${show.venue}`}
							allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
							allowfullscreen
						></iframe>
					{:else}
						<button
							class="poster in-world"
							onclick={() => {
								rolling = true;
								// Arm Spotify silently so scrolling past Bieberchella afterwards auto-starts Mile 22
								stereo?.start();
							}}
							aria-label={`Play ${show.title}`}
						>
							<img
								src={show.poster ?? `https://i.ytimg.com/vi/${show.youtubeId}/hqdefault.jpg`}
								alt=""
								loading="lazy"
								onerror={(e) => ((e.currentTarget as HTMLImageElement).style.visibility = 'hidden')}
							/>
							<span class="play" aria-hidden="true">▶</span>
						</button>
					{/if}
				</div>
			{/if}

			<!-- Compact caption bar tucked cleanly below the 3D Drive-In screen -->
			<aside
				class="drivein-bar"
				aria-label="Live performance of the year"
				style:opacity={driveInOpacity}
				style:transform={`translateY(${(1 - driveInOpacity) * 16}px)`}
				style:visibility={driveInOpacity < 0.01 ? 'hidden' : 'visible'}
				style:pointer-events={driveInOpacity > 0.5 ? 'auto' : 'none'}
			>
				<div class="drivein-copy">
					<p class="mono eyebrow">
						<span class="tonight">tonight only</span> live performance of the year
					</p>
					<div class="drivein-title-row">
						<h2>{show.title}</h2>
						<span class="mono meta">{show.artist} · {show.venue}</span>
					</div>
					<p class="note">{show.note}</p>
				</div>
				<div class="drivein-actions">
					<button type="button" class="mono next-songs" onclick={startSongCountdown}>
						<SpotifyIcon aria-hidden="true" /> Start the Songs →
					</button>
					<a class="mono watch" href={show.link} target="_blank" rel="noreferrer">YouTube ↗</a>
				</div>
			</aside>
		{/if}

		<section
			class="outro"
			style:opacity={outroOpacity}
			style:visibility={outroOpacity < 0.01 ? 'hidden' : 'visible'}
			style:pointer-events={outroOpacity > 0.4 ? 'auto' : 'none'}
		>
			<div class="outro-inner">
				<p class="mono eyebrow">5:52 AM · home</p>
				<h2>Sun's up.</h2>
				<p class="lede">That's the drive. Here's the whole mix for the next one.</p>
				<div class="actions">
					<a class="btn" href={data.playlistUrl} target="_blank" rel="noreferrer"
						><SpotifyIcon aria-hidden="true" /> Open on Spotify</a
					>
					<button class="btn ghost" type="button" onclick={() => (tabOpen = true)}>
						View Full Tab
					</button>
					<button
						class="btn ghost"
						type="button"
						onclick={() => {
							stopCruise();
							window.scrollTo({ top: 0, behavior: 'smooth' });
						}}
					>
						Back to the bar ↑
					</button>
				</div>
			</div>
		</section>

		<TrackNoteSheet
			track={activeNoteTrack}
			meta={activeNoteTrack ? metaFor(activeNoteTrack) : undefined}
			onClose={() => (noteIndex = null)}
		/>

		<BarTab
			open={tabOpen}
			tracks={road}
			performance={show}
			activeRank={current?.rank ?? null}
			playlistUrl={data.playlistUrl}
			{metaFor}
			onClose={() => (tabOpen = false)}
			onJumpTrack={jumpTrack}
			onJumpDriveIn={showOnRoad ? jumpDriveIn : undefined}
		/>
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
						{#if t.note}
							<p class="flat-note">{t.note}</p>
						{/if}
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
	<div class="drivein-top">
		<div>
			<p class="mono eyebrow"><span class="tonight">tonight only</span> live performance</p>
			<h2>{s.title}</h2>
			<p class="mono meta">{s.artist} · {s.venue}</p>
		</div>
	</div>
	{#if s.youtubeId}
		<div class="screen">
			{#if rolling}
				<iframe
					src={`https://www.youtube-nocookie.com/embed/${s.youtubeId}?autoplay=1&rel=0&playsinline=1${s.startSeconds ? `&start=${s.startSeconds}` : ''}`}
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
		--ink-dim: rgba(244, 237, 230, 0.72);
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
		cursor: default;
	}
	.stage.clickable {
		cursor: pointer;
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
		gap: 10px;
		padding: calc(14px + env(safe-area-inset-top, 0px)) clamp(14px, 3vw, 32px) 18px;
		background: linear-gradient(180deg, rgb(5 5 12 / 0.72) 0%, rgb(5 5 12 / 0) 100%);
		z-index: 6;
		pointer-events: none;
	}
	.topbar a,
	.topbar button {
		pointer-events: auto;
	}

	.back {
		color: var(--ink-dim);
		text-decoration: none;
		white-space: nowrap;
	}
	.back:hover {
		color: var(--ink);
	}

	.dash {
		display: flex;
		gap: 12px;
		color: var(--amber);
		text-shadow: 0 0 12px rgba(255, 177, 59, 0.55);
		font-size: 0.88rem;
		font-variant-numeric: tabular-nums;
		align-items: center;
	}
	.dash small {
		font-size: 0.56rem;
		margin-left: 3px;
		opacity: 0.75;
	}

	.top-pill {
		padding: 4px 9px;
		border-radius: 999px;
		border: 1px solid rgb(244 237 230 / 0.28);
		background: rgb(8 6 14 / 0.55);
		backdrop-filter: blur(8px);
		color: var(--ink);
		font-size: 0.62rem;
		letter-spacing: 0.12em;
		cursor: pointer;
		text-shadow: none;
	}
	.top-pill.active,
	.top-pill:hover {
		border-color: var(--amber);
		color: var(--amber);
	}

	/* Environment audio popover */
	.audio-pop {
		position: fixed;
		top: calc(54px + env(safe-area-inset-top, 0px));
		right: clamp(14px, 3vw, 32px);
		width: min(260px, calc(100vw - 28px));
		padding: 12px 14px;
		border-radius: 12px;
		background: rgb(10 7 16 / 0.9);
		backdrop-filter: blur(12px);
		border: 1px solid rgb(255 177 59 / 0.4);
		box-shadow: 0 14px 36px rgb(0 0 0 / 0.65);
		z-index: 9;
	}
	.audio-row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 10px;
		color: var(--amber);
	}
	.audio-row span {
		font-size: 0.64rem;
	}
	.mute-btn {
		padding: 3px 8px;
		border-radius: 999px;
		border: 1px solid rgb(255 255 255 / 0.25);
		background: transparent;
		color: var(--ink);
		font-size: 0.6rem;
		cursor: pointer;
	}
	.audio-pop input[type='range'] {
		width: 100%;
		accent-color: #ffb13b;
		cursor: pointer;
	}
	.audio-note {
		font-family: 'Fira Sans', sans-serif;
		font-size: 0.74rem;
		line-height: 1.35;
		color: rgba(244, 237, 230, 0.62);
		margin: 8px 0 0;
	}

	/* Right-edge progress rail */
	.rail {
		position: fixed;
		right: 8px;
		top: 22vh;
		bottom: 24vh;
		width: 2px;
		border-radius: 999px;
		background: rgb(255 255 255 / 0.14);
		z-index: 4;
		pointer-events: none;
	}
	.rail-fill {
		width: 100%;
		background: linear-gradient(180deg, #ff2e88, #ffb13b);
		border-radius: 999px;
	}
	.rail-dot {
		position: absolute;
		left: 50%;
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: #fff6ec;
		box-shadow: 0 0 10px #ffb13b;
		transform: translate(-50%, -50%);
	}

	/* Slim mobile-first Cruise & Stop nav pill */
	.drive-nav {
		position: fixed;
		right: clamp(16px, 4vw, 56px);
		bottom: clamp(16px, 4vh, 40px);
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 5px;
		border-radius: 999px;
		background: rgb(10 7 16 / 0.78);
		backdrop-filter: blur(12px);
		border: 1px solid rgb(255 255 255 / 0.16);
		box-shadow: 0 10px 30px rgb(0 0 0 / 0.55);
		z-index: 5;
	}
	.nav-btn {
		height: 32px;
		min-width: 32px;
		padding: 0 10px;
		border-radius: 999px;
		border: 1px solid transparent;
		background: rgb(255 255 255 / 0.06);
		color: #fff6ec;
		font-size: 0.66rem;
		letter-spacing: 0.1em;
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 6px;
		transition:
			background 0.15s,
			border-color 0.15s;
	}
	.nav-btn:hover:not(:disabled) {
		background: rgb(255 255 255 / 0.14);
	}
	.nav-btn:disabled {
		opacity: 0.35;
		cursor: default;
	}
	.nav-btn.cruise i {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: rgba(244, 237, 230, 0.4);
	}
	.nav-btn.cruise.on {
		border-color: rgb(255 177 59 / 0.75);
		background: rgb(255 177 59 / 0.18);
		color: #ffd38a;
	}
	.nav-btn.cruise.on i {
		background: #ffb13b;
		box-shadow: 0 0 8px #ffb13b;
	}

	/* intro with contrast scrim so copy pops over the warm bar windows */
	.intro {
		position: fixed;
		left: clamp(14px, 6vw, 96px);
		bottom: calc(clamp(28px, 8vh, 110px) + env(safe-area-inset-bottom, 0px));
		max-width: min(560px, calc(100vw - 28px));
		padding: 18px 20px;
		border-radius: 16px;
		background: radial-gradient(
			ellipse at 20% 70%,
			rgb(6 5 12 / 0.78) 0%,
			rgb(6 5 12 / 0.45) 68%,
			rgb(6 5 12 / 0) 100%
		);
		z-index: 3;
		will-change: opacity, transform;
	}

	.eyebrow {
		color: rgba(244, 237, 230, 0.85);
		text-shadow: 0 1px 12px rgb(0 0 0 / 0.9);
		margin-bottom: 10px;
	}

	h1 {
		font-family: var(--display);
		font-weight: 400;
		text-transform: uppercase;
		font-size: clamp(3.6rem, 13vw, 9.5rem);
		line-height: 0.86;
		letter-spacing: -0.01em;
		margin: 0 0 14px;
		color: var(--ink);
		text-shadow:
			0 2px 16px rgb(0 0 0 / 0.8),
			0 0 30px rgba(255, 46, 136, 0.45);
	}

	.lede {
		font-family: 'Fira Sans', sans-serif;
		font-size: clamp(0.95rem, 1.6vw, 1.12rem);
		line-height: 1.48;
		color: rgba(244, 237, 230, 0.88);
		text-shadow: 0 1px 10px rgb(0 0 0 / 0.85);
		max-width: 46ch;
	}

	.signoff {
		font-family: var(--neon);
		font-size: 1.75rem;
		color: var(--pink);
		text-shadow: 0 0 12px rgba(255, 46, 136, 0.8);
		margin-top: 6px;
	}

	.intro-actions {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 14px 18px;
		margin-top: 18px;
	}

	.key {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 11px 17px;
		border: 1px solid rgb(30 215 96 / 0.72);
		border-radius: 999px;
		background: rgb(6 14 10 / 0.78);
		backdrop-filter: blur(8px);
		color: #fff6ec;
		font-size: 0.74rem;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		cursor: pointer;
		pointer-events: auto;
		box-shadow: 0 0 24px rgb(30 215 96 / 0.28);
	}
	.key :global(svg) {
		width: 16px;
		height: 16px;
		color: #1ed760;
	}
	.key:hover {
		background: rgb(30 215 96 / 0.18);
	}
	.hint {
		color: var(--amber);
		text-shadow: 0 1px 10px rgb(0 0 0 / 0.9);
		margin: 0;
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
	.flat-note {
		font-family: 'Fira Sans', sans-serif;
		font-size: 0.92rem;
		line-height: 1.45;
		color: rgba(244, 237, 230, 0.78);
		margin: 8px 0 4px;
	}

	/* outro with atmospheric dark-mauve scrim so text reads cleanly over the sunrise glare */
	.outro {
		position: fixed;
		inset: auto 0 calc(clamp(32px, 10vh, 110px) + env(safe-area-inset-bottom, 0px)) 0;
		display: flex;
		justify-content: center;
		text-align: center;
		z-index: 4;
		padding: 0 16px;
	}
	.outro-inner {
		width: min(640px, 100%);
		padding: 36px 26px 32px;
		background: radial-gradient(
			ellipse 75% 65% at 50% 48%,
			rgb(22 8 20 / 0.68) 0%,
			rgb(22 8 20 / 0.34) 52%,
			rgb(22 8 20 / 0) 100%
		);
	}
	.outro h2 {
		font-family: var(--display);
		font-weight: 400;
		text-transform: uppercase;
		font-size: clamp(3.1rem, 10vw, 7rem);
		line-height: 0.9;
		color: #fff6ec;
		text-shadow:
			0 4px 28px rgba(24, 6, 18, 0.85),
			0 2px 6px rgba(0, 0, 0, 0.65);
		margin: 0;
	}
	.outro .lede {
		margin: 12px auto 22px;
		color: #fff6ec;
		text-shadow: 0 2px 14px rgba(18, 6, 14, 0.95);
	}
	.outro .eyebrow {
		color: #ffe2cc;
		text-shadow: 0 2px 12px rgba(18, 6, 14, 0.95);
	}
	.actions {
		display: flex;
		gap: 10px;
		justify-content: center;
		flex-wrap: wrap;
	}
	.btn {
		font-family: var(--mono);
		text-transform: uppercase;
		letter-spacing: 0.12em;
		font-size: 0.74rem;
		padding: 13px 18px;
		border-radius: 999px;
		background: #fff6ec;
		color: #1a0d14;
		border: 1px solid #fff6ec;
		text-decoration: none;
		cursor: pointer;
		display: inline-flex;
		align-items: center;
		gap: 8px;
		box-shadow: 0 8px 24px rgb(0 0 0 / 0.35);
	}
	.btn.ghost {
		background: rgb(18 8 18 / 0.55);
		backdrop-filter: blur(8px);
		color: #fff6ec;
		border-color: rgb(255 246 236 / 0.65);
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

	/* 3D-projected Drive-In screen overlay (locked onto the WebGL cinema screen quad) */
	.drivein-stage {
		position: fixed;
		left: 0;
		top: 0;
		transform-origin: 0 0;
		z-index: 4;
		overflow: hidden;
		border-radius: 3px;
		background: transparent;
		will-change: transform, opacity;
	}
	.drivein-stage iframe {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		border: 0;
		background: #000;
	}
	.poster.in-world {
		background: rgb(14 6 22 / 0.25);
	}
	.poster.in-world img {
		opacity: 0.78;
		filter: saturate(0.95) brightness(0.9);
	}
	.poster.in-world:hover img,
	.poster.in-world:focus-visible img {
		opacity: 0.95;
		filter: none;
	}
	.poster.in-world .play {
		width: 78px;
		height: 78px;
		font-size: 1.8rem;
	}

	/* Compact bottom caption bar beneath the 3D Drive-In screen */
	.drivein-bar {
		position: fixed;
		left: 50%;
		bottom: calc(clamp(16px, 3.5vh, 34px) + env(safe-area-inset-bottom, 0px));
		translate: -50% 0;
		width: min(760px, calc(100vw - 24px));
		padding: 14px 18px;
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 16px;
		background: rgb(10 6 14 / 0.8);
		backdrop-filter: blur(12px);
		border: 1px solid rgb(255 178 74 / 0.4);
		border-radius: 14px;
		box-shadow:
			0 0 0 1px rgb(255 61 154 / 0.16),
			0 16px 40px rgb(0 0 0 / 0.58);
		z-index: 5;
		will-change: opacity, transform;
	}
	.drivein-copy {
		min-width: 0;
	}
	.drivein-bar .eyebrow {
		color: #ffb24a;
		font-size: 0.64rem;
		margin-bottom: 3px;
	}
	.drivein-title-row {
		display: flex;
		align-items: baseline;
		flex-wrap: wrap;
		gap: 4px 12px;
	}
	.drivein-bar h2 {
		font-family: var(--neon);
		font-weight: 400;
		font-size: clamp(1.8rem, 4.5vw, 2.4rem);
		line-height: 1;
		margin: 0;
		color: #ff3d9a;
		text-shadow:
			0 0 8px #ff3d9a,
			0 0 24px rgb(255 61 154 / 0.55);
	}
	.drivein-bar .meta {
		color: var(--ink-dim);
		font-size: 0.66rem;
	}
	.drivein-bar .note {
		font-family: 'Fira Sans', sans-serif;
		color: rgba(244, 237, 230, 0.86);
		font-size: 0.86rem;
		line-height: 1.38;
		margin: 5px 0 0;
	}
	.drivein-actions {
		display: flex;
		flex-direction: column;
		align-items: flex-end;
		gap: 8px;
		flex-shrink: 0;
	}
	.next-songs {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		padding: 10px 14px;
		border-radius: 999px;
		border: 1px solid rgb(30 215 96 / 0.72);
		background: rgb(6 18 12 / 0.82);
		color: #fff6ec;
		font-size: 0.66rem;
		letter-spacing: 0.11em;
		cursor: pointer;
		white-space: nowrap;
		box-shadow: 0 0 22px rgb(30 215 96 / 0.24);
	}
	.next-songs :global(svg) {
		width: 14px;
		height: 14px;
		color: #1ed760;
	}
	.next-songs:hover {
		background: rgb(30 215 96 / 0.18);
	}

	/* drive-in (flat fallback card) */
	.drivein {
		padding: 16px 16px 14px;
		background: rgb(10 6 14 / 0.78);
		border: 1px solid rgb(255 178 74 / 0.45);
		border-radius: 14px;
	}
	.drivein .eyebrow {
		color: #ffb24a;
		font-size: 0.68rem;
		margin-bottom: 4px;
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
		font-size: clamp(2.1rem, 6vw, 3rem);
		line-height: 1.05;
		margin: 0;
		color: #ff3d9a;
		text-shadow:
			0 0 8px #ff3d9a,
			0 0 28px rgb(255 61 154 / 0.6);
	}
	.drivein .meta {
		color: var(--ink-dim);
		font-size: 0.7rem;
		margin-bottom: 10px;
	}
	.screen {
		position: relative;
		aspect-ratio: 16 / 9;
		border-radius: 8px;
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
		filter: saturate(0.85) brightness(0.82);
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
		width: 56px;
		height: 56px;
		padding-left: 4px;
		border-radius: 50%;
		background: rgb(255 61 154 / 0.88);
		color: #fff;
		font-size: 1.25rem;
		box-shadow: 0 0 30px rgb(255 61 154 / 0.7);
	}
	.drivein .note {
		font-family: 'Fira Sans', sans-serif;
		color: var(--ink);
		font-size: 0.9rem;
		line-height: 1.4;
		margin: 10px 0 6px;
	}
	.watch {
		color: #3ff0ff;
		font-size: 0.68rem;
		text-decoration: none;
	}
	.watch:hover {
		text-decoration: underline;
	}
	.flat-show {
		position: static;
		width: auto;
		margin-top: 56px;
		backdrop-filter: none;
	}

	.listen {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 0.68rem;
		color: var(--ink);
		text-decoration: none;
		margin-top: 8px;
	}
	.listen :global(svg),
	.btn :global(svg) {
		width: 1.1em;
		height: 1.1em;
		color: #1ed760;
		vertical-align: -0.2em;
	}
	.tracklist .cover {
		border-radius: 4px;
	}

	@media (max-width: 640px) {
		.dash {
			gap: 8px;
			font-size: 0.76rem;
		}
		.dash .mph {
			display: none;
		}
		/* Stack slim Cruise pill right above the compact 80px Spotify dock */
		.drive-nav {
			left: 50%;
			right: auto;
			transform: translateX(-50%);
			bottom: calc(98px + env(safe-area-inset-bottom, 0px));
		}
		.drivein-bar {
			flex-direction: column;
			align-items: stretch;
			gap: 10px;
			padding: 12px 14px;
			bottom: calc(12px + env(safe-area-inset-bottom, 0px));
		}
		.drivein-bar .note {
			font-size: 0.82rem;
		}
		.drivein-actions {
			flex-direction: row;
			justify-content: space-between;
			align-items: center;
		}
	}
</style>
