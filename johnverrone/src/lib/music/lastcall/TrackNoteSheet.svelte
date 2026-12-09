<script lang="ts">
	import type { Track } from '../2026';
	import type { SpotifyTrackMeta } from '../spotify';
	import SpotifyIcon from '~icons/simple-icons/spotify';

	interface Props {
		track: Track | null;
		meta?: SpotifyTrackMeta;
		onClose: () => void;
	}
	let { track, meta, onClose }: Props = $props();
</script>

{#if track}
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="note-backdrop" onclick={(e) => e.target === e.currentTarget && onClose()}>
		<aside
			class="note-sheet"
			role="dialog"
			aria-modal="true"
			aria-label={`Liner notes for ${track.title}`}
			style:--accent={track.accent}
			style:--glass={track.drink.color ?? track.accent}
		>
			<div class="handle" aria-hidden="true"></div>
			<header class="note-head">
				<div class="mile-chip mono">
					<span>MILE</span>
					<strong>{track.rank}</strong>
				</div>
				<div class="titles">
					<h3>{track.title}</h3>
					<p class="artists">
						{track.artists.join(', ')}{track.album ? ` · ${track.album}` : ''}
					</p>
				</div>
				<button class="mono x" type="button" onclick={onClose} aria-label="Close note">✕</button>
			</header>

			<div class="pairing-pill mono">
				<span>PAIRS WITH</span>
				<strong>{track.drink.name}</strong>
			</div>

			<div class="body">
				{#if meta?.cover}
					<img class="art" src={meta.cover.url} alt={`${track.album ?? track.title} cover`} width="72" height="72" />
				{/if}
				<p class="copy">
					{#if track.note}
						{track.note}
					{:else}
						Liner notes from JV coming soon for Mile {track.rank}. Crank the volume and let this one
						carry you down the highway.
					{/if}
				</p>
			</div>

			<footer class="note-foot">
				{#if meta?.url}
					<a class="mono spot-link" href={meta.url} target="_blank" rel="noreferrer">
						<SpotifyIcon aria-hidden="true" /> Open in Spotify ↗
					</a>
				{/if}
				<button class="mono done" type="button" onclick={onClose}>Back to the road</button>
			</footer>
		</aside>
	</div>
{/if}

<style>
	.note-backdrop {
		position: fixed;
		inset: 0;
		z-index: 18;
		background: rgb(4 3 10 / 0.58);
		backdrop-filter: blur(6px);
		display: flex;
		align-items: flex-end;
		justify-content: center;
		padding: 12px 12px calc(12px + env(safe-area-inset-bottom, 0px));
	}
	.note-sheet {
		width: min(500px, 100%);
		border-radius: 18px;
		padding: 10px 18px 18px;
		background: linear-gradient(180deg, rgb(18 12 26 / 0.96), rgb(9 7 14 / 0.98));
		border: 1px solid color-mix(in srgb, var(--accent) 55%, transparent);
		box-shadow:
			0 0 0 1px rgb(255 255 255 / 0.06),
			0 20px 60px rgb(0 0 0 / 0.7),
			0 0 36px color-mix(in srgb, var(--accent) 20%, transparent);
		color: #f4ede6;
		animation: rise 0.22s ease-out;
	}
	@keyframes rise {
		from {
			transform: translateY(18px);
			opacity: 0;
		}
	}
	.handle {
		width: 38px;
		height: 4px;
		border-radius: 999px;
		background: rgb(255 255 255 / 0.2);
		margin: 0 auto 12px;
	}
	.mono {
		font-family: 'Space Mono', monospace;
		text-transform: uppercase;
		letter-spacing: 0.12em;
		font-size: 0.68rem;
	}
	.note-head {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.mile-chip {
		display: grid;
		place-items: center;
		width: 48px;
		padding: 5px 0 4px;
		background: #0d6b3a;
		border: 2px solid #f4f4ee;
		border-radius: 7px;
		color: #f4f4ee;
		flex-shrink: 0;
	}
	.mile-chip span {
		font-size: 0.48rem;
		letter-spacing: 0.1em;
	}
	.mile-chip strong {
		font-family: 'Anton', sans-serif;
		font-weight: 400;
		font-size: 1.55rem;
		line-height: 1;
	}
	.titles {
		flex: 1;
		min-width: 0;
	}
	h3 {
		font-family: 'Yellowtail', cursive;
		font-weight: 400;
		font-size: clamp(1.7rem, 5vw, 2.2rem);
		line-height: 1.05;
		margin: 0;
		color: var(--accent);
		text-shadow: 0 0 18px color-mix(in srgb, var(--accent) 55%, transparent);
	}
	.artists {
		font-family: 'Fira Sans', sans-serif;
		font-size: 0.88rem;
		color: rgba(244, 237, 230, 0.72);
		margin: 3px 0 0;
	}
	.x {
		width: 32px;
		height: 32px;
		border-radius: 999px;
		border: 1px solid rgb(255 255 255 / 0.18);
		background: transparent;
		color: #f4ede6;
		cursor: pointer;
		flex-shrink: 0;
	}
	.pairing-pill {
		margin-top: 12px;
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 5px 10px;
		border-radius: 999px;
		background: rgb(255 255 255 / 0.05);
		border: 1px solid color-mix(in srgb, var(--glass) 45%, transparent);
		font-size: 0.62rem;
	}
	.pairing-pill span {
		color: rgba(244, 237, 230, 0.55);
	}
	.pairing-pill strong {
		color: var(--glass);
		font-weight: 700;
	}
	.body {
		display: flex;
		gap: 14px;
		align-items: flex-start;
		margin-top: 14px;
	}
	.art {
		width: 72px;
		height: 72px;
		border-radius: 6px;
		flex-shrink: 0;
		object-fit: cover;
		box-shadow: 0 8px 24px rgb(0 0 0 / 0.55);
	}
	.copy {
		font-family: 'Fira Sans', sans-serif;
		font-size: 0.96rem;
		line-height: 1.55;
		color: #f4ede6;
		margin: 0;
	}
	.note-foot {
		margin-top: 16px;
		padding-top: 12px;
		border-top: 1px solid rgb(255 255 255 / 0.1);
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 10px;
	}
	.spot-link {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		color: #1ed760;
		text-decoration: none;
		font-size: 0.68rem;
	}
	.done {
		margin-left: auto;
		padding: 8px 14px;
		border-radius: 999px;
		border: 1px solid rgb(255 255 255 / 0.25);
		background: rgb(255 255 255 / 0.06);
		color: #fff6ec;
		cursor: pointer;
		font-size: 0.64rem;
	}
</style>
