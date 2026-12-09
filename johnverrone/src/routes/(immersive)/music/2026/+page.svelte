<script lang="ts">
	import { onMount } from 'svelte';
	import { music2026 as data } from '$lib/music/2026';
	import {
		DRIVEIN_EMBED_H,
		DRIVEIN_EMBED_W,
		type Drive,
		type DriveFrame
	} from '$lib/music/lastcall/scene';
	import { driveInStop, hasDriveIn, segmentCount, stopForTrack } from '$lib/music/lastcall/layout';
	import { createAmbienceAudio, type AmbienceAudio } from '$lib/music/lastcall/ambienceAudio';
	import Stereo from '$lib/music/lastcall/Stereo.svelte';
	import MobileStereo from '$lib/music/lastcall/MobileStereo.svelte';
	import VoiceOverIntro from '$lib/music/lastcall/VoiceOverIntro.svelte';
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
	let rolling = $state(false);
	let driveInExited = $state(false);
	let hasUserGesture = $state(false);
	let pageHidden = $state(false);
	let hudHeight = $state(0);
	let ytIframe: HTMLIFrameElement | undefined = $state();
	let ytAutoStartMuted = $state(false);
	let ytMuted = $state(false);
	let ytOrigin = $state('');
	let stereo: ReturnType<typeof Stereo> | undefined = $state();
	let mobileStereo: ReturnType<typeof MobileStereo> | undefined = $state();
	/** Default to our custom dual-deck crossfading neon stereo everywhere; `?stereo=spotify` opts back into the Spotify iframe. */
	let usePreviewStereo = $state(true);
	let vo: ReturnType<typeof VoiceOverIntro> | undefined = $state();
	let playing = $state(false);
	let voSpeaking = $state(false);

	// Interactive overlays & navigation state
	let tabOpen = $state(false);
	let cruising = $state(false);
	let audioMenuOpen = $state(false);
	let globalMuted = $state(false);
	let musicVolume = $state(0.38);
	let musicMuted = $state(false);
	let envVolume = $state(0.42);
	let envMuted = $state(false);
	let envUnlocked = $state(false);
	let isIOSClient = $state(false);

	const effectiveMusicMuted = $derived(globalMuted || musicMuted || musicVolume === 0);
	const effectiveEnvMuted = $derived(globalMuted || envMuted || envVolume === 0);
	const allMuted = $derived(globalMuted || (effectiveMusicMuted && effectiveEnvMuted));

	let driveRef: Drive | undefined;
	let ambienceAudio: AmbienceAudio | undefined;
	let cruiseRaf = 0;
	let cruiseLast = 0;
	let cruiseY = 0;

	const current = $derived(f.activeTrackIndex >= 0 ? (road[f.activeTrackIndex] ?? null) : null);

	const trackUri = (t: Track) => {
		const id = spotifyTrackId(t.spotifyUrl);
		return id ? `spotify:track:${id}` : null;
	};
	const dialTrack = $derived(
		(current && trackUri(current) ? current : road.find((t) => trackUri(t))) ?? null
	);
	const dialMeta = $derived(dialTrack ? metaFor(dialTrack) : undefined);
	const dialPreview = $derived(
		dialTrack ? (live.previews?.[dialTrack.rank] ?? dialTrack.previewUrl ?? null) : null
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
	const onSongHighway = $derived(f.segment >= (showOnRoad ? 1.5 : 0.45) && outroOpacity < 0.85);
	const drivingHudVisible = $derived(introOpacity < 0.45 && outroOpacity < 0.85);
	const stereoHeld = $derived(
		rolling || introOpacity > 0.45 || f.driveIn > 0.06 || (showOnRoad && f.segment < 1.5)
	);
	const stereoVisible = $derived(onSongHighway && !tabOpen);

	interface MapStop {
		kind: 'drivein' | 'track' | 'outro';
		stop: number;
		roadIdx?: number;
		label: string;
		title: string;
		sub: string;
		accent: string;
	}
	const mapStops = $derived.by((): MapStop[] => {
		const list: MapStop[] = [];
		if (show && showOnRoad) {
			list.push({
				kind: 'drivein',
				stop: driveInStop(),
				label: '★',
				title: show.title,
				sub: 'Live Performance',
				accent: '#ff3d9a'
			});
		}
		for (let i = 0; i < road.length; i++) {
			const t = road[i];
			list.push({
				kind: 'track',
				stop: stopForTrack(i, showOnRoad),
				roadIdx: i,
				label: String(t.rank),
				title: t.title,
				sub: t.artists[0] ?? '',
				accent: t.accent
			});
		}
		list.push({
			kind: 'outro',
			stop: SEGMENTS,
			label: '☀',
			title: "Sun's up",
			sub: '5:52 AM · Home',
			accent: '#ffb13b'
		});
		return list;
	});
	const activeMapStop = $derived(Math.max(1, Math.min(SEGMENTS, Math.round(f.segment))));
	const mapProgress01 = $derived(
		SEGMENTS > 1 ? Math.max(0, Math.min(1, (f.segment - 1) / (SEGMENTS - 1))) : 0
	);
	const activeMapAccent = $derived(
		mapStops.find((s) => s.stop === activeMapStop)?.accent ?? '#ffb13b'
	);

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
		ambienceAudio.setMuted(effectiveEnvMuted);
		envUnlocked = true;
	}

	/** Synchronously arm audio on the user's "Go on the ride" tap before JV starts talking. */
	function startGuidedIntro() {
		hasUserGesture = true;
		unlockEnv();
		mobileStereo?.unlock();
		stereo?.start();
	}

	/** Turn the key: ignition + wiper sweep, arm & unlock stereo for after the Drive-In, then pull up to Stop 1. */
	function startTheCar() {
		hasUserGesture = true;
		driveInExited = false;
		vo?.pause();
		unlockEnv();
		ambienceAudio?.playIgnition();
		driveRef?.triggerIgnition();
		// Unlock mobile <audio> synchronously inside this tap (stays silently held through the Drive-In)
		mobileStereo?.unlock();
		stereo?.start();
		// Give the headlights & wipers a brief cinematic beat before pulling off the curb
		setTimeout(() => {
			scrollToStop(1);
		}, 480);
	}

	/** Leave the Drive-In with a fresh user gesture, arm & unlock stereo, and engage Cruise Control. */
	function startSongCountdown() {
		hasUserGesture = true;
		rolling = false;
		driveInExited = true;
		unlockEnv();
		driveRef?.triggerIgnition();
		mobileStereo?.start();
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
			mobileStereo?.start();
			stereo?.start();
		} else {
			mobileStereo?.unlock();
		}
		cruising = true;
		cruiseY = window.scrollY;
		cruiseLast = performance.now();
		cruiseRaf = requestAnimationFrame(cruiseTick);
	}

	function jumpTrack(roadIdx: number) {
		stopCruise();
		unlockEnv();
		mobileStereo?.start();
		driveRef?.triggerIgnition();
		scrollToStop(stopForTrack(roadIdx, showOnRoad));
	}

	function jumpDriveIn() {
		if (!showOnRoad) return;
		hasUserGesture = true;
		driveInExited = false;
		stopCruise();
		unlockEnv();
		driveRef?.triggerIgnition();
		scrollToStop(driveInStop());
	}

	function jumpOutro() {
		stopCruise();
		unlockEnv();
		driveRef?.triggerIgnition();
		scrollToStop(SEGMENTS);
	}

	function jumpMapStop(item: MapStop) {
		if (item.kind === 'drivein') jumpDriveIn();
		else if (item.kind === 'track' && item.roadIdx !== undefined) jumpTrack(item.roadIdx);
		else jumpOutro();
	}

	function setMusicVol(v: number) {
		musicVolume = v;
		if (v > 0) {
			musicMuted = false;
			if (globalMuted) globalMuted = false;
		}
	}

	function toggleMusicMute() {
		if (globalMuted) {
			globalMuted = false;
			musicMuted = false;
			return;
		}
		musicMuted = !musicMuted;
	}

	function setEnvVol(v: number) {
		envVolume = v;
		if (v > 0) {
			envMuted = false;
			if (globalMuted) globalMuted = false;
		}
		unlockEnv();
		ambienceAudio?.setVolume(v);
		ambienceAudio?.setMuted(effectiveEnvMuted);
	}

	function toggleEnvMute() {
		if (globalMuted) {
			globalMuted = false;
			envMuted = false;
		} else {
			envMuted = !envMuted;
		}
		unlockEnv();
		ambienceAudio?.setMuted(effectiveEnvMuted);
	}

	function toggleGlobalMute() {
		if (allMuted) {
			globalMuted = false;
			musicMuted = false;
			envMuted = false;
			if (musicVolume === 0) musicVolume = 0.38;
			if (envVolume === 0) envVolume = 0.42;
		} else {
			globalMuted = true;
		}
		unlockEnv();
		ambienceAudio?.setMuted(effectiveEnvMuted);
	}

	function sendYtCommand(func: string, args: unknown[] = []) {
		try {
			ytIframe?.contentWindow?.postMessage(
				JSON.stringify({ event: 'command', func, args }),
				'*'
			);
		} catch {
			// ignore cross-origin postMessage errors
		}
	}

	function disableYtCaptions() {
		// Unload YouTube's auto-enabled captions module (especially when muted on iOS)
		// without preventing the viewer from turning CC back on manually.
		sendYtCommand('unloadModule', ['captions']);
		sendYtCommand('unloadModule', ['cc']);
	}

	function onYtLoad() {
		try {
			ytIframe?.contentWindow?.postMessage(JSON.stringify({ event: 'listening', id: 1 }), '*');
		} catch {
			// ignore
		}
		disableYtCaptions();
		setTimeout(disableYtCaptions, 500);
		if (globalMuted) {
			sendYtCommand('mute');
			ytMuted = true;
		}
	}

	function unmuteDriveIn() {
		hasUserGesture = true;
		if (globalMuted) globalMuted = false;
		sendYtCommand('unMute');
		sendYtCommand('playVideo');
		ytMuted = false;
	}

	/** Keep ambience mute state & live Drive-In YouTube embed in sync with Global Mute. */
	$effect(() => {
		ambienceAudio?.setMuted(effectiveEnvMuted);
	});

	$effect(() => {
		const muted = globalMuted;
		if (!rolling || !ytIframe) return;
		if (muted) {
			sendYtCommand('mute');
			ytMuted = true;
		} else if (!ytAutoStartMuted) {
			sendYtCommand('unMute');
			ytMuted = false;
		}
	});

	/** Auto-roll the Drive-In video on arrival and stop cleanly when pulling out onto Mile 22. */
	$effect(() => {
		if (!showOnRoad || !show?.youtubeId) return;
		if (f.driveIn < 0.05) {
			rolling = false;
			driveInExited = false;
			return;
		}
		if (f.driveIn > 0.55 && !rolling && !driveInExited && !tabOpen && !cruising) {
			// Desktop & Android with prior tap can autoplay with sound;
			// iOS Safari (and zero-click desktop scroll or Global Mute) starts muted so playback rolls live immediately.
			const startMuted = globalMuted || isIOSClient || !hasUserGesture;
			ytAutoStartMuted = startMuted;
			ytMuted = startMuted;
			rolling = true;
		}
	});

	/** Pause Cruise if the Bar Tab drawer is opened or the Drive-In film is playing. */
	$effect(() => {
		if (tabOpen || rolling) stopCruise();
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
		const stereoParam = new URLSearchParams(location.search).get('stereo');
		usePreviewStereo = stereoParam !== 'spotify';
		isIOSClient =
			/iPad|iPhone|iPod/.test(navigator.userAgent) ||
			(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
		ytOrigin = window.location.origin;
		ambienceAudio = createAmbienceAudio();

		const readScroll = () => {
			const max = document.documentElement.scrollHeight - window.innerHeight;
			driveRef?.setProgress(max > 0 ? window.scrollY / max : 0);
		};

		const onScroll = () => {
			syncHudViewport();
			// If the user dragged the scrollbar or used arrow/page keys during Cruise, hand control back cleanly
			if (cruising && Math.abs(window.scrollY - cruiseY) > 18) {
				stopCruise();
			}
			readScroll();
		};

		// Manual wheel or touch gesture takes over cleanly from Cruise Control
		// and unlocks audio on first touch for the self-service scroll path on mobile.
		const onUserDriveIntent = (e: Event) => {
			if (e.type === 'touchstart') {
				if (!envUnlocked) unlockEnv();
				mobileStereo?.unlock();
			}
			if (!cruising) return;
			const el = e.target as HTMLElement | null;
			if (el && el.closest('button, a, input, aside, nav, header, .stereo, .mstereo')) return;
			stopCruise();
		};

		// Ignore touch drags so thumb scrolling never pulls camera parallax off-center
		const onPointer = (e: PointerEvent) => {
			if (e.pointerType === 'touch') return;
			driveRef?.setPointer(
				(e.clientX / window.innerWidth) * 2 - 1,
				(e.clientY / window.innerHeight) * 2 - 1
			);
		};

		const onResize = () => {
			syncHudViewport();
			driveRef?.resize();
			readScroll();
		};

		// Track exact visible viewport height so iOS Chrome's bottom toolbar never clips fixed bottom HUD elements
		const syncHudViewport = () => {
			const vv = window.visualViewport;
			if (vv && vv.scale > 1.02) return;
			const h = vv ? Math.min(window.innerHeight, vv.height) : window.innerHeight;
			if (h > 0) hudHeight = Math.round(h);
		};
		syncHudViewport();

		const pauseForBackground = () => {
			pageHidden = true;
			stopCruise();
			mobileStereo?.pauseImmediate();
			vo?.pause();
			if (rolling && ytIframe) sendYtCommand('pauseVideo');
			ambienceAudio?.suspend();
		};

		const onVisibility = () => {
			if (document.hidden) {
				pauseForBackground();
			} else {
				pageHidden = false;
				ambienceAudio?.resume();
				mobileStereo?.resumeFromBackground();
			}
		};

		const onKey = (e: KeyboardEvent) => {
			if (e.key === 'Escape') {
				tabOpen = false;
				audioMenuOpen = false;
			}
		};

		// Track real mute state reported by YouTube's embed (so tapping YouTube's own unmute updates our UI)
		const onMessage = (e: MessageEvent) => {
			if (typeof e.origin !== 'string' || !e.origin.includes('youtube')) return;
			try {
				const msg = typeof e.data === 'string' ? JSON.parse(e.data) : e.data;
				if (msg?.event === 'infoDelivery' && typeof msg?.info?.muted === 'boolean') {
					ytMuted = msg.info.muted;
				}
			} catch {
				// ignore non-JSON messages
			}
		};

		// Any click registers sticky user activation for desktop/Android YouTube autoplay with sound
		const onAnyClick = () => {
			hasUserGesture = true;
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
		window.addEventListener('resize', onResize);
		window.visualViewport?.addEventListener('resize', syncHudViewport);
		window.addEventListener('keydown', onKey);
		window.addEventListener('message', onMessage);
		window.addEventListener('click', onAnyClick, { passive: true });
		document.addEventListener('visibilitychange', onVisibility);
		window.addEventListener('pagehide', pauseForBackground);
		return () => {
			disposed = true;
			stopCruise();
			window.removeEventListener('scroll', onScroll);
			window.removeEventListener('wheel', onUserDriveIntent);
			window.removeEventListener('touchstart', onUserDriveIntent);
			window.removeEventListener('pointermove', onPointer);
			window.removeEventListener('resize', onResize);
			window.visualViewport?.removeEventListener('resize', syncHudViewport);
			window.removeEventListener('keydown', onKey);
			window.removeEventListener('message', onMessage);
			window.removeEventListener('click', onAnyClick);
			document.removeEventListener('visibilitychange', onVisibility);
			window.removeEventListener('pagehide', pauseForBackground);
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
		<canvas bind:this={canvas} class="stage" aria-hidden="true"></canvas>
		<div class="scroll-track" style:height={`${SEGMENTS * 115 + 100}vh`}></div>

		{#if show && showOnRoad && show.youtubeId && f.driveInMatrix}
			<!-- YouTube player projected pixel-for-pixel inside the 3D Drive-In screen quad -->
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
						bind:this={ytIframe}
						onload={onYtLoad}
						src={`https://www.youtube-nocookie.com/embed/${show.youtubeId}?autoplay=1&mute=${ytAutoStartMuted ? 1 : 0}&rel=0&playsinline=1&cc_load_policy=0&iv_load_policy=3&enablejsapi=1${ytOrigin ? `&origin=${encodeURIComponent(ytOrigin)}` : ''}${show.startSeconds ? `&start=${show.startSeconds}` : ''}`}
						title={`${show.title}: ${show.artist} at ${show.venue}`}
						allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
						allowfullscreen
					></iframe>
				{:else}
					<button
						class="poster in-world"
						onclick={() => {
							hasUserGesture = true;
							ytAutoStartMuted = globalMuted;
							ytMuted = globalMuted;
							rolling = true;
							// Unlock mobile <audio> & arm Spotify silently so scrolling past Bieberchella auto-starts Mile 22
							mobileStereo?.unlock();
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

		<!-- Fixed visual-viewport HUD frame so iOS Chrome's bottom toolbar never cuts off bottom controls -->
		<div class="hud-frame" style:--vvh={hudHeight ? `${hudHeight}px` : undefined}>
			<header class="topbar">
			<a href="/" class="mono back">← johnverrone</a>
			<div class="mono dash">
				<span class="clock">{clock}<small>AM</small></span>
				<span class="mph">{Math.round(f.mph).toString().padStart(2, '0')}<small>MPH</small></span>
				<button
					type="button"
					class="mono top-pill icon-pill"
					class:muted={allMuted}
					onclick={toggleGlobalMute}
					aria-pressed={allMuted}
					aria-label={allMuted ? 'Unmute all audio' : 'Mute all audio'}
					title={allMuted ? 'Unmute all audio' : 'Mute all audio'}
				>
					{#if allMuted}
						<svg viewBox="0 0 24 24" aria-hidden="true">
							<path
								d="M11 5 6 9H3v6h3l5 4V5Zm5.5 4.5 5 5m0-5-5 5"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								stroke-linecap="round"
								stroke-linejoin="round"
							/>
						</svg>
					{:else}
						<svg viewBox="0 0 24 24" aria-hidden="true">
							<path
								d="M11 5 6 9H3v6h3l5 4V5Zm4.5 3.5a5 5 0 0 1 0 7m3-10a9 9 0 0 1 0 13"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								stroke-linecap="round"
								stroke-linejoin="round"
							/>
						</svg>
					{/if}
				</button>
				<button
					type="button"
					class="mono top-pill"
					class:active={audioMenuOpen}
					onclick={() => {
						audioMenuOpen = !audioMenuOpen;
						if (audioMenuOpen) unlockEnv();
					}}
					aria-expanded={audioMenuOpen}
					aria-label="Audio mixer controls"
				>
					AUDIO
				</button>
				<button
					type="button"
					class="mono top-pill"
					onclick={() => {
						audioMenuOpen = false;
						tabOpen = true;
					}}
					aria-label="View full list of songs"
				>
					LIST
				</button>
			</div>
		</header>

		{#if audioMenuOpen}
			<div class="audio-pop" role="region" aria-label="Audio mixer">
				<div class="audio-head">
					<span class="mono">Audio Mixer</span>
					<button
						type="button"
						class="mono mute-btn"
						class:is-muted={allMuted}
						onclick={toggleGlobalMute}
					>
						{allMuted ? 'Unmute All' : 'Mute All'}
					</button>
				</div>

				<div class="audio-channel">
					<div class="audio-row">
						{#if isIOSClient}
							<span class="mono">Music</span>
						{:else}
							<span class="mono">Music · {effectiveMusicMuted ? '0' : Math.round(musicVolume * 100)}%</span>
						{/if}
						<button
							type="button"
							class="mono mute-btn"
							class:is-muted={effectiveMusicMuted}
							onclick={toggleMusicMute}
						>
							{effectiveMusicMuted ? 'Unmute' : 'Mute'}
						</button>
					</div>
					{#if !isIOSClient}
						<input
							type="range"
							min="0"
							max="1"
							step="0.02"
							value={effectiveMusicMuted ? 0 : musicVolume}
							oninput={(e) => setMusicVol(Number((e.currentTarget as HTMLInputElement).value))}
							aria-label="Music volume"
						/>
					{/if}
				</div>

				<div class="audio-channel">
					<div class="audio-row">
						<span class="mono">Road &amp; Rain SFX · {effectiveEnvMuted ? '0' : Math.round(envVolume * 100)}%</span>
						<button
							type="button"
							class="mono mute-btn"
							class:is-muted={effectiveEnvMuted}
							onclick={toggleEnvMute}
						>
							{effectiveEnvMuted ? 'Unmute' : 'Mute'}
						</button>
					</div>
					<input
						type="range"
						min="0"
						max="1"
						step="0.02"
						value={effectiveEnvMuted ? 0 : envVolume}
						oninput={(e) => setEnvVol(Number((e.currentTarget as HTMLInputElement).value))}
						aria-label="Road and rain SFX volume"
					/>
				</div>
			</div>
		{/if}

		<!-- Interactive top-to-bottom road map pointing toward upcoming stops -->
		{#if drivingHudVisible}
			<nav
				class="road-map"
				aria-label="Road map — jump to any stop"
				style:--map-accent={activeMapAccent}
			>
				<div class="map-spine" aria-hidden="true">
					<div class="map-ahead" style:top={`${mapProgress01 * 100}%`}></div>
				</div>
				{#each mapStops as item (item.stop)}
					{@const isCurrent = item.stop === activeMapStop}
					{@const isPassed = item.stop < activeMapStop}
					<button
						type="button"
						class="mono map-stop"
						class:active={isCurrent}
						class:passed={isPassed}
						class:special={item.kind !== 'track'}
						style:--stop-accent={item.accent}
						aria-label={item.kind === 'track'
							? `Jump to #${item.label}: ${item.title}`
							: `Jump to ${item.title}`}
						aria-current={isCurrent ? 'step' : undefined}
						onclick={() => jumpMapStop(item)}
					>
						<span class="stop-tip" aria-hidden="true">
							{item.kind === 'track' ? `#${item.label} · ${item.title}` : item.title}
						</span>
						<span class="stop-num">{item.label}</span>
					</button>
				{/each}
				<span class="map-arrow" aria-hidden="true">▾</span>
			</nav>
		{/if}

		<!-- Unified bottom dock: neon car stereo (with JV's liner note) + Cruise pill (auto-stacks cleanly on mobile) -->
		<div class="bottom-dock">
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

			{#if usePreviewStereo && dialTrack}
				<MobileStereo
					bind:this={mobileStereo}
					bind:playing
					previewUrl={dialPreview}
					title={dialTrack.title}
					artist={dialTrack.artists.join(', ')}
					note={dialTrack.note}
					accent={dialTrack.accent}
					coverUrl={dialMeta?.cover?.url}
					spotifyUrl={dialMeta?.url ?? dialTrack.spotifyUrl}
					volume={musicVolume}
					muted={effectiveMusicMuted}
					hold={stereoHeld}
					visible={stereoVisible}
				/>
			{:else}
				<Stereo
					bind:this={stereo}
					bind:playing
					uri={dialTrack ? trackUri(dialTrack) : null}
					label={dialTrack ? `${dialTrack.title} · ${dialTrack.artists[0]}` : ''}
					startAt={dialTrack?.startSeconds ?? 0}
					hold={stereoHeld || pageHidden}
					visible={stereoVisible}
				/>
			{/if}
		</div>

		<section
			class="intro"
			style:opacity={introOpacity}
			style:transform={`translateY(${-(1 - introOpacity) * 30}px)`}
			style:visibility={introOpacity < 0.01 ? 'hidden' : 'visible'}
		>
			<p class="mono eyebrow">{data.tagline}</p>
			<h1>{data.title}</h1>
			<p class="lede">{data.intro}</p>
			<p class="signoff">{data.signoff}</p>

			{#if data.voiceOver}
				<VoiceOverIntro
					bind:this={vo}
					voiceOver={data.voiceOver}
					active={introOpacity > 0.3}
					bind:speaking={voSpeaking}
					muted={globalMuted}
					onStart={startGuidedIntro}
					onReadyToDrive={startTheCar}
				/>
			{:else}
				<div class="intro-actions">
					<button class="mono key" onclick={startTheCar} disabled={introOpacity < 0.5}>
						Go on the ride →
					</button>
				</div>
			{/if}

			<p class="mono hint">or scroll to drive yourself <span>↓</span></p>
		</section>

		{#if show && showOnRoad}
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
					<p class="mono eyebrow">live performance of the year</p>
					<div class="drivein-title-row">
						<h2>{show.title}</h2>
						<span class="mono meta">{show.artist} · {show.venue}</span>
					</div>
					<p class="note">{show.note}</p>
				</div>
				<div class="drivein-actions">
					{#if rolling && ytMuted && !globalMuted}
						<button type="button" class="mono unmute-yt" onclick={unmuteDriveIn}>
							Tap for sound 🔊
						</button>
					{/if}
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
						View Full List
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
		</div>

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
					src={`https://www.youtube-nocookie.com/embed/${s.youtubeId}?autoplay=1&rel=0&playsinline=1&cc_load_policy=0&iv_load_policy=3${s.startSeconds ? `&start=${s.startSeconds}` : ''}`}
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
	}

	.scroll-track {
		position: relative;
		pointer-events: none;
	}

	.hud-frame {
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		height: 100vh;
		height: 100dvh;
		height: var(--vvh, 100dvh);
		pointer-events: none;
		z-index: 5;
	}

	.topbar {
		position: absolute;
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
		display: inline-flex;
		align-items: center;
		justify-content: center;
		line-height: 1.2;
	}
	.top-pill.active,
	.top-pill:hover {
		border-color: var(--amber);
		color: var(--amber);
	}
	.top-pill.icon-pill {
		width: 26px;
		height: 26px;
		padding: 0;
	}
	.top-pill.icon-pill svg {
		width: 14px;
		height: 14px;
	}
	.top-pill.muted {
		border-color: rgb(255 61 154 / 0.72);
		background: rgb(255 61 154 / 0.16);
		color: #ff8bc0;
	}

	/* Audio mixer popover (Global mute + Music + Road/Rain SFX) */
	.audio-pop {
		position: absolute;
		top: calc(54px + env(safe-area-inset-top, 0px));
		right: clamp(14px, 3vw, 32px);
		width: min(276px, calc(100vw - 28px));
		padding: 12px 14px;
		border-radius: 12px;
		background: rgb(10 7 16 / 0.92);
		backdrop-filter: blur(14px);
		border: 1px solid rgb(255 177 59 / 0.42);
		box-shadow: 0 14px 36px rgb(0 0 0 / 0.68);
		z-index: 9;
		pointer-events: auto;
	}
	.audio-head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		padding-bottom: 10px;
		margin-bottom: 10px;
		border-bottom: 1px solid rgb(255 255 255 / 0.1);
		color: var(--ink);
	}
	.audio-head span {
		font-size: 0.66rem;
	}
	.audio-channel + .audio-channel {
		margin-top: 12px;
	}
	.audio-row {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 6px;
		color: var(--amber);
	}
	.audio-row span {
		font-size: 0.62rem;
	}
	.mute-btn {
		padding: 3px 8px;
		border-radius: 999px;
		border: 1px solid rgb(255 255 255 / 0.25);
		background: transparent;
		color: var(--ink);
		font-size: 0.58rem;
		cursor: pointer;
	}
	.mute-btn:hover {
		border-color: var(--amber);
		color: var(--amber);
	}
	.mute-btn.is-muted {
		border-color: rgb(255 61 154 / 0.72);
		background: rgb(255 61 154 / 0.18);
		color: #ff9ccc;
	}
	.audio-pop input[type='range'] {
		width: 100%;
		accent-color: #ffb13b;
		cursor: pointer;
	}

	/* Interactive top-to-bottom road map pointing toward upcoming stops */
	.road-map {
		position: absolute;
		right: clamp(8px, 1.4vw, 18px);
		top: calc(68px + env(safe-area-inset-top, 0px));
		bottom: calc(92px + env(safe-area-inset-bottom, 0px));
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		align-items: center;
		width: 28px;
		padding: 4px 0 14px;
		z-index: 6;
		pointer-events: auto;
	}
	.map-spine {
		position: absolute;
		top: 10px;
		bottom: 18px;
		left: 50%;
		width: 1.5px;
		transform: translateX(-50%);
		background: rgb(255 255 255 / 0.14);
		border-radius: 999px;
		overflow: hidden;
		pointer-events: none;
	}
	.map-ahead {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		background: linear-gradient(180deg, var(--map-accent, #ff2e88) 0%, #ffb13b 100%);
		box-shadow: 0 0 10px var(--map-accent, #ffb13b);
		opacity: 0.85;
	}
	.map-arrow {
		position: absolute;
		bottom: 0;
		left: 50%;
		transform: translateX(-50%);
		font-size: 0.65rem;
		line-height: 1;
		color: #ffb13b;
		text-shadow: 0 0 8px rgb(255 177 59 / 0.7);
		pointer-events: none;
	}
	.map-stop {
		position: relative;
		z-index: 1;
		display: grid;
		place-items: center;
		width: 28px;
		padding: 1px 0;
		border: 0;
		background: transparent;
		cursor: pointer;
		font-size: 0.56rem;
		letter-spacing: 0.02em;
		line-height: 1;
		color: rgba(244, 237, 230, 0.78);
		transition:
			transform 0.15s,
			color 0.15s,
			opacity 0.15s;
	}
	.stop-num {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 19px;
		height: 15px;
		padding: 0 3px;
		border-radius: 999px;
		background: rgb(8 6 14 / 0.82);
		border: 1px solid rgb(255 255 255 / 0.14);
		font-variant-numeric: tabular-nums;
		transition:
			background 0.15s,
			border-color 0.15s,
			box-shadow 0.15s,
			transform 0.15s;
	}
	.map-stop.passed {
		opacity: 0.4;
	}
	.map-stop.passed:hover {
		opacity: 1;
	}
	.map-stop:hover .stop-num {
		border-color: var(--stop-accent, #ffb13b);
		color: #fff6ec;
		background: rgb(16 10 24 / 0.94);
		transform: scale(1.14);
	}
	.map-stop.active {
		opacity: 1;
		color: #fff6ec;
	}
	.map-stop.active .stop-num {
		background: color-mix(in srgb, var(--stop-accent, #ffb13b) 34%, rgb(10 7 16 / 0.95));
		border-color: var(--stop-accent, #ffb13b);
		box-shadow: 0 0 12px color-mix(in srgb, var(--stop-accent, #ffb13b) 75%, transparent);
		transform: scale(1.18);
		font-weight: 700;
	}
	.map-stop.special .stop-num {
		color: var(--stop-accent, #ffb13b);
	}
	.stop-tip {
		position: absolute;
		right: calc(100% + 8px);
		top: 50%;
		transform: translateY(-50%) translateX(4px);
		padding: 4px 8px;
		border-radius: 6px;
		background: rgb(10 7 16 / 0.92);
		border: 1px solid color-mix(in srgb, var(--stop-accent, #ffb13b) 55%, rgb(255 255 255 / 0.15));
		color: #fff6ec;
		font-family: 'Fira Sans', sans-serif;
		font-size: 0.72rem;
		text-transform: none;
		letter-spacing: 0.01em;
		white-space: nowrap;
		max-width: 210px;
		overflow: hidden;
		text-overflow: ellipsis;
		opacity: 0;
		pointer-events: none;
		transition:
			opacity 0.14s,
			transform 0.14s;
		box-shadow: 0 6px 18px rgb(0 0 0 / 0.55);
	}
	@media (hover: hover) {
		.map-stop:hover .stop-tip,
		.map-stop:focus-visible .stop-tip {
			opacity: 1;
			transform: translateY(-50%) translateX(0);
		}
	}

	/* Unified bottom dock: desktop places player bottom-left + Cruise bottom-right; mobile stacks Cruise above player */
	.bottom-dock {
		position: absolute;
		left: clamp(16px, 4vw, 56px);
		right: clamp(16px, 4vw, 56px);
		bottom: calc(clamp(16px, 4vh, 40px) + env(safe-area-inset-bottom, 0px));
		display: flex;
		flex-direction: row-reverse;
		justify-content: space-between;
		align-items: flex-end;
		gap: 12px;
		z-index: 5;
		pointer-events: none;
	}
	.drive-nav {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 5px;
		border-radius: 999px;
		background: rgb(10 7 16 / 0.78);
		backdrop-filter: blur(12px);
		border: 1px solid rgb(255 255 255 / 0.16);
		box-shadow: 0 10px 30px rgb(0 0 0 / 0.55);
		pointer-events: auto;
		flex-shrink: 0;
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
		position: absolute;
		left: clamp(14px, 6vw, 96px);
		bottom: calc(clamp(18px, 5vh, 60px) + env(safe-area-inset-bottom, 0px));
		max-width: min(560px, calc(100vw - 28px));
		max-height: calc(100% - 74px);
		padding: 16px 20px;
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
		font-size: clamp(3.2rem, min(11vw, 10.5vh), 7.2rem);
		line-height: 0.88;
		letter-spacing: -0.01em;
		margin: 0 0 12px;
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
		margin: 14px 0 0;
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
		position: absolute;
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
		position: absolute;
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
	.unmute-yt {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 7px 12px;
		border-radius: 999px;
		border: 1px solid rgb(255 177 59 / 0.8);
		background: rgb(255 177 59 / 0.18);
		color: #fff6ec;
		font-size: 0.62rem;
		letter-spacing: 0.11em;
		cursor: pointer;
		white-space: nowrap;
		box-shadow: 0 0 18px rgb(255 177 59 / 0.28);
	}
	.unmute-yt:hover {
		background: rgb(255 177 59 / 0.32);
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
			gap: 6px;
			font-size: 0.74rem;
		}
		.dash .clock {
			display: none;
		}
		.top-pill {
			padding: 4px 7px;
			font-size: 0.58rem;
		}
		.road-map {
			right: 4px;
			top: calc(56px + env(safe-area-inset-top, 0px));
			bottom: calc(168px + env(safe-area-inset-bottom, 0px));
			width: 26px;
		}
		.map-stop {
			width: 26px;
			font-size: 0.52rem;
		}
		.stop-num {
			min-width: 17px;
			height: 13px;
			padding: 0 2px;
		}
		.stop-tip {
			display: none;
		}
		/* Stack Cruise pill automatically above the car stereo (adapts cleanly to any note height) */
		.bottom-dock {
			left: 12px;
			right: 12px;
			bottom: calc(10px + env(safe-area-inset-bottom, 0px));
			flex-direction: column;
			align-items: center;
			gap: 8px;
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
			flex-wrap: wrap;
			justify-content: space-between;
			align-items: center;
			gap: 8px;
		}
	}
</style>
