<script lang="ts">
	import type { DriveIn, Track } from '../2026';
	import type { SpotifyTrackMeta } from '../spotify';
	import SpotifyIcon from '~icons/simple-icons/spotify';

	interface Props {
		open: boolean;
		tracks: Track[];
		performance?: DriveIn;
		activeRank?: number | null;
		playlistUrl: string;
		coverUrl?: string;
		metaFor: (t: Track) => SpotifyTrackMeta | undefined;
		onClose: () => void;
		onJumpTrack: (roadIndex: number) => void;
		onJumpDriveIn?: () => void;
	}
	let {
		open,
		tracks,
		performance,
		activeRank = null,
		playlistUrl,
		coverUrl,
		metaFor,
		onClose,
		onJumpTrack,
		onJumpDriveIn
	}: Props = $props();

	let sortOrder = $state<'countdown' | 'top'>('top');
	let closeBtn: HTMLButtonElement | undefined = $state();
	let previousFocus: HTMLElement | null = null;
	const ordered = $derived(
		sortOrder === 'top' ? [...tracks].sort((a, b) => a.rank - b.rank) : tracks
	);
	const roadIndexOf = (rank: number) => tracks.findIndex((t) => t.rank === rank);

	// Move focus into the dialog on open and restore it cleanly on close
	$effect(() => {
		if (open) {
			previousFocus =
				document.activeElement instanceof HTMLElement ? document.activeElement : null;
			queueMicrotask(() => closeBtn?.focus());
		} else if (previousFocus) {
			const el = previousFocus;
			previousFocus = null;
			el.focus();
		}
	});
</script>

{#if open}
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="backdrop" onclick={(e) => e.target === e.currentTarget && onClose()}>
		<aside
			class="sheet"
			role="dialog"
			aria-modal="true"
			aria-label="Full Tracklist — Music Week 2026"
		>
			<header class="head">
				<div class="head-brand">
					{#if coverUrl}
						<img
							class="album-art"
							src={coverUrl}
							alt="Music Week 2026 cover"
							width="48"
							height="48"
						/>
					{/if}
					<div>
						<p class="mono sub">{tracks.length} SONGS FOR '26</p>
						<h2>Music Week 2026</h2>
					</div>
				</div>
				<button
					bind:this={closeBtn}
					class="close"
					type="button"
					onclick={onClose}
					aria-label="Close full list"
				>
					✕
				</button>
			</header>

			<div class="toolbar">
				<div class="seg" role="group" aria-label="Sort order">
					<button
						type="button"
						class="mono seg-btn"
						class:active={sortOrder === 'top'}
						onclick={() => (sortOrder = 'top')}
					>
						#1 → #{tracks.length}
					</button>
					<button
						type="button"
						class="mono seg-btn"
						class:active={sortOrder === 'countdown'}
						onclick={() => (sortOrder = 'countdown')}
					>
						#{tracks.length} → #1
					</button>
				</div>
				<a class="mono pl-link" href={playlistUrl} target="_blank" rel="noreferrer">
					<SpotifyIcon aria-hidden="true" /> Playlist ↗
				</a>
			</div>

			<div class="list">
				{#if performance && onJumpDriveIn}
					<button
						type="button"
						class="row drivein-row"
						onclick={() => {
							onJumpDriveIn?.();
							onClose();
						}}
					>
						<span class="mono rank star" aria-hidden="true">★</span>
						<div class="info">
							<div class="title-line">
								<strong>{performance.title}</strong>
								<span class="mono live-tag">LIVE</span>
							</div>
							<span class="meta">{performance.artist} · {performance.venue}</span>
						</div>
						<span class="mono jump">Jump →</span>
					</button>
				{/if}

				{#each ordered as t (t.rank)}
					{@const meta = metaFor(t)}
					{@const idx = roadIndexOf(t.rank)}
					<div class="row" class:current={activeRank === t.rank} style:--accent={t.accent}>
						<button
							type="button"
							class="row-main"
							onclick={() => {
								if (idx >= 0) onJumpTrack(idx);
								onClose();
							}}
						>
							<span class="mono rank">{String(t.rank).padStart(2, '0')}</span>
							{#if meta?.cover}
								<img src={meta.cover.url} alt="" width="40" height="40" class="thumb" />
							{/if}
							<div class="info">
								<strong>{t.title}</strong>
								<span class="meta">{t.artists.join(', ')}</span>
								<span class="drink">{t.drink.name}</span>
							</div>
						</button>
						{#if meta?.url}
							<a
								class="spot-btn"
								href={meta.url}
								target="_blank"
								rel="noreferrer"
								aria-label={`Open ${t.title} on Spotify`}
							>
								<SpotifyIcon aria-hidden="true" />
							</a>
						{/if}
					</div>
				{/each}
			</div>

			<footer class="foot mono">
				<span>{tracks.length} SONGS{performance ? ' + LIVE SHOW' : ''}</span>
				<span>MUSIC WEEK 2026 · JV</span>
			</footer>
		</aside>
	</div>
{/if}

<style>
	.backdrop {
		position: fixed;
		top: 0;
		left: 0;
		right: 0;
		height: 100vh;
		height: 100dvh;
		z-index: 20;
		background: rgb(4 3 10 / 0.72);
		backdrop-filter: blur(8px);
		display: flex;
		justify-content: flex-end;
	}
	.sheet {
		width: min(440px, 100vw);
		height: 100%;
		background: #0b0912;
		border-left: 1px solid rgb(255 255 255 / 0.08);
		display: flex;
		flex-direction: column;
		padding: calc(18px + env(safe-area-inset-top, 0px)) 0
			calc(14px + env(safe-area-inset-bottom, 0px));
		color: #f4ede6;
		box-shadow: -24px 0 64px rgb(0 0 0 / 0.72);
	}
	.mono {
		font-family: 'Space Mono', monospace;
		text-transform: uppercase;
		letter-spacing: 0.1em;
		font-size: 0.66rem;
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 12px;
		padding: 0 20px 16px;
		border-bottom: 1px solid rgb(255 255 255 / 0.07);
	}
	.head-brand {
		display: flex;
		align-items: center;
		gap: 12px;
		min-width: 0;
	}
	.album-art {
		width: 48px;
		height: 48px;
		border-radius: 6px;
		object-fit: cover;
		flex-shrink: 0;
	}
	.sub {
		color: rgba(244, 237, 230, 0.5);
		margin: 0 0 3px;
		font-size: 0.62rem;
	}
	h2 {
		font-family: 'Anton', sans-serif;
		font-weight: 400;
		font-size: 1.75rem;
		line-height: 1;
		text-transform: uppercase;
		margin: 0;
		color: #f7f2ec;
	}
	.close {
		width: 34px;
		height: 34px;
		border-radius: 8px;
		border: 0;
		background: transparent;
		color: rgba(244, 237, 230, 0.62);
		font-size: 1rem;
		cursor: pointer;
		display: grid;
		place-items: center;
		transition:
			background 0.15s,
			color 0.15s;
	}
	.close:hover {
		background: rgb(255 255 255 / 0.08);
		color: #fff6ec;
	}
	.toolbar {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 12px;
		padding: 12px 20px;
		border-bottom: 1px solid rgb(255 255 255 / 0.07);
	}
	.seg {
		display: inline-flex;
		padding: 3px;
		border-radius: 8px;
		background: rgb(255 255 255 / 0.05);
		gap: 2px;
	}
	.seg-btn {
		padding: 5px 10px;
		border-radius: 6px;
		border: 0;
		background: transparent;
		color: rgba(244, 237, 230, 0.58);
		cursor: pointer;
		font-size: 0.62rem;
		transition:
			background 0.15s,
			color 0.15s;
	}
	.seg-btn.active {
		background: rgb(255 255 255 / 0.12);
		color: #fff6ec;
	}
	.pl-link {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		color: rgba(244, 237, 230, 0.72);
		text-decoration: none;
		font-size: 0.64rem;
		transition: color 0.15s;
	}
	.pl-link :global(svg) {
		color: #1ed760;
	}
	.pl-link:hover {
		color: #fff6ec;
	}
	.list {
		flex: 1;
		overflow-y: auto;
		overscroll-behavior: contain;
	}
	.row {
		position: relative;
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 11px 20px;
		border-bottom: 1px solid rgb(255 255 255 / 0.055);
		background: transparent;
		transition: background 0.14s;
	}
	.row:hover {
		background: rgb(255 255 255 / 0.035);
	}
	.row.current {
		background: rgb(255 255 255 / 0.055);
	}
	.row.current::before {
		content: '';
		position: absolute;
		left: 0;
		top: 6px;
		bottom: 6px;
		width: 3px;
		border-radius: 0 2px 2px 0;
		background: var(--accent, #ffb13b);
		box-shadow: 0 0 10px color-mix(in srgb, var(--accent, #ffb13b) 65%, transparent);
	}
	.drivein-row {
		width: 100%;
		border: 0;
		border-bottom: 1px solid rgb(255 255 255 / 0.08);
		text-align: left;
		cursor: pointer;
		color: inherit;
		background: rgb(255 255 255 / 0.02);
	}
	.drivein-row:hover {
		background: rgb(255 255 255 / 0.05);
	}
	.row-main {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 12px;
		background: transparent;
		border: 0;
		padding: 0;
		text-align: left;
		color: inherit;
		cursor: pointer;
	}
	.rank {
		width: 24px;
		text-align: right;
		font-variant-numeric: tabular-nums;
		color: rgba(244, 237, 230, 0.4);
		font-size: 0.72rem;
		letter-spacing: 0.02em;
		flex-shrink: 0;
	}
	.row.current .rank {
		color: var(--accent, #ffb13b);
		font-weight: 700;
	}
	.rank.star {
		color: #ff5ca8;
		font-size: 0.85rem;
		text-align: center;
	}
	.thumb {
		width: 40px;
		height: 40px;
		border-radius: 4px;
		flex-shrink: 0;
		object-fit: cover;
		background: rgb(255 255 255 / 0.04);
	}
	.info {
		flex: 1;
		min-width: 0;
		display: grid;
		gap: 2px;
	}
	.title-line {
		display: flex;
		align-items: center;
		gap: 8px;
		min-width: 0;
	}
	.live-tag {
		font-size: 0.54rem;
		color: #ff5ca8;
		letter-spacing: 0.14em;
		flex-shrink: 0;
	}
	.info strong {
		font-family: 'Fira Sans', sans-serif;
		font-size: 0.94rem;
		font-weight: 500;
		color: #f7f2ec;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.row.current .info strong {
		color: #ffffff;
		font-weight: 600;
	}
	.meta {
		font-family: 'Fira Sans', sans-serif;
		font-size: 0.78rem;
		color: rgba(244, 237, 230, 0.54);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.drink {
		font-family: 'Fira Sans', sans-serif;
		font-size: 0.72rem;
		color: rgba(255, 204, 138, 0.64);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.jump {
		color: rgba(244, 237, 230, 0.5);
		font-size: 0.6rem;
		flex-shrink: 0;
	}
	.drivein-row:hover .jump {
		color: #fff6ec;
	}
	.spot-btn {
		width: 32px;
		height: 32px;
		border-radius: 8px;
		display: grid;
		place-items: center;
		color: rgba(244, 237, 230, 0.36);
		background: transparent;
		flex-shrink: 0;
		transition:
			color 0.15s,
			background 0.15s;
	}
	.spot-btn:hover {
		color: #1ed760;
		background: rgb(255 255 255 / 0.06);
	}
	.foot {
		padding: 12px 20px 0;
		border-top: 1px solid rgb(255 255 255 / 0.07);
		display: flex;
		justify-content: space-between;
		font-size: 0.58rem;
		color: rgba(244, 237, 230, 0.42);
	}
</style>
