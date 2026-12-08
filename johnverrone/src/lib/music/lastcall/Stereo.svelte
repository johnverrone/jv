<script lang="ts" module>
	/** The slice of Spotify's Embed iFrame API we use. */
	interface EmbedController {
		loadUri(uri: string): void;
		destroy(): void;
		addListener(
			event: 'playback_update',
			cb: (e: { data: { isPaused: boolean; isBuffering: boolean } }) => void
		): void;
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
	/** Load Spotify's embed script once, and only after the visitor turns the stereo on. */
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
	import { untrack } from 'svelte';
	import SpotifyIcon from '~icons/simple-icons/spotify';

	interface Props {
		/** spotify:track:… for the sign you're passing (or the last one). */
		uri: string | null;
		/** "Title · Artist" for that sign. */
		label: string;
	}
	let { uri, label }: Props = $props();

	let on = $state(false);
	let host: HTMLDivElement | undefined = $state();
	let controller: EmbedController | undefined;
	let loadedUri = $state<string | null>(null);
	let loadedLabel = $state('');
	let paused = $state(true);
	let failed = $state('');
	let ready = $state(false);

	/**
	 * Nothing plays on its own and nothing is timed to the drive. The stereo cues
	 * up the sign you're passing while it's paused. While a song is playing it
	 * offers the new one and waits for you to tap.
	 */
	const offer = $derived(on && uri && uri !== loadedUri && !paused);

	function cue(next: string) {
		controller?.loadUri(next);
		loadedUri = next;
		loadedLabel = label;
	}

	$effect(() => {
		if (on && controller && uri && uri !== loadedUri && paused) cue(uri);
	});

	$effect(() => {
		if (!on || !host) return;
		// Only on/off (re)builds the player. Sign changes go through cue().
		const first = untrack(() => uri);
		if (!first) return;
		const compact = window.matchMedia('(max-width: 640px)').matches;
		let cancelled = false;
		const el = document.createElement('div');
		host.appendChild(el);
		failed = '';
		ready = false;
		// Blocked script, ad blocker, offline: say so instead of sitting blank.
		const timeout = setTimeout(() => {
			if (!ready) failed = "Couldn't reach Spotify.";
		}, 10_000);
		loadApi()
			.then((IFrame) => {
				if (cancelled) return;
				IFrame.createController(
					el,
					{ uri: first, width: '100%', height: compact ? 80 : 152 },
					(c) => {
						if (cancelled) return c.destroy();
						controller = c;
						ready = true;
						failed = '';
						loadedUri = first;
						loadedLabel = untrack(() => label);
						c.addListener('playback_update', (e) => (paused = e.data.isPaused));
					}
				);
			})
			.catch((e: Error) => (failed = e.message));
		return () => {
			cancelled = true;
			clearTimeout(timeout);
			controller?.destroy();
			controller = undefined;
			loadedUri = null;
			paused = true;
			host?.replaceChildren();
		};
	});
</script>

{#if uri || on}
	<button
		class="mono power"
		class:on
		aria-pressed={on}
		onclick={() => (on = !on)}
		title={on ? 'Turn the stereo off' : 'Turn on the car stereo (Spotify)'}
	>
		<SpotifyIcon aria-hidden="true" />
		<span>stereo</span>
		<i aria-hidden="true"></i>
	</button>
{/if}

{#if on}
	<div class="stereo" role="region" aria-label="Car stereo, Spotify player">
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
		{:else if offer}
			<button class="mono tune" onclick={() => uri && cue(uri)}>
				<span>now passing</span>
				{label} · tune in →
			</button>
		{:else if loadedLabel}
			<p class="mono status">on the dial: {loadedLabel}</p>
		{/if}
	</div>
{/if}

<style>
	.power {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 5px 9px;
		border: 1px solid rgb(255 255 255 / 0.25);
		border-radius: 999px;
		background: rgb(0 0 0 / 0.35);
		color: var(--ink-dim, #a99);
		font-size: 0.68rem;
		letter-spacing: 0.12em;
		text-transform: uppercase;
		cursor: pointer;
		pointer-events: auto;
	}
	.power :global(svg) {
		width: 14px;
		height: 14px;
		color: #1ed760;
	}
	.power i {
		width: 6px;
		height: 6px;
		border-radius: 50%;
		background: #4a2a2a;
	}
	.power.on {
		color: #fff6ec;
		border-color: rgb(30 215 96 / 0.6);
	}
	.power.on i {
		background: #1ed760;
		box-shadow: 0 0 8px #1ed760;
	}

	.stereo {
		position: fixed;
		top: 64px;
		right: clamp(16px, 4vw, 56px);
		width: min(360px, calc(100vw - 32px));
		z-index: 4;
		pointer-events: auto;
	}
	.player :global(iframe) {
		display: block;
		border-radius: 12px;
		box-shadow: 0 10px 40px rgb(0 0 0 / 0.5);
	}
	.status,
	.tune {
		margin-top: 6px;
		font-size: 0.68rem;
		color: var(--ink-dim, #a99);
		text-align: right;
	}
	.status a {
		color: #1ed760;
		margin-left: 6px;
	}
	.tune {
		display: block;
		width: 100%;
		padding: 8px 10px;
		border: 1px solid rgb(30 215 96 / 0.5);
		border-radius: 8px;
		background: rgb(0 0 0 / 0.55);
		color: #fff6ec;
		cursor: pointer;
	}
	.tune span {
		color: #1ed760;
		margin-right: 6px;
		text-transform: uppercase;
	}
	@media (max-width: 640px) {
		.power span {
			display: none;
		}
		.stereo {
			left: 16px;
			right: 16px;
			width: auto;
		}
	}
</style>
