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
			class="receipt"
			role="dialog"
			aria-modal="true"
			aria-label="Full Tracklist — Music Week 2026"
		>
			<header class="head">
				<div class="head-brand">
					{#if coverUrl}
						<img class="album-art" src={coverUrl} alt="Music Week 2026 cover" width="52" height="52" />
					{/if}
					<div>
						<p class="mono sub">FULL LIST · {tracks.length} SONGS</p>
						<h2>Music Week 2026</h2>
					</div>
				</div>
				<button
					bind:this={closeBtn}
					class="mono close"
					type="button"
					onclick={onClose}
					aria-label="Close full list"
				>
					✕
				</button>
			</header>

			<div class="toolbar">
				<div class="tabs">
					<button
						type="button"
						class="mono tab-btn"
						class:active={sortOrder === 'top'}
						onclick={() => (sortOrder = 'top')}
					>
						#1 → #{tracks.length}
					</button>
					<button
						type="button"
						class="mono tab-btn"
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
						<span class="mono badge pink">LIVE</span>
						<div class="info">
							<strong>{performance.title}</strong>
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
							<span class="mono badge">#{t.rank}</span>
							{#if meta?.cover}
								<img src={meta.cover.url} alt="" width="40" height="40" class="thumb" />
							{/if}
							<div class="info">
								<strong>{t.title}</strong>
								<span class="meta">{t.artists.join(', ')}</span>
								<span class="mono drink">{t.drink.name}</span>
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
	.receipt {
		width: min(460px, 100vw);
		height: 100%;
		background: linear-gradient(180deg, #100c18 0%, #09070f 100%);
		border-left: 1px solid rgb(255 177 59 / 0.25);
		display: flex;
		flex-direction: column;
		padding: calc(18px + env(safe-area-inset-top, 0px)) 16px
			calc(16px + env(safe-area-inset-bottom, 0px));
		color: #f4ede6;
		box-shadow: -20px 0 60px rgb(0 0 0 / 0.65);
	}
	.mono {
		font-family: 'Space Mono', monospace;
		text-transform: uppercase;
		letter-spacing: 0.12em;
		font-size: 0.68rem;
	}
	.head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 12px;
		padding-bottom: 14px;
		border-bottom: 1px dashed rgb(244 237 230 / 0.22);
	}
	.head-brand {
		display: flex;
		align-items: center;
		gap: 12px;
		min-width: 0;
	}
	.album-art {
		width: 52px;
		height: 52px;
		border-radius: 6px;
		object-fit: cover;
		flex-shrink: 0;
		border: 1px solid rgb(255 255 255 / 0.18);
		box-shadow: 0 4px 16px rgb(255 46 136 / 0.25);
	}
	.sub {
		color: #ffb13b;
		margin-bottom: 4px;
	}
	h2 {
		font-family: 'Anton', sans-serif;
		font-weight: 400;
		font-size: 2rem;
		line-height: 1;
		text-transform: uppercase;
		margin: 0;
	}
	.close {
		width: 36px;
		height: 36px;
		border-radius: 999px;
		border: 1px solid rgb(255 255 255 / 0.2);
		background: transparent;
		color: #f4ede6;
		cursor: pointer;
		display: grid;
		place-items: center;
	}
	.toolbar {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 10px;
		padding: 12px 0;
		border-bottom: 1px dashed rgb(244 237 230 / 0.16);
	}
	.tabs {
		display: flex;
		gap: 6px;
	}
	.tab-btn {
		padding: 6px 10px;
		border-radius: 999px;
		border: 1px solid rgb(255 255 255 / 0.18);
		background: transparent;
		color: rgba(244, 237, 230, 0.7);
		cursor: pointer;
		font-size: 0.64rem;
	}
	.tab-btn.active {
		background: rgb(255 177 59 / 0.18);
		border-color: #ffb13b;
		color: #fff6ec;
	}
	.pl-link {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		color: #1ed760;
		text-decoration: none;
		font-size: 0.66rem;
	}
	.list {
		flex: 1;
		overflow-y: auto;
		padding: 8px 0;
		display: grid;
		gap: 6px;
		align-content: start;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 8px;
		border-radius: 10px;
		border: 1px solid rgb(255 255 255 / 0.08);
		background: rgb(255 255 255 / 0.025);
		padding: 8px 10px;
		transition:
			border-color 0.15s,
			background 0.15s;
	}
	.row:hover,
	.row.current {
		border-color: color-mix(in srgb, var(--accent, #ff2e88) 65%, transparent);
		background: rgb(255 255 255 / 0.06);
	}
	.drivein-row {
		width: 100%;
		text-align: left;
		cursor: pointer;
		color: inherit;
		border-color: rgb(255 61 154 / 0.35);
		background: rgb(255 61 154 / 0.08);
		margin-bottom: 6px;
	}
	.row-main {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: 10px;
		background: transparent;
		border: 0;
		padding: 0;
		text-align: left;
		color: inherit;
		cursor: pointer;
	}
	.badge {
		min-width: 38px;
		text-align: center;
		padding: 4px 6px;
		border-radius: 6px;
		background: rgb(13 107 58 / 0.35);
		border: 1px solid rgb(13 107 58 / 0.9);
		color: #e8f8ee;
		font-size: 0.66rem;
		flex-shrink: 0;
	}
	.badge.pink {
		background: rgb(255 61 154 / 0.25);
		border-color: #ff3d9a;
		color: #ff9ccc;
	}
	.thumb {
		width: 40px;
		height: 40px;
		border-radius: 4px;
		flex-shrink: 0;
		object-fit: cover;
	}
	.info {
		min-width: 0;
		display: grid;
		gap: 2px;
	}
	.info strong {
		font-family: 'Fira Sans', sans-serif;
		font-size: 0.94rem;
		font-weight: 600;
		color: #fff6ec;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.meta {
		font-family: 'Fira Sans', sans-serif;
		font-size: 0.78rem;
		color: rgba(244, 237, 230, 0.62);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.drink {
		font-size: 0.58rem;
		color: var(--accent, #ffb13b);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.jump {
		color: #3ff0ff;
		font-size: 0.62rem;
		flex-shrink: 0;
	}
	.spot-btn {
		width: 34px;
		height: 34px;
		border-radius: 999px;
		display: grid;
		place-items: center;
		color: #1ed760;
		background: rgb(30 215 96 / 0.1);
		flex-shrink: 0;
	}
	.spot-btn:hover {
		background: rgb(30 215 96 / 0.22);
	}
	.foot {
		padding-top: 12px;
		border-top: 1px dashed rgb(244 237 230 / 0.22);
		display: flex;
		justify-content: space-between;
		font-size: 0.58rem;
		color: rgba(244, 237, 230, 0.5);
	}
</style>
