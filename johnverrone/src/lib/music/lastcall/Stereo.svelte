<script lang="ts" module>
	/** The slice of Spotify's Embed iFrame API we use. */
	interface PlaybackUpdate {
		data: { isPaused: boolean; isBuffering: boolean; duration: number; position: number };
	}
	interface EmbedController {
		loadUri(uri: string): void;
		play(): void;
		pause(): void;
		destroy(): void;
		addListener(event: 'playback_update', cb: (e: PlaybackUpdate) => void): void;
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
		/** Pause and stand down (e.g. the drive-in film is playing). */
		hold?: boolean;
		/** Hidden (but alive) while the intro card is up. */
		visible?: boolean;
		/** True while music is actually playing. */
		playing?: boolean;
	}
	let { uri, label, hold = false, visible = true, playing = $bindable(false) }: Props = $props();

	/** Don't change songs until the scroll settles, so a fast flick doesn't skip through five. */
	const SETTLE_MS = 700;
	/** How long to wait for an autoplay before asking for a tap (phones block it). */
	const TAP_AFTER_MS = 2500;

	let host: HTMLDivElement | undefined = $state();
	let controller: EmbedController | undefined = $state();
	let loadedUri = $state<string | null>(null);
	let ready = $state(false);
	let failed = $state('');
	let needsTap = $state(false);

	/** The visitor wants music. Pausing mid-song turns it off; a song ending doesn't. */
	let listening = false;
	/** Remembers whether to resume once a temporary hold (e.g. Drive-In) ends. */
	let resumeAfterHold = false;
	let wasHeld = false;
	/** We're between loadUri and the new track reporting in. Ignore pauses meanwhile. */
	let switching = false;
	/** Play the new track once it has loaded (set by tune). */
	let playAfterLoad = false;
	let pendingStart = false;
	let tapTimer: ReturnType<typeof setTimeout> | undefined;
	let fallbackTimer: ReturnType<typeof setTimeout> | undefined;

	function requestPlay() {
		if (hold) return;
		if (!controller) {
			pendingStart = true;
			return;
		}
		controller.play();
		clearTimeout(tapTimer);
		tapTimer = setTimeout(() => {
			if (!playing && !hold) needsTap = true;
		}, TAP_AFTER_MS);
	}

	/** "Turn the key". The click is the gesture browsers need for sound. */
	export function start() {
		listening = true;
		if (!hold) requestPlay();
	}

	function tune(next: string) {
		if (!controller || next === loadedUri) return;
		switching = true;
		controller.loadUri(next);
		loadedUri = next;
		clearTimeout(fallbackTimer);
		if (listening && !hold) {
			playAfterLoad = true;
			// play() once the new track reports in (see playback_update), with a fallback
			fallbackTimer = setTimeout(() => {
				if (!playAfterLoad || hold) return;
				playAfterLoad = false;
				requestPlay();
			}, 1200);
		}
	}

	// Follow the road (never auto-tune/play while held at the Drive-In).
	$effect(() => {
		const next = uri;
		if (hold || !controller || !next || next === untrack(() => loadedUri)) return;
		const t = setTimeout(() => {
			if (!hold) tune(next);
		}, SETTLE_MS);
		return () => clearTimeout(t);
	});

	$effect(() => {
		if (hold) {
			if (!wasHeld) {
				resumeAfterHold = listening || playing;
				wasHeld = true;
			}
			playAfterLoad = false;
			pendingStart = false;
			needsTap = false;
			clearTimeout(tapTimer);
			clearTimeout(fallbackTimer);
			controller?.pause();
		} else if (wasHeld) {
			wasHeld = false;
			if (resumeAfterHold) {
				listening = true;
				resumeAfterHold = false;
				const next = untrack(() => uri);
				if (controller && next && next !== untrack(() => loadedUri)) {
					tune(next);
				} else {
					requestPlay();
				}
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
						c.addListener('ready', () => {
							ready = true;
							failed = '';
							if (pendingStart) {
								pendingStart = false;
								requestPlay();
							}
						});
						c.addListener('playback_update', (e) => {
							const { isPaused, isBuffering, duration, position } = e.data;
							if (switching && duration > 0 && !isBuffering) switching = false;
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
								clearTimeout(tapTimer);
								return;
							}
							const wasPlaying = playing;
							playing = false;
							if (playAfterLoad && !hold && !switching && duration > 0 && !isBuffering) {
								playAfterLoad = false;
								requestPlay();
								return;
							}
							// a pause in the middle of a song is the visitor saying "quiet"
							if (wasPlaying && !hold && !switching && !playAfterLoad && position < duration - 1500) {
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
			clearTimeout(tapTimer);
			clearTimeout(fallbackTimer);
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
