import { env } from '$env/dynamic/private';
import { music2026 } from '$lib/music/2026';
import { spotifyTrackId, type SpotifyTrackMeta } from '$lib/music/spotify';
import { resolvePreviews } from '$lib/server/previews';
import { createSpotify, spotifyConfigured, SpotifyError } from '$lib/server/spotify';
import type { PageServerLoad } from './$types';

const SPOTIFY_BUNDLE_TTL = 60 * 60; // 1 hour
let memSpotifyBundle: { key: string; data: Record<number, SpotifyTrackMeta>; expiresAt: number } | null =
	null;

const edgeCache = (): Cache | undefined =>
	typeof caches !== 'undefined' && 'default' in caches
		? (caches as unknown as { default: Cache }).default
		: undefined;

function fingerprint(parts: string[]): string {
	const raw = parts.join('|');
	let h = 2166136261;
	for (let i = 0; i < raw.length; i++) {
		h ^= raw.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return (h >>> 0).toString(36);
}

/**
 * Live Spotify metadata (title, artists, album, cover, links) plus official 30s
 * preview URLs (iTunes / Deezer) so mobile Cruise Control can autoplay reliably
 * through a single same-origin `<audio>` element.
 *
 * Both datasets are stored as single bundled edge-cache entries (2 subrequests
 * total when warm) and cold-start fetches are budgeted so SSR never trips
 * Cloudflare Workers' 50-subrequest limit.
 */
export const load: PageServerLoad = async ({ setHeaders }) => {
	// Resolve previews FIRST in countdown road order (#25 → #1) so opening tracks
	// always have priority and stay well under the Worker subrequest cap.
	const roadOrder = [...music2026.tracks].sort((a, b) => b.rank - a.rank);
	const t0 = Date.now();
	const previews = await resolvePreviews(
		roadOrder.map((t) => ({
			rank: t.rank,
			title: t.title,
			artists: t.artists,
			overrideUrl: t.previewUrl
		}))
	);
	const previewsWereCold = Date.now() - t0 > 120;

	const creds = {
		SPOTIFY_CLIENT_ID: env.SPOTIFY_CLIENT_ID,
		SPOTIFY_CLIENT_SECRET: env.SPOTIFY_CLIENT_SECRET
	};
	const ids = new Map<number, string>();
	for (const t of roadOrder) {
		const id = spotifyTrackId(t.spotifyUrl);
		if (id) ids.set(t.rank, id);
		else if (t.spotifyUrl) console.warn(`[music/2026] #${t.rank}: not a Spotify track link`);
	}

	const spotify: Record<number, SpotifyTrackMeta> = {};
	if (ids.size > 0 && spotifyConfigured(creds)) {
		const bKey = fingerprint([...ids.entries()].map(([r, id]) => `${r}:${id}`));
		const cache = edgeCache();
		const cacheReq = new Request(`https://spotify-cache.johnverrone.com/v1/bundle/${bKey}`);
		const now = Date.now();

		if (memSpotifyBundle && memSpotifyBundle.key === bKey && memSpotifyBundle.expiresAt > now) {
			Object.assign(spotify, memSpotifyBundle.data);
		} else if (cache) {
			try {
				const hit = await cache.match(cacheReq);
				if (hit) {
					const body = (await hit.json()) as Record<number, SpotifyTrackMeta>;
					Object.assign(spotify, body);
				}
			} catch {
				// ignore edge cache read error
			}
		}

		const missingEntries = [...ids.entries()].filter(([rank]) => !spotify[rank]);
		if (missingEntries.length > 0) {
			// Leave comfortable headroom below Cloudflare's 50-subrequest limit on a cold start
			const budget = previewsWereCold ? 12 : missingEntries.length;
			const batch = missingEntries.slice(0, budget);
			try {
				// Pass `cache: null` so per-track cache ops don't multiply subrequests; we store 1 bundle below.
				const results = await createSpotify(creds, { cache: null }).tracks(
					batch.map(([, id]) => id)
				);
				let added = false;
				for (const [rank, id] of batch) {
					const r = results.get(id);
					if (r instanceof SpotifyError) console.warn(`[music/2026] #${rank} ${id}: ${r.message}`);
					else if (r) {
						spotify[rank] = r;
						added = true;
					}
				}
				if (added) {
					const allPresent = Object.keys(spotify).length >= ids.size;
					const ttl = allPresent ? SPOTIFY_BUNDLE_TTL : 30;
					memSpotifyBundle = { key: bKey, data: { ...spotify }, expiresAt: now + ttl * 1000 };
					if (cache) {
						try {
							await cache.put(
								cacheReq,
								new Response(JSON.stringify(spotify), {
									headers: {
										'Content-Type': 'application/json',
										'Cache-Control': `public, max-age=${ttl}`
									}
								})
							);
						} catch {
							// ignore edge cache write error
						}
					}
				}
			} catch (err) {
				console.warn(`[music/2026] Spotify unavailable: ${(err as Error).message}`);
			}
		}
	}

	// Never cache the SSR HTML document across deploys: Cloudflare Workers replaces
	// hashed `/_app/immutable/*` bundles on each deploy, so cached HTML triggers 404
	// hydration failures. Spotify & preview lookups stay fast via `caches.default`.
	setHeaders({ 'cache-control': 'no-store' });
	return { spotify, previews };
};
