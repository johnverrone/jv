<script lang="ts">
	interface Props {
		open: boolean;
		isIOS: boolean;
		allMuted: boolean;
		musicVolume: number;
		musicMuted: boolean;
		envVolume: number;
		envMuted: boolean;
		onClose: () => void;
		onToggleGlobalMute: () => void;
		onSetMusicVol: (v: number) => void;
		onToggleMusicMute: () => void;
		onSetEnvVol: (v: number) => void;
		onToggleEnvMute: () => void;
	}
	let {
		open,
		isIOS,
		allMuted,
		musicVolume,
		musicMuted,
		envVolume,
		envMuted,
		onClose,
		onToggleGlobalMute,
		onSetMusicVol,
		onToggleMusicMute,
		onSetEnvVol,
		onToggleEnvMute
	}: Props = $props();

	let popEl: HTMLDivElement | undefined = $state();

	// Dismiss cleanly when clicking or tapping outside the popover (ignoring the header AUDIO toggle)
	$effect(() => {
		if (!open) return;
		const onOutside = (e: PointerEvent) => {
			const target = e.target as HTMLElement | null;
			if (!target) return;
			if (popEl?.contains(target)) return;
			if (target.closest('[data-audio-toggle]')) return;
			onClose();
		};
		window.addEventListener('pointerdown', onOutside, true);
		return () => window.removeEventListener('pointerdown', onOutside, true);
	});
</script>

{#if open}
	<div bind:this={popEl} class="audio-pop" role="region" aria-label="Audio mixer">
		<div class="audio-head">
			<span class="mono">Audio Mixer</span>
			<button
				type="button"
				class="mono mute-btn"
				class:is-muted={allMuted}
				onclick={onToggleGlobalMute}
			>
				{allMuted ? 'Unmute All' : 'Mute All'}
			</button>
		</div>

		<div class="audio-channel">
			<div class="audio-row">
				{#if isIOS}
					<span class="mono">Music</span>
				{:else}
					<span class="mono">Music · {musicMuted ? '0' : Math.round(musicVolume * 100)}%</span>
				{/if}
				<button
					type="button"
					class="mono mute-btn"
					class:is-muted={musicMuted}
					onclick={onToggleMusicMute}
				>
					{musicMuted ? 'Unmute' : 'Mute'}
				</button>
			</div>
			{#if !isIOS}
				<input
					type="range"
					min="0"
					max="1"
					step="0.02"
					value={musicMuted ? 0 : musicVolume}
					oninput={(e) => onSetMusicVol(Number((e.currentTarget as HTMLInputElement).value))}
					aria-label="Music volume"
				/>
			{/if}
		</div>

		<div class="audio-channel">
			<div class="audio-row">
				<span class="mono"
					>Road &amp; Rain SFX · {envMuted ? '0' : Math.round(envVolume * 100)}%</span
				>
				<button
					type="button"
					class="mono mute-btn"
					class:is-muted={envMuted}
					onclick={onToggleEnvMute}
				>
					{envMuted ? 'Unmute' : 'Mute'}
				</button>
			</div>
			<input
				type="range"
				min="0"
				max="1"
				step="0.02"
				value={envMuted ? 0 : envVolume}
				oninput={(e) => onSetEnvVol(Number((e.currentTarget as HTMLInputElement).value))}
				aria-label="Road and rain SFX volume"
			/>
		</div>
	</div>
{/if}

<style>
	.mono {
		font-family: 'Space Mono', 'Fira Code', monospace;
		text-transform: uppercase;
		letter-spacing: 0.14em;
		font-size: 0.72rem;
	}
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
		color: #f4ede6;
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
		color: #ffb13b;
	}
	.audio-row span {
		font-size: 0.62rem;
	}
	.mute-btn {
		padding: 3px 8px;
		border-radius: 999px;
		border: 1px solid rgb(255 255 255 / 0.25);
		background: transparent;
		color: #f4ede6;
		font-size: 0.58rem;
		cursor: pointer;
	}
	.mute-btn:hover {
		border-color: #ffb13b;
		color: #ffb13b;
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
</style>
