<script lang="ts">
	import type { VoiceOver } from '../2026';

	interface Props {
		voiceOver: VoiceOver;
		/** Automatically stops if the user leaves the intro / starts driving. */
		active?: boolean;
		/** Bound playing state so environmental ambience can duck while JV talks. */
		speaking?: boolean;
		/** Fired when the user finishes or skips the welcome and is ready to drive. */
		onReadyToDrive?: () => void;
	}
	let {
		voiceOver,
		active = true,
		speaking = $bindable(false),
		onReadyToDrive
	}: Props = $props();

	let audioEl: HTMLAudioElement | undefined = $state();
	let elapsed = $state(0);
	let started = $state(false);
	let finished = $state(false);
	let raf = 0;
	let lastTick = 0;

	const duration = $derived(
		voiceOver.lines.length > 0 ? voiceOver.lines[voiceOver.lines.length - 1].end : 0
	);
	const currentLine = $derived(
		voiceOver.lines.find((l) => elapsed >= l.start && elapsed < l.end) ??
			(finished ? voiceOver.lines[voiceOver.lines.length - 1] : null)
	);
	const pct = $derived(duration > 0 ? Math.min(100, (elapsed / duration) * 100) : 0);

	function stopTimer() {
		if (raf) cancelAnimationFrame(raf);
		raf = 0;
	}

	function tick(now: number) {
		if (!speaking) return;
		if (audioEl && voiceOver.audioUrl && !audioEl.paused) {
			elapsed = audioEl.currentTime;
		} else {
			const dt = Math.min(0.1, (now - lastTick) / 1000);
			elapsed += dt;
		}
		lastTick = now;
		if (elapsed >= duration && (!audioEl || !voiceOver.audioUrl || audioEl.ended)) {
			speaking = false;
			finished = true;
			stopTimer();
			return;
		}
		raf = requestAnimationFrame(tick);
	}

	export function play() {
		started = true;
		finished = false;
		if (elapsed >= duration - 0.1) elapsed = 0;
		speaking = true;
		if (audioEl && voiceOver.audioUrl) {
			audioEl.currentTime = elapsed;
			audioEl.play().catch(() => {
				// Fallback to timed captions if audio isn't present or blocked
			});
		}
		lastTick = performance.now();
		stopTimer();
		raf = requestAnimationFrame(tick);
	}

	export function pause() {
		speaking = false;
		stopTimer();
		if (audioEl && !audioEl.paused) audioEl.pause();
	}

	export function reset() {
		pause();
		elapsed = 0;
		started = false;
		finished = false;
	}

	function toggle() {
		if (speaking) pause();
		else play();
	}

	$effect(() => {
		if (!active && speaking) pause();
	});

	$effect(() => () => {
		stopTimer();
	});
</script>

{#if voiceOver.audioUrl}
	<audio
		bind:this={audioEl}
		src={voiceOver.audioUrl}
		preload="metadata"
		onended={() => {
			speaking = false;
			finished = true;
			stopTimer();
		}}
	></audio>
{/if}

<div class="vo">
	{#if !started}
		<button class="mono vo-trigger" type="button" onclick={play}>
			<span class="eq" aria-hidden="true"><i></i><i></i><i></i></span>
			<span>Hear JV's intro · captions on</span>
		</button>
	{:else}
		<div class="caption-box" role="region" aria-live="polite" aria-label="Intro voice-over captions">
			<div class="cap-top">
				<span class="mono speaker">
					<span class="eq" class:live={speaking} aria-hidden="true"><i></i><i></i><i></i></span>
					{voiceOver.speaker ?? 'jv'} · outside the bar
				</span>
				<div class="cap-actions">
					<button type="button" class="mono cap-btn" onclick={toggle}>
						{speaking ? 'Pause' : finished ? 'Replay' : 'Resume'}
					</button>
					{#if onReadyToDrive}
						<button
							type="button"
							class="mono cap-btn accent"
							onclick={() => {
								pause();
								onReadyToDrive?.();
							}}
						>
							Hop in →
						</button>
					{/if}
				</div>
			</div>
			{#if currentLine}
				<p class="line">“{currentLine.text}”</p>
			{/if}
			<div class="bar" aria-hidden="true">
				<div class="fill" style:width={`${pct}%`}></div>
			</div>
		</div>
	{/if}
</div>

<style>
	.vo {
		margin-top: 16px;
		pointer-events: auto;
	}
	.vo-trigger {
		display: inline-flex;
		align-items: center;
		gap: 10px;
		padding: 9px 14px;
		border-radius: 999px;
		border: 1px solid rgb(255 46 136 / 0.55);
		background: rgb(10 6 14 / 0.72);
		backdrop-filter: blur(8px);
		color: #fff6ec;
		font-size: 0.7rem;
		letter-spacing: 0.11em;
		text-transform: uppercase;
		cursor: pointer;
		transition:
			background 0.2s,
			border-color 0.2s;
	}
	.vo-trigger:hover {
		background: rgb(255 46 136 / 0.18);
		border-color: rgb(255 46 136 / 0.9);
	}
	.caption-box {
		padding: 12px 14px 10px;
		border-radius: 12px;
		background: rgb(8 6 14 / 0.84);
		backdrop-filter: blur(12px);
		border: 1px solid rgb(255 46 136 / 0.45);
		box-shadow: 0 12px 32px rgb(0 0 0 / 0.55);
		max-width: 480px;
	}
	.cap-top {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 10px;
		margin-bottom: 8px;
	}
	.speaker {
		display: inline-flex;
		align-items: center;
		gap: 7px;
		color: #ff6eb0;
		font-size: 0.62rem;
		white-space: nowrap;
	}
	.cap-actions {
		display: flex;
		gap: 6px;
		flex-shrink: 0;
	}
	.cap-btn {
		padding: 4px 10px;
		border-radius: 999px;
		border: 1px solid rgb(255 255 255 / 0.2);
		background: transparent;
		color: rgba(244, 237, 230, 0.82);
		font-size: 0.6rem;
		white-space: nowrap;
		cursor: pointer;
	}
	.cap-btn.accent {
		border-color: rgb(30 215 96 / 0.65);
		color: #a8f5c4;
	}
	.line {
		font-family: 'Fira Sans', sans-serif;
		font-size: 0.96rem;
		line-height: 1.45;
		color: #fff6ec;
		margin: 0 0 10px;
	}
	.bar {
		height: 2px;
		border-radius: 999px;
		background: rgb(255 255 255 / 0.14);
		overflow: hidden;
	}
	.fill {
		height: 100%;
		background: linear-gradient(90deg, #ff2e88, #ffb13b);
		transition: width 0.15s linear;
	}
	.eq {
		display: inline-flex;
		align-items: flex-end;
		gap: 2px;
		height: 11px;
	}
	.eq i {
		display: block;
		width: 2px;
		height: 5px;
		border-radius: 1px;
		background: #ff2e88;
	}
	.eq i:nth-child(2) {
		height: 10px;
	}
	.eq i:nth-child(3) {
		height: 7px;
	}
	.eq.live i {
		animation: eq 0.7s ease-in-out infinite alternate;
	}
	.eq.live i:nth-child(2) {
		animation-delay: 0.2s;
	}
	.eq.live i:nth-child(3) {
		animation-delay: 0.4s;
	}
	@keyframes eq {
		from {
			transform: scaleY(0.35);
		}
		to {
			transform: scaleY(1);
		}
	}
</style>
