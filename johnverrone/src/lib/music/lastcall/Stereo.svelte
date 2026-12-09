<script lang="ts" module>
	/** The slice of Spotify's Embed iFrame API we use. */
	interface PlaybackUpdate {
		data: {
			isPaused: boolean;
			isBuffering: boolean;
			duration: number;
			position: number;
			playingURI?: string;
		};
	}
	interface EmbedController {
		loadUri(uri: string, preferVideo?: boolean, startAt?: number): void;
		play(): void;
		resume?: () => void;
		seek?(seconds: number): void;
		pause(): void;
		destroy(): void;
		addListener(event: 'playback_update', cb: (e: PlaybackUpdate) => void): void;
		addListener(event: 'playback_started', cb: (e: { data: { playingURI?: string } }) => void): void;
		addListener(event: 'ready', cb: () => void): void;
	}
	interface IFrameAPI {
		createController(
			el: HTMLElement,
			opts: { uri: string; width?: string | number; height?: string | number },
			cb: (c: EmbedController) => void
		): void;
	}

	let api: Promise<IFrameAPI> | undefined;
	function loadApi(): Promise<IFrameAPI> {
		api ??= new Promise<IFrameAPI>((resolve, reject) => {
			const w = window as unknown as { onSpotifyIframeApiReady?: (a: IFrameAPI) => void };
			w.onSpotifyIframeApiReady = resolve;
			const s = document.createElement('script');
			s.src = 'https://open.spotify.com/embed/iframe-api/v1';
			s.async = true;
			s.onerror = () => {
				api = undefined;
				reject(new Error('Spotify player failed to load'));
			};
			document.head.appendChild(s);
		});
		return api;
	}
</script>

<script lang="ts">
	import { onMount, untrack } from 'svelte';

	/**
	 * The car stereo: Spotify's embed docked at the bottom of the screen. It always
	 * shows the sign you're passing (cover art included, straight from Spotify).
	 * Once you're listening, it changes songs as you drive and keeps playing.
	 * Nothing plays until the visitor taps play here or "turn the key".
	 */
	interface Props {
		/** spotify:track:… for the sign you're passing (or the next one up). */
		uri: string | null;
		label: string;
		/** Optional start timestamp in seconds (seeks once playing if full track is available). */
		startAt?: number;
		/** Pause and stand down (e.g. the drive-in film is playing). */
		hold?: boolean;
		/** Hidden (but alive) while the intro card is up. */
		visible?: boolean;
		/** True while music is actually playing. */
		playing?: boolean;
	}
	let {
		uri,
		label,
		startAt = 0,
		hold = false,
		visible = true,
		playing = $bindable(false)
	}: Props = $props();

	/** Short debounce so fast flicks skip smoothly, while passing a sign switches right away. */
	const SETTLE_MS = 220;
	/** Minimum delay after loadUri before trusting playback_update when playingURI isn't provided. */
	const SWITCH_MIN_MS = 480;
	/** Grace window after loadUri where pauses/buffers never cancel listening mode. */
	const SWITCH_GRACE_MS = 2800;
	/** How long to wait for an autoplay before asking for a tap (phones block it). */
	const TAP_AFTER_MS = 3000;

	let host: HTMLDivElement | undefined = $state();
	let controller: EmbedController | undefined = $state();
	let loadedUri = $state<string | null>(null);
	let ready = $state(false);
	let failed = $state('');
	let needsTap = $state(false);

	/** The visitor wants music. Defaults true so scrolling onto the highway auto-plays; explicit pause turns it off. */
	let listening = true;
	/** Remembers whether to start/resume once a temporary hold (e.g. Drive-In) ends. */
	let resumeAfterHold = false;
	let wasHeld = false;
	/** Timestamp of the most recent loadUri() call. */
	let switchedAt = 0;
	/** True while waiting for the newly loaded URI to finish loading so we call play() ONCE. */
	let playAfterLoad = false;
	/** Pending seek timestamp (seconds) for the currently loaded track once full-track playback starts. */
	let pendingSeek = 0;
	let seekAttempts = 0;
	let lastSeekAt = 0;
	let pendingStart = false;
	let tapTimer: ReturnType<typeof setTimeout> | undefined;
	let fallbackTimer: ReturnType<typeof setTimeout> | undefined;
	let playDelayTimer: ReturnType<typeof setTimeout> | undefined;

	function clearPlayTimers() {
		clearTimeout(tapTimer);
		clearTimeout(fallbackTimer);
		clearTimeout(playDelayTimer);
	}

	/** Fire play() strictly ONCE per track load (calling play() twice can toggle-pause Spotify's embed). */
	function firePlayOnce() {
		if (hold) {
			resumeAfterHold = true;
			return;
		}
		if (!controller || !ready) {
			pendingStart = true;
			return;
		}
		needsTap = false;
		clearPlayTimers();
		controller.play();
		tapTimer = setTimeout(() => {
			if (listening && !playing && !hold) needsTap = true;
		}, TAP_AFTER_MS);
	}

	/** "Turn the key" / "Start the Songs". Arms playback immediately even if currently held. */
	export function start() {
		listening = true;
		if (hold) {
			resumeAfterHold = true;
		} else if (!playing) {
			firePlayOnce();
		}
	}

	function tune(next: string, seekSec = 0) {
		if (!controller || next === loadedUri) return;
		switchedAt = performance.now();
		loadedUri = next;
		playing = false;
		pendingSeek = seekSec > 0 ? seekSec : 0;
		seekAttempts = 0;
		lastSeekAt = 0;
		clearPlayTimers();
		if (pendingSeek > 0) {
			controller.loadUri(next, false, pendingSeek);
		} else {
			controller.loadUri(next);
		}
		if (listening && !hold) {
			playAfterLoad = true;
			// Single fallback if Spotify doesn't fire a clean ready playback_update for the new URI
			fallbackTimer = setTimeout(() => {
				if (!playAfterLoad || hold) return;
				playAfterLoad = false;
				firePlayOnce();
			}, 900);
		}
	}

	// Follow the road (never auto-tune/play while held at the Drive-In).
	$effect(() => {
		const next = uri;
		const nextSeek = startAt ?? 0;
		if (hold || !controller || !ready || !next || next === untrack(() => loadedUri)) return;
		const t = setTimeout(() => {
			if (!hold) tune(next, nextSeek);
		}, SETTLE_MS);
		return () => clearTimeout(t);
	});

	$effect(() => {
		if (hold) {
			if (!wasHeld) {
				resumeAfterHold = resumeAfterHold || listening || playing;
				wasHeld = true;
			}
			playAfterLoad = false;
			pendingStart = false;
			needsTap = false;
			clearPlayTimers();
			controller?.pause();
		} else if (wasHeld) {
			wasHeld = false;
			const next = untrack(() => uri);
			const nextSeek = untrack(() => startAt ?? 0);
			if (resumeAfterHold || listening) {
				listening = true;
				resumeAfterHold = false;
				if (controller && ready && next && next !== untrack(() => loadedUri)) {
					tune(next, nextSeek);
				} else if (!playing) {
					if (nextSeek > 0) {
						pendingSeek = nextSeek;
						seekAttempts = 0;
						lastSeekAt = 0;
					}
					// Short yield so the iframe paints visible before play() fires
					clearTimeout(playDelayTimer);
					playDelayTimer = setTimeout(() => {
						if (listening && !playing && !hold) firePlayOnce();
					}, 180);
				}
			} else if (controller && ready && next && next !== untrack(() => loadedUri)) {
				// Even if not playing yet, cue the billboard we arrived at
				tune(next, nextSeek);
			}
		}
	});

	onMount(() => {
		let cancelled = false;
		const timeout = setTimeout(() => {
			if (!ready) failed = "Couldn't reach Spotify.";
		}, 10_000);

		const boot = (first: string) =>
			loadApi()
				.then((IFrame) => {
					if (cancelled || !host) return;
					const compact = window.matchMedia('(max-width: 640px)').matches;
					const el = document.createElement('div');
					host.appendChild(el);
					IFrame.createController(
						el,
						{ uri: first, width: '100%', height: compact ? 80 : 152 },
						(c) => {
						if (cancelled) return c.destroy();
						loadedUri = first;
						pendingSeek = untrack(() => startAt ?? 0);
						c.addListener('ready', () => {
							ready = true;
							failed = '';
							if (pendingStart && !hold) {
								pendingStart = false;
								firePlayOnce();
							} else if (hold) {
								c.pause();
							}
						});
						c.addListener('playback_update', (e) => {
							const { isPaused, isBuffering, duration, position, playingURI } = e.data;
							const sinceSwitch = performance.now() - switchedAt;
							// Ignore stale events belonging to the previous track right after loadUri()
							if (playingURI && loadedUri && playingURI !== loadedUri) return;

							if (!isPaused) {
								// Never let Spotify play while held (e.g. Drive-In billboard is on screen)
								if (hold) {
									c.pause();
									playing = false;
									return;
								}
								playing = true;
								listening = true;
								needsTap = false;
								playAfterLoad = false;
								clearPlayTimers();
								// Seek once audio is actually advancing (not still buffering at 0ms)
								if (pendingSeek > 0 && !isBuffering && duration > 0 && position > 0) {
									// If we're at or past the target (e.g. via loadUri startAt or prior seek), we're done
									if (position >= (pendingSeek - 2) * 1000) {
										pendingSeek = 0;
									} else if (duration <= (pendingSeek + 3) * 1000) {
										// Logged-out 30s preview is shorter than startSeconds; let Spotify's preview play
										pendingSeek = 0;
									} else if (seekAttempts < 2 && performance.now() - lastSeekAt > 450) {
										seekAttempts++;
										lastSeekAt = performance.now();
										c.seek?.(pendingSeek);
										if (seekAttempts >= 2) pendingSeek = 0;
									}
								}
								return;
							}
							const wasPlaying = playing;
							playing = false;

							// Wait for the NEW track to be loaded before calling play() ONCE
							const isNewTrackConfirmed = playingURI
								? playingURI === loadedUri && sinceSwitch >= 120
								: sinceSwitch >= SWITCH_MIN_MS;
							if (playAfterLoad && !hold && duration > 0 && !isBuffering && isNewTrackConfirmed) {
								playAfterLoad = false;
								clearTimeout(fallbackTimer);
								clearTimeout(playDelayTimer);
								playDelayTimer = setTimeout(() => {
									if (listening && !playing && !hold) firePlayOnce();
								}, 120);
								return;
							}

							// Only treat a pause as an explicit user "quiet" if well outside track switching & mid-song
							if (
								wasPlaying &&
								!hold &&
								!isBuffering &&
								!playAfterLoad &&
								sinceSwitch > SWITCH_GRACE_MS &&
								position > 500 &&
								duration > 0 &&
								position < duration - 1500
							) {
								listening = false;
							}
						});
						controller = c;
					});
				})
				.catch((err: Error) => (failed = err.message));

		// wait for the first track link
		let stop: (() => void) | undefined;
		const first = untrack(() => uri);
		if (first) boot(first);
		else {
			const iv = setInterval(() => {
				const u = untrack(() => uri);
				if (u) {
					clearInterval(iv);
					boot(u);
				}
			}, 500);
			stop = () => clearInterval(iv);
		}

		return () => {
			cancelled = true;
			stop?.();
			clearTimeout(timeout);
			clearPlayTimers();
			untrack(() => controller)?.destroy();
		};
	});
</script>

<div
	class="stereo"
	class:hidden={!visible}
	role="region"
	aria-label="Car stereo, Spotify player"
	aria-hidden={!visible}
>
	{#if needsTap}
		<p class="mono hint">tap ▶ to keep the music going</p>
	{/if}
	<div class="player" bind:this={host}></div>
	{#if failed}
		<p class="mono status">
			{failed}
			{#if uri}
				<a
					href={`https://open.spotify.com/track/${uri.split(':').at(-1)}`}
					target="_blank"
					rel="noreferrer">Open {label} on Spotify ↗</a
				>
			{/if}
		</p>
	{:else if !ready}
		<p class="mono status">tuning in…</p>
	{/if}
</div>

<style>
	.stereo {
		position: fixed;
		left: clamp(16px, 4vw, 56px);
		bottom: clamp(16px, 4vh, 40px);
		width: min(380px, calc(100vw - 32px));
		z-index: 4;
		transition:
			opacity 0.5s,
			transform 0.5s,
			visibility 0.5s;
	}
	.stereo.hidden {
		opacity: 0;
		transform: translateY(150%);
		visibility: hidden;
		pointer-events: none;
	}
	.player :global(iframe) {
		display: block;
		border-radius: 12px;
		box-shadow: 0 12px 40px rgb(0 0 0 / 0.55);
	}
	.status {
		margin-top: 6px;
		font-size: 0.68rem;
		color: var(--ink-dim, #a99);
	}
	.status a {
		color: #1ed760;
		margin-left: 6px;
	}
	.hint {
		margin-bottom: 8px;
		padding: 6px 10px;
		width: fit-content;
		border-radius: 999px;
		background: rgb(30 215 96 / 0.92);
		color: #08130c;
		font-size: 0.68rem;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		animation: pulse 1.4s ease-in-out infinite;
	}
	@keyframes pulse {
		50% {
			transform: translateY(-3px);
		}
	}
	@media (max-width: 640px) {
		.stereo {
			left: 12px;
			right: 12px;
			bottom: calc(10px + env(safe-area-inset-bottom, 0px));
			width: auto;
		}
		.player :global(iframe) {
			height: 80px;
		}
	}
</style>
