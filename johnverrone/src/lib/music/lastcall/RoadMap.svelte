<script lang="ts" module>
	export interface MapStop {
		kind: 'drivein' | 'track' | 'outro';
		stop: number;
		roadIdx?: number;
		label: string;
		title: string;
		sub: string;
		accent: string;
	}
</script>

<script lang="ts">
	interface Props {
		stops: MapStop[];
		activeStop: number;
		progress01: number;
		accent: string;
		onJump: (stop: MapStop) => void;
	}
	let { stops, activeStop, progress01, accent, onJump }: Props = $props();
</script>

<nav
	class="road-map"
	aria-label="Road map — jump to any stop"
	style:--map-accent={accent}
>
	<div class="map-spine" aria-hidden="true">
		<div class="map-ahead" style:top={`${progress01 * 100}%`}></div>
	</div>
	{#each stops as item (item.stop)}
		{@const isCurrent = item.stop === activeStop}
		{@const isPassed = item.stop < activeStop}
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
			onclick={() => onJump(item)}
		>
			<span class="stop-tip" aria-hidden="true">
				{item.kind === 'track' ? `#${item.label} · ${item.title}` : item.title}
			</span>
			<span class="stop-num">{item.label}</span>
			<span class="stop-dot" aria-hidden="true"></span>
		</button>
	{/each}
	<span class="map-arrow" aria-hidden="true">▾</span>
</nav>

<style>
	.mono {
		font-family: 'Space Mono', 'Fira Code', monospace;
		text-transform: uppercase;
		letter-spacing: 0.14em;
	}
	.road-map {
		position: absolute;
		right: clamp(8px, 1.4vw, 18px);
		top: calc(68px + env(safe-area-inset-top, 0px));
		bottom: calc(92px + env(safe-area-inset-bottom, 0px));
		display: flex;
		flex-direction: column;
		justify-content: space-between;
		align-items: flex-end;
		width: 38px;
		padding: 4px 0 14px;
		z-index: 6;
		pointer-events: auto;
	}
	.map-spine {
		position: absolute;
		top: 10px;
		bottom: 18px;
		right: 3px;
		width: 2px;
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
		right: 4px;
		transform: translateX(50%);
		font-size: 0.65rem;
		line-height: 1;
		color: #ffb13b;
		text-shadow: 0 0 8px rgb(255 177 59 / 0.7);
		pointer-events: none;
	}
	.map-stop {
		position: relative;
		z-index: 1;
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 5px;
		width: 100%;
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
	.stop-dot {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		flex-shrink: 0;
		display: grid;
		place-items: center;
	}
	.stop-dot::after {
		content: '';
		width: 3px;
		height: 3px;
		border-radius: 50%;
		background: rgb(255 255 255 / 0.32);
		transition:
			transform 0.15s,
			background 0.15s,
			box-shadow 0.15s;
	}
	.map-stop:hover .stop-dot::after {
		background: #fff6ec;
		transform: scale(1.6);
	}
	.map-stop.active .stop-dot::after {
		width: 6px;
		height: 6px;
		background: var(--stop-accent, #ffb13b);
		box-shadow: 0 0 10px var(--stop-accent, #ffb13b);
	}
	.stop-num {
		display: inline-flex;
		align-items: center;
		justify-content: flex-end;
		min-width: 18px;
		height: 15px;
		padding: 0 4px;
		border-radius: 999px;
		background: transparent;
		border: 1px solid transparent;
		text-shadow: 0 1px 6px rgb(4 3 10 / 0.95);
		font-variant-numeric: tabular-nums;
		transition:
			background 0.15s,
			border-color 0.15s,
			box-shadow 0.15s,
			transform 0.15s;
	}
	.map-stop.passed {
		opacity: 0.38;
	}
	.map-stop.passed:hover {
		opacity: 1;
	}
	.map-stop:hover .stop-num {
		border-color: rgb(255 255 255 / 0.25);
		color: #fff6ec;
		background: rgb(14 10 22 / 0.9);
	}
	.map-stop.active {
		opacity: 1;
		color: #fff6ec;
	}
	.map-stop.active .stop-num {
		justify-content: center;
		background: color-mix(in srgb, var(--stop-accent, #ffb13b) 32%, rgb(10 7 16 / 0.95));
		border-color: color-mix(in srgb, var(--stop-accent, #ffb13b) 80%, transparent);
		box-shadow: 0 0 10px color-mix(in srgb, var(--stop-accent, #ffb13b) 60%, transparent);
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
	@media (max-width: 640px) {
		.road-map {
			right: 6px;
			top: calc(56px + env(safe-area-inset-top, 0px));
			bottom: calc(168px + env(safe-area-inset-bottom, 0px));
			width: 34px;
		}
		.map-stop {
			gap: 4px;
			font-size: 0.52rem;
		}
		.stop-num {
			min-width: 17px;
			height: 13px;
			padding: 0 3px;
		}
		.stop-tip {
			display: none;
		}
	}
</style>
