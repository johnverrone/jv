<script lang="ts">
	import { untrack } from 'svelte';
	import SpotifyIcon from '~icons/simple-icons/spotify';

	/**
	 * Dual-deck crossfading neon car stereo (default for both desktop and mobile).
	 *
	 * Uses two persistent same-origin `<audio playsinline>` decks unlocked together
	 * on the first tap:
	 * - Desktop & Android: smooth 950ms equal-power DJ crossfade (cos/sin curve)
	 *   between billboards as you drive, plus gentle fade-in/out on hold/pause.
	 * - iOS Safari (where `audio.volume` is hardware-controlled): seamless zero-gap
	 *   handoff where the outgoing track keeps playing while the next track buffers,
	 *   stopping the instant the incoming deck starts audio.
	 */

	const SILENT_WAV =
		'data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA';
	const SETTLE_MS = 180;
	const CROSSFADE_MS = 950;
	const HOLD_FADE_MS = 320;

	interface Props {
		/** Official 30s preview URL for the active billboard (iTunes / Deezer). */
		previewUrl: string | null;
		title: string;
		artist: string;
		note?: string;
		accent?: string;
		coverUrl?: string;
		spotifyUrl?: string;
		/** Pause and stand down (intro, Drive-In, etc.). */
		hold?: boolean;
		/** Slide out of view when hidden. */
		visible?: boolean;
		/** Bound playing state so environmental ambience can duck. */
		playing?: boolean;
		/** Music output volume (0..1, defaults to a comfortable 0.42). */
		volume?: number;
		/** Mute music playback (works on iOS via `audio.muted` as well as desktop). */
		muted?: boolean;
		/** Called once if a preview stream errors (e.g. expired Deezer token) to fetch a fresh URL. */
		onPreviewError?: () => Promise<string | null>;
		/** Fired when the user explicitly taps Pause (stops Cruise Control). */
		onPause?: () => void;
		/** Fired when the user explicitly opts into stereo audio from the player UI. */
		onOptIn?: () => void;
	}
	let {
		previewUrl,
		title,
		artist,
		note,
		accent = '#ff2e88',
		coverUrl,
		spotifyUrl,
		hold = false,
		visible = true,
		playing = $bindable(false),
		volume = 0.42,
		muted = false,
		onPreviewError,
		onPause,
		onOptIn
	}: Props = $props();

	let deckA: HTMLAudioElement | undefined = $state();
	let deckB: HTMLAudioElement | undefined = $state();
	let activeIdx = 0; // 0 = deckA, 1 = deckB
	let loadedUrl = $state<string | null>(null);
	/** Stays false for scroll-only visitors until they tap any audio CTA (unified opt-in with Drive-In). */
	let listening = $state(false);
	let hasOptedIn = $state(false);
	let unlocked = false;
	let needsTap = $state(false);
	let streamError = $state(false);
	let progress = $state(0);
	let fadeRaf = 0;
	/** Decks currently fading out that MUST be paused if the fade is interrupted early. */
	let fadingOutDecks: HTMLAudioElement[] = [];
	/** Deck index currently awaiting `play()` resolution so `onplay` doesn't pause it prematurely. */
	let pendingDeckIdx: number | null = null;
	let playSeq = 0;
	let resumeAfterBackground = false;
	let cancelHandoff: (() => void) | null = null;
	let refreshedForUrl: string | null = null;

	const getDecks = (): [HTMLAudioElement | undefined, HTMLAudioElement | undefined] => [
		deckA,
		deckB
	];
	const activeDeck = () => getDecks()[activeIdx];
	const idleDeck = () => getDecks()[1 - activeIdx];

	const isIOS = () =>
		typeof navigator !== 'undefined' &&
		(/iPad|iPhone|iPod/.test(navigator.userAgent) ||
			(navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

	/** Feature-detect whether the browser genuinely supports programmatic `audio.volume` (always false on iOS). */
	function supportsVolumeFade(el: HTMLAudioElement): boolean {
		if (isIOS()) return false;
		try {
			const prev = el.volume;
			el.volume = 0.5;
			const ok = Math.abs(el.volume - 0.5) < 0.05;
			el.volume = prev;
			return ok;
		} catch {
			return false;
		}
	}

	function cancelFade(pauseOutgoing = true) {
		if (fadeRaf) cancelAnimationFrame(fadeRaf);
		fadeRaf = 0;
		if (pauseOutgoing && fadingOutDecks.length > 0) {
			const toStop = fadingOutDecks;
			fadingOutDecks = [];
			for (const el of toStop) {
				el.pause();
				setVol(el, targetGain());
			}
		} else {
			fadingOutDecks = [];
		}
	}

	const targetGain = () => (muted ? 0 : Math.max(0, Math.min(1, volume)));

	function setVol(el: HTMLAudioElement | undefined, v: number) {
		if (!el) return;
		try {
			el.volume = Math.max(0, Math.min(1, v));
		} catch {
			// hardware volume only (iOS)
		}
	}

	function syncAudioOutput() {
		const g = targetGain();
		for (const el of getDecks()) {
			if (!el) continue;
			el.muted = muted;
			if (!fadeRaf && supportsVolumeFade(el)) {
				setVol(el, g);
			}
		}
	}

	function fadeDeck(
		el: HTMLAudioElement,
		from: number,
		to: number,
		ms: number,
		onDone?: () => void
	) {
		cancelFade(true);
		if (!supportsVolumeFade(el)) {
			onDone?.();
			return;
		}
		setVol(el, from);
		const t0 = performance.now();
		const step = (now: number) => {
			const t = Math.min(1, (now - t0) / ms);
			// Smooth ease
			const e = t * t * (3 - 2 * t);
			setVol(el, from + (to - from) * e);
			if (t < 1) {
				fadeRaf = requestAnimationFrame(step);
			} else {
				fadeRaf = 0;
				onDone?.();
			}
		};
		fadeRaf = requestAnimationFrame(step);
	}

	function runCrossfade(outEl: HTMLAudioElement, inEl: HTMLAudioElement, ms = CROSSFADE_MS) {
		cancelFade(true);
		if (!supportsVolumeFade(inEl)) {
			// iOS Safari: zero-gap handoff once incoming audio is flowing
			outEl.pause();
			return;
		}
		fadingOutDecks = [outEl];
		const startOutVol = outEl.volume;
		setVol(inEl, 0.001);
		const t0 = performance.now();
		const step = (now: number) => {
			const t = Math.min(1, (now - t0) / ms);
			const g = targetGain();
			// Equal-power crossfade curve scaled by the user's current music volume
			const outGain = Math.cos(t * Math.PI * 0.5) * Math.min(startOutVol, g);
			const inGain = Math.sin(t * Math.PI * 0.5) * g;
			setVol(outEl, outGain);
			setVol(inEl, inGain);
			if (t < 1 && !inEl.paused) {
				fadeRaf = requestAnimationFrame(step);
			} else {
				fadeRaf = 0;
				fadingOutDecks = [];
				outEl.pause();
				setVol(outEl, targetGain());
				setVol(inEl, targetGain());
			}
		};
		fadeRaf = requestAnimationFrame(step);
	}

	function clearPendingHandoff() {
		cancelHandoff?.();
		cancelHandoff = null;
	}

	function pauseAll(smooth = false) {
		clearPendingHandoff();
		pendingDeckIdx = null;
		const liveDecks = getDecks().filter((el): el is HTMLAudioElement => !!el && !el.paused);
		const allowSmooth =
			smooth &&
			liveDecks.length > 0 &&
			(typeof document === 'undefined' || !document.hidden) &&
			supportsVolumeFade(liveDecks[0]);

		if (!allowSmooth) {
			cancelFade(true);
			for (const el of getDecks()) {
				if (!el) continue;
				el.pause();
				setVol(el, targetGain());
			}
			return;
		}

		// Fade ALL live decks together in a single rAF so mid-crossfade pauses never orphan the outgoing deck
		cancelFade(false);
		fadingOutDecks = liveDecks;
		const startVols = liveDecks.map((el) => el.volume);
		const t0 = performance.now();
		const step = (now: number) => {
			const t = Math.min(1, (now - t0) / HOLD_FADE_MS);
			const e = t * t * (3 - 2 * t);
			for (let i = 0; i < liveDecks.length; i++) {
				setVol(liveDecks[i], startVols[i] * (1 - e));
			}
			if (t < 1) {
				fadeRaf = requestAnimationFrame(step);
			} else {
				fadeRaf = 0;
				fadingOutDecks = [];
				for (const el of liveDecks) {
					el.pause();
					setVol(el, targetGain());
				}
			}
		};
		fadeRaf = requestAnimationFrame(step);
	}

	/** Immediately silence both decks when the browser/tab is backgrounded (no rAF delay). */
	export function pauseImmediate() {
		const wasPlaying = getDecks().some((el) => el && !el.paused && el.src !== SILENT_WAV);
		if (wasPlaying) resumeAfterBackground = true;
		playSeq++;
		pauseAll(false);
	}

	/** Gently resume music when returning to the tab if it was playing before backgrounding. */
	export function resumeFromBackground() {
		if (!resumeAfterBackground) return;
		resumeAfterBackground = false;
		if (!hold && listening && previewUrl) {
			crossfadeTo(previewUrl);
		}
	}

	/**
	 * Synchronously unlock BOTH audio decks inside the user's first tap
	 * so dual-deck crossfading works cleanly across iOS, Android, and Desktop.
	 */
	export function unlock() {
		if (unlocked) return;
		const decks = getDecks();
		if (!decks[0] || !decks[1]) return;
		unlocked = true;
		for (const el of decks) {
			if (!el) continue;
			el.muted = muted;
			if (supportsVolumeFade(el)) setVol(el, targetGain());
			if (!el.src || el.src === SILENT_WAV) {
				el.src = SILENT_WAV;
			}
			const p = el.play();
			if (p) {
				p.then(() => {
					if (el.src === SILENT_WAV || hold || !listening) {
						el.pause();
					}
				}).catch(() => {
					unlocked = false;
				});
			}
		}
	}

	/** Opt into stereo audio & unlock both decks synchronously (stays held during Intro / Drive-In). */
	export function optIn() {
		hasOptedIn = true;
		listening = true;
		needsTap = false;
		if (!unlocked) unlock();
	}

	/** Arm playback & unlock both decks synchronously from a user tap. */
	export function start() {
		optIn();
		if (!hold && previewUrl) {
			crossfadeTo(previewUrl);
		}
	}

	function crossfadeTo(url: string) {
		// Finish/stop any prior outgoing fade so at most ONE deck (activeDeck) is playing before starting a new swap
		cancelFade(true);
		const outEl = activeDeck();
		const inEl = idleDeck();
		if (!outEl || !inEl || hold) return;

		// Ensure the idle deck is guaranteed silent before evaluating current state
		if (!inEl.paused) {
			inEl.pause();
			setVol(inEl, targetGain());
		}

		// Already playing this exact track on the active deck
		if (loadedUrl === url && !outEl.paused && outEl.src !== SILENT_WAV) return;

		const seq = ++playSeq;
		const outIsPlaying = !outEl.paused && outEl.src !== SILENT_WAV && !!loadedUrl;

		// If the active deck is paused and already holds this URL, just resume it with a gentle fade-in
		if (!outIsPlaying && loadedUrl === url && outEl.src !== SILENT_WAV) {
			if (!listening) return;
			const p = outEl.play();
			if (p) {
				p.then(() => {
					if (seq !== playSeq || hold) {
						if (hold) outEl.pause();
						return;
					}
					unlocked = true;
					needsTap = false;
					const g = targetGain();
					fadeDeck(outEl, Math.min(0.03, g), g, 380);
				}).catch(() => {
					if (seq === playSeq && listening && !hold) needsTap = true;
				});
			}
			return;
		}

		// Load incoming track onto the idle deck so the outgoing track keeps playing seamlessly while buffering
		clearPendingHandoff();
		loadedUrl = url;
		streamError = false;
		progress = 0;
		const targetEl = outIsPlaying ? inEl : outEl;
		const nextIdx = outIsPlaying ? 1 - activeIdx : activeIdx;
		const canFade = supportsVolumeFade(targetEl);

		targetEl.pause();
		if (canFade) setVol(targetEl, 0.001);
		targetEl.src = url;
		targetEl.load();

		if (!listening) return;

		const startIncoming = () => {
			if (seq !== playSeq || hold || !listening) return;
			// On iOS (hardware-only volume), ALWAYS pause the outgoing deck BEFORE starting the incoming deck = 0 overlap
			if (!canFade && outIsPlaying) {
				outEl.pause();
			}
			pendingDeckIdx = nextIdx;
			const p = targetEl.play();
			if (p) {
				p.then(() => {
					if (pendingDeckIdx === nextIdx) pendingDeckIdx = null;
					if (seq !== playSeq || hold || !listening) {
						targetEl.pause();
						setVol(targetEl, targetGain());
						return;
					}
					unlocked = true;
					needsTap = false;
					streamError = false;
					activeIdx = nextIdx;
					targetEl.muted = muted;
					const otherEl = getDecks()[1 - nextIdx];
					if (canFade && outIsPlaying && otherEl && !otherEl.paused) {
						runCrossfade(otherEl, targetEl, CROSSFADE_MS);
					} else {
						if (otherEl && !otherEl.paused) otherEl.pause();
						if (canFade) {
							const g = targetGain();
							fadeDeck(targetEl, Math.min(0.03, g), g, 420);
						}
					}
				}).catch(() => {
					if (pendingDeckIdx === nextIdx) pendingDeckIdx = null;
					if (seq === playSeq && listening && !hold) {
						needsTap = true;
					}
				});
			} else {
				pendingDeckIdx = null;
			}
		};

		if (!canFade && outIsPlaying) {
			// On iOS: keep outgoing track playing cleanly while targetEl buffers, then switch cleanly with zero overlap
			let fired = false;
			const cleanup = () => {
				clearTimeout(fallback);
				targetEl.removeEventListener('canplay', handoff);
				if (cancelHandoff === cleanup) cancelHandoff = null;
			};
			const handoff = () => {
				if (fired) return;
				fired = true;
				cleanup();
				startIncoming();
			};
			const fallback = setTimeout(handoff, 650);
			cancelHandoff = cleanup;
			targetEl.addEventListener('canplay', handoff, { once: true });
		} else {
			startIncoming();
		}
	}

	async function handleDeckError(idx: 0 | 1) {
		const el = getDecks()[idx];
		if (!el || !el.src || el.src === SILENT_WAV) return;
		// Only react to errors on the track we're currently trying to play
		if (!loadedUrl || el.src !== loadedUrl) return;
		const failedUrl = loadedUrl;
		if (onPreviewError && refreshedForUrl !== failedUrl) {
			refreshedForUrl = failedUrl;
			try {
				const fresh = await onPreviewError();
				if (fresh && fresh !== failedUrl && loadedUrl === failedUrl && !hold) {
					crossfadeTo(fresh);
					return;
				}
			} catch {
				// fall through to unavailable state
			}
		}
		if (loadedUrl === failedUrl) {
			streamError = true;
			needsTap = false;
			syncPlayingState();
		}
	}

	function togglePlay() {
		if (!previewUrl) return;
		const cur = activeDeck();
		if (!cur) return;
		if (playing) {
			listening = false;
			needsTap = false;
			pauseAll(true);
			onPause?.();
		} else {
			hasOptedIn = true;
			listening = true;
			needsTap = false;
			if (!unlocked) unlock();
			unlocked = true;
			onOptIn?.();
			crossfadeTo(previewUrl);
		}
	}

	function syncPlayingState() {
		// Defensive invariant: outside an active crossfade/startup, the idle deck must never remain playing
		if (!fadeRaf && pendingDeckIdx === null) {
			const idle = idleDeck();
			if (idle && !idle.paused && idle.src !== SILENT_WAV) {
				idle.pause();
			}
		}
		const anyLive = getDecks().some((el) => el && !el.paused && el.src !== SILENT_WAV);
		playing = anyLive;
		if (anyLive) needsTap = false;
	}

	// Single unified playback coordinator: handles hold/resume AND dual-deck track swaps cleanly
	$effect(() => {
		const isHeld = hold;
		const next = previewUrl;
		if (isHeld) {
			playSeq++;
			needsTap = false;
			pauseAll(true);
			return;
		}
		if (!next) {
			playSeq++;
			loadedUrl = null;
			progress = 0;
			pauseAll(true);
			return;
		}
		const prev = untrack(() => loadedUrl);
		if (next === prev) {
			const cur = activeDeck();
			if (untrack(() => listening) && cur && cur.paused) {
				crossfadeTo(next);
			}
			return;
		}
		if (!untrack(() => listening)) {
			return;
		}
		// Start immediately on first entry onto the highway; short debounce during fast scrolls
		if (!prev) {
			crossfadeTo(next);
			return;
		}
		const t = setTimeout(() => {
			if (!hold && (typeof document === 'undefined' || !document.hidden)) {
				crossfadeTo(next);
			}
		}, SETTLE_MS);
		return () => clearTimeout(t);
	});

	// Keep both decks' volume and mute state synchronized with the header audio controls
	$effect(() => {
		// Subscribe to reactive volume & muted props
		void volume;
		void muted;
		syncAudioOutput();
	});

	$effect(() => () => {
		pauseAll(false);
	});
</script>

<!-- Dual persistent same-origin <audio> decks for smooth equal-power crossfading -->
<audio
	bind:this={deckA}
	playsinline
	preload="auto"
	loop
	onplay={syncPlayingState}
	onpause={syncPlayingState}
	onerror={() => handleDeckError(0)}
	ontimeupdate={() => {
		if (activeIdx === 0 && deckA && deckA.duration > 0 && Number.isFinite(deckA.duration)) {
			progress = Math.min(1, deckA.currentTime / deckA.duration);
		}
	}}
></audio>
<audio
	bind:this={deckB}
	playsinline
	preload="auto"
	loop
	onplay={syncPlayingState}
	onpause={syncPlayingState}
	onerror={() => handleDeckError(1)}
	ontimeupdate={() => {
		if (activeIdx === 1 && deckB && deckB.duration > 0 && Number.isFinite(deckB.duration)) {
			progress = Math.min(1, deckB.currentTime / deckB.duration);
		}
	}}
></audio>

<div
	class="mstereo"
	class:hidden={!visible}
	style:--accent={accent}
	role="region"
	aria-label="Car stereo"
	aria-hidden={!visible}
>
	{#if (needsTap || !hasOptedIn) && previewUrl && !playing && !hold}
		<button type="button" class="mono tap-hint" onclick={togglePlay}>
			Tap for sound 🔊
		</button>
	{/if}

	<div class="card">
		<div class="bar">
			{#if coverUrl}
				<img class="art" src={coverUrl} alt="" width="44" height="44" />
			{/if}

			{#if previewUrl}
				<button
					type="button"
					class="play-btn"
					class:playing
					class:invite={!hasOptedIn && !playing}
					onclick={togglePlay}
					aria-label={playing ? `Pause ${title}` : `Play ${title}`}
				>
					{#if playing}
						<span class="pause-bars" aria-hidden="true"><i></i><i></i></span>
					{:else}
						<span class="tri" aria-hidden="true">▶</span>
					{/if}
				</button>
			{/if}

			<div class="meta">
				<div class="top-row">
					<strong class="title">{title}</strong>
					{#if playing}
						<span class="eq" aria-hidden="true"><i></i><i></i><i></i></span>
					{/if}
				</div>
				<p class="artist">
					{artist}{#if !previewUrl || streamError}
						· open in Spotify{/if}
				</p>
				<div class="prog" aria-hidden="true">
					<div class="prog-fill" style:width={`${progress * 100}%`}></div>
				</div>
			</div>

			{#if spotifyUrl}
				<a
					class="spot"
					href={spotifyUrl}
					target="_blank"
					rel="noreferrer"
					aria-label={`Open ${title} on Spotify`}
				>
					<SpotifyIcon aria-hidden="true" />
				</a>
			{/if}
		</div>

		{#if note}
			<p class="jv-note">
				<span class="sig">jv</span>
				{note}
			</p>
		{/if}
	</div>
</div>

<style>
	.mstereo {
		width: min(390px, 100%);
		pointer-events: auto;
		transition:
			opacity 0.4s,
			transform 0.4s,
			visibility 0.4s;
	}
	.mstereo.hidden {
		opacity: 0;
		transform: translateY(150%);
		visibility: hidden;
		pointer-events: none;
	}
	.mono {
		font-family: 'Space Mono', monospace;
		text-transform: uppercase;
		letter-spacing: 0.1em;
		font-size: 0.64rem;
	}
	.tap-hint {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		margin: 0 0 8px;
		padding: 7px 14px;
		border: 1px solid rgb(255 177 59 / 0.85);
		border-radius: 999px;
		background: rgb(255 177 59 / 0.22);
		backdrop-filter: blur(10px);
		color: #fff6ec;
		cursor: pointer;
		box-shadow: 0 6px 22px rgb(255 177 59 / 0.32);
	}
	.tap-hint:hover {
		background: rgb(255 177 59 / 0.34);
	}
	.card {
		border-radius: 14px;
		background: rgb(10 7 16 / 0.86);
		backdrop-filter: blur(14px);
		border: 1px solid color-mix(in srgb, var(--accent) 45%, rgb(255 255 255 / 0.16));
		box-shadow:
			0 12px 34px rgb(0 0 0 / 0.6),
			0 0 24px color-mix(in srgb, var(--accent) 16%, transparent);
		overflow: hidden;
	}
	.bar {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 8px 10px;
	}
	.jv-note {
		margin: 0;
		padding: 8px 12px 10px;
		border-top: 1px solid rgb(255 255 255 / 0.08);
		font-family: 'Fira Sans', sans-serif;
		font-size: 0.8rem;
		line-height: 1.42;
		color: rgba(244, 237, 230, 0.88);
	}
	.jv-note .sig {
		font-family: 'Yellowtail', cursive;
		font-size: 1rem;
		color: var(--accent);
		margin-right: 6px;
		text-shadow: 0 0 10px color-mix(in srgb, var(--accent) 60%, transparent);
	}
	.art {
		width: 44px;
		height: 44px;
		border-radius: 4px;
		object-fit: cover;
		flex-shrink: 0;
	}
	.play-btn {
		width: 36px;
		height: 36px;
		border-radius: 50%;
		border: 1px solid color-mix(in srgb, var(--accent) 70%, transparent);
		background: color-mix(in srgb, var(--accent) 22%, rgb(0 0 0 / 0.45));
		color: #fff6ec;
		display: grid;
		place-items: center;
		flex-shrink: 0;
		cursor: pointer;
		transition: background 0.15s;
	}
	.play-btn:hover {
		background: color-mix(in srgb, var(--accent) 36%, rgb(0 0 0 / 0.35));
	}
	.play-btn.invite {
		box-shadow: 0 0 16px color-mix(in srgb, var(--accent) 65%, transparent);
	}
	.tri {
		font-size: 0.78rem;
		padding-left: 2px;
	}
	.pause-bars {
		display: inline-flex;
		gap: 3px;
	}
	.pause-bars i {
		width: 3px;
		height: 11px;
		border-radius: 1px;
		background: #fff6ec;
	}
	.meta {
		flex: 1;
		min-width: 0;
	}
	.top-row {
		display: flex;
		align-items: center;
		gap: 6px;
	}
	.title {
		font-family: 'Fira Sans', sans-serif;
		font-size: 0.9rem;
		font-weight: 600;
		color: #fff6ec;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.artist {
		font-family: 'Fira Sans', sans-serif;
		font-size: 0.74rem;
		color: rgba(244, 237, 230, 0.65);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		margin: 1px 0 5px;
	}
	.prog {
		height: 2px;
		border-radius: 999px;
		background: rgb(255 255 255 / 0.14);
		overflow: hidden;
	}
	.prog-fill {
		height: 100%;
		background: var(--accent);
		box-shadow: 0 0 8px var(--accent);
		transition: width 0.2s linear;
	}
	.spot {
		width: 36px;
		height: 36px;
		border-radius: 999px;
		display: grid;
		place-items: center;
		color: #1ed760;
		background: rgb(30 215 96 / 0.12);
		flex-shrink: 0;
		transition: background 0.15s;
	}
	.spot:hover {
		background: rgb(30 215 96 / 0.24);
	}
	.spot :global(svg) {
		width: 18px;
		height: 18px;
	}
	.eq {
		display: inline-flex;
		align-items: flex-end;
		gap: 2px;
		height: 10px;
		flex-shrink: 0;
	}
	.eq i {
		width: 2px;
		height: 5px;
		border-radius: 1px;
		background: var(--accent);
		animation: eq 0.65s ease-in-out infinite alternate;
	}
	.eq i:nth-child(2) {
		height: 10px;
		animation-delay: 0.18s;
	}
	.eq i:nth-child(3) {
		height: 7px;
		animation-delay: 0.36s;
	}
	@keyframes eq {
		from {
			transform: scaleY(0.35);
		}
		to {
			transform: scaleY(1);
		}
	}
	@media (max-width: 640px) {
		.mstereo {
			width: 100%;
			max-width: 440px;
		}
		.tap-hint {
			margin: 0 auto 8px;
		}
	}
</style>
